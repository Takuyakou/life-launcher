//! v1.8.0 C3: taking a link into a collection. The network part runs without the write lock;
//! the result is put into clips.json under the lock, against the file as it is then.

use super::net::{FetchError, Fetcher};
use super::x;
use super::xpage;
use super::*;
use std::time::Duration;

/// Shown on a link-only card. Never says for sure why (X does not tell).
pub const FAILURE_TEXT: &str = "取り込めませんでした(鍵付き・削除済み・年齢制限などの可能性)";
fn failure_text(error: &FetchError) -> &'static str {
    match error {
        FetchError::Status(403) => {
            "X が埋め込み用データの取得を拒否しました（HTTP 403）。リンクのみ保存しました。"
        }
        FetchError::Status(429) => {
            "X の取得回数の上限に達しました。時間を置いてもう一度お試しください。"
        }
        _ => FAILURE_TEXT,
    }
}

/// 利用者 2026-12-10: one post's videos (its own and the quoted post's) up to 100MB together.
pub const POST_VIDEO_LIMIT: u64 = 100 * 1024 * 1024;
pub(super) const POST_JSON_MAX: u64 = 2 * 1024 * 1024;
const IMAGE_MAX: u64 = 20 * 1024 * 1024;
const VIDEO_MAX: u64 = 2 * 1024 * 1024 * 1024;
const JSON_TIMEOUT: Duration = Duration::from_secs(20);
const HEAD_TIMEOUT: Duration = Duration::from_secs(15);
const IMAGE_TIMEOUT: Duration = Duration::from_secs(60);
const VIDEO_TIMEOUT: Duration = Duration::from_secs(20 * 60);

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ClipImportResponse {
    /// `added`, `updated` (taken again or videos saved), `duplicate`, `failed` (kept as a link),
    /// `cancelled` (nothing kept) or `unsupported` (not a link this build reads; nothing kept).
    pub status: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub id: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub message: Option<String>,
    /// The post's videos were larger than 100MB together and were not saved (their size).
    #[serde(skip_serializing_if = "Option::is_none")]
    pub skipped_video_bytes: Option<u64>,
    pub collection: ClipCollectionResponse,
}

#[tauri::command]
pub async fn import_clip(
    path: String,
    url: String,
    replace: bool,
    allow_large_video: bool,
) -> Result<ClipImportResponse, String> {
    let fetcher = Fetcher::new();
    tauri::async_runtime::spawn_blocking(move || {
        let roots = read_configured_root_strings()?;
        import_clip_for_roots(
            Path::new(&path),
            &url,
            ImportOptions {
                replace,
                allow_large_video,
            },
            &roots,
            fetcher,
        )
    })
    .await
    .map_err(|error| format!("failed to import the clip: {error}"))?
}

/// Saves the videos that were left out (over 100MB, or during a bulk import).
#[tauri::command]
pub async fn save_clip_videos(path: String, id: String) -> Result<ClipImportResponse, String> {
    let fetcher = Fetcher::new();
    tauri::async_runtime::spawn_blocking(move || {
        let roots = read_configured_root_strings()?;
        save_clip_videos_for_roots(Path::new(&path), &id, &roots, fetcher)
    })
    .await
    .map_err(|error| format!("failed to save the videos: {error}"))?
}

/// 「止める」: every import and download that is running stops at its next piece.
#[tauri::command]
pub fn cancel_clip_import() {
    super::net::cancel_all();
}

#[derive(Debug, Clone, Copy, Default)]
pub struct ImportOptions {
    /// Take the link again even when it is saved (「もう一度取り込む」); the clip keeps its place
    /// and its ♥.
    pub replace: bool,
    pub allow_large_video: bool,
}

fn response(
    status: &str,
    id: Option<String>,
    message: Option<String>,
    skipped_video_bytes: Option<u64>,
    collection: ClipCollectionResponse,
) -> ClipImportResponse {
    ClipImportResponse {
        status: status.to_string(),
        id,
        message,
        skipped_video_bytes,
        collection,
    }
}

pub(super) fn now_rfc3339() -> String {
    let now = time::OffsetDateTime::now_utc();
    let now = now.replace_nanosecond(0).unwrap_or(now);
    now.format(&time::format_description::well_known::Rfc3339)
        .unwrap_or_default()
}

pub(super) fn unique_stamp() -> String {
    let millis = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_millis() as u64;
    let sequence = TEMP_FILE_COUNTER.fetch_add(1, Ordering::Relaxed);
    format!("{}{}", radix36(millis), radix36(sequence % 1296))
}

fn radix36(mut value: u64) -> String {
    const CHARS: &[u8] = b"0123456789abcdefghijklmnopqrstuvwxyz";
    let mut out = Vec::new();
    loop {
        out.push(CHARS[(value % 36) as usize]);
        value /= 36;
        if value == 0 {
            break;
        }
    }
    out.reverse();
    String::from_utf8(out).unwrap_or_default()
}

/// The link without its query and fragment (`?s=20` and the like), for a link-only card.
fn plain_link(url: &str) -> String {
    match reqwest::Url::parse(url.trim()) {
        Ok(mut parsed) => {
            parsed.set_query(None);
            parsed.set_fragment(None);
            parsed.to_string()
        }
        Err(_) => url.trim().to_string(),
    }
}

pub(super) fn import_clip_for_roots(
    path: &Path,
    url: &str,
    options: ImportOptions,
    roots: &[String],
    fetcher: Fetcher,
) -> Result<ClipImportResponse, String> {
    let loaded = load_clip_collection(path, roots)?;
    let Some(post_id) = x::post_id_from_url(url) else {
        return Ok(response(
            "unsupported",
            None,
            Some("X のポストのリンクを貼ってください".to_string()),
            None,
            loaded.into_response()?,
        ));
    };
    let id = format!("x-{post_id}");
    // Re-pasting a link that never imported is a retry. Completed posts remain duplicates.
    if !options.replace
        && loaded
            .file
            .items
            .iter()
            .any(|item| item.id == id && !failed_x_link(item))
    {
        return Ok(response(
            "duplicate",
            Some(id),
            None,
            None,
            loaded.into_response()?,
        ));
    }
    let dir = loaded.dir.clone();
    drop(loaded);

    let (mut item, message) = match fetch_post(&fetcher, &post_id) {
        Err(FetchError::Cancelled) => {
            return Ok(response(
                "cancelled",
                Some(id),
                None,
                None,
                load_clip_collection(path, roots)?.into_response()?,
            ));
        }
        Err(error) => (
            ClipItem {
                id: id.clone(),
                kind: ClipKind::Link,
                url: plain_link(url),
                saved_at: now_rfc3339(),
                favorite: false,
                post: None,
                article: None,
                failure: Some(failure_text(&error).to_string()),
            },
            Some(error.to_string()),
        ),
        Ok(post) => (
            ClipItem {
                id: id.clone(),
                kind: ClipKind::Post,
                url: x::post_url(&post.author.screen_name, &post.id),
                saved_at: now_rfc3339(),
                favorite: false,
                post: Some(post),
                article: None,
                failure: None,
            },
            None,
        ),
    };

    let mut written: Vec<PathBuf> = Vec::new();
    let mut skipped_video_bytes = None;
    if item.post.is_some() {
        match save_item_media(
            &fetcher,
            &dir,
            &mut item,
            options.allow_large_video,
            &mut written,
        ) {
            Ok(skipped) => skipped_video_bytes = skipped,
            Err(FetchError::Cancelled) => {
                remove_files(&written);
                return Ok(response(
                    "cancelled",
                    Some(id),
                    None,
                    None,
                    load_clip_collection(path, roots)?.into_response()?,
                ));
            }
            Err(error) => {
                remove_files(&written);
                return Err(error.to_string());
            }
        }
    }
    if fetcher.check_cancel().is_err() {
        remove_files(&written);
        return Ok(response(
            "cancelled",
            Some(id),
            None,
            None,
            load_clip_collection(path, roots)?.into_response()?,
        ));
    }
    let failed = item.kind == ClipKind::Link;
    let status = commit_item(path, roots, item, options.replace, &written)?;
    let collection = load_clip_collection(path, roots)?.into_response()?;
    Ok(match status {
        Committed::Duplicate => response("duplicate", Some(id), None, None, collection),
        Committed::Added | Committed::Replaced => response(
            if failed {
                "failed"
            } else if matches!(status, Committed::Replaced) {
                "updated"
            } else {
                "added"
            },
            Some(id),
            message,
            skipped_video_bytes,
            collection,
        ),
    })
}

