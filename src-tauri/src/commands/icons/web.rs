//! Web icons: fetching a site's favicon and reading the page's HTML for icon links.

use super::*;

#[cfg(windows)]
pub(super) const FAVICON_CONNECT_TIMEOUT: Duration = Duration::from_secs(3);
#[cfg(windows)]
pub(super) const FAVICON_REQUEST_TIMEOUT: Duration = Duration::from_secs(6);
#[cfg(windows)]
pub(super) const FAVICON_TOTAL_TIMEOUT: Duration = Duration::from_secs(15);
#[cfg(windows)]
pub(super) const FAVICON_MAX_REDIRECTS: usize = 5;
#[cfg(windows)]
pub(super) const FAVICON_MAX_CANDIDATES: usize = 8;
#[cfg(windows)]
pub(super) const FAVICON_HTML_MAX_BYTES: usize = 512 * 1024;
#[cfg(windows)]
pub(super) const FAVICON_IMAGE_MAX_BYTES: usize = 2 * 1024 * 1024;
#[cfg(windows)]
pub(super) const FAVICON_USER_AGENT: &str =
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) LifeLauncher/1.3";

#[cfg(windows)]
pub(super) fn fetch_favicon(source_url: &str, output: &Path) -> Result<(), String> {
    fetch_favicon_with_policy(source_url, output, false)
}

#[cfg(windows)]
pub(super) fn fetch_favicon_with_policy(
    source_url: &str,
    output: &Path,
    allow_private_networks: bool,
) -> Result<(), String> {
    let source = validate_favicon_url(source_url)?;
    let deadline = Instant::now() + FAVICON_TOTAL_TIMEOUT;
    let mut candidates = Vec::new();

    if let Ok((page_url, response)) = send_safe_get(&source, deadline, allow_private_networks) {
        if is_html_content_type(&response) {
            if let Ok(html) = read_limited(response, FAVICON_HTML_MAX_BYTES) {
                let html = String::from_utf8_lossy(&html);
                candidates.extend(extract_icon_urls(&page_url, &html));
            }
        }
    }

    let mut fallback = source.clone();
    fallback.set_path("/favicon.ico");
    fallback.set_query(None);
    fallback.set_fragment(None);
    candidates.push(fallback);

    let mut seen = std::collections::HashSet::new();
    let mut last_error = None;
    for candidate in candidates.into_iter().take(FAVICON_MAX_CANDIDATES) {
        if !seen.insert(candidate.as_str().to_string()) {
            continue;
        }
        let result = (|| {
            let (_, response) = send_safe_get(&candidate, deadline, allow_private_networks)?;
            if !is_image_content_type(&response) {
                return Err("favicon response is not an image".to_string());
            }
            let bytes = read_limited(response, FAVICON_IMAGE_MAX_BYTES)?;
            if bytes.len() < 4 {
                return Err("favicon response is empty".to_string());
            }
            if !is_known_image(&bytes) {
                return Err("favicon response is not a known image format".to_string());
            }
            decode_favicon_bytes(&bytes, output)
        })();

        match result {
            Ok(()) => return Ok(()),
            Err(error) => last_error = Some(error),
        }
    }

    Err(last_error.unwrap_or_else(|| "favicon not found".to_string()))
}

#[cfg(windows)]
pub(super) fn validate_favicon_url(source_url: &str) -> Result<Url, String> {
    let mut url = Url::parse(source_url).map_err(|_| "favicon URL is invalid".to_string())?;
    if !matches!(url.scheme(), "http" | "https") {
        return Err("favicon URL must use http or https".to_string());
    }
    if !url.username().is_empty() || url.password().is_some() {
        return Err("favicon URL must not include credentials".to_string());
    }
    let Some(host) = url.host_str().map(str::to_string) else {
        return Err("favicon URL must include a host".to_string());
    };
    // v1.8.0 E1 (H-2): read without a final dot, so the request stays pinned to the checked
    // address.
    if url.domain().is_some() && host.ends_with('.') {
        let trimmed = host.trim_end_matches('.');
        if trimmed.is_empty() || url.set_host(Some(trimmed)).is_err() {
            return Err("favicon URL must include a host".to_string());
        }
    }
    url.set_fragment(None);
    Ok(url)
}

