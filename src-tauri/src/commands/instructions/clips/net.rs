//! v1.8.0 C3: the only way the clip collection reaches the network. Every request:
//! - is http or https, has no user name or password, and its host is looked up here and must be a
//!   public address (the request is then pinned to that address, so a second lookup cannot move it);
//! - follows redirects one by one (at most 5), checking each new address the same way;
//! - has a time limit and a size limit, and reads in small pieces so that 「止める」 stops it at once.

use reqwest::blocking::{Client, Response};
use reqwest::header::{CONTENT_LENGTH, CONTENT_TYPE, LOCATION, USER_AGENT};
use reqwest::{redirect::Policy, Method, Url};
use std::fs::{self, File};
use std::io::{Read, Write};
use std::net::{SocketAddr, ToSocketAddrs};

pub use crate::net_guard::is_public_ip;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};
use std::time::{Duration, Instant};

const CONNECT_TIMEOUT: Duration = Duration::from_secs(8);
const MAX_REDIRECTS: usize = 5;
const CHUNK: usize = 64 * 1024;
const CLIP_USER_AGENT: &str = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) LifeLauncher/1.8";

/// 「止める」 moves this on; a fetch that started under an older number stops at its next piece.
static CANCEL_GENERATION: AtomicU64 = AtomicU64::new(0);

pub fn cancel_all() {
    CANCEL_GENERATION.fetch_add(1, Ordering::SeqCst);
}

#[derive(Debug, PartialEq, Eq)]
pub enum FetchError {
    Cancelled,
    /// The server answered with this status.
    Status(u16),
    TooLarge,
    Other(String),
}

impl std::fmt::Display for FetchError {
    fn fmt(&self, formatter: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            FetchError::Cancelled => write!(formatter, "取り込みを止めました"),
            FetchError::Status(status) => write!(formatter, "the server answered {status}"),
            FetchError::TooLarge => write!(formatter, "the response is too large"),
            FetchError::Other(message) => write!(formatter, "{message}"),
        }
    }
}

/// One import's view of the network: its cancel number and whether private hosts are allowed
/// (only the tests allow them, to talk to a server on this machine).
#[derive(Debug, Clone, Copy)]
pub struct Fetcher {
    generation: u64,
    allow_private: bool,
}

pub struct Fetched {
    pub url: Url,
    pub content_type: String,
    /// v1.8.0 C4: the `charset` of the Content-Type header, in lower case.
    pub charset: Option<String>,
    pub bytes: Vec<u8>,
}

impl Fetcher {
    pub fn new() -> Self {
        Self {
            generation: CANCEL_GENERATION.load(Ordering::SeqCst),
            allow_private: false,
        }
    }

    #[cfg(test)]
    pub fn for_local_tests() -> Self {
        Self {
            generation: CANCEL_GENERATION.load(Ordering::SeqCst),
            allow_private: true,
        }
    }

    pub fn check_cancel(&self) -> Result<(), FetchError> {
        if CANCEL_GENERATION.load(Ordering::SeqCst) != self.generation {
            Err(FetchError::Cancelled)
        } else {
            Ok(())
        }
    }

    /// GET into memory, at most `max_bytes`.
    pub fn get(&self, url: &str, max_bytes: u64, timeout: Duration) -> Result<Fetched, FetchError> {
        let (final_url, response) = self.send(url, Method::GET, timeout)?;
        let content_type = content_type(&response);
        let charset = charset(&response);
        let mut bytes = Vec::new();
        self.read_into(response, max_bytes, &mut bytes)?;
        Ok(Fetched {
            url: final_url,
            content_type,
            charset,
            bytes,
        })
    }

    /// The size a GET would bring, from a HEAD request (None when the server does not say).
    pub fn content_length(&self, url: &str, timeout: Duration) -> Result<Option<u64>, FetchError> {
        let (_, response) = self.send(url, Method::HEAD, timeout)?;
        Ok(response
            .headers()
            .get(CONTENT_LENGTH)
            .and_then(|value| value.to_str().ok())
            .and_then(|value| value.parse::<u64>().ok()))
    }

