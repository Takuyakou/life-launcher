//! v1.8.0 C3: X posts. Everything that knows X's addresses and the shape of its answers is here, so
//! a change on X's side is fixed in this file only.
//!
//! The post is read from the public embed endpoint (`cdn.syndication.twimg.com/tweet-result`), the
//! same one embedded posts on other sites use. No login, no cookies, no X API key. The `token` is
//! computed from the post id by the public formula the embed script uses (there is no secret in it).

use super::model::{
    ClipAuthor, ClipLinkCard, ClipMedia, ClipMediaKind, ClipMetrics, ClipPoll, ClipPollOption,
    ClipPost, ClipReplyTo, ClipSegment, ClipSegmentKind, ClipXArticle,
};
use serde_json::Value;

const SYNDICATION_ENDPOINT: &str = "https://cdn.syndication.twimg.com/tweet-result";
const FEATURES: &str = "tfw_timeline_list:;tfw_follower_count_sunset:true;tfw_tweet_edit_backend:on;tfw_refsrc_session:on;tfw_fosnr_soft_interventions_enabled:on;tfw_show_birdwatch_pivots_enabled:on;tfw_show_business_verified_badge:on;tfw_duplicate_scribes_to_settings:on;tfw_use_profile_image_shape_enabled:on;tfw_show_blue_verified_badge:on;tfw_legacy_timeline_sunset:true;tfw_show_gov_verified_badge:on;tfw_show_business_affiliate_badge:on;tfw_tweet_edit_frontend:on";
/// Videos are saved up to 720p (the shorter side).
const VIDEO_MAX_SIDE: u32 = 720;

/// The post id of an X post link: x.com / twitter.com / mobile. / www., `/status/` or `/statuses/`,
/// with or without `?s=…`, `/photo/1`, `/video/1`. `/i/web/status/<id>` too.
pub fn post_id_from_url(value: &str) -> Option<String> {
    let url = reqwest::Url::parse(value.trim()).ok()?;
    if !matches!(url.scheme(), "http" | "https") {
        return None;
    }
    let host = url.host_str()?.to_ascii_lowercase();
    let host = host
        .strip_prefix("www.")
        .or_else(|| host.strip_prefix("mobile."))
        .unwrap_or(&host);
    if host != "x.com" && host != "twitter.com" {
        return None;
    }
    let parts: Vec<&str> = url
        .path_segments()?
        .filter(|part| !part.is_empty())
        .collect();
    let id = match parts.as_slice() {
        ["i", "web", "status", id, ..] => *id,
        ["i", "status", id, ..] => *id,
        [_, "status" | "statuses", id, ..] => *id,
        _ => return None,
    };
    (!id.is_empty() && id.len() <= 20 && id.bytes().all(|byte| byte.is_ascii_digit()))
        .then(|| id.trim_start_matches('0').to_string())
        .filter(|id| !id.is_empty())
}

pub fn post_url(screen_name: &str, id: &str) -> String {
    format!("https://x.com/{screen_name}/status/{id}")
}

pub fn syndication_url(id: &str) -> String {
    let mut url = reqwest::Url::parse(SYNDICATION_ENDPOINT).expect("the endpoint is a valid URL");
    url.query_pairs_mut()
        .append_pair("id", id)
        .append_pair("lang", "ja")
        .append_pair("features", FEATURES)
        .append_pair("token", &token(id));
    url.to_string()
}

/// `((Number(id) / 1e15) * Math.PI).toString(36).replace(/(0+|\.)/g, "")`, as JavaScript does it.
pub fn token(id: &str) -> String {
    let value: f64 = id.parse().unwrap_or(0.0);
    to_radix_string((value / 1e15) * std::f64::consts::PI, 36)
        .chars()
        .filter(|character| *character != '0' && *character != '.')
        .collect()
}

fn next_double(value: f64) -> f64 {
    f64::from_bits(value.to_bits() + 1)
}

/// `Number.prototype.toString(radix)` for a positive number (V8's DoubleToRadixCString: digits
/// up to the number's own precision, rounded to even).
fn to_radix_string(value: f64, radix: u32) -> String {
    const CHARS: &[u8] = b"0123456789abcdefghijklmnopqrstuvwxyz";
    if !value.is_finite() || value <= 0.0 {
        return "0".to_string();
    }
    let radix_f = radix as f64;
    let mut integer = value.floor();
    let mut fraction = value - integer;
    let mut delta = (0.5 * (next_double(value) - value)).max(next_double(0.0));
    let mut fraction_digits: Vec<u8> = Vec::new();
    if fraction >= delta {
        loop {
            fraction *= radix_f;
            delta *= radix_f;
            let digit = fraction as usize;
            fraction_digits.push(CHARS[digit]);
            fraction -= digit as f64;
            if (fraction > 0.5 || (fraction == 0.5 && (digit & 1) == 1)) && fraction + delta > 1.0 {
                loop {
                    match fraction_digits.pop() {
                        None => {
                            integer += 1.0;
                            break;
                        }
                        Some(character) => {
                            let digit = if character > b'9' {
                                (character - b'a' + 10) as u32
                            } else {
                                (character - b'0') as u32
                            };
                            if digit + 1 < radix {
                                fraction_digits.push(CHARS[(digit + 1) as usize]);
                                break;
                            }
                        }
                    }
                }
                break;
            }
            if fraction < delta {
                break;
            }
        }
    }
    let mut integer_digits: Vec<u8> = Vec::new();
    while integer / radix_f >= 9_007_199_254_740_992.0 {
        integer /= radix_f;
        integer_digits.push(b'0');
    }
    loop {
        let remainder = integer % radix_f;
        integer_digits.push(CHARS[remainder as usize]);
        integer = (integer - remainder) / radix_f;
        if integer <= 0.0 {
            break;
        }
    }
    integer_digits.reverse();
    let mut out = String::from_utf8(integer_digits).unwrap_or_default();
    if !fraction_digits.is_empty() {
        out.push('.');
        out.push_str(std::str::from_utf8(&fraction_digits).unwrap_or_default());
    }
    out
}

