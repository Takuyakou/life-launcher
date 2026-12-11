//! v1.8.0 C4: web articles. Rust fetches the page (through the guarded fetch) and hands its bytes
//! to the viewer, which reads the HTML with the browser's own parser (no scripts run in it) and
//! sends back the title, the text and the picture's address. Rust then checks every field, saves
//! the picture and puts the clip in.

use super::import::{commit_clip, fetch_file, media_dir, now_rfc3339, remove_files, unique_stamp};
use super::net::{FetchError, Fetcher};
use super::x;
use super::*;
use std::time::Duration;

/// Shown on a link-only card for a page that could not be read as an article.
pub const ARTICLE_FAILURE_TEXT: &str =
    "取り込めませんでした(ログインが必要・削除済み・記事ではないページなどの可能性)";
const PAGE_MAX: u64 = 4 * 1024 * 1024;
const PAGE_TIMEOUT: Duration = Duration::from_secs(20);
const IMAGE_MAX: u64 = 20 * 1024 * 1024;
const IMAGE_TIMEOUT: Duration = Duration::from_secs(60);
const TITLE_MAX_CHARS: usize = 300;
const SITE_MAX_CHARS: usize = 100;
const EXCERPT_MAX_CHARS: usize = 600;
const PARAGRAPH_MAX_CHARS: usize = 5_000;
const PARAGRAPHS_MAX: usize = 500;
const TEXT_MAX_CHARS: usize = 400_000;

/// Query parameters that only follow the reader around; they are left out of the article's address
/// (so the same article is found again with another one).
const TRACKING_PARAMS: &[&str] = &[
    "fbclid", "gclid", "dclid", "msclkid", "igshid", "mc_cid", "mc_eid", "ref", "ref_src", "spm",
    "si", "yclid", "_ga",
];

/// The address an article is known by: no fragment, no tracking parameters, the host in lower case.
pub fn canonical_article_url(value: &str) -> Option<String> {
    let mut url = reqwest::Url::parse(value.trim()).ok()?;
    if !matches!(url.scheme(), "http" | "https") || url.host_str().is_none() {
        return None;
    }
    url.set_fragment(None);
    // v1.8.0 E1 (M-5): a user name or password in a link is not kept in the collection.
    let _ = url.set_username("");
    let _ = url.set_password(None);
    let kept: Vec<(String, String)> = url
        .query_pairs()
        .filter(|(key, _)| {
            let key = key.to_ascii_lowercase();
            !key.starts_with("utm_") && !TRACKING_PARAMS.contains(&key.as_str())
        })
        .map(|(key, value)| (key.into_owned(), value.into_owned()))
        .collect();
    if kept.is_empty() {
        url.set_query(None);
    } else {
        url.query_pairs_mut().clear().extend_pairs(kept);
    }
    Some(url.to_string())
}

/// `web-` and 16 hex digits of the address (FNV-1a, 64 bits).
pub fn article_id(canonical: &str) -> String {
    let mut hash: u64 = 0xcbf2_9ce4_8422_2325;
    for byte in canonical.as_bytes() {
        hash ^= u64::from(*byte);
        hash = hash.wrapping_mul(0x0000_0100_0000_01b3);
    }
    format!("web-{hash:016x}")
}

