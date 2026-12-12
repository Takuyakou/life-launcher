//! v1.8.1 X3 (利用者 2026-12-12「長いポストをそのまま取り込みたい」): a long post's whole text, from
//! the post's own public page. X's embed endpoint gives only the first part of a long post, but the
//! page X shows to a reader who is not signed in (`https://x.com/<name>/status/<id>`) has the whole
//! text in its HTML. Life Launcher reads that page the way it reads any other public page
//! (`net::Fetcher`: no cookies, no sign-in, none of X's internal APIs, no other service), finds the
//! post by its id and takes its text. Whatever does not fit (X changed its page, the text is still
//! cut, it is another post) leaves the clip as it was: the first part and 「続きは元のポストで」, and
//! the bookmark of X2 stays as the other way.
//!
//! What the page looks like (2026-12): each post is an `<article>` (a quoted post is an `<article>`
//! inside it); the post's own time link ends with `/status/<id>`; its text is the first element
//! with the class `whitespace-pre-wrap` (a `div dir="auto" lang="…"`), made of spans, `<a>` for
//! @ (`/name`), # (`/hashtag/…`) and links (`https://t.co/…`, the real address in `title`); a text
//! that is cut ends with a `<button>` (「さらに表示」). When X changes this, only this file changes.

use super::x;
use super::xarticle::{clean_post_segments, ClipXPostDraftSegment};
use super::*;
use std::time::Duration;

pub const PAGE_MAX: u64 = 4 * 1024 * 1024;
pub const PAGE_TIMEOUT: Duration = Duration::from_secs(15);
/// The letters (blanks left out) of the saved first part that the page's text must hold.
const SAME_POST_LETTERS: usize = 24;
const VOID: &[&str] = &["br", "img", "hr", "input", "wbr", "meta", "link"];

enum Token<'a> {
    /// `tag` is what stands between `<` and `>`.
    Open {
        name: String,
        tag: &'a str,
    },
    Close {
        name: String,
    },
    Text(&'a str),
}

/// Walks a part of the HTML tag by tag. Comments, scripts and styles are passed over.
struct Scanner<'a> {
    html: &'a str,
    pos: usize,
    end: usize,
}

/// The `>` that ends the tag starting at `from`, with quoted values respected.
fn tag_end(bytes: &[u8], from: usize, end: usize) -> Option<usize> {
    let mut quote: Option<u8> = None;
    for (offset, &byte) in bytes[from..end].iter().enumerate() {
        match quote {
            Some(open) => {
                if byte == open {
                    quote = None;
                }
            }
            None => match byte {
                b'"' | b'\'' => quote = Some(byte),
                b'>' => return Some(from + offset),
                _ => {}
            },
        }
    }
    None
}

fn tag_name(tag: &str) -> String {
    tag.chars()
        .take_while(|c| c.is_ascii_alphanumeric() || *c == '-')
        .collect::<String>()
        .to_ascii_lowercase()
}

impl<'a> Scanner<'a> {
    fn new(html: &'a str, from: usize, end: usize) -> Self {
        Self {
            html,
            pos: from,
            end: end.min(html.len()),
        }
    }

    /// The place of the next piece and the piece.
    fn next(&mut self) -> Option<(usize, Token<'a>)> {
        let bytes = self.html.as_bytes();
        while self.pos < self.end {
            let at = self.pos;
            if bytes[at] != b'<' {
                let stop = self.html[at..self.end]
                    .find('<')
                    .map_or(self.end, |found| at + found);
                self.pos = stop;
                return Some((at, Token::Text(&self.html[at..stop])));
            }
            let rest = &self.html[at..self.end];
            if rest.starts_with("<!--") {
                self.pos = rest.find("-->").map_or(self.end, |found| at + found + 3);
                continue;
            }
            let Some(close) = tag_end(bytes, at, self.end) else {
                self.pos = self.end;
                return None;
            };
            self.pos = close + 1;
            let tag = &self.html[at + 1..close];
            if let Some(closing) = tag.strip_prefix('/') {
                return Some((
                    at,
                    Token::Close {
                        name: tag_name(closing),
                    },
                ));
            }
            let name = tag_name(tag);
            if name.is_empty() {
                // `<!doctype …>`, `<?…>` or a stray `<`.
                continue;
            }
            if name == "script" || name == "style" {
                let ending = format!("</{name}");
                let after = self.html[self.pos..self.end]
                    .to_ascii_lowercase()
                    .find(&ending)
                    .map(|found| self.pos + found);
                self.pos = match after.and_then(|start| tag_end(bytes, start, self.end)) {
                    Some(close) => close + 1,
                    None => self.end,
                };
                continue;
            }
            return Some((at, Token::Open { name, tag }));
        }
        None
    }
}