fn text(value: &Value, key: &str) -> String {
    value
        .get(key)
        .and_then(Value::as_str)
        .unwrap_or_default()
        .to_string()
}

fn number(value: &Value, key: &str) -> Option<u64> {
    let field = value.get(key)?;
    field
        .as_u64()
        .or_else(|| field.as_str().and_then(|text| text.parse().ok()))
}

/// `2026-12-09T13:31:33.000Z` → `2026-12-09T13:31:33Z`.
fn normalize_time(value: &str) -> String {
    match (value.find('.'), value.ends_with('Z')) {
        (Some(dot), true) if dot >= 19 => format!("{}Z", &value[..dot]),
        _ => value.to_string(),
    }
}

fn unescape_html(value: &str) -> String {
    value
        .replace("&lt;", "<")
        .replace("&gt;", ">")
        .replace("&quot;", "\"")
        .replace("&#39;", "'")
        .replace("&amp;", "&")
}

/// Media names stay out of the URL: only the format query (`?format=jpg`) or the path's extension.
pub fn extension_of(url: &str, fallback: &'static str) -> String {
    let Ok(parsed) = reqwest::Url::parse(url) else {
        return fallback.to_string();
    };
    let allowed = ["jpg", "jpeg", "png", "webp", "gif", "mp4"];
    if let Some((_, format)) = parsed.query_pairs().find(|(key, _)| key == "format") {
        let format = format.to_ascii_lowercase();
        if allowed.contains(&format.as_str()) {
            return format;
        }
    }
    let path = parsed.path().to_ascii_lowercase();
    path.rsplit_once('.')
        .map(|(_, extension)| extension.to_string())
        .filter(|extension| allowed.contains(&extension.as_str()))
        .unwrap_or_else(|| fallback.to_string())
}

/// A photo at X's "large" size (at most 2048 on the long side) rather than the original.
fn photo_url(url: &str) -> String {
    if url.contains('?') {
        url.to_string()
    } else {
        format!("{url}?name=large")
    }
}

fn photo(url: &str, width: u32, height: u32, alt: Option<String>) -> ClipMedia {
    ClipMedia {
        kind: ClipMediaKind::Photo,
        file: None,
        poster: None,
        width,
        height,
        bytes: 0,
        remote_url: url.to_string(),
        remote_bytes: None,
        poster_url: None,
        alt,
        duration_ms: None,
    }
}

/// The best mp4 up to 720p (the shorter side), or the smallest when all are larger.
fn pick_video(variants: &[Value]) -> Option<String> {
    let mut candidates: Vec<(u32, u64, String)> = variants
        .iter()
        .filter(|variant| {
            variant
                .get("content_type")
                .and_then(Value::as_str)
                .is_some_and(|kind| kind == "video/mp4")
        })
        .filter_map(|variant| {
            let url = variant.get("url").and_then(Value::as_str)?.to_string();
            let bitrate = number(variant, "bitrate").unwrap_or(0);
            let side = video_side(&url).unwrap_or(0);
            Some((side, bitrate, url))
        })
        .collect();
    if candidates.is_empty() {
        return None;
    }
    candidates.sort_by_key(|(side, bitrate, _)| (*side, *bitrate));
    candidates
        .iter()
        .rev()
        .find(|(side, _, _)| *side <= VIDEO_MAX_SIDE)
        .or_else(|| candidates.first())
        .map(|(_, _, url)| url.clone())
}

/// `…/vid/avc1/1280x720/….mp4` → 720 (the shorter side).
fn video_side(url: &str) -> Option<u32> {
    url.split('/').find_map(|part| {
        let (width, height) = part.split_once('x')?;
        let width: u32 = width.parse().ok()?;
        let height: u32 = height.parse().ok()?;
        Some(width.min(height))
    })
}

