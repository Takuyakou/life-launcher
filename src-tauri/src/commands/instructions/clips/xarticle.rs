//! v1.8.1 X1: the whole text of an X article. X's public endpoints give only its title, the start
//! of its text and its cover, so the text comes from a bookmark in the user's own browser (where
//! the article is shown): it copies the blocks of the page, the user pastes them into the
//! collection, and Rust checks every field, saves the pictures (X's picture server only) and puts
//! the text into the clip of that article. Life Launcher never signs in to X and never reads the
//! browser's cookies.
//!
//! v1.8.1 X2: the same bookmark on a post's page copies the post's whole text (a long post, which
//! X's public endpoints and its oEmbed give only the first part of); pasted, it replaces the
//! first part in the clip of that post.
//!
//! v1.8.1 X3: Life Launcher now reads a long post's whole text from the post's own public page
//! when it takes the post (`xpage`); the bookmark is the other way, for when that does not give it.

use super::import::{fetch_file, media_dir, now_rfc3339, remove_files, unique_stamp};
use super::net::{FetchError, Fetcher};
use super::x;
use super::*;
use std::collections::BTreeSet;
use std::time::Duration;

const IMAGE_MAX: u64 = 20 * 1024 * 1024;
const IMAGE_TIMEOUT: Duration = Duration::from_secs(60);
const TITLE_MAX_CHARS: usize = 300;
pub(super) const BLOCK_MAX_CHARS: usize = 20_000;
pub(super) const BLOCKS_MAX: usize = 3_000;
pub(super) const IMAGES_MAX: usize = 80;
pub(super) const TEXT_MAX_CHARS: usize = 1_000_000;
const KINDS: &[&str] = &[
    "heading",
    "subheading",
    "paragraph",
    "item",
    "numbered",
    "quote",
    "code",
    "image",
    "rule",
];

/// What the bookmark copied (read by the viewer from the pasted text).
#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ClipXArticleDraft {
    /// The page the article was read on.
    pub url: String,
    #[serde(default)]
    pub title: String,
    /// The post the article belongs to, when the page shows its link.
    #[serde(default)]
    pub post_url: Option<String>,
    #[serde(default)]
    pub blocks: Vec<ClipXArticleDraftBlock>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ClipXArticleDraftBlock {
    pub kind: String,
    #[serde(default)]
    pub text: String,
    #[serde(default)]
    pub src: Option<String>,
}

#[tauri::command]
pub async fn save_clip_x_article(
    path: String,
    article: ClipXArticleDraft,
) -> Result<ClipImportResponse, String> {
    let fetcher = Fetcher::new();
    tauri::async_runtime::spawn_blocking(move || {
        let roots = read_configured_root_strings()?;
        save_clip_x_article_for_roots(Path::new(&path), &article, &roots, fetcher)
    })
    .await
    .map_err(|error| format!("failed to save the article: {error}"))?
}

/// The numbers in the article's page and post links (a post's ID or an article's ID).
fn candidate_ids(draft: &ClipXArticleDraft) -> BTreeSet<String> {
    let mut ids = BTreeSet::new();
    for value in std::iter::once(draft.url.as_str()).chain(draft.post_url.as_deref()) {
        let Ok(url) = reqwest::Url::parse(value.trim()) else {
            continue;
        };
        let host = url.host_str().unwrap_or_default().to_ascii_lowercase();
        let host = host.strip_prefix("www.").unwrap_or(&host);
        if host != "x.com" && host != "twitter.com" {
            continue;
        }
        for part in url.path().split('/') {
            if part.len() >= 8 && part.chars().all(|c| c.is_ascii_digit()) {
                ids.insert(part.to_string());
            }
        }
    }
    ids
}

/// Whether a clip is the post of this article: its ID, or its article's ID, is one of `ids`.
fn is_article_clip(item: &ClipItem, ids: &BTreeSet<String>) -> bool {
    let Some(post) = &item.post else {
        return false;
    };
    if ids.contains(&post.id) {
        return true;
    }
    post.x_article.as_ref().is_some_and(|article| {
        ids.iter().any(|id| {
            article.url.ends_with(&format!("/article/{id}"))
                || article.url.contains(&format!("/article/{id}/"))
                || article.url.contains(&format!("/article/{id}?"))
        })
    })
}