fn failed_x_link(item: &ClipItem) -> bool {
    item.kind == ClipKind::Link
        && item.id.starts_with("x-")
        && item.failure.is_some()
        && item.post.is_none()
}

fn fetch_post(fetcher: &Fetcher, id: &str) -> Result<ClipPost, FetchError> {
    let direct = fetcher
        .get(&x::syndication_url(id), POST_JSON_MAX, JSON_TIMEOUT)
        .and_then(|data| {
            let value: Value = serde_json::from_slice(&data.bytes)
                .map_err(|_| FetchError::Other("the answer is not a post".into()))?;
            if matches!(
                value.get("__typename").and_then(Value::as_str),
                Some("TweetTombstone" | "TweetUnavailable")
            ) {
                return Err(FetchError::Status(404));
            }
            let mut post = x::parse_post(&value, true).map_err(FetchError::Other)?;
            if post.id != id {
                return Err(FetchError::Other("unexpected post id".into()));
            }
            fill_from_page(fetcher, &mut post);
            Ok(post)
        });
    fetcher.check_cancel()?;
    #[cfg(windows)]
    if needs_webview(&direct) {
        let rendered = super::xview::read(*fetcher, id, direct.as_ref().ok().cloned());
        fetcher.check_cancel()?;
        if let Some(post) = rendered {
            return Ok(post);
        }
    }
    direct
}

#[cfg(windows)]
fn needs_webview(result: &Result<ClipPost, FetchError>) -> bool {
    match result {
        Ok(post) => needs_body(post),
        Err(FetchError::Status(403 | 500..=599) | FetchError::Other(_)) => true,
        // No retry for cancellation, a size limit, unavailable posts or rate limits.
        Err(_) => false,
    }
}

pub(super) fn needs_body(post: &ClipPost) -> bool {
    post.truncated || post.x_article.as_ref().is_some_and(|a| a.body.is_empty())
}

enum Committed {
    Added,
    Replaced,
    Duplicate,
}

/// v1.8.1 X3: a long post (`truncated`) takes its whole text from its own public page (`xpage`).
/// v1.8.1 X4: a post that is an X article takes the article's body from the same page (its
/// pictures and videos are then saved with the post's media). The page is read once, only for
/// these two. Anything that goes wrong leaves the post as it was (the first part and 「続きは元の
/// ポストで」, the article's start and 「本文を取り込む」).
fn fill_from_page(fetcher: &Fetcher, post: &mut ClipPost) {
    if needs_body(post) {
        let url = x::post_url(&post.author.screen_name, &post.id);
        fill_from_page_at(fetcher, post, &url);
    }
}

fn fill_from_page_at(fetcher: &Fetcher, post: &mut ClipPost, url: &str) {
    let Ok(fetched) = fetcher.get(url, xpage::PAGE_MAX, xpage::PAGE_TIMEOUT) else {
        return;
    };
    fill_from_html(post, &String::from_utf8_lossy(&fetched.bytes));
}

pub(super) fn fill_from_html(post: &mut ClipPost, html: &str) {
    if post.truncated {
        if let Some(segments) = xpage::whole_text(html, &post.id, &post.segments) {
            post.segments = segments;
            post.truncated = false;
        }
    }
    if let Some(article) = post
        .x_article
        .as_mut()
        .filter(|article| article.body.is_empty())
    {
        if let Some(body) = xpage::article_body(html, &article.preview) {
            article.body = body;
            article.body_saved_at = Some(now_rfc3339());
        }
    }
}

/// `commit_item` for the other kinds of clip: `added`, `updated` or `duplicate`.
pub(super) fn commit_clip(
    path: &Path,
    roots: &[String],
    item: ClipItem,
    replace: bool,
    written: &[PathBuf],
) -> Result<&'static str, String> {
    Ok(match commit_item(path, roots, item, replace, written)? {
        Committed::Added => "added",
        Committed::Replaced => "updated",
        Committed::Duplicate => "duplicate",
    })
}

/// Puts a clip into clips.json under the lock. A new clip goes to the top; one taken again keeps
/// its place and ♥, and its old files go to the recycle bin.
fn commit_item(
    path: &Path,
    roots: &[String],
    mut item: ClipItem,
    replace: bool,
    written: &[PathBuf],
) -> Result<Committed, String> {
    let _guard = CLIP_WRITE_LOCK
        .lock()
        .map_err(|_| "failed to lock clip collection writes".to_string())?;
    let mut fresh = match load_clip_collection(path, roots) {
        Ok(fresh) => fresh,
        Err(error) => {
            remove_files(written);
            return Err(error);
        }
    };
    let existing = fresh
        .file
        .items
        .iter()
        .position(|entry| entry.id == item.id);
    let (status, old) = match existing {
        Some(index)
            if !replace
                && !((item.kind == ClipKind::Post || failed_x_link(&item))
                    && failed_x_link(&fresh.file.items[index])) =>
        {
            remove_files(written);
            return Ok(Committed::Duplicate);
        }
        Some(index) => {
            item.favorite = fresh.file.items[index].favorite;
            // A failed retry must not replace a saved post (and its media) with a bare link.
            if item.kind == ClipKind::Link && fresh.file.items[index].post.is_some() {
                remove_files(written);
                return Err(
                    "再取得できなかったため、保存済みのポストをそのまま残しました。".into(),
                );
            }
            // A successful retry must still have text to pair with an existing translation.
            if let Some(text) = fresh.file.items[index]
                .post
                .as_ref()
                .and_then(|post| post.translation.as_ref())
            {
                let Some(post) = item
                    .post
                    .as_mut()
                    .filter(|post| !post.plain_text().trim().is_empty())
                else {
                    remove_files(written);
                    return Err("再取得に失敗したため、元のポストと翻訳を残しました。".into());
                };
                post.translation = Some(text.clone());
            }
            // v1.8.1 X1: an X article's brought body stays when the post is taken again (X
            // itself never gives it), and so do its pictures.
            if let Some(old) = fresh.file.items[index]
                .post
                .as_ref()
                .and_then(|p| p.x_article.as_ref())
                .filter(|a| a.translation.is_some())
            {
                let Some(article) = item
                    .post
                    .as_mut()
                    .and_then(|p| p.x_article.as_mut())
                    .filter(|a| a.url == old.url && (!a.url.is_empty() || a.title == old.title))
                else {
                    remove_files(written);
                    return Err(
                        "同じ記事を確認できなかったため、元の記事と翻訳を残しました。".into(),
                    );
                };
                article.translation = old.translation.clone();
            }
            carry_x_article_body(&mut fresh.file.items[index], &mut item);
            if let Some((before, after)) = fresh.file.items[index]
                .post
                .as_ref()
                .zip(item.post.as_ref())
            {
                if loses_saved_content(before, after) {
                    remove_files(written);
                    return Err(
                        "本文や画像・動画の一部を再取得できなかったため、元のポストを残しました。"
                            .into(),
                    );
                }
            }
            let old = std::mem::replace(&mut fresh.file.items[index], item);
            (Committed::Replaced, Some(old))
        }
        None => {
            fresh.file.items.insert(0, item);
            (Committed::Added, None)
        }
    };
    if let Err(error) = save_clip_collection(&fresh.dir, &fresh.file) {
        remove_files(written);
        return Err(error);
    }
    if let Some(old) = old {
        recycle_clip_media(&fresh.dir, &old);
    }
    Ok(status)
}

