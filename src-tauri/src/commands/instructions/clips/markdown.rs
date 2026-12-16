//! v1.8.0 C2: clips.md, written again from clips.json on every save. It is for reading (and for
//! handing a collection to an AI that reads files); nothing reads it back.

use super::model::{
    ClipArticle, ClipItem, ClipKind, ClipMedia, ClipMediaKind, ClipPost, ClipXArticleBlock,
};

pub const MARKDOWN_NOTE: &str = "<!-- Life Launcher のクリップ集の書き出しです。正は同じフォルダの clips.json で、保存のたびにこのファイルを作り直します(ここを直しても、次の保存で上書きされます)。 -->";

pub fn render_clips_markdown(title: &str, items: &[ClipItem]) -> String {
    let mut out = format!("{MARKDOWN_NOTE}\n\n# {title}\n\n");
    if items.is_empty() {
        out.push_str("クリップはまだありません。\n");
        return out;
    }
    for (index, item) in items.iter().enumerate() {
        if index > 0 {
            out.push_str("\n---\n\n");
        }
        out.push_str(&render_item(item));
    }
    out
}

/// One clip as Markdown (also the clip's "文だけコピー" on the Rust side, for tests).
pub fn render_item(item: &ClipItem) -> String {
    let mut out = String::new();
    match (item.kind, &item.post, &item.article) {
        (ClipKind::Post, Some(post), _) => {
            render_post(&mut out, post, "##");
            out.push_str(&format!("\n元のポスト: {}\n", item.url));
        }
        (ClipKind::Article, _, Some(article)) => {
            render_article(&mut out, article);
            out.push_str(&format!("\n元の記事: {}\n", item.url));
        }
        _ => {
            out.push_str(&format!("## {}\n\n", item.url));
            out.push_str(item.failure.as_deref().unwrap_or("取り込めませんでした"));
            out.push('\n');
        }
    }
    if item.favorite {
        out.push_str("お気に入り\n");
    }
    out
}

fn render_post(out: &mut String, post: &ClipPost, heading: &str) {
    out.push_str(&format!(
        "{heading} {} (@{}) · {}\n\n",
        post.author.name,
        post.author.screen_name,
        display_time(&post.created_at)
    ));
    if let Some(reply) = &post.reply_to {
        out.push_str(&format!("返信先: @{}\n\n", reply.screen_name));
    }
    let text = post.plain_text();
    if !text.trim().is_empty() {
        out.push_str(text.trim_end());
        out.push('\n');
    }
    if post.truncated {
        out.push_str("\n(長文の途中まで。全文は元のポスト)\n");
    }
    for media in &post.media {
        out.push_str(&media_line(media));
    }
    if let Some(poll) = &post.poll {
        let total: u64 = poll.options.iter().map(|option| option.votes).sum();
        out.push_str("\n投票");
        if poll.closed {
            out.push_str("(締め切り)");
        }
        out.push_str(":\n");
        for option in &poll.options {
            let percent = if total == 0 {
                0.0
            } else {
                option.votes as f64 * 100.0 / total as f64
            };
            out.push_str(&format!(
                "- {} {:.1}% ({} 票)\n",
                option.label, percent, option.votes
            ));
        }
    }
    if let Some(card) = &post.card {
        let title = if card.title.is_empty() {
            &card.url
        } else {
            &card.title
        };
        out.push_str(&format!("\nリンク: [{title}]({})\n", card.url));
    }
    if let Some(article) = &post.x_article {
        if article.body.is_empty() {
            out.push_str(&format!(
                "\nX の記事: [{}]({})\n{}\n(記事の書き出しだけ。全文は元の記事)\n",
                article.title, article.url, article.preview
            ));
        } else {
            // v1.8.1 X1: the brought body, block by block.
            out.push_str(&format!(
                "\nX の記事: [{}]({})\n\n{}",
                article.title,
                article.url,
                x_article_markdown(&article.body)
            ));
        }
    }
    if let Some(quoted) = &post.quoted {
        out.push('\n');
        let mut inner = String::new();
        render_post(&mut inner, quoted, "引用:");
        for line in inner.lines() {
            out.push_str("> ");
            out.push_str(line);
            out.push('\n');
        }
    }
}

fn render_article(out: &mut String, article: &ClipArticle) {
    out.push_str(&format!("## {}\n\n", article.title));
    let mut meta = Vec::new();
    if !article.site.is_empty() {
        meta.push(article.site.clone());
    }
    if let Some(published) = &article.published_at {
        meta.push(display_time(published));
    }
    if !meta.is_empty() {
        out.push_str(&meta.join(" · "));
        out.push_str("\n\n");
    }
    if let Some(image) = &article.image {
        out.push_str(&media_line(image));
    }
    if article.paragraphs.is_empty() {
        if !article.excerpt.is_empty() {
            out.push_str(&article.excerpt);
            out.push('\n');
        }
    } else {
        for paragraph in &article.paragraphs {
            out.push_str(paragraph);
            out.push_str("\n\n");
        }
    }
}