pub(super) fn clean_text(value: &str, max_chars: usize) -> String {
    let text: String = value
        .chars()
        .filter(|c| !c.is_control() || *c == '\n' || *c == '\t')
        .collect();
    let text = text.trim();
    if text.chars().count() > max_chars {
        text.chars().take(max_chars).collect()
    } else {
        text.to_string()
    }
}

/// Only X's picture server (the article's pictures are there), over https.
pub(super) fn is_article_picture(src: &str) -> bool {
    reqwest::Url::parse(src).is_ok_and(|url| {
        url.scheme() == "https" && url.host_str() == Some("pbs.twimg.com") && url.port().is_none()
    })
}

pub(super) fn save_clip_x_article_for_roots(
    path: &Path,
    draft: &ClipXArticleDraft,
    roots: &[String],
    fetcher: Fetcher,
) -> Result<ClipImportResponse, String> {
    let respond = |status: &str,
                   id: Option<String>,
                   message: Option<String>|
     -> Result<ClipImportResponse, String> {
        Ok(ClipImportResponse {
            status: status.to_string(),
            id,
            message,
            skipped_video_bytes: None,
            collection: load_clip_collection(path, roots)?.into_response()?,
        })
    };
    let ids = candidate_ids(draft);
    if ids.is_empty() {
        return respond(
            "unsupported",
            None,
            Some("X の記事のページで押したブックマークではありません".to_string()),
        );
    }
    let loaded = load_clip_collection(path, roots)?;
    let Some(item) = loaded
        .file
        .items
        .iter()
        .find(|item| is_article_clip(item, &ids))
        .cloned()
    else {
        return respond("notFound", None, None);
    };
    let dir = loaded.dir.clone();
    drop(loaded);

    // The blocks, checked; the pictures saved (a picture that cannot be read is left out).
    let mut blocks = Vec::new();
    let mut written = Vec::new();
    let mut total = 0usize;
    let mut images = 0usize;
    let stamp = unique_stamp();
    for block in draft.blocks.iter().take(BLOCKS_MAX) {
        let kind = if KINDS.contains(&block.kind.as_str()) {
            block.kind.clone()
        } else {
            "paragraph".to_string()
        };
        let text = clean_text(&block.text, BLOCK_MAX_CHARS);
        if kind == "image" {
            let Some(src) = block.src.as_deref().filter(|src| is_article_picture(src)) else {
                continue;
            };
            if images >= IMAGES_MAX {
                continue;
            }
            images += 1;
            let media = media_dir(&dir).map_err(|error| error.to_string())?;
            let name = format!(
                "{}-{stamp}-a{images}.{}",
                item.id,
                x::extension_of(src, "jpg")
            );
            match fetch_file(
                &fetcher,
                src,
                &media,
                &name,
                IMAGE_MAX,
                IMAGE_TIMEOUT,
                &mut written,
            ) {
                Ok(Some(bytes)) => blocks.push(ClipXArticleBlock {
                    kind,
                    text,
                    image: Some(ClipMedia {
                        kind: ClipMediaKind::Photo,
                        file: Some(name),
                        poster: None,
                        width: 0,
                        height: 0,
                        bytes,
                        remote_url: src.to_string(),
                        remote_bytes: None,
                        poster_url: None,
                        alt: None,
                        duration_ms: None,
                    }),
                }),
                Ok(None) => {}
                Err(FetchError::Cancelled) => {
                    remove_files(&written);
                    return respond("cancelled", Some(item.id.clone()), None);
                }
                Err(_) => {}
            }
            continue;
        }
        if kind != "rule" && text.is_empty() {
            continue;
        }
        total += text.chars().count();
        if total > TEXT_MAX_CHARS {
            break;
        }
        blocks.push(ClipXArticleBlock {
            kind,
            text,
            image: None,
        });
    }
    if !blocks.iter().any(|block| !block.text.is_empty()) {
        remove_files(&written);
        return respond(
            "failed",
            Some(item.id.clone()),
            Some("記事の本文が見つかりませんでした。記事を最後まで表示してから、もう一度ブックマークを押してください".to_string()),
        );
    }

    // Into the clip, under the lock; the pictures of a body brought before go to the recycle bin.
    let old_pictures = {
        let _guard = CLIP_WRITE_LOCK
            .lock()
            .map_err(|_| "failed to lock clip collection writes".to_string())?;
        let mut fresh = match load_clip_collection(path, roots) {
            Ok(fresh) => fresh,
            Err(error) => {
                remove_files(&written);
                return Err(error);
            }
        };
        let Some(target) = fresh
            .file
            .items
            .iter_mut()
            .find(|entry| entry.id == item.id)
            .and_then(|entry| entry.post.as_mut())
        else {
            remove_files(&written);
            return respond("notFound", None, None);
        };
        let page_title = clean_text(&draft.title, TITLE_MAX_CHARS);
        let article = target.x_article.get_or_insert_with(|| ClipXArticle {
            url: draft.url.trim().to_string(),
            title: page_title.clone(),
            preview: String::new(),
            cover: None,
            body: Vec::new(),
            body_saved_at: None,
        });
        if article.title.trim().is_empty() {
            article.title = page_title;
        }
        let old: Vec<String> = article
            .body
            .iter()
            .filter_map(|block| block.image.as_ref())
            .filter_map(|image| image.file.clone())
            .collect();
        article.body = blocks;
        article.body_saved_at = Some(now_rfc3339());
        if let Err(error) = save_clip_collection(&fresh.dir, &fresh.file) {
            remove_files(&written);
            return Err(error);
        }
        old
    };
    recycle_media_files(&dir, &old_pictures);
    respond("updated", Some(item.id), None)
}