pub(super) fn remove_files(paths: &[PathBuf]) {
    for path in paths {
        let _ = fs::remove_file(path);
    }
}

/// The collection's `media` folder, made again if it was removed. A link or junction is refused.
pub(super) fn media_dir(dir: &Path) -> Result<PathBuf, FetchError> {
    let media = dir.join(CLIPS_MEDIA_DIR);
    match fs::symlink_metadata(&media) {
        Ok(metadata) => {
            if is_blocked_reparse_point(&media, &metadata) || !metadata.is_dir() {
                return Err(FetchError::Other(
                    "the media folder of the collection is not a plain folder".to_string(),
                ));
            }
        }
        Err(_) => {
            fs::create_dir(&media).map_err(|error| {
                FetchError::Other(format!("failed to create the media folder: {error}"))
            })?;
        }
    }
    Ok(media)
}

fn collect_media<'a>(post: &'a mut ClipPost, out: &mut Vec<&'a mut ClipMedia>) {
    if let Some(avatar) = post.author.avatar.as_mut() {
        out.push(avatar);
    }
    out.extend(post.media.iter_mut());
    if let Some(card) = post.card.as_mut() {
        if let Some(image) = card.image.as_mut() {
            out.push(image);
        }
    }
    if let Some(article) = post.x_article.as_mut() {
        if let Some(cover) = article.cover.as_mut() {
            out.push(cover);
        }
        // v1.8.1 X4: the body's pictures and videos (read from the post's page) are saved with
        // the post's media; the videos count toward the post's 100MB. (A body brought by the
        // bookmark is put into the clip after this, with its pictures already saved.)
        out.extend(
            article
                .body
                .iter_mut()
                .filter_map(|block| block.image.as_mut()),
        );
    }
    if let Some(quoted) = post.quoted.as_mut() {
        collect_media(quoted, out);
    }
}

fn is_video(media: &ClipMedia) -> bool {
    matches!(media.kind, ClipMediaKind::Video | ClipMediaKind::Gif)
}

/// Saves a post's pictures (a picture that cannot be read is left out) and, unless they are over
/// 100MB together, its videos. Returns the videos' size when they were left out for that.
fn save_item_media(
    fetcher: &Fetcher,
    dir: &Path,
    item: &mut ClipItem,
    allow_large_video: bool,
    written: &mut Vec<PathBuf>,
) -> Result<Option<u64>, FetchError> {
    let media_dir = media_dir(dir)?;
    let stamp = unique_stamp();
    let prefix = format!("{}-{stamp}", item.id);
    let Some(post) = item.post.as_mut() else {
        return Ok(None);
    };
    let mut all = Vec::new();
    collect_media(post, &mut all);

    // Videos first: how large are they together?
    let mut video_total = 0u64;
    for media in all.iter_mut().filter(|media| is_video(media)) {
        let size = match fetcher.content_length(&media.remote_url, HEAD_TIMEOUT) {
            Ok(size) => size,
            Err(FetchError::Cancelled) => return Err(FetchError::Cancelled),
            Err(_) => None,
        };
        media.remote_bytes = size;
        video_total = video_total.saturating_add(size.unwrap_or(0));
    }
    let save_videos = allow_large_video || video_total <= POST_VIDEO_LIMIT;
    // v1.8.0 E1 (H-4): a size the site did not tell (or told wrong) does not get past the limit:
    // unless the larger videos were asked for, what is written stays within it.
    let mut video_budget = if allow_large_video {
        u64::MAX
    } else {
        POST_VIDEO_LIMIT
    };

    for (index, media) in all.into_iter().enumerate() {
        let stem = format!("{prefix}-{}", index + 1);
        if is_video(media) {
            if let Some(poster_url) = media.poster_url.clone() {
                let name = format!("{stem}p.{}", x::extension_of(&poster_url, "jpg"));
                if let Some(bytes) = fetch_file(
                    fetcher,
                    &poster_url,
                    &media_dir,
                    &name,
                    IMAGE_MAX,
                    IMAGE_TIMEOUT,
                    written,
                )? {
                    media.poster = Some(name);
                    media.bytes += bytes;
                }
            }
            if save_videos && video_budget > 0 {
                let name = format!("{stem}.mp4");
                let url = media.remote_url.clone();
                if let Some(bytes) = fetch_file(
                    fetcher,
                    &url,
                    &media_dir,
                    &name,
                    VIDEO_MAX.min(video_budget),
                    VIDEO_TIMEOUT,
                    written,
                )? {
                    video_budget = video_budget.saturating_sub(bytes);
                    media.file = Some(name);
                    media.bytes += bytes;
                }
            }
        } else {
            let url = media.remote_url.clone();
            let name = format!("{stem}.{}", x::extension_of(&url, "jpg"));
            if let Some(bytes) = fetch_file(
                fetcher,
                &url,
                &media_dir,
                &name,
                IMAGE_MAX,
                IMAGE_TIMEOUT,
                written,
            )? {
                media.file = Some(name);
                media.bytes = bytes;
            }
        }
    }
    Ok((!save_videos).then_some(video_total))
}

// A public embed can succeed while one or more media requests fail, or the
// page contains only a thumbnail. Do not recycle the better local copy.
fn loses_saved_content(before: &ClipPost, after: &ClipPost) -> bool {
    fn saved(post: &ClipPost) -> [usize; 3] {
        let mut counts = [0; 3];
        for media in post.media.iter().chain(post.x_article.iter().flat_map(|a| {
            a.cover
                .iter()
                .chain(a.body.iter().filter_map(|b| b.image.as_ref()))
        })) {
            if is_video(media) {
                counts[1] += usize::from(media.file.is_some());
                counts[2] += usize::from(media.poster.is_some());
            } else {
                counts[0] += usize::from(media.file.is_some());
            }
        }
        counts
    }
    if saved(before)
        .into_iter()
        .zip(saved(after))
        .any(|(old, new)| old > new)
    {
        return true;
    }
    if before
        .x_article
        .as_ref()
        .is_some_and(|a| !a.body.is_empty())
        && after.x_article.as_ref().is_none_or(|a| a.body.is_empty())
    {
        return true;
    }
    match (before.quoted.as_ref(), after.quoted.as_ref()) {
        (Some(old), Some(new)) => loses_saved_content(old, new),
        (Some(old), None) => saved(old) != [0; 3],
        _ => false,
    }
}

/// v1.8.1 X1: moves the brought body of an X article from the clip taken before into the one
/// taken again (same article, none brought in the new one), so its pictures are not recycled.
fn carry_x_article_body(old: &mut ClipItem, new: &mut ClipItem) {
    // v1.8.1 X2: a long post's whole text (from the bookmark) stays too: X gives only its first
    // part again.
    if let (Some(old_post), Some(new_post)) = (old.post.as_ref(), new.post.as_mut()) {
        if new_post.truncated
            && !old_post.truncated
            && x::segments_length(&old_post.segments) > x::segments_length(&new_post.segments)
        {
            new_post.segments = old_post.segments.clone();
            new_post.truncated = false;
        }
    }
    let old_article = old.post.as_mut().and_then(|post| post.x_article.as_mut());
    let new_article = new.post.as_mut().and_then(|post| post.x_article.as_mut());
    if let (Some(old_article), Some(new_article)) = (old_article, new_article) {
        if new_article.body.is_empty() && old_article.url == new_article.url {
            new_article.body = std::mem::take(&mut old_article.body);
            new_article.body_saved_at = old_article.body_saved_at.take();
        }
    }
}