/// `&amp;`, `&#x27;` and the like, as their letters.
fn decode_entities(value: &str) -> String {
    if !value.contains('&') {
        return value.to_string();
    }
    let mut out = String::with_capacity(value.len());
    let mut rest = value;
    while let Some(at) = rest.find('&') {
        out.push_str(&rest[..at]);
        rest = &rest[at..];
        let end = rest[1..]
            .find(';')
            .map(|found| found + 1)
            .filter(|end| *end <= 10);
        let decoded = end.and_then(|end| {
            let name = &rest[1..end];
            match name {
                "amp" => Some('&'),
                "lt" => Some('<'),
                "gt" => Some('>'),
                "quot" => Some('"'),
                "apos" => Some('\''),
                "nbsp" => Some(' '),
                _ => {
                    let code = match name.strip_prefix("#x").or_else(|| name.strip_prefix("#X")) {
                        Some(hex) => u32::from_str_radix(hex, 16).ok()?,
                        None => name.strip_prefix('#')?.parse::<u32>().ok()?,
                    };
                    char::from_u32(code)
                }
            }
        });
        match (decoded, end) {
            (Some(letter), Some(end)) => {
                out.push(letter);
                rest = &rest[end + 1..];
            }
            _ => {
                out.push('&');
                rest = &rest[1..];
            }
        }
    }
    out.push_str(rest);
    out
}

/// The value of one attribute of a tag (`a href="/name" title='x'`), its entities decoded.
fn attribute(tag: &str, wanted: &str) -> Option<String> {
    let bytes = tag.as_bytes();
    let blank = |index: usize| bytes[index].is_ascii_whitespace();
    let mut index = 0;
    while index < bytes.len() && !blank(index) {
        index += 1;
    }
    loop {
        while index < bytes.len() && (blank(index) || bytes[index] == b'/') {
            index += 1;
        }
        if index >= bytes.len() {
            return None;
        }
        let key_start = index;
        while index < bytes.len() && !blank(index) && bytes[index] != b'=' && bytes[index] != b'/' {
            index += 1;
        }
        let key = &tag[key_start..index];
        while index < bytes.len() && blank(index) {
            index += 1;
        }
        let mut value = "";
        if index < bytes.len() && bytes[index] == b'=' {
            index += 1;
            while index < bytes.len() && blank(index) {
                index += 1;
            }
            if index < bytes.len() && (bytes[index] == b'"' || bytes[index] == b'\'') {
                let quote = bytes[index];
                index += 1;
                let value_start = index;
                while index < bytes.len() && bytes[index] != quote {
                    index += 1;
                }
                value = &tag[value_start..index];
                index = (index + 1).min(bytes.len());
            } else {
                let value_start = index;
                while index < bytes.len() && !blank(index) {
                    index += 1;
                }
                value = &tag[value_start..index];
            }
        }
        if key.eq_ignore_ascii_case(wanted) {
            return Some(decode_entities(value));
        }
    }
}

/// One post of the page: where its `<article>` starts and ends, and the posts quoted inside it.
struct Article {
    start: usize,
    end: usize,
    nested: Vec<(usize, usize)>,
}

impl Article {
    /// The end of the quoted post that `at` lies in.
    fn quoted_end(&self, at: usize) -> Option<usize> {
        self.nested
            .iter()
            .find(|(start, end)| at >= *start && at < *end)
            .map(|(_, end)| *end)
    }
}