fn parse_media(tweet: &Value) -> Vec<ClipMedia> {
    let Some(details) = tweet.get("mediaDetails").and_then(Value::as_array) else {
        return Vec::new();
    };
    details
        .iter()
        .filter_map(|detail| {
            let kind = detail.get("type").and_then(Value::as_str)?;
            let original = detail.get("original_info");
            let width = original.and_then(|info| number(info, "width")).unwrap_or(0) as u32;
            let height = original
                .and_then(|info| number(info, "height"))
                .unwrap_or(0) as u32;
            let still = detail.get("media_url_https").and_then(Value::as_str)?;
            let alt = detail
                .get("ext_alt_text")
                .and_then(Value::as_str)
                .map(str::to_string);
            match kind {
                "photo" => Some(photo(&photo_url(still), width, height, alt)),
                "video" | "animated_gif" => {
                    let info = detail.get("video_info")?;
                    let variants = info.get("variants").and_then(Value::as_array)?;
                    let video = pick_video(variants)?;
                    Some(ClipMedia {
                        kind: if kind == "video" {
                            ClipMediaKind::Video
                        } else {
                            ClipMediaKind::Gif
                        },
                        file: None,
                        poster: None,
                        width,
                        height,
                        bytes: 0,
                        remote_url: video,
                        remote_bytes: None,
                        poster_url: Some(still.to_string()),
                        alt,
                        duration_ms: number(info, "duration_millis").filter(|ms| *ms > 0),
                    })
                }
                _ => None,
            }
        })
        .take(4)
        .collect()
}

struct Entity {
    start: usize,
    end: usize,
    segment: Option<ClipSegment>,
}

/// The text cut into plain text, links, # and @, inside `display_text_range`. Media links, the
/// quoted post's link and the X article's link are dropped (they are shown as cards).
fn parse_segments(tweet: &Value, drop_url: &dyn Fn(&str) -> bool) -> Vec<ClipSegment> {
    let chars: Vec<char> = text(tweet, "text").chars().collect();
    let range = tweet.get("display_text_range").and_then(Value::as_array);
    let start = range
        .and_then(|range| range.first())
        .and_then(Value::as_u64)
        .unwrap_or(0) as usize;
    let end = range
        .and_then(|range| range.get(1))
        .and_then(Value::as_u64)
        .map(|end| end as usize)
        .unwrap_or(chars.len())
        .min(chars.len());
    let start = start.min(end);
    let entities = tweet.get("entities").cloned().unwrap_or(Value::Null);
    let mut found: Vec<Entity> = Vec::new();
    let indices = |value: &Value| -> Option<(usize, usize)> {
        let pair = value.get("indices")?.as_array()?;
        Some((
            pair.first()?.as_u64()? as usize,
            pair.get(1)?.as_u64()? as usize,
        ))
    };
    for url in entities
        .get("urls")
        .and_then(Value::as_array)
        .into_iter()
        .flatten()
    {
        if let Some((s, e)) = indices(url) {
            let expanded = text(url, "expanded_url");
            let display = text(url, "display_url");
            let segment = (!drop_url(&expanded)).then(|| ClipSegment {
                kind: ClipSegmentKind::Link,
                text: if display.is_empty() {
                    expanded.clone()
                } else {
                    display
                },
                url: Some(expanded),
            });
            found.push(Entity {
                start: s,
                end: e,
                segment,
            });
        }
    }
    for tag in entities
        .get("hashtags")
        .and_then(Value::as_array)
        .into_iter()
        .flatten()
    {
        if let Some((s, e)) = indices(tag) {
            let name = text(tag, "text");
            found.push(Entity {
                start: s,
                end: e,
                segment: Some(ClipSegment {
                    kind: ClipSegmentKind::Hashtag,
                    text: format!("#{name}"),
                    url: Some(format!("https://x.com/hashtag/{name}")),
                }),
            });
        }
    }
    for mention in entities
        .get("user_mentions")
        .and_then(Value::as_array)
        .into_iter()
        .flatten()
    {
        if let Some((s, e)) = indices(mention) {
            let name = text(mention, "screen_name");
            found.push(Entity {
                start: s,
                end: e,
                segment: Some(ClipSegment {
                    kind: ClipSegmentKind::Mention,
                    text: format!("@{name}"),
                    url: Some(format!("https://x.com/{name}")),
                }),
            });
        }
    }
    for media in entities
        .get("media")
        .and_then(Value::as_array)
        .into_iter()
        .flatten()
    {
        if let Some((s, e)) = indices(media) {
            found.push(Entity {
                start: s,
                end: e,
                segment: None,
            });
        }
    }
    found.retain(|entity| entity.start >= start && entity.end <= end && entity.start < entity.end);
    found.sort_by_key(|entity| entity.start);

    let mut segments: Vec<ClipSegment> = Vec::new();
    let push_text = |segments: &mut Vec<ClipSegment>, from: usize, to: usize| {
        if from >= to {
            return;
        }
        let piece = unescape_html(&chars[from..to].iter().collect::<String>());
        match segments.last_mut() {
            Some(last) if last.kind == ClipSegmentKind::Text => last.text.push_str(&piece),
            _ => segments.push(ClipSegment {
                kind: ClipSegmentKind::Text,
                text: piece,
                url: None,
            }),
        }
    };
    let mut cursor = start;
    for entity in found {
        if entity.start < cursor {
            continue;
        }
        push_text(&mut segments, cursor, entity.start);
        if let Some(segment) = entity.segment {
            segments.push(segment);
        }
        cursor = entity.end;
    }
    push_text(&mut segments, cursor, end);
    if let Some(last) = segments.last_mut() {
        if last.kind == ClipSegmentKind::Text {
            let trimmed = last.text.trim_end().to_string();
            last.text = trimmed;
        }
    }
    segments.retain(|segment| !segment.text.is_empty());
    segments
}