/// One file into `media`. Ok(None) when it could not be read (the clip is kept without it);
/// Err only when stopped.
pub(super) fn fetch_file(
    fetcher: &Fetcher,
    url: &str,
    media_dir: &Path,
    name: &str,
    max_bytes: u64,
    timeout: Duration,
    written: &mut Vec<PathBuf>,
) -> Result<Option<u64>, FetchError> {
    if !is_safe_media_name(name) {
        return Ok(None);
    }
    let destination = media_dir.join(name);
    match fetcher.download(url, &destination, max_bytes, timeout) {
        Ok((bytes, content_type)) => {
            // v1.8.0 E2 (敵対的レビュー M-5): a page or a script that came back instead of the
            // picture or the video is not kept as one.
            if !is_media_response(&content_type, &destination) {
                let _ = fs::remove_file(&destination);
                return Ok(None);
            }
            written.push(destination);
            Ok(Some(bytes))
        }
        Err(FetchError::Cancelled) => Err(FetchError::Cancelled),
        Err(_) => Ok(None),
    }
}

/// A saved media file is kept when the server called it a picture, a video or plain bytes (not
/// an SVG, which can carry a script), and it does not begin like a page (`<`).
pub(super) fn is_media_response(content_type: &str, saved: &Path) -> bool {
    let kind = content_type
        .split(';')
        .next()
        .unwrap_or_default()
        .trim()
        .to_ascii_lowercase();
    let named_media = (kind.starts_with("image/") && !kind.starts_with("image/svg"))
        || kind.starts_with("video/")
        || kind == "application/octet-stream"
        || kind == "binary/octet-stream";
    if !named_media {
        return false;
    }
    let mut head = [0u8; 64];
    let read = fs::File::open(saved)
        .and_then(|mut file| std::io::Read::read(&mut file, &mut head))
        .unwrap_or(0);
    head[..read]
        .iter()
        .find(|byte| !byte.is_ascii_whitespace())
        .is_none_or(|first| *first != b'<')
}

pub(super) fn save_clip_videos_for_roots(
    path: &Path,
    id: &str,
    roots: &[String],
    fetcher: Fetcher,
) -> Result<ClipImportResponse, String> {
    let loaded = load_clip_collection(path, roots)?;
    let dir = loaded.dir.clone();
    let mut item = loaded
        .file
        .items
        .iter()
        .find(|item| item.id == id)
        .cloned()
        .ok_or_else(|| "the clip is no longer in the collection".to_string())?;
    drop(loaded);
    let media_dir = media_dir(&dir).map_err(|error| error.to_string())?;
    let stamp = unique_stamp();
    let mut written = Vec::new();
    // v1.8.0 E2 (敵対的レビュー M-5): what was saved, by its place among the clip's media, so it is
    // put into the clip as it is when the saving ends (not over changes made meanwhile).
    let mut saved: Vec<(usize, String, String, u64)> = Vec::new();
    if let Some(post) = item.post.as_mut() {
        let mut all = Vec::new();
        collect_media(post, &mut all);
        for (index, media) in all.into_iter().enumerate() {
            if !is_video(media) || media.file.is_some() || media.remote_url.is_empty() {
                continue;
            }
            let name = format!("{id}-{stamp}-v{}.mp4", index + 1);
            let url = media.remote_url.clone();
            match fetch_file(
                &fetcher,
                &url,
                &media_dir,
                &name,
                VIDEO_MAX,
                VIDEO_TIMEOUT,
                &mut written,
            ) {
                Ok(Some(bytes)) => {
                    saved.push((index, url, name, bytes));
                }
                Ok(None) => {}
                Err(_) => {
                    remove_files(&written);
                    return Ok(response(
                        "cancelled",
                        Some(id.to_string()),
                        None,
                        None,
                        load_clip_collection(path, roots)?.into_response()?,
                    ));
                }
            }
        }
    }
    if saved.is_empty() {
        return Ok(response(
            "failed",
            Some(id.to_string()),
            Some("動画を保存できませんでした".to_string()),
            None,
            load_clip_collection(path, roots)?.into_response()?,
        ));
    }
    {
        let _guard = CLIP_WRITE_LOCK
            .lock()
            .map_err(|_| "failed to lock clip collection writes".to_string())?;
        let mut fresh = load_clip_collection(path, roots)?;
        let Some(index) = fresh.file.items.iter().position(|entry| entry.id == id) else {
            remove_files(&written);
            return Err("the clip is no longer in the collection".to_string());
        };
        let mut placed = 0;
        if let Some(post) = fresh.file.items[index].post.as_mut() {
            let mut all = Vec::new();
            collect_media(post, &mut all);
            for (slot, url, name, bytes) in &saved {
                // Only into the same video, still without a file (another save may have won).
                if let Some(media) = all.get_mut(*slot) {
                    if is_video(media) && media.file.is_none() && media.remote_url == *url {
                        media.file = Some(name.clone());
                        media.bytes += bytes;
                        placed += 1;
                        continue;
                    }
                }
                let _ = fs::remove_file(media_dir.join(name));
            }
        }
        if placed == 0 {
            remove_files(&written);
            return Ok(response(
                "failed",
                Some(id.to_string()),
                Some("動画を保存できませんでした".to_string()),
                None,
                fresh.into_response()?,
            ));
        }
        if let Err(error) = save_clip_collection(&fresh.dir, &fresh.file) {
            remove_files(&written);
            return Err(error);
        }
    }
    Ok(response(
        "updated",
        Some(id.to_string()),
        None,
        None,
        load_clip_collection(path, roots)?.into_response()?,
    ))
}

#[cfg(test)]
mod tests {
    use super::*;