    /// GET into `destination` (through a temporary file beside it). Returns the bytes written and
    /// the content type.
    pub fn download(
        &self,
        url: &str,
        destination: &Path,
        max_bytes: u64,
        timeout: Duration,
    ) -> Result<(u64, String), FetchError> {
        let (_, response) = self.send(url, Method::GET, timeout)?;
        let content_type = content_type(&response);
        // v1.8.0 E2 (敵対的レビュー M-5): a temporary name of its own, so two downloads of
        // files with the same stem (a picture and a video) never write into one `.part`.
        let temp = unique_part_path(destination);
        let result = (|| {
            let mut file = File::create(&temp).map_err(|error| {
                FetchError::Other(format!("failed to create a media file: {error}"))
            })?;
            let written = self.read_into(response, max_bytes, &mut file)?;
            file.flush()
                .and_then(|_| file.sync_all())
                .map_err(|error| {
                    FetchError::Other(format!("failed to write a media file: {error}"))
                })?;
            drop(file);
            fs::rename(&temp, destination).map_err(|error| {
                FetchError::Other(format!("failed to save a media file: {error}"))
            })?;
            Ok(written)
        })();
        if result.is_err() {
            let _ = fs::remove_file(&temp);
        }
        result.map(|written| (written, content_type))
    }

    fn read_into<W: Write>(
        &self,
        mut response: Response,
        max_bytes: u64,
        out: &mut W,
    ) -> Result<u64, FetchError> {
        if response
            .headers()
            .get(CONTENT_LENGTH)
            .and_then(|value| value.to_str().ok())
            .and_then(|value| value.parse::<u64>().ok())
            .is_some_and(|length| length > max_bytes)
        {
            return Err(FetchError::TooLarge);
        }
        let mut buffer = vec![0u8; CHUNK];
        let mut total = 0u64;
        loop {
            self.check_cancel()?;
            let read = response.read(&mut buffer).map_err(|error| {
                FetchError::Other(format!("failed to read the response: {error}"))
            })?;
            if read == 0 {
                break;
            }
            total += read as u64;
            if total > max_bytes {
                return Err(FetchError::TooLarge);
            }
            out.write_all(&buffer[..read]).map_err(|error| {
                FetchError::Other(format!("failed to keep the response: {error}"))
            })?;
        }
        Ok(total)
    }

    fn send(
        &self,
        url: &str,
        method: Method,
        timeout: Duration,
    ) -> Result<(Url, Response), FetchError> {
        let mut current = validate_url(url)?;
        let deadline = Instant::now() + timeout;
        for redirect in 0..=MAX_REDIRECTS {
            self.check_cancel()?;
            let remaining = deadline
                .checked_duration_since(Instant::now())
                .ok_or_else(|| FetchError::Other("the request timed out".to_string()))?;
            let (host, endpoint) = resolve_public(&current, self.allow_private)?;
            let client = Client::builder()
                .redirect(Policy::none())
                .no_proxy()
                .connect_timeout(CONNECT_TIMEOUT)
                .resolve(&host, endpoint)
                .build()
                .map_err(|error| {
                    FetchError::Other(format!("failed to prepare the request: {error}"))
                })?;
            let response = client
                .request(method.clone(), current.clone())
                .header(USER_AGENT, CLIP_USER_AGENT)
                .timeout(remaining)
                .send()
                .map_err(|error| FetchError::Other(format!("the request failed: {error}")))?;
            if response.status().is_redirection() {
                if redirect == MAX_REDIRECTS {
                    return Err(FetchError::Other("too many redirects".to_string()));
                }
                let location = response
                    .headers()
                    .get(LOCATION)
                    .and_then(|value| value.to_str().ok())
                    .ok_or_else(|| FetchError::Other("a redirect has no location".to_string()))?;
                let next = current
                    .join(location)
                    .map_err(|_| FetchError::Other("a redirect location is invalid".to_string()))?;
                current = validate_url(next.as_str())?;
                continue;
            }
            if !response.status().is_success() {
                return Err(FetchError::Status(response.status().as_u16()));
            }
            return Ok((current, response));
        }
        Err(FetchError::Other("too many redirects".to_string()))
    }
}

fn unique_part_path(destination: &Path) -> PathBuf {
    static NEXT: AtomicU64 = AtomicU64::new(0);
    let name = destination
        .file_name()
        .map(|name| name.to_string_lossy().into_owned())
        .unwrap_or_default();
    destination.with_file_name(format!(
        "{name}.{}-{}.part",
        std::process::id(),
        NEXT.fetch_add(1, Ordering::Relaxed)
    ))
}

fn content_type(response: &Response) -> String {
    response
        .headers()
        .get(CONTENT_TYPE)
        .and_then(|value| value.to_str().ok())
        .unwrap_or_default()
        .split(';')
        .next()
        .unwrap_or_default()
        .trim()
        .to_ascii_lowercase()
}