pub fn base64(bytes: &[u8]) -> String {
    const CHARS: &[u8] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    let mut out = String::with_capacity(bytes.len().div_ceil(3) * 4);
    for chunk in bytes.chunks(3) {
        let b = [
            chunk[0],
            *chunk.get(1).unwrap_or(&0),
            *chunk.get(2).unwrap_or(&0),
        ];
        let n = (u32::from(b[0]) << 16) | (u32::from(b[1]) << 8) | u32::from(b[2]);
        out.push(CHARS[(n >> 18) as usize & 63] as char);
        out.push(CHARS[(n >> 12) as usize & 63] as char);
        out.push(if chunk.len() > 1 {
            CHARS[(n >> 6) as usize & 63] as char
        } else {
            '='
        });
        out.push(if chunk.len() > 2 {
            CHARS[n as usize & 63] as char
        } else {
            '='
        });
    }
    out
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ClipPage {
    /// The address after redirects (relative links in the page are read against it).
    pub url: String,
    pub content_type: String,
    /// From the Content-Type header, when it says.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub charset: Option<String>,
    /// The page's bytes, Base64.
    pub html: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ClipPageResponse {
    /// `fetched` (read the page and call `save_clip_article`), `duplicate`, `failed` (kept as a
    /// link), `cancelled` or `unsupported`.
    pub status: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub id: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub message: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub page: Option<ClipPage>,
    pub collection: ClipCollectionResponse,
}

/// What the viewer read from the page.
#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ClipArticleDraft {
    pub title: String,
    #[serde(default)]
    pub site: String,
    #[serde(default)]
    pub published_at: Option<String>,
    #[serde(default)]
    pub excerpt: String,
    #[serde(default)]
    pub paragraphs: Vec<String>,
    #[serde(default)]
    pub image_url: Option<String>,
}

#[tauri::command]
pub async fn fetch_clip_page(
    path: String,
    url: String,
    replace: bool,
) -> Result<ClipPageResponse, String> {
    let fetcher = Fetcher::new();
    tauri::async_runtime::spawn_blocking(move || {
        let roots = read_configured_root_strings()?;
        fetch_clip_page_for_roots(Path::new(&path), &url, replace, &roots, fetcher)
    })
    .await
    .map_err(|error| format!("failed to read the page: {error}"))?
}

#[tauri::command]
pub async fn save_clip_article(
    path: String,
    url: String,
    replace: bool,
    article: Option<ClipArticleDraft>,
) -> Result<ClipImportResponse, String> {
    let fetcher = Fetcher::new();
    tauri::async_runtime::spawn_blocking(move || {
        let roots = read_configured_root_strings()?;
        save_clip_article_for_roots(Path::new(&path), &url, replace, article, &roots, fetcher)
    })
    .await
    .map_err(|error| format!("failed to save the article: {error}"))?
}

fn page_response(
    status: &str,
    id: Option<String>,
    message: Option<String>,
    page: Option<ClipPage>,
    collection: ClipCollectionResponse,
) -> ClipPageResponse {
    ClipPageResponse {
        status: status.to_string(),
        id,
        message,
        page,
        collection,
    }
}

pub(super) fn fetch_clip_page_for_roots(
    path: &Path,
    url: &str,
    replace: bool,
    roots: &[String],
    fetcher: Fetcher,
) -> Result<ClipPageResponse, String> {
    let loaded = load_clip_collection(path, roots)?;
    let canonical = match canonical_article_url(url) {
        Some(canonical) if x::post_id_from_url(url).is_none() => canonical,
        _ => {
            return Ok(page_response(
                "unsupported",
                None,
                Some("このリンクは記事として読めません".to_string()),
                None,
                loaded.into_response()?,
            ));
        }
    };
    let id = article_id(&canonical);
    if !replace && loaded.file.items.iter().any(|item| item.id == id) {
        return Ok(page_response(
            "duplicate",
            Some(id),
            None,
            None,
            loaded.into_response()?,
        ));
    }
    drop(loaded);
    let fetched = fetcher.get(url, PAGE_MAX, PAGE_TIMEOUT);
    match fetched {
        Err(FetchError::Cancelled) => Ok(page_response(
            "cancelled",
            Some(id),
            None,
            None,
            load_clip_collection(path, roots)?.into_response()?,
        )),
        Ok(page)
            if matches!(
                page.content_type.as_str(),
                "text/html" | "application/xhtml+xml" | ""
            ) =>
        {
            let charset = page.charset.clone();
            Ok(page_response(
                "fetched",
                Some(id),
                None,
                Some(ClipPage {
                    url: page.url.to_string(),
                    content_type: page.content_type,
                    charset,
                    html: base64(&page.bytes),
                }),
                load_clip_collection(path, roots)?.into_response()?,
            ))
        }
        other => {
            let message = match other {
                Ok(page) => format!("not a web page ({})", page.content_type),
                Err(error) => error.to_string(),
            };
            let item = failed_article(&id, &canonical);
            commit_clip(path, roots, item, replace, &[])?;
            Ok(page_response(
                "failed",
                Some(id),
                Some(message),
                None,
                load_clip_collection(path, roots)?.into_response()?,
            ))
        }
    }
}

fn failed_article(id: &str, canonical: &str) -> ClipItem {
    ClipItem {
        id: id.to_string(),
        kind: ClipKind::Link,
        url: canonical.to_string(),
        saved_at: now_rfc3339(),
        favorite: false,
        post: None,
        article: None,
        failure: Some(ARTICLE_FAILURE_TEXT.to_string()),
    }
}

/// At most `max` characters, without breaking a character; the end is trimmed.
fn clip_text(value: &str, max: usize) -> String {
    let trimmed = value.trim();
    match trimmed.char_indices().nth(max) {
        Some((cut, _)) => trimmed[..cut].trim_end().to_string(),
        None => trimmed.to_string(),
    }
}

/// The draft as it may be kept: lengths limited, the date checked, empty paragraphs dropped.
pub fn clean_article(draft: &ClipArticleDraft, canonical: &str) -> ClipArticle {
    let host = reqwest::Url::parse(canonical)
        .ok()
        .and_then(|url| url.host_str().map(str::to_string))
        .unwrap_or_default();
    let mut title = clip_text(&draft.title, TITLE_MAX_CHARS);
    if title.is_empty() {
        title = host.clone();
    }
    let mut site = clip_text(&draft.site, SITE_MAX_CHARS);
    if site.is_empty() {
        site = host;
    }
    let published_at = draft
        .published_at
        .as_deref()
        .and_then(|value| {
            time::OffsetDateTime::parse(
                value.trim(),
                &time::format_description::well_known::Rfc3339,
            )
            .ok()
        })
        .and_then(|date| {
            date.to_offset(time::UtcOffset::UTC)
                .replace_nanosecond(0)
                .ok()?
                .format(&time::format_description::well_known::Rfc3339)
                .ok()
        });
    let mut total = 0usize;
    let mut paragraphs = Vec::new();
    for paragraph in &draft.paragraphs {
        if paragraphs.len() >= PARAGRAPHS_MAX || total >= TEXT_MAX_CHARS {
            break;
        }
        let paragraph = clip_text(paragraph, PARAGRAPH_MAX_CHARS);
        if paragraph.is_empty() {
            continue;
        }
        total += paragraph.chars().count();
        paragraphs.push(paragraph);
    }
    let mut excerpt = clip_text(&draft.excerpt, EXCERPT_MAX_CHARS);
    if excerpt.is_empty() {
        excerpt = paragraphs
            .first()
            .map(|first| clip_text(first, 200))
            .unwrap_or_default();
    }
    ClipArticle {
        title,
        site,
        published_at,
        excerpt,
        image: None,
        paragraphs,
    }
}

pub(super) fn save_clip_article_for_roots(
    path: &Path,
    url: &str,
    replace: bool,
    draft: Option<ClipArticleDraft>,
    roots: &[String],
    fetcher: Fetcher,
) -> Result<ClipImportResponse, String> {
    let canonical =
        canonical_article_url(url).ok_or_else(|| "the link is not a web address".to_string())?;
    let id = article_id(&canonical);
    let loaded = load_clip_collection(path, roots)?;
    let dir = loaded.dir.clone();
    drop(loaded);
    let respond = |status: &str, message: Option<String>| -> Result<ClipImportResponse, String> {
        Ok(ClipImportResponse {
            status: status.to_string(),
            id: Some(id.clone()),
            message,
            skipped_video_bytes: None,
            collection: load_clip_collection(path, roots)?.into_response()?,
        })
    };
    let Some(draft) =
        draft.filter(|draft| !draft.title.trim().is_empty() || !draft.paragraphs.is_empty())
    else {
        commit_clip(path, roots, failed_article(&id, &canonical), replace, &[])?;
        return respond("failed", Some("the page has no article text".to_string()));
    };
    let mut article = clean_article(&draft, &canonical);
    let mut written = Vec::new();
    if let Some(image_url) = draft
        .image_url
        .as_deref()
        .filter(|value| value.starts_with("https://") || value.starts_with("http://"))
    {
        let media = media_dir(&dir).map_err(|error| error.to_string())?;
        let name = format!(
            "{id}-{}-1.{}",
            unique_stamp(),
            x::extension_of(image_url, "jpg")
        );
        match fetch_file(
            &fetcher,
            image_url,
            &media,
            &name,
            IMAGE_MAX,
            IMAGE_TIMEOUT,
            &mut written,
        ) {
            Ok(Some(bytes)) => {
                article.image = Some(ClipMedia {
                    kind: ClipMediaKind::Photo,
                    file: Some(name),
                    poster: None,
                    width: 0,
                    height: 0,
                    bytes,
                    remote_url: image_url.to_string(),
                    remote_bytes: None,
                    poster_url: None,
                    alt: None,
                    duration_ms: None,
                });
            }
            Ok(None) => {}
            Err(_) => {
                remove_files(&written);
                return respond("cancelled", None);
            }
        }
    }
    let item = ClipItem {
        id: id.clone(),
        kind: ClipKind::Article,
        url: canonical,
        saved_at: now_rfc3339(),
        favorite: false,
        post: None,
        article: Some(article),
        failure: None,
    };
    let status = commit_clip(path, roots, item, replace, &written)?;
    respond(status, None)
}

/// v1.8.0 C5: a file dropped on a collection is read for its links (any text; the form is not
/// fixed). Only plain text-like files, at most 2MB, and not through a link or junction.
const LINK_FILE_MAX: u64 = 2 * 1024 * 1024;
const LINK_FILE_EXTENSIONS: &[&str] = &[
    "txt", "text", "md", "csv", "tsv", "html", "htm", "json", "url", "log",
];

#[tauri::command]
pub fn read_link_file(path: String) -> Result<String, String> {
    read_link_file_at(Path::new(&path))
}

pub(super) fn read_link_file_at(path: &Path) -> Result<String, String> {
    reject_parent_components(path)?;
    if normalize_local_drive_path_text(&path.to_string_lossy()).is_none() {
        return Err("the file must be on a local drive".to_string());
    }
    let extension = path
        .extension()
        .map(|extension| extension.to_string_lossy().to_ascii_lowercase())
        .unwrap_or_default();
    if !LINK_FILE_EXTENSIONS.contains(&extension.as_str()) {
        return Err("only text files can be read for links".to_string());
    }
    let metadata = fs::symlink_metadata(path)
        .map_err(|error| format!("failed to inspect the file: {error}"))?;
    if is_blocked_reparse_point(path, &metadata) || !metadata.is_file() {
        return Err("the file is not a plain file".to_string());
    }
    if metadata.len() > LINK_FILE_MAX {
        return Err("the file is larger than 2MB".to_string());
    }
    let mut bytes = Vec::new();
    File::open(path)
        .and_then(|file| file.take(LINK_FILE_MAX + 1).read_to_end(&mut bytes))
        .map_err(|error| format!("failed to read the file: {error}"))?;
    // v1.8.0 E1 (H-5): the file may have grown after its size was looked at.
    if bytes.len() as u64 > LINK_FILE_MAX {
        return Err("the file is larger than 2MB".to_string());
    }
    let text = bytes.strip_prefix(UTF8_BOM).unwrap_or(&bytes);
    Ok(String::from_utf8_lossy(text).into_owned())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_same_article_is_found_again_without_tracking_parameters() {
        let plain = canonical_article_url("https://Example.com/a/b?id=3#part").unwrap();
        assert_eq!(plain, "https://example.com/a/b?id=3");
        assert_eq!(
            canonical_article_url("https://example.com/a/b?utm_source=x&id=3&fbclid=1").unwrap(),
            plain
        );
        assert_eq!(
            canonical_article_url("https://example.com/a?utm_medium=y").unwrap(),
            "https://example.com/a"
        );
        assert_eq!(article_id(&plain), article_id(&plain));
        assert_ne!(
            article_id(&plain),
            article_id("https://example.com/a/b?id=4")
        );
        assert!(article_id(&plain).starts_with("web-") && article_id(&plain).len() == 20);
        assert!(is_safe_media_name(&format!(
            "{}-x-1.jpg",
            article_id(&plain)
        )));
        assert!(canonical_article_url("ftp://example.com/").is_none());
        // A user name and password in the link are not kept (written in pieces here so the
        // public check does not take the test for a real one).
        let with_login = format!("https://{}:{}{}example.com/a", "name", "word", '@');
        assert_eq!(
            canonical_article_url(&with_login).as_deref(),
            Some("https://example.com/a")
        );
        assert!(canonical_article_url("not a link").is_none());
    }

    #[test]
    fn base64_matches_the_standard() {
        assert_eq!(base64(b""), "");
        assert_eq!(base64(b"f"), "Zg==");
        assert_eq!(base64(b"fo"), "Zm8=");
        assert_eq!(base64(b"foo"), "Zm9v");
        assert_eq!(base64("日本".as_bytes()), "5pel5pys");
    }

    #[test]
    fn the_draft_is_limited_and_its_date_checked() {
        let draft = ClipArticleDraft {
            title: format!("  {}  ", "あ".repeat(400)),
            site: String::new(),
            published_at: Some("2026-07-01T09:00:00.250+09:00".to_string()),
            excerpt: String::new(),
            paragraphs: vec!["".into(), " 一つ目 ".into(), "x".repeat(6000)],
            image_url: None,
        };
        let article = clean_article(&draft, "https://news.example/a");
        assert_eq!(article.title.chars().count(), TITLE_MAX_CHARS);
        assert_eq!(article.site, "news.example");
        assert_eq!(
            article.published_at.as_deref(),
            Some("2026-07-01T00:00:00Z")
        );
        assert_eq!(article.paragraphs.len(), 2);
        assert_eq!(article.paragraphs[0], "一つ目");
        assert_eq!(article.paragraphs[1].len(), PARAGRAPH_MAX_CHARS);
        assert_eq!(article.excerpt, "一つ目");
        let bad_date = ClipArticleDraft {
            published_at: Some("yesterday".into()),
            title: String::new(),
            ..draft
        };
        let article = clean_article(&bad_date, "https://news.example/a");
        assert_eq!(article.published_at, None);
        assert_eq!(article.title, "news.example");
    }

    #[cfg(windows)]
    #[test]
    fn a_dropped_text_file_is_read_and_other_files_are_not() {
        let dir =
            std::env::temp_dir().join(format!("life-launcher-link-file-{}", std::process::id()));
        fs::create_dir_all(&dir).unwrap();
        let links = dir.join("links.txt");
        fs::write(
            &links,
            [UTF8_BOM, "https://x.com/a/status/1\n".as_bytes()].concat(),
        )
        .unwrap();
        assert_eq!(
            read_link_file_at(&links).unwrap(),
            "https://x.com/a/status/1\n"
        );
        let binary = dir.join("photo.png");
        fs::write(&binary, b"png").unwrap();
        assert!(read_link_file_at(&binary).is_err());
        let large = dir.join("large.txt");
        File::create(&large)
            .unwrap()
            .set_len(LINK_FILE_MAX + 1)
            .unwrap();
        assert!(read_link_file_at(&large).is_err());
        assert!(read_link_file_at(&dir.join("..").join("x.txt")).is_err());
        fs::remove_dir_all(dir).unwrap();
    }
}