    /// v1.8.1 X1: taking an X article's post again keeps the body brought by the bookmark (and
    /// so its pictures); another article's body is not moved.
    /// v1.8.1 X2: taking a long post again keeps its whole text from the bookmark (X gives only
    /// its first part again).
    #[test]
    fn a_long_post_taken_again_keeps_its_whole_text() {
        let item = |text: &str, truncated: bool| -> ClipItem {
            serde_json::from_str(&format!(
                r#"{{"id":"x-5","kind":"post","url":"https://x.com/a/status/5","savedAt":"2026-12-10T00:00:00Z",
                "post":{{"id":"5","createdAt":"2026-12-09T13:31:33Z","author":{{"name":"a","screenName":"a"}},
                "segments":[{{"kind":"text","text":"{text}"}}],"truncated":{truncated},"media":[]}}}}"#
            ))
            .unwrap()
        };
        let mut old = item("全文の長い本文", false);
        let mut new = item("全文の", true);
        carry_x_article_body(&mut old, &mut new);
        let post = new.post.unwrap();
        assert_eq!(post.segments[0].text, "全文の長い本文");
        assert!(!post.truncated);
        // A post that is not cut keeps what X gives now.
        let mut old = item("前の文", false);
        let mut new = item("直した文", false);
        carry_x_article_body(&mut old, &mut new);
        assert_eq!(new.post.unwrap().segments[0].text, "直した文");
    }

    #[test]
    fn a_post_taken_again_keeps_its_article_body() {
        let item = |article: &str, body: bool| -> ClipItem {
            let body = if body {
                r#","body":[{"kind":"paragraph","text":"本文"},{"kind":"image","image":{"kind":"photo","file":"x-5-a1.jpg","bytes":1,"remoteUrl":"x"}}],"bodySavedAt":"2026-12-12T00:00:00Z""#
            } else {
                ""
            };
            serde_json::from_str(&format!(
                r#"{{"id":"x-5","kind":"post","url":"https://x.com/a/status/5","savedAt":"2026-12-10T00:00:00Z",
                "post":{{"id":"5","createdAt":"2026-12-09T13:31:33Z","author":{{"name":"a","screenName":"a"}},
                "segments":[],"media":[],"xArticle":{{"url":"{article}","title":"T"{body}}}}}}}"#
            ))
            .unwrap()
        };
        let mut old = item("https://x.com/i/article/7", true);
        let mut new = item("https://x.com/i/article/7", false);
        carry_x_article_body(&mut old, &mut new);
        let article = new.post.as_ref().unwrap().x_article.as_ref().unwrap();
        assert_eq!(article.body.len(), 2);
        assert!(article.body_saved_at.is_some());
        // The old clip no longer holds the pictures, so they are not recycled with it.
        assert!(old.media_files().is_empty());

        let mut old = item("https://x.com/i/article/7", true);
        let mut other = item("https://x.com/i/article/8", false);
        carry_x_article_body(&mut old, &mut other);
        assert!(other.post.unwrap().x_article.unwrap().body.is_empty());
        assert_eq!(old.media_files(), ["x-5-a1.jpg"]);
    }

    fn long_post(first_part: &str) -> ClipPost {
        let mut item = post_with(Vec::new());
        let mut post = item.post.take().expect("a post");
        post.id = "77".into();
        post.author.screen_name = "author_demo".into();
        post.segments = vec![ClipSegment {
            kind: ClipSegmentKind::Text,
            text: first_part.into(),
            url: None,
        }];
        post.truncated = true;
        post
    }

    /// v1.8.1 X3: a long post takes its whole text from its own page; a page that does not give
    /// it (an error, a page without the post, a text that is cut there too) leaves the first part.
    #[test]
    fn a_long_post_takes_its_whole_text_from_its_page() {
        use xpage::tests::{long_text, page_html, post_html};
        let answer = |body: &str| {
            format!(
                "HTTP/1.1 200 OK\r\nContent-Type: text/html; charset=utf-8\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}",
                body.len()
            )
        };
        let first_part = "長い文の始まりです。ここまでが、はじめの部分。…";
        let whole = page_html(&[post_html("author_demo", "77", &long_text(), "")]);
        let cut = page_html(&[post_html(
            "author_demo",
            "77",
            "<span>長い文の始まりです。ここまでが、はじめの部分。まだ続きが</span> <button type=\"button\">さらに表示</button>",
            "",
        )]);
        let (base, server) = serve(vec![
            answer(&whole),
            "HTTP/1.1 403 Forbidden\r\nContent-Length: 0\r\nConnection: close\r\n\r\n".to_string(),
            answer("<html><body><div id=\"root\"></div></body></html>"),
            answer(&cut),
        ]);
        let fetcher = Fetcher::for_local_tests();
        let url = format!("{base}/author_demo/status/77");

        let mut post = long_post(first_part);
        fill_from_page_at(&fetcher, &mut post, &url);
        assert!(!post.truncated);
        assert_eq!(post.segments.len(), 7);
        assert_eq!(
            post.segments.last().expect("a piece").text,
            " 🚀 最後の一文まで。"
        );

        for _ in 0..3 {
            let mut post = long_post(first_part);
            fill_from_page_at(&fetcher, &mut post, &url);
            assert!(post.truncated);
            assert_eq!(post.segments.len(), 1);
            assert_eq!(post.segments[0].text, first_part);
        }
        server.join().expect("server");

        // A post that is not cut does not ask for its page at all.
        let mut post = long_post("短いポスト");
        post.truncated = false;
        fill_from_page(&fetcher, &mut post);
        assert_eq!(post.segments[0].text, "短いポスト");
    }

    /// v1.8.1 X4: a post that is an X article takes its body from the same page; the body's
    /// pictures and videos are then saved with the post's media.
    #[test]
    fn an_x_article_takes_its_body_from_its_post_s_page() {
        use xpage::tests::{article_body_html, article_page};
        let page = article_page(&article_body_html());
        let (base, server) = serve(vec![format!(
            "HTTP/1.1 200 OK\r\nContent-Type: text/html; charset=utf-8\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{page}",
            page.len()
        )]);
        let mut post = long_post("記事へのリンク");
        post.truncated = false;
        post.x_article = Some(ClipXArticle {
            url: "https://x.com/i/article/5".into(),
            title: "題名".into(),
            preview: "はじめの段落です。この記事は".into(),
            cover: None,
            body: Vec::new(),
            body_saved_at: None,
            translation: None,
        });
        fill_from_page_at(
            &Fetcher::for_local_tests(),
            &mut post,
            &format!("{base}/author_demo/status/77"),
        );
        server.join().expect("server");
        // The post's own text is not touched (it was not cut).
        assert_eq!(post.segments[0].text, "記事へのリンク");
        let article = post.x_article.as_mut().expect("the article");
        assert_eq!(article.body.len(), 14);
        assert!(article.body_saved_at.is_some());
        // The body's picture and video are among the post's media to save.
        let mut all = Vec::new();
        collect_media(&mut post, &mut all);
        let urls: Vec<&str> = all.iter().map(|media| media.remote_url.as_str()).collect();
        assert_eq!(
            urls,
            [
                "https://pbs.twimg.com/media/HZR6n3ZaYAAOPGD?format=jpg&name=large",
                "https://video.twimg.com/amplify_video/1/vid/avc1/1136x914/a.mp4?tag=29"
            ]
        );
    }

    /// v1.8.1 X3: the real check of a long post (it goes to X, so it only runs when asked):
    /// `LL_LONG_POST_URL=<a long post> cargo test --manifest-path src-tauri/Cargo.toml
    /// reads_a_real_long_post -- --ignored --nocapture`. It prints the lengths only, not the text.
    #[test]
    #[ignore]
    fn reads_a_real_long_post() {
        let url = std::env::var("LL_LONG_POST_URL").expect("LL_LONG_POST_URL");
        let id = x::post_id_from_url(&url).expect("a post link");
        let fetcher = Fetcher::new();
        let value: Value = serde_json::from_slice(
            &fetcher
                .get(&x::syndication_url(&id), POST_JSON_MAX, JSON_TIMEOUT)
                .expect("the embed endpoint")
                .bytes,
        )
        .expect("json");
        let mut post = x::parse_post(&value, true).expect("a post");
        let before = x::segments_length(&post.segments);
        let was_cut = post.truncated;
        fill_from_page(&fetcher, &mut post);
        let after = x::segments_length(&post.segments);
        println!(
            "long post: cut by the embed endpoint {was_cut}, {before} -> {after} letters, still cut {}",
            post.truncated
        );
        assert!(
            was_cut,
            "the embed endpoint did not cut this post; choose a longer one"
        );
        assert!(
            !post.truncated && after > before,
            "the page did not give the whole text"
        );
    }

    #[cfg(windows)]
    #[test]
    fn public_page_fallback_is_only_for_recoverable_failures_or_missing_text() {
        for err in [
            FetchError::Cancelled,
            FetchError::TooLarge,
            FetchError::Status(404),
            FetchError::Status(401),
            FetchError::Status(429),
        ] {
            assert!(!needs_webview(&Err(err)));
        }
        assert!(needs_webview(&Err(FetchError::Status(403))));
        assert!(!needs_webview(&Ok(post_with(vec![]).post.unwrap())));
        assert!(needs_webview(&Ok(long_post("first lines"))));
    }

    #[cfg(windows)]
    #[test]
    fn retrying_a_failed_link_preserves_its_position_and_cannot_overwrite_a_completed_post() {
        let temp = tempfile::tempdir().unwrap();
        let root = fs::canonicalize(temp.path()).unwrap();
        let roots = vec![path_for_response(&root)];
        let entry = create_clip_collection_for_roots(&root, "Retry", &roots).unwrap();
        let path = PathBuf::from(entry.path);
        let post = post_with(vec![]);
        let mut failed = post.clone();
        failed.kind = ClipKind::Link;
        failed.post = None;
        failed.failure = Some(FAILURE_TEXT.into());
        failed.favorite = true;
        let mut another = post.clone();
        another.id = "x-8".into();
        commit_item(&path, &roots, failed.clone(), false, &[]).unwrap();
        commit_item(&path, &roots, another, false, &[]).unwrap();
        assert!(matches!(
            commit_item(&path, &roots, post, false, &[]),
            Ok(Committed::Replaced)
        ));
        assert!(matches!(
            commit_item(&path, &roots, failed, false, &[]),
            Ok(Committed::Duplicate)
        ));
        let read = read_clip_collection_for_roots(&path, &roots).unwrap();
        assert_eq!(read.items.len(), 2);
        assert!(read.items[1].favorite && read.items[1].post.is_some());
        let result = import_clip_for_roots(
            &path,
            "https://x.com/a/status/9",
            ImportOptions::default(),
            &roots,
            Fetcher::for_local_tests(),
        )
        .unwrap();
        assert_eq!(result.status, "duplicate");
    }

    // Opt-in live check. A new, disposable collection goes through the same save
    // and reload path as the UI. Never print post text or touch the user's library.
    #[cfg(windows)]
    #[test]
    #[ignore]
    fn public_x_import_roundtrip() {
        let url = std::env::var("LL_X_URL").expect("LL_X_URL");
        let id = x::post_id_from_url(&url).expect("public post link");
        let temp = tempfile::tempdir().unwrap();
        let root = fs::canonicalize(temp.path()).unwrap();
        let roots = vec![path_for_response(&root)];
        let entry = create_clip_collection_for_roots(&root, "Probe", &roots).unwrap();
        let path = PathBuf::from(entry.path);
        let response = import_clip_for_roots(
            &path,
            &url,
            ImportOptions::default(),
            &roots,
            Fetcher::new(),
        )
        .unwrap();
        assert_eq!(response.status, "added", "{:?}", response.message);
        let read = read_clip_collection_for_roots(&path, &roots).unwrap();
        assert_eq!(read.items.len(), 1);
        let item = &read.items[0];
        assert_eq!(item.id, format!("x-{id}"));
        let post = item.post.as_ref().unwrap();
        let article = post.x_article.as_ref();
        let body = article.map(|a| a.body.as_slice()).unwrap_or_default();
        let letters: usize = body.iter().map(|b| b.text.chars().count()).sum();
        let cover = article
            .and_then(|a| a.cover.as_ref())
            .and_then(|m| m.file.as_ref())
            .is_some();
        let media = post
            .media
            .iter()
            .chain(body.iter().filter_map(|b| b.image.as_ref()));
        let photos = media
            .clone()
            .filter(|m| m.kind == ClipMediaKind::Photo && m.file.is_some())
            .count();
        let videos = media
            .clone()
            .filter(|m| is_video(m) && m.file.is_some())
            .count();
        let posters = media.clone().filter(|m| m.poster.is_some()).count();
        let skipped = response.skipped_video_bytes.unwrap_or_default();
        let total_videos = media.filter(|m| is_video(m)).count();
        println!("Video count={total_videos} skipped_bytes={skipped}");
        println!("Saved and reloaded: post={} truncated={} cover={cover} blocks={} letters={letters} photos={photos} videos={videos} posters={posters} bytes={}",x::segments_length(&post.segments),post.truncated,body.len(),read.media_bytes);
        for file in item.media_files() {
            use std::io::Read;
            let path = path.join(CLIPS_MEDIA_DIR).join(file);
            let mut head = [0u8; 12];
            fs::File::open(&path)
                .unwrap()
                .read_exact(&mut head)
                .unwrap();
            if path.extension().is_some_and(|s| s == "mp4") {
                assert_eq!(&head[4..8], b"ftyp");
                assert!(fs::metadata(&path).unwrap().len() > 1024);
            } else {
                assert!(
                    head.starts_with(&[0xff, 0xd8])
                        || head.starts_with(b"\x89PNG")
                        || head.starts_with(b"GIF")
                        || head.starts_with(b"RIFF")
                        || &head[4..8] == b"ftyp"
                );
            }
        }
        if let Ok(require) = std::env::var("LL_X_EXPECT") {
            for expected in require.split(',').filter(|s| !s.is_empty()) {
                match expected {
                    "article" => assert!(!body.is_empty()),
                    "cover" => assert!(cover),
                    "long" => assert!(!post.truncated && x::segments_length(&post.segments) > 280),
                    "photo" => assert!(photos > 0),
                    "photos4" => assert_eq!(photos, 4),
                    "large" => {
                        assert!(skipped > POST_VIDEO_LIMIT);
                        assert_eq!(videos, 0);
                        assert!(total_videos > 0);
                        assert_eq!(posters, total_videos);
                    }
                    "video" => assert!(videos > 0 && posters > 0),
                    _ => panic!("unknown check"),
                }
            }
        }
    }

    /// v1.8.1 X4: the real check of an X article (it goes to X, so it only runs when asked):
    /// `LL_X_ARTICLE_URL=<an article's post> cargo test --manifest-path src-tauri/Cargo.toml
    /// reads_a_real_x_article -- --ignored --nocapture`. It prints counts only, not the text, and
    /// saves nothing (the pictures and videos are not fetched).
    #[test]
    #[ignore]
    fn reads_a_real_x_article() {
        let url = std::env::var("LL_X_ARTICLE_URL").expect("LL_X_ARTICLE_URL");
        let id = x::post_id_from_url(&url).expect("a post link");
        let fetcher = Fetcher::new();
        let value: Value = serde_json::from_slice(
            &fetcher
                .get(&x::syndication_url(&id), POST_JSON_MAX, JSON_TIMEOUT)
                .expect("the embed endpoint")
                .bytes,
        )
        .expect("json");
        let mut post = x::parse_post(&value, true).expect("a post");
        assert!(post.x_article.is_some(), "this post is not an X article");
        fill_from_page(&fetcher, &mut post);
        let body = &post.x_article.as_ref().expect("the article").body;
        let count = |kind: &str| body.iter().filter(|block| block.kind == kind).count();
        let letters: usize = body.iter().map(|block| block.text.chars().count()).sum();
        println!(
            "x article: {} blocks, {} paragraphs, {} headings, {} list items, {} pictures, {} videos, {letters} letters",
            body.len(),
            count("paragraph"),
            count("heading") + count("subheading"),
            count("item") + count("numbered"),
            count("image"),
            count("video"),
        );
        assert!(!body.is_empty(), "the page did not give the body");
    }

    /// v1.8.1 X3: what X answers for the page of `LL_LONG_POST_URL`, when the check above fails
    /// (numbers and yes/no only, nothing of the page): `cargo test --manifest-path
    /// src-tauri/Cargo.toml reports_a_real_post_page -- --ignored --nocapture`.
    #[test]
    #[ignore]
    fn reports_a_real_post_page() {
        let url = std::env::var("LL_LONG_POST_URL").expect("LL_LONG_POST_URL");
        let id = x::post_id_from_url(&url).expect("a post link");
        match Fetcher::new().get(&url, xpage::PAGE_MAX, xpage::PAGE_TIMEOUT) {
            Err(error) => println!("post page: failed ({error})"),
            Ok(fetched) => {
                let html = String::from_utf8_lossy(&fetched.bytes);
                println!(
                    "post page: host {:?}, {} bytes, type {:?}, <article {}, text class {}, id links {}, 「さらに表示」 buttons {}, sign-in page {}, whole text {}",
                    fetched.url.host_str(),
                    fetched.bytes.len(),
                    fetched.content_type,
                    html.matches("<article").count(),
                    html.matches("whitespace-pre-wrap").count(),
                    html.matches(&format!("/status/{id}\"")).count(),
                    html.matches("</button>").count(),
                    fetched.url.path().contains("/flow/") || fetched.url.path().contains("login"),
                    xpage::whole_text(&html, &id, &[]).map_or(0, |segments| x::segments_length(&segments)),
                );
            }
        }
    }

    #[test]
    fn a_page_that_came_back_instead_of_the_media_is_not_kept() {
        // v1.8.0 E2 (敵対的レビュー M-5).
        let dir = std::env::temp_dir().join(format!(
            "life-launcher-media-kind-{}-{}",
            std::process::id(),
            unique_stamp()
        ));
        fs::create_dir_all(&dir).unwrap();
        let picture = dir.join("a.jpg");
        fs::write(&picture, [0xff, 0xd8, 0xff, 0xe0]).unwrap();
        let page = dir.join("b.jpg");
        fs::write(&page, b"  <!doctype html><title>login</title>").unwrap();
        assert!(is_media_response("image/jpeg", &picture));
        assert!(is_media_response("video/mp4; codecs=avc1", &picture));
        assert!(is_media_response("application/octet-stream", &picture));
        assert!(!is_media_response("text/html; charset=utf-8", &picture));
        assert!(!is_media_response("image/svg+xml", &picture));
        assert!(!is_media_response("image/jpeg", &page));
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn stamps_and_links_are_safe_for_file_names() {
        let stamp = unique_stamp();
        assert!(is_safe_media_name(&format!("x-1-{stamp}-1.jpg")));
        assert_ne!(stamp, unique_stamp());
        assert_eq!(radix36(0), "0");
        assert_eq!(radix36(35), "z");
        assert_eq!(radix36(36), "10");
        assert_eq!(
            plain_link(" https://x.com/a/status/1?s=20#x "),
            "https://x.com/a/status/1"
        );
        let now = now_rfc3339();
        assert!(now.ends_with('Z') && now.len() == 20, "{now}");
    }

    #[test]
    fn collects_every_picture_of_a_post_and_its_quote() {
        let photo = |url: &str| ClipMedia {
            kind: ClipMediaKind::Photo,
            file: None,
            poster: None,
            width: 1,
            height: 1,
            bytes: 0,
            remote_url: url.to_string(),
            remote_bytes: None,
            poster_url: None,
            alt: None,
            duration_ms: None,
        };
        let mut quoted = ClipPost {
            id: "1".into(),
            created_at: String::new(),
            author: ClipAuthor {
                name: "q".into(),
                screen_name: "q".into(),
                verified: false,
                avatar: Some(photo("qa")),
            },
            segments: Vec::new(),
            translation: None,
            truncated: false,
            media: vec![photo("q1")],
            metrics: ClipMetrics::default(),
            quoted: None,
            reply_to: None,
            poll: None,
            card: None,
            x_article: None,
        };
        let mut post = quoted.clone();
        post.author.avatar = Some(photo("a"));
        post.media = vec![photo("m1"), photo("m2")];
        post.card = Some(ClipLinkCard {
            url: "u".into(),
            title: "t".into(),
            description: String::new(),
            domain: String::new(),
            image: Some(photo("c")),
        });
        quoted.media.clear();
        post.quoted = Some(Box::new(ClipPost {
            media: vec![photo("q1")],
            ..quoted
        }));
        let mut all = Vec::new();
        collect_media(&mut post, &mut all);
        let urls: Vec<_> = all.iter().map(|media| media.remote_url.clone()).collect();
        assert_eq!(urls, ["a", "m1", "m2", "c", "qa", "q1"]);
    }

    fn serve(answers: Vec<String>) -> (String, std::thread::JoinHandle<()>) {
        use std::io::{BufRead, BufReader};
        let listener = std::net::TcpListener::bind("127.0.0.1:0").expect("bind");
        let port = listener.local_addr().expect("address").port();
        let handle = std::thread::spawn(move || {
            for answer in answers {
                let (mut stream, _) = listener.accept().expect("accept");
                let mut reader = BufReader::new(stream.try_clone().expect("clone"));
                let mut line = String::new();
                while reader
                    .read_line(&mut line)
                    .map(|read| read > 2)
                    .unwrap_or(false)
                {
                    line.clear();
                }
                let _ = stream.write_all(answer.as_bytes());
            }
        });
        (format!("http://127.0.0.1:{port}"), handle)
    }

    fn post_with(media: Vec<ClipMedia>) -> ClipItem {
        ClipItem {
            id: "x-9".into(),
            kind: ClipKind::Post,
            url: "https://x.com/a/status/9".into(),
            saved_at: now_rfc3339(),
            favorite: false,
            post: Some(ClipPost {
                id: "9".into(),
                created_at: String::new(),
                author: ClipAuthor {
                    name: "a".into(),
                    screen_name: "a".into(),
                    verified: false,
                    avatar: None,
                },
                segments: Vec::new(),
                translation: None,
                truncated: false,
                media,
                metrics: ClipMetrics::default(),
                quoted: None,
                reply_to: None,
                poll: None,
                card: None,
                x_article: None,
            }),
            article: None,
            failure: None,
        }
    }

    #[test]
    fn a_thumbnail_only_retry_does_not_discard_saved_media() {
        let video: ClipMedia =
            serde_json::from_str(r#"{"kind":"video","file":"movie.mp4","poster":"poster.jpg"}"#)
                .unwrap();
        let photo: ClipMedia =
            serde_json::from_str(r#"{"kind":"photo","file":"picture.jpg"}"#).unwrap();
        let post = post_with(vec![video, photo]).post.unwrap();
        let mut retry = post.clone();
        assert!(!loses_saved_content(&post, &retry));
        retry.media[0].file = None;
        assert!(loses_saved_content(&post, &retry));
        retry.media[0].file = Some("new.mp4".into());
        retry.media.pop();
        assert!(loses_saved_content(&post, &retry));
    }

    #[test]
    fn saves_pictures_and_leaves_videos_over_100mb_with_their_first_frame() {
        let png = "HTTP/1.1 200 OK\r\nContent-Type: image/png\r\nContent-Length: 4\r\nConnection: close\r\n\r\nPNG!";
        let big = format!(
            "HTTP/1.1 200 OK\r\nContent-Type: video/mp4\r\nContent-Length: {}\r\nConnection: close\r\n\r\n",
            POST_VIDEO_LIMIT + 1
        );
        // HEAD of the video, then the photo, then the first frame.
        let (base, handle) = serve(vec![big, png.to_string(), png.to_string()]);
        let dir = std::env::temp_dir().join(format!(
            "life-launcher-clip-import-{}-{}",
            std::process::id(),
            TEMP_FILE_COUNTER.fetch_add(1, Ordering::Relaxed)
        ));
        fs::create_dir_all(dir.join(CLIPS_MEDIA_DIR)).unwrap();
        let photo = ClipMedia {
            kind: ClipMediaKind::Photo,
            file: None,
            poster: None,
            width: 2,
            height: 2,
            bytes: 0,
            remote_url: format!("{base}/p.png"),
            remote_bytes: None,
            poster_url: None,
            alt: None,
            duration_ms: None,
        };
        let video = ClipMedia {
            kind: ClipMediaKind::Video,
            remote_url: format!("{base}/v.mp4"),
            poster_url: Some(format!("{base}/f.png")),
            ..photo.clone()
        };
        let mut item = post_with(vec![video, photo]);
        let mut written = Vec::new();
        let skipped = save_item_media(
            &Fetcher::for_local_tests(),
            &dir,
            &mut item,
            false,
            &mut written,
        )
        .expect("save media");
        assert_eq!(skipped, Some(POST_VIDEO_LIMIT + 1));
        let media = &item.post.as_ref().unwrap().media;
        assert!(media[0].file.is_none(), "the video is not saved");
        assert_eq!(media[0].remote_bytes, Some(POST_VIDEO_LIMIT + 1));
        let poster = media[0].poster.as_ref().expect("the first frame is saved");
        assert!(poster.ends_with("p.png") && is_safe_media_name(poster));
        assert_eq!(media[1].bytes, 4);
        assert_eq!(written.len(), 2);
        assert_eq!(item.media_bytes(), 8);
        handle.join().unwrap();
        fs::remove_dir_all(dir).unwrap();
    }

    #[cfg(windows)]
    #[cfg(windows)]
    #[test]
    fn article_translation_roundtrip_reimport_and_conflict() {
        let temp = tempfile::tempdir().unwrap();
        let root = fs::canonicalize(temp.path()).unwrap();
        let roots = vec![path_for_response(&root)];
        let entry = create_clip_collection_for_roots(&root, "TranslatedArticle", &roots).unwrap();
        let path = PathBuf::from(entry.path);
        let mut original = post_with(vec![]);
        let post = original.post.as_mut().unwrap();
        post.x_article = Some(
            serde_json::from_value(serde_json::json!({
                "url":"https://x.com/i/article/123","title":"Original title",
                "body":[{"kind":"paragraph","text":"Original body"}],"bodySavedAt":"v1"
            }))
            .unwrap(),
        );
        commit_item(&path, &roots, original.clone(), false, &[]).unwrap();
        let save = |expected: Option<&str>, value: Option<&str>, stamp: &str| {
            let translated = |text: &str| serde_json::json!({"text":text,"title":"訳した題名"});
            let edit=serde_json::from_value(serde_json::json!({
                "type":"articleTranslation","id":"x-9","url":"https://x.com/i/article/123",
                "bodySavedAt":stamp,"expected":expected.map(translated),"value":value.map(translated),
            })).unwrap();
            edit_clip_collection_for_roots(&path, edit, &roots)
        };
        assert!(save(None, Some("   "), "v1").is_err());
        let large = "🌱".repeat(100_000);
        assert!(save(None, Some(&format!("{large}x")), "v1").is_err());
        save(None, Some(&large), "v1").unwrap();
        save(Some(&large), Some("記事の訳文"), "v1").unwrap();
        assert!(save(None, Some("古い変更"), "v1").is_err());
        assert!(save(Some("記事の訳文"), None, "v0").is_err());
        let mut wrong = original.clone();
        wrong
            .post
            .as_mut()
            .unwrap()
            .x_article
            .as_mut()
            .unwrap()
            .url
            .push('4');
        assert!(commit_item(&path, &roots, wrong, true, &[]).is_err());
        commit_item(&path, &roots, original.clone(), true, &[]).unwrap();
        let read = read_clip_collection_for_roots(&path, &roots).unwrap();
        let post = read.items[0].post.as_ref().unwrap();
        assert!(post.translation.is_none());
        let a = post.x_article.as_ref().unwrap();
        assert_eq!(a.translation.as_ref().unwrap().text, "記事の訳文");
        assert_eq!(a.body[0].text, "Original body");
        let markdown = fs::read_to_string(path.join(CLIPS_MARKDOWN)).unwrap();
        assert!(markdown.contains("Original body") && !markdown.contains("記事の訳文"));
        let reset = save(Some("記事の訳文"), None, "v1").unwrap();
        assert_eq!(reset.items[0], original);
    }

    #[test]
    fn translation_survives_reimport_and_only_explicit_deletion_removes_it() {
        let dir = std::env::temp_dir().join(format!(
            "life-launcher-translation-{}-{}",
            std::process::id(),
            TEMP_FILE_COUNTER.fetch_add(1, Ordering::Relaxed)
        ));
        fs::create_dir_all(&dir).unwrap();
        let root = fs::canonicalize(dir).unwrap();
        let roots = vec![path_for_response(&root)];
        let entry = create_clip_collection_for_roots(&root, "Translation", &roots).unwrap();
        let path = PathBuf::from(entry.path);
        let mut item = post_with(Vec::new());
        item.post = Some(long_post("original"));
        item.id = "x-77".into();
        commit_item(&path, &roots, item.clone(), false, &[]).unwrap();
        let edit = |expected: Option<&str>, value: Option<&str>| {
            edit_clip_collection_for_roots(
                &path,
                ClipEdit::Translation {
                    id: "x-77".into(),
                    expected: expected.map(str::to_owned),
                    value: value.map(str::to_owned),
                },
                &roots,
            )
        };
        let text = "原文の訳\n二行目";
        assert!(edit(None, Some("  ")).is_err());
        let limit = "🌱".repeat(30_000);
        edit(None, Some(&limit)).unwrap();
        assert!(edit(Some(&limit), Some(&format!("{limit}字"))).is_err());
        edit(Some(&limit), Some(text)).unwrap();
        assert!(edit(None, Some("stale")).is_err());
        commit_item(&path, &roots, item.clone(), true, &[]).unwrap();
        let mut failed = item.clone();
        failed.kind = ClipKind::Link;
        failed.post = None;
        assert!(commit_item(&path, &roots, failed, true, &[]).is_err());
        let read = read_clip_collection_for_roots(&path, &roots).unwrap();
        let post = read.items[0].post.as_ref().unwrap();
        assert_eq!(post.translation.as_deref(), Some(text));
        assert_eq!(post.segments, item.post.as_ref().unwrap().segments);
        edit(Some(text), Some("修正版")).unwrap();
        assert!(edit(Some(text), None).is_err());
        let result = edit(Some("修正版"), None).unwrap();
        assert_eq!(result.items[0], item);
        fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn a_new_clip_goes_on_top_and_taking_it_again_keeps_its_place_and_favorite() {
        let root = std::env::temp_dir().join(format!(
            "life-launcher-clip-commit-{}-{}",
            std::process::id(),
            TEMP_FILE_COUNTER.fetch_add(1, Ordering::Relaxed)
        ));
        fs::create_dir_all(&root).unwrap();
        let root = fs::canonicalize(root).unwrap();
        let roots = vec![path_for_response(&root)];
        let entry = create_clip_collection_for_roots(&root, "Reading", &roots).unwrap();
        let path = PathBuf::from(&entry.path);
        let mut first = post_with(Vec::new());
        first.id = "x-1".into();
        assert!(matches!(
            commit_item(&path, &roots, first.clone(), false, &[]),
            Ok(Committed::Added)
        ));
        assert!(matches!(
            commit_item(&path, &roots, post_with(Vec::new()), false, &[]),
            Ok(Committed::Added)
        ));
        assert!(matches!(
            commit_item(&path, &roots, first.clone(), false, &[]),
            Ok(Committed::Duplicate)
        ));
        edit_clip_collection_for_roots(
            &path,
            ClipEdit::Favorite {
                id: "x-1".into(),
                value: true,
            },
            &roots,
        )
        .unwrap();
        first.url = "https://x.com/a/status/1".into();
        assert!(matches!(
            commit_item(&path, &roots, first, true, &[]),
            Ok(Committed::Replaced)
        ));
        let read = read_clip_collection_for_roots(&path, &roots).unwrap();
        let ids: Vec<_> = read.items.iter().map(|item| item.id.as_str()).collect();
        assert_eq!(ids, ["x-9", "x-1"]);
        assert!(read.items[1].favorite);
        assert_eq!(read.items[1].url, "https://x.com/a/status/1");
        let mut failed = read.items[1].clone();
        failed.kind = ClipKind::Link;
        failed.post = None;
        failed.failure = Some(failure_text(&FetchError::Status(403)).into());
        assert!(failed.failure.as_deref().unwrap().contains("403"));
        assert!(commit_item(&path, &roots, failed, true, &[]).is_err());
        let after = read_clip_collection_for_roots(&path, &roots).unwrap();
        assert_eq!(after.items, read.items);
        fs::remove_dir_all(root).unwrap();
    }
}