fn articles(html: &str) -> Vec<Article> {
    let mut found = Vec::new();
    let mut open: Vec<usize> = Vec::new();
    let mut nested: Vec<(usize, usize)> = Vec::new();
    let mut scanner = Scanner::new(html, 0, html.len());
    while let Some((at, token)) = scanner.next() {
        match token {
            Token::Open { name, .. } if name == "article" => open.push(at),
            Token::Close { name } if name == "article" => {
                let Some(start) = open.pop() else { continue };
                match open.len() {
                    0 => found.push(Article {
                        start,
                        end: scanner.pos,
                        nested: std::mem::take(&mut nested),
                    }),
                    1 => nested.push((start, scanner.pos)),
                    _ => {}
                }
            }
            _ => {}
        }
    }
    found
}

/// `/name/status/<id>`, alone or with something after it (`/photo/1`, `?…`).
fn links_to_post(href: &str, id: &str) -> bool {
    let path = href.split(['?', '#']).next().unwrap_or(href);
    let mut parts = path.split('/').skip_while(|part| *part != "status");
    parts.next().is_some() && parts.next() == Some(id)
}

/// The post with this id: the first one whose own links go to it. A post that quotes it has such
/// a link around the quoted post, too, so a post whose quoted post links to the id is passed over.
fn article_of(html: &str, id: &str) -> Option<Article> {
    articles(html).into_iter().find(|article| {
        let (mut own, mut quoted) = (false, false);
        let mut scanner = Scanner::new(html, article.start, article.end);
        while let Some((at, token)) = scanner.next() {
            if let Token::Open { name, tag } = token {
                if name == "a"
                    && attribute(tag, "href").is_some_and(|href| links_to_post(&href, id))
                {
                    match article.quoted_end(at) {
                        Some(_) => quoted = true,
                        None => own = true,
                    }
                }
            }
        }
        own && !quoted
    })
}

/// The element that holds a post's text.
fn is_text_element(name: &str, tag: &str) -> bool {
    attribute(tag, "class").is_some_and(|class| {
        class
            .split_ascii_whitespace()
            .any(|one| one == "whitespace-pre-wrap")
    }) || (name == "div"
        && attribute(tag, "dir").as_deref() == Some("auto")
        && attribute(tag, "lang").is_some())
}

fn is_web(value: &str) -> bool {
    value.starts_with("https://") || value.starts_with("http://")
}

fn piece(kind: &str, text: String, url: Option<String>) -> ClipXPostDraftSegment {
    ClipXPostDraftSegment {
        kind: kind.to_string(),
        text,
        url,
    }
}

/// An `<a>` of the text: a #, an @, or a link (its real address is in `title`).
fn anchor_piece(href: &str, title: Option<&str>, text: String) -> ClipXPostDraftSegment {
    let shown = text.trim();
    if href.starts_with("/hashtag/") || shown.starts_with(['#', '＃']) {
        piece("hashtag", text, None)
    } else if href.starts_with('/') && shown.starts_with(['@', '＠']) {
        piece("mention", text, None)
    } else if is_web(href) {
        let url = title.filter(|title| is_web(title)).unwrap_or(href);
        piece("link", text, Some(url.to_string()))
    } else if href.starts_with('/') && !href.starts_with("//") {
        piece("link", text, Some(format!("https://x.com{href}")))
    } else {
        piece("text", text, None)
    }
}