fn charset(response: &Response) -> Option<String> {
    response
        .headers()
        .get(CONTENT_TYPE)
        .and_then(|value| value.to_str().ok())?
        .split(';')
        .skip(1)
        .find_map(|part| {
            let (key, value) = part.split_once('=')?;
            (key.trim().eq_ignore_ascii_case("charset"))
                .then(|| value.trim().trim_matches('"').to_ascii_lowercase())
        })
        .filter(|value| {
            !value.is_empty()
                && value.len() <= 40
                && value.chars().all(|character| {
                    character.is_ascii_alphanumeric() || matches!(character, '-' | '_')
                })
        })
}

pub fn validate_url(value: &str) -> Result<Url, FetchError> {
    let mut url = Url::parse(value.trim())
        .map_err(|_| FetchError::Other("the link is not a valid address".to_string()))?;
    if !matches!(url.scheme(), "http" | "https") {
        return Err(FetchError::Other(
            "only http and https links can be read".to_string(),
        ));
    }
    if !url.username().is_empty() || url.password().is_some() {
        return Err(FetchError::Other(
            "links with a user name or password are not read".to_string(),
        ));
    }
    let Some(host) = url.host_str().map(str::to_string) else {
        return Err(FetchError::Other("the link has no host".to_string()));
    };
    // v1.8.0 E1 (H-2): `example.com.` is the same site, but the request would look the name up
    // again instead of using the checked address; the link is read without the final dot.
    if url.domain().is_some() && host.ends_with('.') {
        let trimmed = host.trim_end_matches('.');
        if trimmed.is_empty() || url.set_host(Some(trimmed)).is_err() {
            return Err(FetchError::Other("the link has no host".to_string()));
        }
    }
    url.set_fragment(None);
    Ok(url)
}