/// v1.8.1 X2: what the bookmark copied from a post's page: the post's text, piece by piece.
#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ClipXPostDraft {
    pub url: String,
    #[serde(default)]
    pub segments: Vec<ClipXPostDraftSegment>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ClipXPostDraftSegment {
    pub kind: String,
    #[serde(default)]
    pub text: String,
    #[serde(default)]
    pub url: Option<String>,
}

/// X's longest posts are 25,000 letters.
const POST_TEXT_MAX_CHARS: usize = 30_000;

#[tauri::command]
pub async fn save_clip_x_post_text(
    path: String,
    post: ClipXPostDraft,
) -> Result<ClipImportResponse, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let roots = read_configured_root_strings()?;
        save_clip_x_post_text_for_roots(Path::new(&path), &post, &roots)
    })
    .await
    .map_err(|error| format!("failed to save the post's text: {error}"))?
}

/// The pieces, checked: four kinds; a link only over http(s); a # or @ to its page on x.com;
/// text pieces next to each other joined; at most 30,000 letters in all.
pub(super) fn clean_post_segments(draft: &[ClipXPostDraftSegment]) -> Vec<ClipSegment> {
    let mut out: Vec<ClipSegment> = Vec::new();
    let mut total = 0usize;
    for piece in draft {
        let text: String = piece
            .text
            .chars()
            .filter(|c| !c.is_control() || *c == '\n' || *c == '\t')
            .collect();
        if text.is_empty() {
            continue;
        }
        let room = POST_TEXT_MAX_CHARS.saturating_sub(total);
        if room == 0 {
            break;
        }
        let text: String = text.chars().take(room).collect();
        total += text.chars().count();
        let web = piece.url.as_deref().and_then(|value| {
            reqwest::Url::parse(value.trim())
                .ok()
                .filter(|url| matches!(url.scheme(), "http" | "https") && url.host_str().is_some())
                .map(|url| url.to_string())
        });
        let (kind, url) = match piece.kind.as_str() {
            "link" => match web {
                Some(url) => (ClipSegmentKind::Link, Some(url)),
                None => (ClipSegmentKind::Text, None),
            },
            "hashtag" => {
                let name = text.trim_start_matches(['#', '＃']).trim();
                if name.is_empty() {
                    (ClipSegmentKind::Text, None)
                } else {
                    let mut url = reqwest::Url::parse("https://x.com/hashtag/").expect("valid");
                    url.path_segments_mut().expect("a base").pop().push(name);
                    (ClipSegmentKind::Hashtag, Some(url.to_string()))
                }
            }
            "mention" => {
                let name = text.trim_start_matches(['@', '＠']).trim();
                if !name.is_empty() && name.chars().all(|c| c.is_ascii_alphanumeric() || c == '_') {
                    (
                        ClipSegmentKind::Mention,
                        Some(format!("https://x.com/{name}")),
                    )
                } else {
                    (ClipSegmentKind::Text, None)
                }
            }
            _ => (ClipSegmentKind::Text, None),
        };
        match out.last_mut() {
            Some(last) if kind == ClipSegmentKind::Text && last.kind == ClipSegmentKind::Text => {
                last.text.push_str(&text);
            }
            _ => out.push(ClipSegment { kind, text, url }),
        }
    }
    // The end of the text without its trailing blank.
    if let Some(last) = out.last_mut() {
        if last.kind == ClipSegmentKind::Text {
            let trimmed = last.text.trim_end().to_string();
            last.text = trimmed;
        }
    }
    out.retain(|segment| !segment.text.is_empty());
    out
}