/// The pieces of the text of the post with this id, as the page has them. `None`: the post or its
/// text is not there, or the text is cut (「さらに表示」).
fn page_pieces(html: &str, id: &str) -> Option<Vec<ClipXPostDraftSegment>> {
    let article = article_of(html, id)?;
    let mut scanner = Scanner::new(html, article.start, article.end);
    let mut pieces: Vec<ClipXPostDraftSegment> = Vec::new();
    // The text's element and how deep the same element is open.
    let mut holder: Option<(String, usize)> = None;
    // The `<a>` being read: its href, its title and its text so far.
    let mut anchor: Option<(String, Option<String>, String)> = None;
    let mut closed = false;
    while let Some((at, token)) = scanner.next() {
        if let Some(end) = article.quoted_end(at) {
            scanner.pos = end;
            continue;
        }
        let Some((element, depth)) = holder.as_mut() else {
            if let Token::Open { name, tag } = token {
                if is_text_element(&name, tag) {
                    holder = Some((name, 1));
                }
            }
            continue;
        };
        let mut add = |text: String| match anchor.as_mut() {
            Some((_, _, inside)) => inside.push_str(&text),
            None => pieces.push(piece("text", text, None)),
        };
        match token {
            Token::Text(text) => add(decode_entities(text)),
            Token::Open { name, tag } => match name.as_str() {
                "br" => add("\n".to_string()),
                "img" => add(attribute(tag, "alt").unwrap_or_default()),
                // 「さらに表示」: the page has this text cut, too.
                "button" => return None,
                "a" => {
                    anchor = Some((
                        attribute(tag, "href").unwrap_or_default(),
                        attribute(tag, "title"),
                        String::new(),
                    ));
                }
                other => {
                    if other == element.as_str() && !VOID.contains(&other) {
                        *depth += 1;
                    }
                }
            },
            Token::Close { name } => {
                if name == "a" {
                    if let Some((href, title, text)) = anchor.take() {
                        pieces.push(anchor_piece(&href, title.as_deref(), text));
                    }
                }
                if name == *element {
                    *depth -= 1;
                    if *depth == 0 {
                        closed = true;
                        break;
                    }
                }
            }
        }
    }
    (closed && !pieces.is_empty()).then_some(pieces)
}

fn letters(segments: &[ClipSegment], only_text: bool) -> String {
    segments
        .iter()
        .filter(|segment| !only_text || segment.kind == ClipSegmentKind::Text)
        .flat_map(|segment| segment.text.chars())
        .filter(|letter| !letter.is_whitespace())
        .collect()
}

/// The page's text is the same post's: it holds the start of the first part that is saved.
fn same_post(known: &[ClipSegment], found: &[ClipSegment]) -> bool {
    [false, true].into_iter().any(|only_text| {
        let known = letters(known, only_text);
        let head: String = known
            .trim_end_matches(['…', '.'])
            .chars()
            .take(SAME_POST_LETTERS)
            .collect();
        !head.is_empty() && letters(found, only_text).contains(&head)
    }) || letters(known, false).is_empty()
}

/// The whole text of the post with this id from its page's HTML, when the page has more of the
/// same post than `known` (the first part that the embed endpoint gave).
pub fn whole_text(html: &str, id: &str, known: &[ClipSegment]) -> Option<Vec<ClipSegment>> {
    let segments = clean_post_segments(&page_pieces(html, id)?);
    (x::segments_length(&segments) > x::segments_length(known) && same_post(known, &segments))
        .then_some(segments)
}

#[cfg(test)]
pub(super) mod tests {
    use super::*;

    const CLASS: &str =
        "max-w-full text-lead font-normal text-primary whitespace-pre-wrap letterforms-chirp";

    /// One post the way X's page for a reader who is not signed in writes it.
    pub fn post_html(name: &str, id: &str, text: &str, quoted: &str) -> String {
        format!(
            r#"<article class="flex flex-col gap-1"><div class="@container/post flex"><div><a tabindex="-1" href="/{name}"><img alt="@{name}" src="https://pbs.twimg.com/profile_images/1/a_normal.jpg"></a><a href="/{name}"><div dir="auto">{name}</div></a></div><div><span></span><button type="button"><span>翻訳を表示</span></button></div><div class="{CLASS}" dir="auto" lang="ja">{text}</div><!--/$-->{quoted}<div><span><a data-base-ui-tooltip-trigger="" href="/{name}/status/{id}">16:06 · 2025年7月9日</a><script nonce="n">window.__x?.run("<article>")</script></span><a href="/{name}/status/{id}"><div>8.8万</div><div>表示回数</div></a></div></div></article>"#
        )
    }