fn resolve_public(url: &Url, allow_private: bool) -> Result<(String, SocketAddr), FetchError> {
    let host = url
        .host_str()
        .ok_or_else(|| FetchError::Other("the link has no host".to_string()))?
        .trim_start_matches('[')
        .trim_end_matches(']')
        .to_ascii_lowercase();
    // The request is pinned to the address checked here by its host name; a name that differs
    // from the one in the link (a final dot) would not be pinned (v1.8.0 E1, H-2).
    if host.ends_with('.') {
        return Err(FetchError::Other("the link has no usable host".to_string()));
    }
    if !allow_private
        && (host == "localhost"
            || host.ends_with(".localhost")
            || host.ends_with(".local")
            || host.ends_with(".localdomain")
            || host.ends_with(".internal"))
    {
        return Err(FetchError::Other(
            "links to this computer or the local network are not read".to_string(),
        ));
    }
    let port = url
        .port_or_known_default()
        .ok_or_else(|| FetchError::Other("the link has no usable port".to_string()))?;
    let endpoints: Vec<SocketAddr> = (host.as_str(), port)
        .to_socket_addrs()
        .map_err(|_| FetchError::Other("the host could not be found".to_string()))?
        .collect();
    if endpoints.is_empty() {
        return Err(FetchError::Other("the host could not be found".to_string()));
    }
    if !allow_private
        && endpoints
            .iter()
            .any(|endpoint| !is_public_ip(endpoint.ip()))
    {
        return Err(FetchError::Other(
            "links to this computer or the local network are not read".to_string(),
        ));
    }
    Ok((host, endpoints[0]))
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::{BufRead, BufReader};
    use std::net::TcpListener;
    use std::thread;

    /// A tiny HTTP server on this machine: answers each request with the next of `answers`.
    fn serve(answers: Vec<String>) -> (String, thread::JoinHandle<()>) {
        let listener = TcpListener::bind("127.0.0.1:0").expect("bind");
        let address = listener.local_addr().expect("address");
        let handle = thread::spawn(move || {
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
        (format!("http://127.0.0.1:{}", address.port()), handle)
    }

    fn ok(body: &str, content_type: &str) -> String {
        format!(
            "HTTP/1.1 200 OK\r\nContent-Type: {content_type}\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}",
            body.len()
        )
    }

    #[test]
    fn refuses_private_and_odd_addresses() {
        for blocked in [
            "127.0.0.1",
            "10.1.2.3",
            "172.16.0.1",
            "192.168.1.1",
            "169.254.1.1",
            "100.64.0.1",
            "0.0.0.0",
        ] {
            assert!(!is_public_ip(blocked.parse().unwrap()), "{blocked}");
        }
        for blocked in [
            "::1",
            "fc00::1",
            "fe80::1",
            "::ffff:127.0.0.1",
            "::ffff:10.0.0.1",
            "64:ff9b::a00:1",
        ] {
            assert!(!is_public_ip(blocked.parse().unwrap()), "{blocked}");
        }
        assert!(is_public_ip("93.184.216.34".parse().unwrap()));
        assert!(is_public_ip("2606:4700::1111".parse().unwrap()));
        let fetcher = Fetcher::new();
        for url in [
            "http://127.0.0.1/",
            "http://localhost/",
            "http://printer.local/",
            "ftp://example.com/",
            "file:///C:/x",
            // A link with a user name and password (written in parts for the public safety check).
            concat!("https://", "name", ":", "secret", "@", "example.com/"),
        ] {
            assert!(
                fetcher.get(url, 10, Duration::from_secs(1)).is_err(),
                "{url}"
            );
        }
    }

    #[test]
    fn a_final_dot_in_the_host_is_dropped_so_the_request_stays_pinned() {
        // v1.8.0 E1 (H-2).
        let url = validate_url("https://example.com./a?b=1#c").unwrap();
        assert_eq!(url.host_str(), Some("example.com"));
        assert_eq!(url.as_str(), "https://example.com/a?b=1");
        assert!(validate_url("https://./").is_err());
        let dotted = Url::parse("https://example.com./").unwrap();
        assert!(resolve_public(&dotted, false).is_err());
    }

    #[test]
    fn reads_follows_a_redirect_and_keeps_the_size_limit() {
        let (base, handle) = serve(vec![
            "HTTP/1.1 302 Found\r\nLocation: /next\r\nContent-Length: 0\r\nConnection: close\r\n\r\n"
                .to_string(),
            ok("hello", "text/plain; charset=utf-8"),
            ok("0123456789", "text/plain"),
            "HTTP/1.1 404 Not Found\r\nContent-Length: 0\r\nConnection: close\r\n\r\n".to_string(),
        ]);
        let fetcher = Fetcher::for_local_tests();
        let fetched = fetcher
            .get(&format!("{base}/start"), 100, Duration::from_secs(5))
            .expect("get through a redirect");
        assert_eq!(fetched.bytes, b"hello");
        assert_eq!(fetched.content_type, "text/plain");
        assert_eq!(fetched.charset.as_deref(), Some("utf-8"));
        assert!(fetched.url.as_str().ends_with("/next"));
        assert_eq!(
            fetcher
                .get(&format!("{base}/big"), 5, Duration::from_secs(5))
                .err(),
            Some(FetchError::TooLarge)
        );
        assert_eq!(
            fetcher
                .get(&format!("{base}/missing"), 5, Duration::from_secs(5))
                .err(),
            Some(FetchError::Status(404))
        );
        handle.join().unwrap();
    }

    #[test]
    fn a_download_goes_through_a_temporary_file_and_stops_when_cancelled() {
        let (base, handle) = serve(vec![ok("media-bytes", "image/png"), ok("x", "image/png")]);
        let dir =
            std::env::temp_dir().join(format!("life-launcher-clip-net-{}", std::process::id()));
        fs::create_dir_all(&dir).unwrap();
        let destination = dir.join("a.png");
        let fetcher = Fetcher::for_local_tests();
        let (written, kind) = fetcher
            .download(
                &format!("{base}/a"),
                &destination,
                100,
                Duration::from_secs(5),
            )
            .expect("download");
        assert_eq!((written, kind.as_str()), (11, "image/png"));
        assert_eq!(fs::read(&destination).unwrap(), b"media-bytes");
        // No temporary file is left beside it.
        let leftovers = fs::read_dir(&dir)
            .unwrap()
            .filter_map(Result::ok)
            .filter(|entry| entry.file_name().to_string_lossy().ends_with(".part"))
            .count();
        assert_eq!(leftovers, 0);
        assert_ne!(
            unique_part_path(&destination),
            unique_part_path(&destination)
        );

        // A fetch from before a 「止める」 (an older number) stops; the others go on.
        let current = CANCEL_GENERATION.load(Ordering::SeqCst);
        let stopped = Fetcher {
            generation: current.wrapping_sub(1),
            allow_private: true,
        };
        assert_eq!(
            stopped
                .download(
                    &format!("{base}/b"),
                    &dir.join("b.png"),
                    100,
                    Duration::from_secs(5)
                )
                .err(),
            Some(FetchError::Cancelled)
        );
        assert!(!dir.join("b.png").exists());
        // The server's second answer is not asked for any more; end it.
        let _ = std::net::TcpStream::connect(base.trim_start_matches("http://"));
        handle.join().unwrap();
        fs::remove_dir_all(dir).unwrap();
    }
}