fn binding_text(card: &Value, key: &str) -> Option<String> {
    card.get("binding_values")?
        .get(key)?
        .get("string_value")?
        .as_str()
        .map(str::to_string)
        .filter(|value| !value.is_empty())
}

fn parse_card(tweet: &Value) -> (Option<ClipPoll>, Option<ClipLinkCard>) {
    let Some(card) = tweet.get("card") else {
        return (None, None);
    };
    let name = text(card, "name");
    if name.starts_with("poll") {
        let options: Vec<ClipPollOption> = (1..=4)
            .filter_map(|index| {
                let label = binding_text(card, &format!("choice{index}_label"))?;
                let votes = binding_text(card, &format!("choice{index}_count"))
                    .and_then(|count| count.parse().ok())
                    .unwrap_or(0);
                Some(ClipPollOption { label, votes })
            })
            .collect();
        if options.is_empty() {
            return (None, None);
        }
        let closed = card
            .get("binding_values")
            .and_then(|values| values.get("counts_are_final"))
            .and_then(|value| value.get("boolean_value"))
            .and_then(Value::as_bool)
            .unwrap_or(false);
        return (
            Some(ClipPoll {
                options,
                ends_at: binding_text(card, "end_datetime_utc"),
                closed,
            }),
            None,
        );
    }
    let card_link = text(card, "url");
    let expanded = tweet
        .get("entities")
        .and_then(|entities| entities.get("urls"))
        .and_then(Value::as_array)
        .and_then(|urls| {
            urls.iter()
                .find(|url| text(url, "url") == card_link)
                .map(|url| text(url, "expanded_url"))
        })
        .filter(|url| !url.is_empty());
    let Some(url) = expanded.or_else(|| binding_text(card, "card_url")) else {
        return (None, None);
    };
    let title = binding_text(card, "title").unwrap_or_default();
    if title.is_empty() {
        return (None, None);
    }
    let domain = binding_text(card, "vanity_url")
        .or_else(|| binding_text(card, "domain"))
        .or_else(|| {
            reqwest::Url::parse(&url)
                .ok()
                .and_then(|parsed| parsed.host_str().map(str::to_string))
        })
        .unwrap_or_default();
    let image = [
        "summary_photo_image_large",
        "thumbnail_image_large",
        "photo_image_full_size_large",
        "summary_photo_image",
        "thumbnail_image",
    ]
    .iter()
    .find_map(|key| {
        let image = card.get("binding_values")?.get(*key)?.get("image_value")?;
        let image_url = image.get("url")?.as_str()?;
        Some(photo(
            image_url,
            number(image, "width").unwrap_or(0) as u32,
            number(image, "height").unwrap_or(0) as u32,
            None,
        ))
    });
    (
        None,
        Some(ClipLinkCard {
            url,
            title,
            description: binding_text(card, "description").unwrap_or_default(),
            domain,
            image,
        }),
    )
}

fn parse_x_article(tweet: &Value) -> Option<ClipXArticle> {
    let article = tweet.get("article")?;
    let title = text(article, "title");
    if title.is_empty() {
        return None;
    }
    let rest_id = text(article, "rest_id");
    let cover = article
        .get("cover_media")
        .and_then(|cover| cover.get("media_info"))
        .and_then(|info| {
            let url = info.get("original_img_url")?.as_str()?;
            Some(photo(
                &photo_url(url),
                number(info, "original_img_width").unwrap_or(0) as u32,
                number(info, "original_img_height").unwrap_or(0) as u32,
                None,
            ))
        });
    Some(ClipXArticle {
        url: if rest_id.is_empty() {
            String::new()
        } else {
            format!("https://x.com/i/article/{rest_id}")
        },
        title,
        preview: text(article, "preview_text"),
        cover,
    })
}

/// v1.8.0 G1: the public oEmbed of a post (the official way other sites embed one; no login, no
/// key). For a long post (`note_tweet`) the embed endpoint above gives only the first part; the
/// oEmbed's `<blockquote>` can hold more of it.
const OEMBED_ENDPOINT: &str = "https://publish.twitter.com/oembed";

pub fn oembed_url(post_url: &str) -> String {
    let mut url = reqwest::Url::parse(OEMBED_ENDPOINT).expect("the endpoint is a valid URL");
    url.query_pairs_mut()
        .append_pair("url", post_url)
        .append_pair("omit_script", "true")
        .append_pair("dnt", "true")
        .append_pair("hide_thread", "true")
        .append_pair("lang", "ja");
    url.to_string()
}

fn decode_entities(value: &str) -> String {
    let mut out = String::with_capacity(value.len());
    let mut rest = value;
    while let Some(start) = rest.find('&') {
        out.push_str(&rest[..start]);
        let tail = &rest[start..];
        let Some(end) = tail[..tail.len().min(12)].find(';') else {
            out.push('&');
            rest = &tail[1..];
            continue;
        };
        let name = &tail[1..end];
        let decoded = match name {
            "amp" => Some('&'),
            "lt" => Some('<'),
            "gt" => Some('>'),
            "quot" => Some('"'),
            "apos" => Some('\''),
            "nbsp" => Some(' '),
            "mdash" => Some('—'),
            _ => name
                .strip_prefix("#x")
                .or_else(|| name.strip_prefix("#X"))
                .and_then(|hex| u32::from_str_radix(hex, 16).ok())
                .or_else(|| name.strip_prefix('#').and_then(|dec| dec.parse().ok()))
                .and_then(char::from_u32),
        };
        match decoded {
            Some(character) => {
                out.push(character);
                rest = &tail[end + 1..];
            }
            None => {
                out.push('&');
                rest = &tail[1..];
            }
        }
    }
    out.push_str(rest);
    out
}