#[cfg(windows)]
pub(super) fn send_safe_get(
    source: &Url,
    deadline: Instant,
    allow_private_networks: bool,
) -> Result<(Url, Response), String> {
    let mut current = source.clone();
    for redirect_count in 0..=FAVICON_MAX_REDIRECTS {
        let remaining = deadline
            .checked_duration_since(Instant::now())
            .ok_or_else(|| "favicon request timed out".to_string())?;
        let request_timeout = remaining.min(FAVICON_REQUEST_TIMEOUT);
        let (host, endpoint) = resolve_favicon_endpoint(&current, allow_private_networks)?;
        let client = Client::builder()
            .redirect(Policy::none())
            .no_proxy()
            .connect_timeout(FAVICON_CONNECT_TIMEOUT)
            .resolve(&host, endpoint)
            .build()
            .map_err(|error| format!("failed to prepare favicon request: {error}"))?;
        let response = client
            .get(current.clone())
            .header(USER_AGENT, FAVICON_USER_AGENT)
            .timeout(request_timeout)
            .send()
            .map_err(|error| format!("favicon request failed: {error}"))?;

        if response.status().is_redirection() {
            if redirect_count == FAVICON_MAX_REDIRECTS {
                return Err("favicon redirect limit exceeded".to_string());
            }
            let location = response
                .headers()
                .get(LOCATION)
                .ok_or_else(|| "favicon redirect has no location".to_string())?
                .to_str()
                .map_err(|_| "favicon redirect location is invalid".to_string())?;
            current = validate_favicon_url(
                current
                    .join(location)
                    .map_err(|_| "favicon redirect URL is invalid".to_string())?
                    .as_str(),
            )?;
            continue;
        }
        if !response.status().is_success() {
            return Err(format!("favicon request returned {}", response.status()));
        }
        return Ok((current, response));
    }

    Err("favicon redirect limit exceeded".to_string())
}

#[cfg(windows)]
pub(super) fn resolve_favicon_endpoint(
    url: &Url,
    allow_private_networks: bool,
) -> Result<(String, SocketAddr), String> {
    let host = url
        .host_str()
        .ok_or_else(|| "favicon URL must include a host".to_string())?
        .to_ascii_lowercase();
    if host.ends_with('.') {
        return Err("favicon URL host is not usable".to_string());
    }
    if !allow_private_networks
        && (host == "localhost"
            || host.ends_with(".localhost")
            || host.ends_with(".local")
            || host.ends_with(".localdomain"))
    {
        return Err("favicon URL points to a local host".to_string());
    }

    let port = url
        .port_or_known_default()
        .ok_or_else(|| "favicon URL has no usable port".to_string())?;
    let endpoints: Vec<_> = (host.as_str(), port)
        .to_socket_addrs()
        .map_err(|_| "failed to resolve favicon host".to_string())?
        .collect();
    if endpoints.is_empty() {
        return Err("favicon host resolved to no addresses".to_string());
    }
    if !allow_private_networks
        && endpoints
            .iter()
            .any(|endpoint| !is_public_ip(endpoint.ip()))
    {
        return Err("favicon host resolved to a private or local address".to_string());
    }

    Ok((host, endpoints[0]))
}

// v1.8.0 E1 (H-2): one check for the clips and the favicons (src-tauri/src/net_guard.rs).
#[cfg(windows)]
pub(super) use crate::net_guard::is_public_ip;

#[cfg(windows)]
pub(super) fn read_limited(mut response: Response, max_bytes: usize) -> Result<Vec<u8>, String> {
    if response
        .headers()
        .get(CONTENT_LENGTH)
        .and_then(|value| value.to_str().ok())
        .and_then(|value| value.parse::<u64>().ok())
        .is_some_and(|length| length > max_bytes as u64)
    {
        return Err("favicon response is too large".to_string());
    }

    let mut bytes = Vec::new();
    response
        .by_ref()
        .take(max_bytes as u64 + 1)
        .read_to_end(&mut bytes)
        .map_err(|error| format!("failed to read favicon response: {error}"))?;
    if bytes.len() > max_bytes {
        return Err("favicon response is too large".to_string());
    }
    Ok(bytes)
}

#[cfg(windows)]
pub(super) fn response_content_type(response: &Response) -> Option<&str> {
    response
        .headers()
        .get(CONTENT_TYPE)
        .and_then(|value| value.to_str().ok())
        .map(|value| value.split(';').next().unwrap_or_default().trim())
}

#[cfg(windows)]
pub(super) fn is_html_content_type(response: &Response) -> bool {
    matches!(
        response_content_type(response),
        Some("text/html" | "application/xhtml+xml")
    )
}

#[cfg(windows)]
pub(super) fn is_image_content_type(response: &Response) -> bool {
    response_content_type(response).is_some_and(|content_type| {
        content_type.starts_with("image/")
            || matches!(
                content_type,
                "application/octet-stream" | "binary/octet-stream"
            )
    })
}