pub(super) fn save_clip_x_post_text_for_roots(
    path: &Path,
    draft: &ClipXPostDraft,
    roots: &[String],
) -> Result<ClipImportResponse, String> {
    let respond = |status: &str,
                   id: Option<String>,
                   message: Option<String>|
     -> Result<ClipImportResponse, String> {
        Ok(ClipImportResponse {
            status: status.to_string(),
            id,
            message,
            skipped_video_bytes: None,
            collection: load_clip_collection(path, roots)?.into_response()?,
        })
    };
    let Some(post_id) = x::post_id_from_url(&draft.url) else {
        return respond(
            "unsupported",
            None,
            Some("X のポストか記事のページで押したブックマークではありません".to_string()),
        );
    };
    let segments = clean_post_segments(&draft.segments);
    if segments.is_empty() {
        return respond(
            "failed",
            None,
            Some("ポストの本文が見つかりませんでした".to_string()),
        );
    }
    let _guard = CLIP_WRITE_LOCK
        .lock()
        .map_err(|_| "failed to lock clip collection writes".to_string())?;
    let mut fresh = load_clip_collection(path, roots)?;
    let Some(item) = fresh
        .file
        .items
        .iter_mut()
        .find(|item| item.post.as_ref().is_some_and(|post| post.id == post_id))
    else {
        drop(_guard);
        return respond("notFound", None, None);
    };
    let id = item.id.clone();
    let post = item.post.as_mut().expect("found by its post");
    // Only a longer text (or the first part of a cut one) is replaced.
    if !post.truncated && x::segments_length(&segments) <= x::segments_length(&post.segments) {
        drop(_guard);
        return respond(
            "duplicate",
            Some(id),
            Some("このポストはもう全文を保存しています".to_string()),
        );
    }
    post.segments = segments;
    post.truncated = false;
    save_clip_collection(&fresh.dir, &fresh.file)?;
    drop(_guard);
    respond("updated", Some(id), None)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn draft(url: &str, post_url: Option<&str>) -> ClipXArticleDraft {
        ClipXArticleDraft {
            url: url.to_string(),
            title: "題".to_string(),
            post_url: post_url.map(str::to_string),
            blocks: Vec::new(),
        }
    }

    #[test]
    fn finds_the_ids_of_an_article_page_and_its_post() {
        let ids = candidate_ids(&draft(
            "https://x.com/someone/article/1900000000000000001",
            Some("https://x.com/someone/status/1900000000000000002"),
        ));
        assert_eq!(
            ids.into_iter().collect::<Vec<_>>(),
            ["1900000000000000001", "1900000000000000002"]
        );
        assert!(candidate_ids(&draft(
            "https://example.com/article/1900000000000000001",
            None
        ))
        .is_empty());
        assert!(candidate_ids(&draft("not a link", None)).is_empty());
    }

    #[test]
    fn a_clip_is_the_article_s_by_its_post_or_its_article() {
        let item: ClipItem = serde_json::from_str(
            r#"{"id":"x-5","kind":"post","url":"https://x.com/a/status/5","savedAt":"2026-12-10T00:00:00Z",
            "post":{"id":"55555555","createdAt":"2026-12-09T13:31:33Z","author":{"name":"a","screenName":"a"},
            "segments":[],"media":[],"xArticle":{"url":"https://x.com/i/article/77777777","title":"T"}}}"#,
        )
        .unwrap();
        let ids = |values: &[&str]| {
            values
                .iter()
                .map(|v| v.to_string())
                .collect::<BTreeSet<_>>()
        };
        assert!(is_article_clip(&item, &ids(&["55555555"])));
        assert!(is_article_clip(&item, &ids(&["77777777"])));
        assert!(
            !is_article_clip(&item, &ids(&["7777777"])),
            "a part of the ID is not it"
        );
        assert!(!is_article_clip(&item, &ids(&["12345678"])));
    }

    #[test]
    fn only_x_pictures_over_https_are_saved() {
        assert!(is_article_picture(
            "https://pbs.twimg.com/media/AbC?format=jpg&name=large"
        ));
        assert!(!is_article_picture("http://pbs.twimg.com/media/AbC.jpg"));
        assert!(!is_article_picture(
            "https://pbs.twimg.com:8443/media/AbC.jpg"
        ));
        assert!(!is_article_picture("https://example.com/a.jpg"));
        assert!(!is_article_picture(
            "https://pbs.twimg.com.example.com/a.jpg"
        ));
    }

    #[test]
    fn a_post_s_pieces_are_checked_and_joined() {
        let piece = |kind: &str, text: &str, url: Option<&str>| ClipXPostDraftSegment {
            kind: kind.to_string(),
            text: text.to_string(),
            url: url.map(str::to_string),
        };
        let out = clean_post_segments(&[
            piece("text", "一行目\n二", None),
            piece("text", "行目 ", None),
            piece("hashtag", "#音作り", Some("https://x.com/hashtag/whatever")),
            piece("text", " ", None),
            piece("mention", "@demo_user", Some("https://evil.example/")),
            piece("link", "notes.example/a", Some("https://t.co/abc")),
            piece("link", "bad", Some("javascript:alert(1)")),
            piece("mention", "@名前", None),
            piece("unknown", "\u{0}  ", None),
        ]);
        let shown: Vec<_> = out
            .iter()
            .map(|segment| (segment.kind, segment.text.as_str(), segment.url.as_deref()))
            .collect();
        assert_eq!(
            shown,
            vec![
                (ClipSegmentKind::Text, "一行目\n二行目 ", None),
                (
                    ClipSegmentKind::Hashtag,
                    "#音作り",
                    Some("https://x.com/hashtag/%E9%9F%B3%E4%BD%9C%E3%82%8A")
                ),
                (ClipSegmentKind::Text, " ", None),
                (
                    ClipSegmentKind::Mention,
                    "@demo_user",
                    Some("https://x.com/demo_user")
                ),
                (
                    ClipSegmentKind::Link,
                    "notes.example/a",
                    Some("https://t.co/abc")
                ),
                (ClipSegmentKind::Text, "bad@名前", None),
            ]
        );
        let long = clean_post_segments(&[piece("text", &"あ".repeat(40_000), None)]);
        assert_eq!(long[0].text.chars().count(), 30_000);
    }

    #[test]
    fn text_is_trimmed_cut_and_kept_free_of_control_characters() {
        assert_eq!(clean_text("  a\u{0}b\nc  ", 10), "ab\nc");
        assert_eq!(clean_text("あいうえお", 3), "あいう");
    }
}