fn attribute(tag: &str, name: &str) -> Option<String> {
    let lower = tag.to_ascii_lowercase();
    let at = lower.find(&format!("{name}=\""))? + name.len() + 2;
    let end = tag[at..].find('"')? + at;
    Some(decode_entities(&tag[at..end]))
}

fn push_text(segments: &mut Vec<ClipSegment>, text: &str) {
    if text.is_empty() {
        return;
    }
    if let Some(last) = segments.last_mut() {
        if last.kind == ClipSegmentKind::Text {
            last.text.push_str(text);
            return;
        }
    }
    segments.push(ClipSegment {
        kind: ClipSegmentKind::Text,
        text: text.to_string(),
        url: None,
    });
}

/// The post's words from the oEmbed `html` (the first `<p>` of its `<blockquote>`): text, line
/// breaks, links, # and @. The `pic.x.com` links of pictures are left out (the pictures are saved
/// apart), and so is a link to the quoted post when `drop_status_links` is set.
pub fn segments_from_oembed(html: &str, drop_status_links: bool) -> Option<Vec<ClipSegment>> {
    let lower = html.to_ascii_lowercase();
    let open = lower.find("<p")?;
    let body_start = open + html[open..].find('>')? + 1;
    let body_end = body_start + lower[body_start..].find("</p>")?;
    let body = &html[body_start..body_end];
    let mut segments: Vec<ClipSegment> = Vec::new();
    let mut rest = body;
    while let Some(start) = rest.find('<') {
        push_text(&mut segments, &decode_entities(&rest[..start]));
        let tail = &rest[start..];
        let tag_end = tail.find('>')? + 1;
        let tag = &tail[..tag_end];
        let tag_lower = tag.to_ascii_lowercase();
        if tag_lower.starts_with("<br") {
            push_text(&mut segments, "\n");
            rest = &tail[tag_end..];
        } else if tag_lower.starts_with("<a ") || tag_lower == "<a>" {
            let close = tail[tag_end..].to_ascii_lowercase().find("</a>")?;
            let inner = &tail[tag_end..tag_end + close];
            // Words only (an <a> can hold other tags).
            let mut label = String::new();
            let mut inner_rest = inner;
            while let Some(lt) = inner_rest.find('<') {
                label.push_str(&inner_rest[..lt]);
                inner_rest = inner_rest[lt..]
                    .find('>')
                    .map(|gt| &inner_rest[lt + gt + 1..])
                    .unwrap_or("");
            }
            label.push_str(inner_rest);
            let label = decode_entities(&label);
            let href = attribute(tag, "href").unwrap_or_default();
            rest = &tail[tag_end + close + 4..];
            let lower_label = label.to_ascii_lowercase();
            if lower_label.starts_with("pic.twitter.com/") || lower_label.starts_with("pic.x.com/")
            {
                continue;
            }
            if drop_status_links && lower_label.contains("/status/") {
                continue;
            }
            if let Some(tag_name) = label
                .strip_prefix('#')
                .filter(|_| href.contains("/hashtag/"))
            {
                segments.push(ClipSegment {
                    kind: ClipSegmentKind::Hashtag,
                    url: Some(format!("https://x.com/hashtag/{tag_name}")),
                    text: label.clone(),
                });
            } else if let Some(name) = label.strip_prefix('@') {
                segments.push(ClipSegment {
                    kind: ClipSegmentKind::Mention,
                    url: Some(format!("https://x.com/{name}")),
                    text: label.clone(),
                });
            } else if href.starts_with("https://") || href.starts_with("http://") {
                segments.push(ClipSegment {
                    kind: ClipSegmentKind::Link,
                    url: Some(href),
                    text: label,
                });
            } else {
                push_text(&mut segments, &label);
            }
        } else {
            rest = &tail[tag_end..];
        }
    }
    push_text(&mut segments, &decode_entities(rest));
    // No space or line left at the end (the picture links often sat there).
    while let Some(last) = segments.last_mut() {
        if last.kind != ClipSegmentKind::Text {
            break;
        }
        let trimmed = last.text.trim_end().to_string();
        if trimmed.is_empty() {
            segments.pop();
        } else {
            last.text = trimmed;
            break;
        }
    }
    (!segments.is_empty()).then_some(segments)
}

/// The number of letters a post shows (to tell whether the oEmbed holds more than the embed).
pub fn segments_length(segments: &[ClipSegment]) -> usize {
    segments
        .iter()
        .map(|segment| segment.text.chars().count())
        .sum()
}