#[cfg(windows)]
pub(super) fn extract_icon_urls(page_url: &Url, html: &str) -> Vec<Url> {
    use std::sync::OnceLock;

    static LINK_PATTERN: OnceLock<Regex> = OnceLock::new();
    static ATTR_PATTERN: OnceLock<Regex> = OnceLock::new();
    let link_pattern =
        LINK_PATTERN.get_or_init(|| Regex::new(r"(?is)<link\b[^>]*>").expect("valid link regex"));
    let attr_pattern = ATTR_PATTERN.get_or_init(|| {
        Regex::new(r#"(?is)([a-z_:][-a-z0-9_:.]*)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))"#)
            .expect("valid attribute regex")
    });
    let mut urls = Vec::new();

    for link in link_pattern.find_iter(html) {
        let mut rel = None;
        let mut href = None;
        for captures in attr_pattern.captures_iter(link.as_str()) {
            let name = captures[1].to_ascii_lowercase();
            let value = captures
                .get(2)
                .or_else(|| captures.get(3))
                .or_else(|| captures.get(4))
                .map(|value| value.as_str())
                .unwrap_or_default();
            match name.as_str() {
                "rel" => rel = Some(value),
                "href" => href = Some(value),
                _ => {}
            }
        }
        let is_icon = rel.is_some_and(|value| {
            value
                .split_ascii_whitespace()
                .any(|token| token.eq_ignore_ascii_case("icon"))
        });
        if is_icon {
            if let Some(url) = href.and_then(|value| page_url.join(value).ok()) {
                // v1.8.0 E1 (H-2): the same checks as every other favicon address.
                if let Ok(url) = validate_favicon_url(url.as_str()) {
                    urls.push(url);
                }
            }
        }
        if urls.len() >= FAVICON_MAX_CANDIDATES - 1 {
            break;
        }
    }

    urls
}

/// v1.8.0 E2 (敵対的レビュー H-14): the bytes are handed to the image decoder only when they begin
/// like an image it reads (ICO/CUR, PNG, GIF, JPEG, BMP, WebP), whatever the server called them.
#[cfg(any(windows, test))]
pub(super) fn is_known_image(bytes: &[u8]) -> bool {
    bytes.starts_with(&[0, 0, 1, 0])
        || bytes.starts_with(&[0, 0, 2, 0])
        || bytes.starts_with(b"\x89PNG\r\n\x1a\n")
        || bytes.starts_with(b"GIF87a")
        || bytes.starts_with(b"GIF89a")
        || bytes.starts_with(&[0xff, 0xd8, 0xff])
        || bytes.starts_with(b"BM")
        || (bytes.len() >= 12 && bytes.starts_with(b"RIFF") && &bytes[8..12] == b"WEBP")
}

#[cfg(windows)]
pub(super) fn decode_favicon_bytes(bytes: &[u8], output: &Path) -> Result<(), String> {
    let nonce = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_nanos();
    let temp = std::env::temp_dir().join(format!(
        "life-launcher-favicon-{}-{nonce}.download",
        std::process::id()
    ));
    fs::write(&temp, bytes).map_err(|error| format!("failed to stage favicon: {error}"))?;

    let result = decode_favicon_file(&temp, output);
    let _ = fs::remove_file(&temp);
    if result.is_err() {
        let _ = fs::remove_file(output);
    }
    result
}

#[cfg(windows)]
pub(super) fn decode_favicon_file(source: &Path, output: &Path) -> Result<(), String> {
    let script = r#"
$sourcePath = $env:LIFE_LAUNCHER_ICON_SOURCE
$outputPath = $env:LIFE_LAUNCHER_ICON_OUTPUT
$ErrorActionPreference = "Stop"
Add-Type -AssemblyName System.Drawing

$bytes = [System.IO.File]::ReadAllBytes($sourcePath)
if ($bytes.Length -lt 4) { throw "favicon response is empty" }

if ($bytes[0] -eq 0 -and $bytes[1] -eq 0 -and $bytes[2] -eq 1 -and $bytes[3] -eq 0) {
  $icon = New-Object System.Drawing.Icon($sourcePath)
  try {
    $bitmap = $icon.ToBitmap()
    try {
      if ($bitmap.Width -gt 1024 -or $bitmap.Height -gt 1024) { throw "favicon dimensions are too large" }
      $bitmap.Save($outputPath, [System.Drawing.Imaging.ImageFormat]::Png)
    } finally {
      $bitmap.Dispose()
    }
  } finally {
    $icon.Dispose()
  }
} else {
  $image = [System.Drawing.Image]::FromFile($sourcePath)
  try {
    if ($image.Width -gt 1024 -or $image.Height -gt 1024) { throw "favicon dimensions are too large" }
    $image.Save($outputPath, [System.Drawing.Imaging.ImageFormat]::Png)
  } finally {
    $image.Dispose()
  }
}
"#;

    let command_output = crate::system_exe::output_with_timeout(
        &mut powershell_icon_command(script, source.as_os_str(), output),
        super::ICON_HELPER_TIMEOUT,
    )
    .map_err(|error| format!("failed to decode favicon: {error}"))?;
    if command_output.status.success() {
        Ok(())
    } else {
        let message = String::from_utf8_lossy(&command_output.stderr)
            .trim()
            .to_string();
        Err(if message.is_empty() {
            "failed to decode favicon".to_string()
        } else {
            message
        })
    }
}
#[cfg(not(windows))]
pub(super) fn fetch_favicon(_source_url: &str, _output: &Path) -> Result<(), String> {
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_bytes_that_begin_like_an_image_are_decoded() {
        assert!(is_known_image(&[0, 0, 1, 0, 1, 0]));
        assert!(is_known_image(b"\x89PNG\r\n\x1a\nrest"));
        assert!(is_known_image(b"GIF89a..."));
        assert!(is_known_image(&[0xff, 0xd8, 0xff, 0xe0]));
        assert!(is_known_image(b"BM\0\0"));
        assert!(is_known_image(b"RIFF\0\0\0\0WEBPVP8 "));
        assert!(!is_known_image(b"<html><body>not an icon</body></html>"));
        assert!(!is_known_image(
            b"<svg xmlns=\"http://www.w3.org/2000/svg\"/>"
        ));
        assert!(!is_known_image(b"RIFF\0\0\0\0WAVE"));
    }

    #[cfg(windows)]
    fn one_pixel_bmp() -> Vec<u8> {
        let mut bytes = vec![
            b'B', b'M', 58, 0, 0, 0, 0, 0, 0, 0, 54, 0, 0, 0, 40, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0,
            1, 0, 24, 0, 0, 0, 0, 0, 4, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0,
        ];
        bytes.extend_from_slice(&[0, 0, 255, 0]);
        bytes
    }

    #[cfg(windows)]
    #[test]
    fn fetches_declared_bitmap_favicon_as_png() {
        use std::io::{Read, Write};
        use std::net::TcpListener;
        use std::thread;

        let listener = TcpListener::bind("127.0.0.1:0").expect("bind favicon test server");
        let address = listener.local_addr().expect("favicon test address");
        let server = thread::spawn(move || {
            for index in 0..2 {
                let (mut stream, _) = listener.accept().expect("accept favicon request");
                let mut request = [0_u8; 2048];
                let size = stream.read(&mut request).expect("read favicon request");
                let request = String::from_utf8_lossy(&request[..size]);
                let (content_type, body) = if index == 0 {
                    assert!(request.starts_with("GET / "));
                    (
                        "text/html; charset=utf-8",
                        br#"<html><head><link rel="icon" href="/icon.bmp"></head></html>"#.to_vec(),
                    )
                } else {
                    assert!(request.starts_with("GET /icon.bmp "));
                    ("image/bmp", one_pixel_bmp())
                };
                let headers = format!(
                    "HTTP/1.1 200 OK\r\nContent-Type: {content_type}\r\nContent-Length: {}\r\nConnection: close\r\n\r\n",
                    body.len()
                );
                stream
                    .write_all(headers.as_bytes())
                    .and_then(|_| stream.write_all(&body))
                    .expect("write favicon response");
            }
        });
        let output = std::env::temp_dir().join(format!(
            "life-launcher-favicon-test-{}.png",
            std::process::id()
        ));
        let _ = fs::remove_file(&output);

        fetch_favicon_with_policy(&format!("http://{address}/"), &output, true)
            .expect("fetch favicon");
        server.join().expect("favicon test server");
        let png = fs::read(&output).expect("read favicon png");
        assert_eq!(&png[..8], b"\x89PNG\r\n\x1a\n");

        fs::remove_file(output).expect("remove favicon test output");
    }
    #[cfg(windows)]
    #[test]
    fn blocks_private_local_and_special_ip_ranges() {
        for address in [
            "0.0.0.0",
            "10.0.0.1",
            "100.64.0.1",
            "127.0.0.1",
            "169.254.1.1",
            "172.16.0.1",
            "192.168.0.1",
            "198.18.0.1",
            "224.0.0.1",
            "255.255.255.255",
            "::1",
            "fc00::1",
            "fe80::1",
            "2001:db8::1",
            "::ffff:127.0.0.1",
            "64:ff9b::a00:1",
            "2002:c0a8:101::1",
            "2001::1",
        ] {
            let ip: std::net::IpAddr = address.parse().expect("valid test IP");
            assert!(!is_public_ip(ip), "{address} must be blocked");
        }
        assert!(is_public_ip("8.8.8.8".parse().expect("valid IPv4")));
        assert!(is_public_ip(
            "2606:4700:4700::1111".parse().expect("valid IPv6")
        ));
    }

    #[cfg(windows)]
    #[test]
    fn rejects_non_http_credentials_and_local_hosts() {
        assert!(validate_favicon_url("file:///C:/Windows/win.ini").is_err());
        assert!(validate_favicon_url("https://user:secret@example.com/").is_err());
        let localhost = validate_favicon_url("http://localhost/favicon.ico").expect("valid URL");
        assert!(resolve_favicon_endpoint(&localhost, false).is_err());
        let loopback = validate_favicon_url("http://127.0.0.1/favicon.ico").expect("valid URL");
        assert!(resolve_favicon_endpoint(&loopback, false).is_err());
    }

    #[cfg(windows)]
    #[test]
    fn extracts_only_http_icon_links_with_a_candidate_limit() {
        let page = Url::parse("https://example.com/path/page.html").expect("valid URL");
        let mut html = String::from(
            r#"<link rel="stylesheet" href="/style.css"><link rel="icon" href="javascript:alert(1)">"#,
        );
        for index in 0..20 {
            html.push_str(&format!(
                r#"<link href="/icon-{index}.png" rel="shortcut icon">"#
            ));
        }
        let urls = extract_icon_urls(&page, &html);
        assert_eq!(urls.len(), FAVICON_MAX_CANDIDATES - 1);
        assert_eq!(urls[0].as_str(), "https://example.com/icon-0.png");
        assert!(urls
            .iter()
            .all(|url| matches!(url.scheme(), "http" | "https")));
    }

    #[cfg(windows)]
    #[test]
    fn rejects_response_declaring_an_oversized_body() {
        use std::io::{Read, Write};
        use std::net::TcpListener;
        use std::thread;

        let listener = TcpListener::bind("127.0.0.1:0").expect("bind favicon test server");
        let address = listener.local_addr().expect("favicon test address");
        let server = thread::spawn(move || {
            let (mut stream, _) = listener.accept().expect("accept favicon request");
            let mut request = [0_u8; 2048];
            let _ = stream.read(&mut request).expect("read favicon request");
            let headers = format!(
                "HTTP/1.1 200 OK\r\nContent-Type: image/png\r\nContent-Length: {}\r\nConnection: close\r\n\r\n",
                FAVICON_IMAGE_MAX_BYTES + 1
            );
            stream
                .write_all(headers.as_bytes())
                .expect("write oversized response");
        });

        let url = validate_favicon_url(&format!("http://{address}/icon.png")).expect("valid URL");
        let (_, response) = send_safe_get(&url, Instant::now() + Duration::from_secs(5), true)
            .expect("receive response headers");
        let error = read_limited(response, FAVICON_IMAGE_MAX_BYTES).expect_err("reject body");
        assert!(error.contains("too large"));
        server.join().expect("favicon test server");
    }

    #[cfg(windows)]
    #[test]
    fn enforces_the_redirect_limit() {
        use std::io::{Read, Write};
        use std::net::TcpListener;
        use std::thread;

        let listener = TcpListener::bind("127.0.0.1:0").expect("bind favicon test server");
        let address = listener.local_addr().expect("favicon test address");
        let server = thread::spawn(move || {
            for index in 0..=FAVICON_MAX_REDIRECTS {
                let (mut stream, _) = listener.accept().expect("accept redirect request");
                let mut request = [0_u8; 2048];
                let _ = stream.read(&mut request).expect("read redirect request");
                let response = format!(
                    "HTTP/1.1 302 Found\r\nLocation: /redirect-{}\r\nContent-Length: 0\r\nConnection: close\r\n\r\n",
                    index + 1
                );
                stream
                    .write_all(response.as_bytes())
                    .expect("write redirect response");
            }
        });

        let url = validate_favicon_url(&format!("http://{address}/")).expect("valid URL");
        let error = send_safe_get(&url, Instant::now() + Duration::from_secs(10), true)
            .expect_err("reject redirect chain");
        assert!(error.contains("redirect limit"));
        server.join().expect("favicon test server");
    }
}