/// v1.8.1 X1: an X article's body as Markdown (a picture by its file in `media`).
pub(super) fn x_article_markdown(body: &[ClipXArticleBlock]) -> String {
    let mut out = String::new();
    let mut number = 0;
    for block in body {
        if block.kind != "numbered" {
            number = 0;
        }
        match block.kind.as_str() {
            "heading" => out.push_str(&format!("### {}\n\n", block.text)),
            "subheading" => out.push_str(&format!("#### {}\n\n", block.text)),
            "item" => out.push_str(&format!("- {}\n", block.text)),
            "numbered" => {
                number += 1;
                out.push_str(&format!("{number}. {}\n", block.text));
            }
            "quote" => {
                for line in block.text.lines() {
                    out.push_str(&format!("> {line}\n"));
                }
                out.push('\n');
            }
            "code" => out.push_str(&format!("```\n{}\n```\n\n", block.text)),
            "rule" => out.push_str("---\n\n"),
            "image" => {
                if let Some(file) = block.image.as_ref().and_then(|image| image.file.as_deref()) {
                    out.push_str(&format!("![{}](media/{file})\n\n", block.text));
                }
            }
            // v1.8.1 X4: a video of the body, as a post's video.
            "video" => {
                if let Some(video) = block.image.as_ref() {
                    out.push_str(media_line(video).trim_start_matches('\n'));
                    out.push('\n');
                }
            }
            _ => out.push_str(&format!("{}\n\n", block.text)),
        }
    }
    out
}

fn media_line(media: &ClipMedia) -> String {
    match (media.kind, &media.file, &media.poster) {
        (ClipMediaKind::Photo, Some(file), _) => format!("\n![](media/{file})\n"),
        (_, Some(file), _) => format!("\n動画: media/{file}\n"),
        (_, None, Some(poster)) => format!(
            "\n![](media/{poster})\n(動画は保存していません: {})\n",
            media.remote_url
        ),
        _ => format!("\n(保存していません: {})\n", media.remote_url),
    }
}

/// `2026-12-09T13:31:33Z` → `2026-12-09 13:31 UTC`; other text is left as it is.
fn display_time(value: &str) -> String {
    // v1.8.0 E1 (H-3): `get` and not `[..]`, so a time with other letters in it (from a page or
    // a hand-edited clips.json) cannot cut a character in two and stop the program.
    match (value.get(..10), value.get(10..11), value.get(11..16)) {
        (Some(date), Some("T"), Some(time)) => format!("{date} {time} UTC"),
        _ => value.to_string(),
    }
}

#[cfg(test)]
mod tests {
    use super::super::model::*;
    use super::*;

    /// v1.8.1 X1: an X article's body as Markdown.
    #[test]
    fn writes_an_x_article_body_block_by_block() {
        let block = |kind: &str, text: &str| ClipXArticleBlock {
            kind: kind.to_string(),
            text: text.to_string(),
            image: None,
        };
        let mut picture = block("image", "図");
        picture.image = Some(ClipMedia {
            kind: ClipMediaKind::Photo,
            file: Some("x-1-a-a1.jpg".to_string()),
            poster: None,
            width: 0,
            height: 0,
            bytes: 1,
            remote_url: String::new(),
            remote_bytes: None,
            poster_url: None,
            alt: None,
            duration_ms: None,
        });
        let body = vec![
            block("heading", "見出し"),
            block("paragraph", "段落"),
            block("numbered", "一"),
            block("numbered", "二"),
            block("item", "点"),
            block("quote", "引用1\n引用2"),
            block("code", "let a = 1;"),
            block("rule", ""),
            picture,
            block("future-kind", "知らない種類"),
        ];
        assert_eq!(
            x_article_markdown(&body),
            "### 見出し\n\n段落\n\n1. 一\n2. 二\n- 点\n> 引用1\n> 引用2\n\n```\nlet a = 1;\n```\n\n---\n\n![図](media/x-1-a-a1.jpg)\n\n知らない種類\n\n"
        );

        // v1.8.1 X4: a video of the body, saved or not.
        let video = |file: Option<&str>, poster: Option<&str>| {
            let mut video = block("video", "");
            video.image = Some(ClipMedia {
                kind: ClipMediaKind::Video,
                file: file.map(str::to_string),
                poster: poster.map(str::to_string),
                width: 0,
                height: 0,
                bytes: 0,
                remote_url: "https://video.twimg.com/v.mp4".to_string(),
                remote_bytes: None,
                poster_url: None,
                alt: None,
                duration_ms: None,
            });
            video
        };
        assert_eq!(
            x_article_markdown(&[video(Some("x-1-5.mp4"), Some("x-1-5p.jpg")), video(None, Some("x-1-6p.jpg"))]),
            "動画: media/x-1-5.mp4\n\n![](media/x-1-6p.jpg)\n(動画は保存していません: https://video.twimg.com/v.mp4)\n\n"
        );
    }

