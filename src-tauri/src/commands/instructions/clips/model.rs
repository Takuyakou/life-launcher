//! v1.8.0 C2: what clips.json holds. The same shape is in src/types.ts (`ClipItem`).

use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum ClipKind {
    /// A post from X.
    Post,
    /// A web article.
    Article,
    /// Only the link: the import did not succeed (the reason is in `failure`).
    Link,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ClipItem {
    /// `x-<post id>` for X, `web-<hash of the address>` for the rest. Also the key for "already saved".
    pub id: String,
    pub kind: ClipKind,
    pub url: String,
    /// When it was saved (RFC 3339, UTC).
    pub saved_at: String,
    #[serde(default)]
    pub favorite: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub post: Option<ClipPost>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub article: Option<ClipArticle>,
    /// Why the import failed (shown on a link-only card).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub failure: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ClipPost {
    pub id: String,
    /// RFC 3339, UTC.
    pub created_at: String,
    pub author: ClipAuthor,
    #[serde(default)]
    pub segments: Vec<ClipSegment>,
    /// A reader's plain text, kept separate from the imported post and its links.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub translation: Option<String>,
    /// A long post whose text X gives only in part (276 characters).
    #[serde(default)]
    pub truncated: bool,
    #[serde(default)]
    pub media: Vec<ClipMedia>,
    #[serde(default)]
    pub metrics: ClipMetrics,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub quoted: Option<Box<ClipPost>>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub reply_to: Option<ClipReplyTo>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub poll: Option<ClipPoll>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub card: Option<ClipLinkCard>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub x_article: Option<ClipXArticle>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ClipAuthor {
    pub name: String,
    pub screen_name: String,
    #[serde(default)]
    pub verified: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub avatar: Option<ClipMedia>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum ClipSegmentKind {
    Text,
    Link,
    Hashtag,
    Mention,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ClipSegment {
    pub kind: ClipSegmentKind,
    pub text: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub url: Option<String>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum ClipMediaKind {
    Photo,
    Video,
    Gif,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ClipMedia {
    pub kind: ClipMediaKind,
    /// The saved file in `media` (a photo, or the video itself). None = not saved.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub file: Option<String>,
    /// The first frame of a video or GIF, saved in `media`.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub poster: Option<String>,
    #[serde(default)]
    pub width: u32,
    #[serde(default)]
    pub height: u32,
    /// The bytes of `file` and `poster` together (for the size of the collection).
    #[serde(default)]
    pub bytes: u64,
    /// Where it came from (the video address too, when the video was not saved).
    #[serde(default)]
    pub remote_url: String,
    /// The size a video would take, when it was not saved.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub remote_bytes: Option<u64>,
    /// v1.8.0 C3: where a video's first frame came from.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub poster_url: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub alt: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub duration_ms: Option<u64>,
}

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ClipMetrics {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub likes: Option<u64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub replies: Option<u64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub reposts: Option<u64>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ClipReplyTo {
    pub id: String,
    pub screen_name: String,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ClipPoll {
    pub options: Vec<ClipPollOption>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub ends_at: Option<String>,
    #[serde(default)]
    pub closed: bool,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ClipPollOption {
    pub label: String,
    pub votes: u64,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ClipLinkCard {
    pub url: String,
    #[serde(default)]
    pub title: String,
    #[serde(default)]
    pub description: String,
    #[serde(default)]
    pub domain: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub image: Option<ClipMedia>,
}

/// An X article: X gives its title, the start of its text and its cover, not the whole text.
/// v1.8.1 X1: the whole text comes from the bookmark in the user's own browser (`body`).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ClipXArticle {
    pub url: String,
    pub title: String,
    #[serde(default)]
    pub preview: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub cover: Option<ClipMedia>,
    /// v1.8.1 X1: the article's text, block by block (empty until it is brought).
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub body: Vec<ClipXArticleBlock>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub body_saved_at: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub translation: Option<ClipArticleTranslation>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct ClipArticleTranslation {
    #[serde(default)]
    pub title: String,
    pub text: String,
}

/// v1.8.1 X1: one block of an X article. `kind` is `heading`, `subheading`, `paragraph`, `item`
/// (a bullet), `numbered`, `quote`, `code`, `image` or `rule`; a kind this build does not know is
/// drawn as a paragraph (a newer file still opens).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ClipXArticleBlock {
    pub kind: String,
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub text: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub image: Option<ClipMedia>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ClipArticle {
    pub title: String,
    #[serde(default)]
    pub site: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub published_at: Option<String>,
    #[serde(default)]
    pub excerpt: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub image: Option<ClipMedia>,
    /// The article's text, paragraph by paragraph (no HTML).
    #[serde(default)]
    pub paragraphs: Vec<String>,
}

impl ClipMedia {
    fn validate_names(&mut self) {
        for name in [&mut self.file, &mut self.poster] {
            if name
                .as_deref()
                .is_some_and(|value| !is_safe_media_name(value))
            {
                *name = None;
            }
        }
    }
}

impl ClipPost {
    fn validate_media(&mut self) {
        for media in self.author.avatar.iter_mut().chain(&mut self.media) {
            media.validate_names();
        }
        if let Some(image) = self.card.as_mut().and_then(|card| card.image.as_mut()) {
            image.validate_names();
        }
        if let Some(article) = &mut self.x_article {
            for media in article.cover.iter_mut().chain(
                article
                    .body
                    .iter_mut()
                    .filter_map(|block| block.image.as_mut()),
            ) {
                media.validate_names();
            }
        }
        if let Some(quoted) = &mut self.quoted {
            quoted.validate_media();
        }
    }

    /// The post's own media, then the quoted post's, then the pictures of its cards.
    pub fn all_media(&self) -> Vec<&ClipMedia> {
        let mut all: Vec<&ClipMedia> = Vec::new();
        all.extend(self.author.avatar.iter());
        all.extend(self.media.iter());
        if let Some(card) = &self.card {
            all.extend(card.image.iter());
        }
        if let Some(article) = &self.x_article {
            all.extend(article.cover.iter());
            all.extend(article.body.iter().filter_map(|block| block.image.as_ref()));
        }
        if let Some(quoted) = &self.quoted {
            all.extend(quoted.all_media());
        }
        all
    }

    pub fn plain_text(&self) -> String {
        self.segments
            .iter()
            .map(|segment| segment.text.as_str())
            .collect()
    }
}

impl ClipItem {
    // Filter the response only. Reading a collection must never rewrite the user's JSON.
    pub(super) fn validate_media(&mut self) {
        if let Some(post) = &mut self.post {
            post.validate_media();
        }
        if let Some(image) = self
            .article
            .as_mut()
            .and_then(|article| article.image.as_mut())
        {
            image.validate_names();
        }
    }

    pub fn all_media(&self) -> Vec<&ClipMedia> {
        let mut all = Vec::new();
        if let Some(post) = &self.post {
            all.extend(post.all_media());
        }
        if let Some(article) = &self.article {
            all.extend(article.image.iter());
        }
        all
    }

    /// The saved files of this clip (names inside `media`).
    pub fn media_files(&self) -> Vec<String> {
        self.all_media()
            .into_iter()
            .flat_map(|media| media.file.iter().chain(media.poster.iter()))
            .cloned()
            .collect()
    }

    pub fn media_bytes(&self) -> u64 {
        self.all_media()
            .iter()
            .map(|media| media.bytes)
            .fold(0, u64::saturating_add)
    }
}

/// A name inside `media`: letters, digits, `.`, `_` and `-` only, no leading dot, at most 120.
pub fn is_safe_media_name(name: &str) -> bool {
    !name.is_empty()
        && name.len() <= 120
        && !name.starts_with('.')
        && !name.contains("..")
        && name.chars().all(|character| {
            character.is_ascii_alphanumeric() || matches!(character, '.' | '_' | '-')
        })
}