    pub fn page_html(posts: &[String]) -> String {
        format!(
            r#"<!DOCTYPE html><html lang="ja"><head><title>X</title><style>article > a {{ color: red }}</style></head><body><main><h1>x</h1>{}</main><script>var a = "<article><div class='whitespace-pre-wrap'>no</div></article>";</script></body></html>"#,
            posts.join("")
        )
    }

    fn span(text: &str) -> String {
        format!(r#"<span class="max-w-full text-[length:inherit]">{text}</span>"#)
    }

    fn known(text: &str) -> Vec<ClipSegment> {
        vec![ClipSegment {
            kind: ClipSegmentKind::Text,
            text: text.to_string(),
            url: None,
        }]
    }

    pub fn long_text() -> String {
        [
            span("長い文の始まりです。ここまでが、はじめの部分。\n\n"),
            span(r#"<a class="x-link" href="/friend_demo">@friend_demo</a>"#),
            span(" さん &amp; みなさんへ。It&#x27;s &lt;here&gt;: "),
            span(r#"<a href="https://t.co/abc" rel="noopener noreferrer nofollow" target="_blank" title="https://example.com/a/long/path?x=1&amp;y=2">example.com/a/long/pa…</a>"#),
            span("\n続きの文です。"),
            span(r#"<a class="x-link" href="/hashtag/%E9%95%B7%E6%96%87?src=hashtag_click">#長文</a>"#),
            span(" 🚀 最後の一文まで。"),
        ]
        .join("")
    }

    #[test]
    fn takes_the_whole_text_of_the_post_with_its_links() {
        let html = page_html(&[post_html("author_demo", "77", &long_text(), "")]);
        let segments = whole_text(
            &html,
            "77",
            &known("長い文の始まりです。ここまでが、はじめの部分。…"),
        )
        .expect("the whole text");
        let kinds: Vec<_> = segments.iter().map(|segment| segment.kind).collect();
        use ClipSegmentKind::{Hashtag, Link, Mention, Text};
        assert_eq!(kinds, [Text, Mention, Text, Link, Text, Hashtag, Text]);
        assert_eq!(
            segments[0].text,
            "長い文の始まりです。ここまでが、はじめの部分。\n\n"
        );
        assert_eq!(segments[1].text, "@friend_demo");
        assert_eq!(
            segments[1].url.as_deref(),
            Some("https://x.com/friend_demo")
        );
        assert_eq!(segments[2].text, " さん & みなさんへ。It's <here>: ");
        assert_eq!(segments[3].text, "example.com/a/long/pa…");
        assert_eq!(
            segments[3].url.as_deref(),
            Some("https://example.com/a/long/path?x=1&y=2")
        );
        assert_eq!(segments[5].text, "#長文");
        assert_eq!(
            segments[5].url.as_deref(),
            Some("https://x.com/hashtag/%E9%95%B7%E6%96%87")
        );
        assert_eq!(segments[6].text, " 🚀 最後の一文まで。");
    }

    #[test]
    fn finds_the_post_by_its_id_among_the_posts_of_the_page() {
        // A reply's page: the post it answers stands first (cut, with 「さらに表示」), replies after.
        let parent = format!(
            r#"{} <button class="x" lang="ja" type="button">さらに表示</button>"#,
            span("元のポストの始めの部分")
        );
        let html = page_html(&[
            post_html("first_demo", "10", &parent, ""),
            post_html(
                "author_demo",
                "20",
                &span("返信の全文です。ここは長い返信の最後まで入っています。"),
                "",
            ),
            post_html("other_demo", "30", &span("別の人の返信"), ""),
        ]);
        let segments = whole_text(&html, "20", &known("返信の全文です。…")).expect("the reply");
        assert_eq!(
            segments[0].text,
            "返信の全文です。ここは長い返信の最後まで入っています。"
        );
        // The post that the page has cut gives nothing.
        assert!(whole_text(&html, "10", &known("元の")).is_none());
        // A post that is not on the page gives nothing.
        assert!(whole_text(&html, "99", &known("返信")).is_none());
        // `/status/20` is not `/status/2` or `/status/200`.
        assert!(whole_text(&html, "2", &known("返信")).is_none());
        assert!(whole_text(&html, "200", &known("返信")).is_none());
    }

    #[test]
    fn a_quoted_post_s_text_and_link_are_not_the_post_s() {
        // X puts a link to the quoted post around it, outside the quoted post's own article.
        let quoted = format!(
            r#"<div data-slot="embedded-tweet-frame" role="link"><a href="/quoted_demo/status/5" aria-hidden="true"></a>{}</div>"#,
            post_html(
                "quoted_demo",
                "5",
                &span("引用された長い長いポストの本文がここにあります"),
                "",
            )
        );
        // The quoting post has a text of its own.
        let html = page_html(&[post_html(
            "author_demo",
            "6",
            &span("引用して書いた自分の文。長い続きもここ。"),
            &quoted,
        )]);
        let segments =
            whole_text(&html, "6", &known("引用して書いた自分の文。…")).expect("its own text");
        assert_eq!(segments[0].text, "引用して書いた自分の文。長い続きもここ。");
        // The quoted post is not found through the post that quotes it.
        assert!(whole_text(&html, "5", &known("引用された")).is_none());
        // A quoting post without a text of its own does not take the quoted text.
        let bare = post_html("author_demo", "6", "", &quoted).replace(
            &format!(r#"<div class="{CLASS}" dir="auto" lang="ja"></div>"#),
            "",
        );
        assert!(whole_text(&page_html(&[bare]), "6", &known("引用された")).is_none());
    }

    #[test]
    fn only_a_longer_text_of_the_same_post_is_taken() {
        let html = page_html(&[post_html("author_demo", "77", &long_text(), "")]);
        // Not longer than what is saved.
        let all = whole_text(&html, "77", &known("長い文の始まり")).expect("the whole text");
        assert!(whole_text(&html, "77", &all).is_none());
        // Another text under the same id (X changed its page).
        assert!(whole_text(
            &html,
            "77",
            &known("まったく別のポストの始めの部分です。これは違う文。")
        )
        .is_none());
        // The first part with a link in it is matched by its plain text.
        let mixed = vec![
            ClipSegment {
                kind: ClipSegmentKind::Link,
                text: "short.example/x".into(),
                url: Some("https://short.example/x".into()),
            },
            ClipSegment {
                kind: ClipSegmentKind::Text,
                text: "長い文の始まりです。ここまでが、はじめの部分。".into(),
                url: None,
            },
        ];
        assert!(whole_text(&html, "77", &mixed).is_some());
        // A page without the post's text (a sign-in page, an empty shell).
        assert!(whole_text(
            "<html><body><div id=\"root\"></div></body></html>",
            "77",
            &known("長い")
        )
        .is_none());
        assert!(whole_text("", "77", &known("長い")).is_none());
        // A page that is cut off in the middle of the text.
        let broken = &html[..html.find("続きの文").expect("the text")];
        assert!(whole_text(broken, "77", &known("長い文の始まり")).is_none());
    }

    #[test]
    fn reads_attributes_and_entities() {
        let tag = r#"a class="x [&>svg]:size-4" href='/name' title="a &quot;b&quot; &#12354;&#x3044;" data-x hidden"#;
        assert_eq!(attribute(tag, "href").as_deref(), Some("/name"));
        assert_eq!(attribute(tag, "TITLE").as_deref(), Some("a \"b\" あい"));
        assert_eq!(attribute(tag, "hidden").as_deref(), Some(""));
        assert_eq!(attribute(tag, "lang"), None);
        assert_eq!(
            decode_entities("a &amp;&bogus; &#xZZ; & b&nbsp;c"),
            "a &&bogus; &#xZZ; & b c"
        );
        assert!(links_to_post("/a/status/12/photo/1", "12"));
        assert!(links_to_post("https://x.com/a/status/12?s=20", "12"));
        assert!(!links_to_post("/a/status/123", "12"));
        assert!(!links_to_post("/a/likes/12", "12"));
    }
}