/// One post from the embed endpoint's JSON. `allow_quote` is false inside a quoted post (a quote
/// of a quote is not kept).
pub fn parse_post(tweet: &Value, allow_quote: bool) -> Result<ClipPost, String> {
    let typename = text(tweet, "__typename");
    if typename == "TweetTombstone" || typename == "TweetUnavailable" {
        return Err("the post is not available".to_string());
    }
    let id = text(tweet, "id_str");
    let user = tweet
        .get("user")
        .ok_or_else(|| "the answer has no author".to_string())?;
    if id.is_empty() {
        return Err("the answer has no post".to_string());
    }
    let screen_name = text(user, "screen_name");
    let avatar = user
        .get("profile_image_url_https")
        .and_then(Value::as_str)
        .map(|url| photo(&url.replace("_normal.", "_bigger."), 73, 73, None));
    let quoted = if allow_quote {
        tweet
            .get("quoted_tweet")
            .and_then(|quoted| parse_post(quoted, false).ok())
            .map(Box::new)
    } else {
        None
    };
    let quoted_id = quoted.as_ref().map(|post| post.id.clone());
    let x_article = parse_x_article(tweet);
    let drop_url = |expanded: &str| {
        quoted_id
            .as_ref()
            .is_some_and(|id| expanded.contains(&format!("/status/{id}")))
            || (x_article.is_some() && expanded.contains("/i/article/"))
    };
    let segments = parse_segments(tweet, &drop_url);
    let (poll, card) = parse_card(tweet);
    let reply_to = match (
        tweet
            .get("in_reply_to_status_id_str")
            .and_then(Value::as_str),
        tweet.get("in_reply_to_screen_name").and_then(Value::as_str),
    ) {
        (Some(id), Some(name)) if !id.is_empty() => Some(ClipReplyTo {
            id: id.to_string(),
            screen_name: name.to_string(),
        }),
        _ => None,
    };
    Ok(ClipPost {
        id,
        created_at: normalize_time(&text(tweet, "created_at")),
        author: ClipAuthor {
            name: text(user, "name"),
            screen_name,
            verified: user
                .get("is_blue_verified")
                .and_then(Value::as_bool)
                .unwrap_or(false)
                || user
                    .get("verified")
                    .and_then(Value::as_bool)
                    .unwrap_or(false),
            avatar,
        },
        segments,
        truncated: tweet.get("note_tweet").is_some(),
        media: parse_media(tweet),
        metrics: ClipMetrics {
            likes: number(tweet, "favorite_count"),
            replies: number(tweet, "conversation_count").or_else(|| number(tweet, "reply_count")),
            reposts: number(tweet, "retweet_count"),
        },
        quoted,
        reply_to,
        poll,
        card,
        x_article,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn reads_a_long_post_from_its_oembed() {
        // v1.8.0 G1: line breaks, links, # and @, entities; the picture link is left out.
        let html = "<blockquote class=\"twitter-tweet\"><p lang=\"ja\" dir=\"ltr\">一行目 &amp; 続き<br>二行目 <a href=\"https://twitter.com/hashtag/sound?src=hash&amp;ref_src=twsrc%5Etfw\">#sound</a> <a href=\"https://twitter.com/demo_user?ref_src=twsrc%5Etfw\">@demo_user</a> <a href=\"https://t.co/abc\">notes.example/a</a> <a href=\"https://t.co/pic\">pic.x.com/xyz</a></p>&mdash; Demo (@demo) <a href=\"https://twitter.com/demo/status/1\">August 1, 2026</a></blockquote>";
        let segments = segments_from_oembed(html, false).unwrap();
        let kinds: Vec<_> = segments
            .iter()
            .map(|segment| (segment.kind, segment.text.as_str(), segment.url.as_deref()))
            .collect();
        assert_eq!(
            kinds,
            vec![
                (ClipSegmentKind::Text, "一行目 & 続き\n二行目 ", None),
                (
                    ClipSegmentKind::Hashtag,
                    "#sound",
                    Some("https://x.com/hashtag/sound")
                ),
                (ClipSegmentKind::Text, " ", None),
                (
                    ClipSegmentKind::Mention,
                    "@demo_user",
                    Some("https://x.com/demo_user")
                ),
                (ClipSegmentKind::Text, " ", None),
                (
                    ClipSegmentKind::Link,
                    "notes.example/a",
                    Some("https://t.co/abc")
                ),
            ]
        );
        assert_eq!(segments_length(&segments), 46);
        assert!(segments_from_oembed("<div>no post</div>", false).is_none());
        assert!(oembed_url("https://x.com/demo/status/1").starts_with(
            "https://publish.twitter.com/oembed?url=https%3A%2F%2Fx.com%2Fdemo%2Fstatus%2F1"
        ));
    }

    #[test]
    fn reads_the_post_id_from_every_kind_of_post_link() {
        for (link, id) in [
            (
                "https://x.com/demo/status/2130656600822329549",
                "2130656600822329549",
            ),
            ("https://twitter.com/demo/status/20?s=20", "20"),
            ("https://mobile.x.com/demo/status/123/photo/1", "123"),
            ("http://www.twitter.com/demo/statuses/456/video/1", "456"),
            ("https://x.com/i/web/status/789", "789"),
            ("https://X.COM/demo/status/42#top", "42"),
        ] {
            assert_eq!(post_id_from_url(link).as_deref(), Some(id), "{link}");
        }
        for link in [
            "https://x.com/demo",
            "https://x.com/demo/status/abc",
            "https://example.com/demo/status/1",
            "https://x.com.evil.example/demo/status/1",
            "ftp://x.com/demo/status/1",
            "https://x.com/demo/status/123456789012345678901",
        ] {
            assert_eq!(post_id_from_url(link), None, "{link}");
        }
    }

    #[test]
    fn the_token_matches_the_embed_script() {
        // Values from JavaScript: ((Number(id) / 1e15) * Math.PI).toString(36).replace(/(0+|\.)/g, "").
        assert_eq!(token("20"), "6dq1a2xwd93");
        assert_eq!(token("1"), "bhi2ay3f28n");
        assert_eq!(token("266031293945503744"), "n7rfhxzwhkd");
        let url = syndication_url("20");
        assert!(url
            .starts_with("https://cdn.syndication.twimg.com/tweet-result?id=20&lang=ja&features="));
        assert!(url.ends_with("&token=6dq1a2xwd93"));
    }

    fn sample() -> Value {
        json!({
            "__typename": "Tweet",
            "id_str": "300",
            "created_at": "2026-12-09T13:31:33.000Z",
            "text": "@friend_demo Tone &amp; tine #sound https://t.co/a https://t.co/q https://t.co/m",
            "display_text_range": [13, 65],
            "favorite_count": 104,
            "conversation_count": 3,
            "in_reply_to_status_id_str": "299",
            "in_reply_to_screen_name": "friend_demo",
            "entities": {
                "hashtags": [{ "indices": [29, 35], "text": "sound" }],
                "urls": [
                    { "indices": [36, 50], "url": "https://t.co/a", "display_url": "notes.example/a", "expanded_url": "https://notes.example/a" },
                    { "indices": [51, 65], "url": "https://t.co/q", "display_url": "x.com/other/status/200", "expanded_url": "https://x.com/other_demo/status/200" }
                ],
                "user_mentions": [{ "indices": [0, 12], "screen_name": "friend_demo" }],
                "media": [{ "indices": [66, 80] }]
            },
            "user": {
                "name": "Demo",
                "screen_name": "demo_user",
                "is_blue_verified": true,
                "profile_image_url_https": "https://pbs.twimg.com/profile_images/1/a_normal.jpg"
            },
            "mediaDetails": [
                {
                    "type": "photo",
                    "media_url_https": "https://pbs.twimg.com/media/P1.jpg",
                    "original_info": { "width": 1280, "height": 720 },
                    "ext_alt_text": "A wave"
                },
                {
                    "type": "video",
                    "media_url_https": "https://pbs.twimg.com/amplify_video_thumb/1/img/T.jpg",
                    "original_info": { "width": 1920, "height": 1080 },
                    "video_info": {
                        "duration_millis": 27961,
                        "variants": [
                            { "content_type": "application/x-mpegURL", "url": "https://video.twimg.com/a/pl/x.m3u8" },
                            { "bitrate": 288000, "content_type": "video/mp4", "url": "https://video.twimg.com/a/vid/avc1/480x270/s.mp4" },
                            { "bitrate": 2176000, "content_type": "video/mp4", "url": "https://video.twimg.com/a/vid/avc1/1280x720/m.mp4" },
                            { "bitrate": 10368000, "content_type": "video/mp4", "url": "https://video.twimg.com/a/vid/avc1/1920x1080/l.mp4" }
                        ]
                    }
                }
            ],
            "quoted_tweet": {
                "id_str": "200",
                "created_at": "2026-12-08T00:00:00.000Z",
                "text": "Quoted words",
                "display_text_range": [0, 12],
                "retweet_count": 5,
                "entities": {},
                "user": { "name": "Other", "screen_name": "other_demo" },
                "quoted_tweet": { "id_str": "100", "text": "too deep", "user": { "name": "x", "screen_name": "x" } }
            },
            "note_tweet": { "id": "abc" }
        })
    }

    #[test]
    fn reads_text_media_quote_reply_and_the_long_post_mark() {
        let post = parse_post(&sample(), true).expect("parse");
        assert_eq!(post.id, "300");
        assert_eq!(post.created_at, "2026-12-09T13:31:33Z");
        assert_eq!(post.author.screen_name, "demo_user");
        assert!(post.author.verified);
        assert!(post
            .author
            .avatar
            .as_ref()
            .unwrap()
            .remote_url
            .ends_with("a_bigger.jpg"));
        assert_eq!(
            post.reply_to,
            Some(ClipReplyTo {
                id: "299".to_string(),
                screen_name: "friend_demo".to_string()
            })
        );
        let kinds: Vec<_> = post
            .segments
            .iter()
            .map(|segment| (segment.kind, segment.text.as_str()))
            .collect();
        assert_eq!(
            kinds,
            vec![
                (ClipSegmentKind::Text, "Tone & tine "),
                (ClipSegmentKind::Hashtag, "#sound"),
                (ClipSegmentKind::Text, " "),
                (ClipSegmentKind::Link, "notes.example/a"),
            ]
        );
        assert!(post.truncated);
        assert_eq!(post.metrics.likes, Some(104));
        assert_eq!(post.metrics.replies, Some(3));
        assert_eq!(post.media.len(), 2);
        assert_eq!(
            post.media[0].remote_url,
            "https://pbs.twimg.com/media/P1.jpg?name=large"
        );
        assert_eq!(post.media[0].alt.as_deref(), Some("A wave"));
        assert_eq!(post.media[1].kind, ClipMediaKind::Video);
        assert!(post.media[1].remote_url.ends_with("1280x720/m.mp4"));
        assert_eq!(post.media[1].duration_ms, Some(27961));
        assert!(post.media[1]
            .poster_url
            .as_ref()
            .unwrap()
            .ends_with("T.jpg"));
        let quoted = post.quoted.as_ref().expect("quote");
        assert_eq!(quoted.author.screen_name, "other_demo");
        assert_eq!(quoted.metrics.reposts, Some(5));
        assert!(quoted.quoted.is_none(), "a quote of a quote is not kept");
    }

    #[test]
    fn reads_polls_link_cards_and_x_articles() {
        let poll = json!({
            "id_str": "1", "text": "Vote?", "user": { "name": "a", "screen_name": "a" },
            "card": { "name": "poll2choice_text_only", "binding_values": {
                "choice1_label": { "string_value": "Yes" }, "choice1_count": { "string_value": "10063044" },
                "choice2_label": { "string_value": "No" }, "choice2_count": { "string_value": "7439347" },
                "counts_are_final": { "boolean_value": true },
                "end_datetime_utc": { "string_value": "2022-12-19T11:20:32Z" }
            } }
        });
        let parsed = parse_post(&poll, true).unwrap();
        let poll = parsed.poll.unwrap();
        assert_eq!(poll.options[0].votes, 10_063_044);
        assert!(poll.closed);
        assert!(parsed.card.is_none());

        let card = json!({
            "id_str": "2", "text": "Read https://t.co/c", "display_text_range": [0, 19],
            "entities": { "urls": [{ "indices": [5, 19], "url": "https://t.co/c", "display_url": "notes.example/p", "expanded_url": "https://notes.example/p" }] },
            "user": { "name": "a", "screen_name": "a" },
            "card": { "name": "summary_large_image", "url": "https://t.co/c", "binding_values": {
                "title": { "string_value": "A page" },
                "vanity_url": { "string_value": "notes.example" },
                "summary_photo_image_large": { "image_value": { "url": "https://pbs.twimg.com/card_img/1/a?format=jpg&name=800x419", "width": 800, "height": 419 } }
            } }
        });
        let parsed = parse_post(&card, true).unwrap();
        let link = parsed.card.unwrap();
        assert_eq!(link.url, "https://notes.example/p");
        assert_eq!(link.title, "A page");
        assert_eq!(link.domain, "notes.example");
        assert_eq!(extension_of(&link.image.unwrap().remote_url, "jpg"), "jpg");

        let article = json!({
            "id_str": "3", "text": "https://t.co/z", "display_text_range": [0, 14],
            "entities": { "urls": [{ "indices": [0, 14], "url": "https://t.co/z", "display_url": "x.com/i/article/9", "expanded_url": "https://x.com/i/article/9" }] },
            "user": { "name": "a", "screen_name": "a" },
            "article": { "rest_id": "9", "title": "Harness", "preview_text": "Start of it",
                "cover_media": { "media_info": { "original_img_url": "https://pbs.twimg.com/media/C.png", "original_img_width": 2000, "original_img_height": 800 } } }
        });
        let parsed = parse_post(&article, true).unwrap();
        assert!(
            parsed.segments.is_empty(),
            "the article link is the card, not text"
        );
        let x_article = parsed.x_article.unwrap();
        assert_eq!(x_article.url, "https://x.com/i/article/9");
        assert_eq!(x_article.preview, "Start of it");
        assert_eq!(
            extension_of(&x_article.cover.unwrap().remote_url, "jpg"),
            "png"
        );

        assert!(parse_post(&json!({ "__typename": "TweetTombstone" }), true).is_err());
        assert!(parse_post(&json!({}), true).is_err());
    }

    #[test]
    fn picks_a_video_up_to_720p() {
        let variants = json!([
            { "bitrate": 288000, "content_type": "video/mp4", "url": "https://v/vid/480x270/a.mp4" },
            { "bitrate": 832000, "content_type": "video/mp4", "url": "https://v/vid/640x360/b.mp4" },
            { "bitrate": 950000, "content_type": "video/mp4", "url": "https://v/vid/720x1280/c.mp4" },
            { "bitrate": 9000000, "content_type": "video/mp4", "url": "https://v/vid/1080x1920/d.mp4" }
        ]);
        assert_eq!(
            pick_video(variants.as_array().unwrap()).as_deref(),
            Some("https://v/vid/720x1280/c.mp4")
        );
        let only_large = json!([{ "bitrate": 1, "content_type": "video/mp4", "url": "https://v/vid/1080x1920/d.mp4" }]);
        assert!(pick_video(only_large.as_array().unwrap())
            .unwrap()
            .ends_with("d.mp4"));
        let gif = json!([{ "bitrate": 0, "content_type": "video/mp4", "url": "https://video.twimg.com/tweet_video/G.mp4" }]);
        assert!(pick_video(gif.as_array().unwrap())
            .unwrap()
            .ends_with("G.mp4"));
    }
}