    #[test]
    fn a_time_with_other_letters_is_left_as_it_is() {
        // v1.8.0 E1 (H-3): this cut a character in two and stopped the program (and left the
        // clip collections locked until the next start).
        assert_eq!(display_time("2026-12-09T12:3あ"), "2026-12-09T12:3あ");
        assert_eq!(display_time("2026-12-09T13:31:33Z"), "2026-12-09 13:31 UTC");
        assert_eq!(
            display_time("あいうえおかきくけこさしすせそ"),
            "あいうえおかきくけこさしすせそ"
        );
    }

    fn text(value: &str) -> ClipSegment {
        ClipSegment {
            kind: ClipSegmentKind::Text,
            text: value.to_string(),
            url: None,
        }
    }

    fn post(id: &str, body: &str) -> ClipPost {
        ClipPost {
            id: id.to_string(),
            created_at: "2026-12-09T13:31:33Z".to_string(),
            author: ClipAuthor {
                name: "Sample".to_string(),
                screen_name: "sample_demo".to_string(),
                verified: false,
                avatar: None,
            },
            segments: vec![text(body)],
            translation: None,
            truncated: false,
            media: Vec::new(),
            metrics: ClipMetrics::default(),
            quoted: None,
            reply_to: None,
            poll: None,
            card: None,
            x_article: None,
        }
    }

    #[test]
    fn writes_posts_quotes_polls_and_unsaved_videos() {
        let mut main = post("2", "Main text");
        main.truncated = true;
        main.quoted = Some(Box::new(post("1", "Quoted text")));
        main.poll = Some(ClipPoll {
            options: vec![
                ClipPollOption {
                    label: "Yes".to_string(),
                    votes: 3,
                },
                ClipPollOption {
                    label: "No".to_string(),
                    votes: 1,
                },
            ],
            ends_at: None,
            closed: true,
        });
        main.media.push(ClipMedia {
            kind: ClipMediaKind::Video,
            file: None,
            poster: Some("x-2-1-poster.jpg".to_string()),
            width: 1280,
            height: 720,
            bytes: 10,
            remote_url: "https://video.example/v.mp4".to_string(),
            remote_bytes: Some(200),
            poster_url: None,
            alt: None,
            duration_ms: Some(1000),
        });
        let item = ClipItem {
            id: "x-2".to_string(),
            kind: ClipKind::Post,
            url: "https://x.com/sample_demo/status/2".to_string(),
            saved_at: "2026-12-10T00:00:00Z".to_string(),
            favorite: true,
            post: Some(main),
            article: None,
            failure: None,
        };
        let markdown = render_clips_markdown("Reading", &[item]);
        assert!(markdown.starts_with(MARKDOWN_NOTE));
        assert!(markdown.contains("# Reading\n"));
        assert!(markdown.contains("## Sample (@sample_demo) · 2026-12-09 13:31 UTC"));
        assert!(markdown.contains("(長文の途中まで。全文は元のポスト)"));
        assert!(markdown.contains("> 引用: Sample (@sample_demo)"));
        assert!(markdown.contains("> Quoted text"));
        assert!(markdown.contains("- Yes 75.0% (3 票)"));
        assert!(markdown.contains("![](media/x-2-1-poster.jpg)"));
        assert!(markdown.contains("(動画は保存していません: https://video.example/v.mp4)"));
        assert!(markdown.contains("元のポスト: https://x.com/sample_demo/status/2"));
        assert!(markdown.contains("お気に入り"));
    }

    #[test]
    fn writes_articles_failures_and_an_empty_collection() {
        assert!(render_clips_markdown("Empty", &[]).ends_with("クリップはまだありません。\n"));
        let article = ClipItem {
            id: "web-1".to_string(),
            kind: ClipKind::Article,
            url: "https://example.com/a".to_string(),
            saved_at: "2026-12-10T00:00:00Z".to_string(),
            favorite: false,
            post: None,
            article: Some(ClipArticle {
                title: "Title".to_string(),
                site: "Example".to_string(),
                published_at: Some("2026-12-01T09:00:00Z".to_string()),
                excerpt: "Start".to_string(),
                image: None,
                paragraphs: vec!["One".to_string(), "Two".to_string()],
            }),
            failure: None,
        };
        let failed = ClipItem {
            id: "x-3".to_string(),
            kind: ClipKind::Link,
            url: "https://x.com/a/status/3".to_string(),
            saved_at: "2026-12-10T00:00:00Z".to_string(),
            favorite: false,
            post: None,
            article: None,
            failure: Some("取り込めませんでした".to_string()),
        };
        let markdown = render_clips_markdown("Mixed", &[article, failed]);
        assert!(markdown.contains("## Title\n\nExample · 2026-12-01 09:00 UTC"));
        assert!(markdown.contains("One\n\nTwo\n\n"));
        assert!(markdown.contains("\n---\n\n## https://x.com/a/status/3\n\n取り込めませんでした"));
    }
}
