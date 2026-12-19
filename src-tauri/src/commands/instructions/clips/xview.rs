//! Read the public X embed and, only for cut text / articles, the rendered post.
//! A short-lived STA owns a plain WebView2, never a Tauri window. No IPC, browser
//! profile, clipboard integration or local files are shared with a remote page.
use super::{import, net::Fetcher, x, xpage, ClipPost};
use std::{
    sync::mpsc::{channel, Receiver, TryRecvError},
    thread,
    time::{Duration, Instant},
};
use webview2_com::{Microsoft::Web::WebView2::Win32::*, *};
use windows::{
    core::{w, Interface, HSTRING, PCWSTR, PWSTR},
    Win32::{
        Foundation::{HWND, RECT},
        System::Com::{CoInitializeEx, CoUninitialize, IStream, COINIT_APARTMENTTHREADED},
        UI::WindowsAndMessaging::{
            CreateWindowExW, DestroyWindow, DispatchMessageW, PeekMessageW, TranslateMessage, MSG,
            PM_REMOVE, WM_QUIT, WS_POPUP,
        },
    },
};

const SESSION: Duration = Duration::from_secs(24);
const STAGE: Duration = Duration::from_secs(10);

fn allowed_resource(uri: &str) -> bool {
    let Ok(url) = reqwest::Url::parse(uri) else {
        return false;
    };
    url.scheme() == "https"
        && url.port().is_none()
        && url.username().is_empty()
        && url.password().is_none()
        && matches!(
            url.host_str(),
            Some(
                "platform.twitter.com"
                    | "platform.x.com"
                    | "cdn.syndication.twimg.com"
                    | "abs.twimg.com"
                    | "pbs.twimg.com"
                    | "video.twimg.com"
                    | "x.com"
                    | "api.x.com"
            )
        )
}

fn embed_result(uri: &str, id: &str) -> bool {
    let Ok(url) = reqwest::Url::parse(uri) else {
        return false;
    };
    allowed_resource(uri)
        && url.host_str() == Some("cdn.syndication.twimg.com")
        && url.path() == "/tweet-result"
        && url
            .query_pairs()
            .filter(|(k, _)| k == "id")
            .map(|(_, v)| v)
            .eq([id])
}

fn widget(id: &str) -> String {
    format!("https://platform.twitter.com/embed/Tweet.html?id={id}&lang=ja")
}

fn post_page(post: &ClipPost) -> Option<String> {
    let name = &post.author.screen_name;
    if name.is_empty()
        || name.len() > 15
        || !name.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'_')
    {
        return None;
    }
    Some(x::post_url(name, &post.id))
}

struct Pump {
    fetcher: Fetcher,
    deadline: Instant,
}

impl Pump {
    fn active(&self, end: Instant) -> bool {
        Instant::now() < end
            && Instant::now() < self.deadline
            && self.fetcher.check_cancel().is_ok()
    }
    // COM completions and navigation events use this thread's message queue.
    fn wait<T>(&self, rx: &Receiver<T>, end: Instant) -> Option<T> {
        while self.active(end) {
            match rx.try_recv() {
                Ok(v) => return Some(v),
                Err(TryRecvError::Disconnected) => break,
                Err(TryRecvError::Empty) => {}
            }
            let mut msg = MSG::default();
            // SAFETY: this thread created the window and owns the STA.
            unsafe {
                for _ in 0..64 {
                    if !PeekMessageW(&mut msg, None, 0, 0, PM_REMOVE).as_bool() {
                        break;
                    }
                    if msg.message == WM_QUIT {
                        return None;
                    }
                    let _ = TranslateMessage(&msg);
                    DispatchMessageW(&msg);
                }
            }
            thread::sleep(Duration::from_millis(8));
        }
        None
    }
}

// Owned handles are destroyed on the STA, including on cancellation or timeout.
struct Apartment;
impl Drop for Apartment {
    fn drop(&mut self) {
        unsafe { CoUninitialize() }
    }
}
struct Host(HWND);
impl Drop for Host {
    fn drop(&mut self) {
        unsafe {
            let _ = DestroyWindow(self.0);
        }
    }
}
struct Controller(ICoreWebView2Controller);
impl Drop for Controller {
    fn drop(&mut self) {
        unsafe {
            let _ = self.0.Close();
        }
    }
}

fn create_view(pump: &Pump, host: HWND, dir: &std::path::Path) -> Option<Controller> {
    let end = Instant::now() + STAGE;
    let (tx, rx) = channel();
    // SAFETY: all COM references stay on this STA. Callbacks own their senders
    // and tolerate cancellation after the receiver has gone away.
    unsafe {
        CreateCoreWebView2EnvironmentWithOptions(
            PCWSTR::null(),
            &HSTRING::from(dir.as_os_str()),
            None,
            &CreateCoreWebView2EnvironmentCompletedHandler::create(Box::new(move |hr, env| {
                let _ = tx.send(hr.ok().and(env));
                Ok(())
            })),
        )
        .ok()?;
        let env = pump
            .wait(&rx, end)??
            .cast::<ICoreWebView2Environment10>()
            .ok()?;
        let options = env.CreateCoreWebView2ControllerOptions().ok()?;
        options.SetIsInPrivateModeEnabled(true).ok()?;
        let (tx, rx) = channel();
        env.CreateCoreWebView2ControllerWithOptions(
            host,
            &options,
            &CreateCoreWebView2ControllerCompletedHandler::create(Box::new(
                move |hr, controller| {
                    let _ = tx.send(hr.ok().and(controller).map(Controller));
                    Ok(())
                },
            )),
        )
        .ok()?;
        let controller = pump.wait(&rx, end)??;
        controller
            .0
            .SetBounds(RECT {
                left: 0,
                top: 0,
                right: 800,
                bottom: 900,
            })
            .ok()?;
        Some(controller)
    }
}

fn request_uri(request: &ICoreWebView2WebResourceRequest) -> windows::core::Result<String> {
    let mut uri = PWSTR::null();
    unsafe {
        request.Uri(&mut uri)?;
    }
    Ok(take_pwstr(uri))
}

fn restrict(
    view: &ICoreWebView2,
    target: std::rc::Rc<std::cell::RefCell<String>>,
) -> windows::core::Result<()> {
    let mut token = 0;
    // The controller's Close releases all handlers. Do not capture the view in them.
    unsafe {
        let settings = view.Settings()?;
        settings.SetIsWebMessageEnabled(false)?;
        settings.SetAreHostObjectsAllowed(false)?;
        settings.SetAreDefaultScriptDialogsEnabled(false)?;
        settings.SetAreDevToolsEnabled(false)?;
        settings.SetIsBuiltInErrorPageEnabled(false)?;
        view.cast::<ICoreWebView2_8>()?.SetIsMuted(true)?;
        view.add_PermissionRequested(
            &PermissionRequestedEventHandler::create(Box::new(|_, args| {
                if let Some(args) = args {
                    args.SetState(COREWEBVIEW2_PERMISSION_STATE_DENY)?;
                }
                Ok(())
            })),
            &mut token,
        )?;
        view.add_NewWindowRequested(
            &NewWindowRequestedEventHandler::create(Box::new(|_, args| {
                if let Some(args) = args {
                    args.SetHandled(true)?;
                }
                Ok(())
            })),
            &mut token,
        )?;
        view.cast::<ICoreWebView2_4>()?.add_DownloadStarting(
            &DownloadStartingEventHandler::create(Box::new(|_, args| {
                if let Some(args) = args {
                    args.SetCancel(true)?;
                    args.SetHandled(true)?;
                }
                Ok(())
            })),
            &mut token,
        )?;
        view.cast::<ICoreWebView2_18>()?
            .add_LaunchingExternalUriScheme(
                &LaunchingExternalUriSchemeEventHandler::create(Box::new(|_, args| {
                    if let Some(args) = args {
                        args.SetCancel(true)?;
                    }
                    Ok(())
                })),
                &mut token,
            )?;
        view.add_NavigationStarting(
            &NavigationStartingEventHandler::create(Box::new(move |_, args| {
                if let Some(args) = args {
                    let mut uri = PWSTR::null();
                    if args.Uri(&mut uri).is_err() || take_pwstr(uri) != *target.borrow() {
                        args.SetCancel(true)?;
                    }
                }
                Ok(())
            })),
            &mut token,
        )?;
        view.add_FrameNavigationStarting(
            &NavigationStartingEventHandler::create(Box::new(|_, args| {
                if let Some(args) = args {
                    args.SetCancel(true)?;
                }
                Ok(())
            })),
            &mut token,
        )?;
        let env = view.cast::<ICoreWebView2_2>()?.Environment()?;
        view.cast::<ICoreWebView2_22>()?
            .AddWebResourceRequestedFilterWithRequestSourceKinds(
                w!("*"),
                COREWEBVIEW2_WEB_RESOURCE_CONTEXT_ALL,
                COREWEBVIEW2_WEB_RESOURCE_REQUEST_SOURCE_KINDS_ALL,
            )?;
        view.add_WebResourceRequested(
            &WebResourceRequestedEventHandler::create(Box::new(move |_, args| {
                if let Some(args) = args {
                    let uri = args
                        .Request()
                        .and_then(|r| request_uri(&r))
                        .unwrap_or_default();
                    let mut context = COREWEBVIEW2_WEB_RESOURCE_CONTEXT_ALL;
                    args.ResourceContext(&mut context)?;
                    if !allowed_resource(&uri) || context == COREWEBVIEW2_WEB_RESOURCE_CONTEXT_MEDIA
                    {
                        args.SetResponse(&env.CreateWebResourceResponse(
                            None,
                            403,
                            w!("Blocked"),
                            w!(""),
                        )?)?;
                    }
                }
                Ok(())
            })),
            &mut token,
        )?;
    }
    Ok(())
}

fn read_embed(stream: IStream) -> Option<Vec<u8>> {
    let mut bytes = Vec::new();
    let mut buffer = [0u8; 16384];
    loop {
        let mut n = 0;
        // SAFETY: Read receives the full length of this live, writable buffer.
        unsafe {
            stream
                .Read(
                    buffer.as_mut_ptr().cast(),
                    buffer.len() as u32,
                    Some(&mut n),
                )
                .ok()
                .ok()?;
        }
        if n == 0 {
            break;
        }
        if bytes.len() + n as usize > import::POST_JSON_MAX as usize {
            return None;
        }
        bytes.extend_from_slice(buffer.get(..n as usize)?);
    }
    Some(bytes)
}

fn embedded_post(pump: &Pump, view: &ICoreWebView2, id: &str) -> Option<ClipPost> {
    let (tx, rx) = channel();
    let expected = id.to_owned();
    let mut token = 0;
    unsafe {
        view.cast::<ICoreWebView2_2>()
            .ok()?
            .add_WebResourceResponseReceived(
                &WebResourceResponseReceivedEventHandler::create(Box::new(move |_, args| {
                    let Some(args) = args else { return Ok(()) };
                    let uri = request_uri(&args.Request()?)?;
                    if !embed_result(&uri, &expected) {
                        return Ok(());
                    }
                    let response = args.Response()?;
                    let mut code = 0;
                    response.StatusCode(&mut code)?;
                    if code != 200 {
                        let _ = tx.send(None);
                        return Ok(());
                    }
                    let tx = tx.clone();
                    response.GetContent(&WebResourceResponseViewGetContentCompletedHandler::create(
                        Box::new(move |hr, stream| {
                            let _ = tx.send(hr.ok().and(stream).and_then(read_embed));
                            Ok(())
                        }),
                    ))
                })),
                &mut token,
            )
            .ok()?;
        view.Navigate(&HSTRING::from(widget(id))).ok()?;
    }
    let bytes = pump.wait(&rx, Instant::now() + STAGE)??;
    let value = serde_json::from_slice(&bytes).ok()?;
    let post = x::parse_post(&value, true).ok()?;
    (post.id == id).then_some(post)
}

fn rendered_body(pump: &Pump, view: &ICoreWebView2, page: &str, post: &mut ClipPost) {
    if unsafe { view.Navigate(&HSTRING::from(page)) }.is_err() {
        return;
    }
    // Numeric id only. Never read replies, the login screen or an unrelated article.
    // Wait for the same markup twice, then pass it through the normal identity/preview checks.
    let script=HSTRING::from(r#"(() => {
        if (location.origin !== 'https://x.com' || !location.pathname.endsWith('/status/POST_ID')) return null;
        const target = [...document.querySelectorAll('article a[href]')].find(a =>
            a.origin === location.origin && a.pathname.endsWith('/status/POST_ID') &&
            !a.closest('article article'))?.closest('article');
        if (!target) return null;
        const body = target.querySelector('[data-article-part="body"]');
        const root = body && body.closest('article') === target ? body : target;
        // X mounts the thumbnail first. Even two identical snapshots can
        // precede the actual video. Wait for a source in the same figure.
        const pending = [...root.querySelectorAll('figure')].some(figure =>
            figure.querySelector('img[src*="_video_thumb/"],img[src*="/tweet_video_thumb/"]') &&
            !figure.querySelector('video[src^="https://video.twimg.com/"]'));
        const html = root.outerHTML;
        return html.length <= 4194304 ? [pending,html] : null;
    })()"#.replace("POST_ID",&post.id));
    let end = Instant::now() + STAGE;
    let mut previous = String::new();
    while pump.active(end) {
        let (tx, rx) = channel();
        if unsafe {
            view.ExecuteScript(
                &script,
                &ExecuteScriptCompletedHandler::create(Box::new(move |hr, json| {
                    let _ = tx.send(hr.ok().map(|_| json));
                    Ok(())
                })),
            )
        }
        .is_err()
        {
            break;
        }
        let Some(Some(json)) = pump.wait(&rx, end) else {
            break;
        };
        if let Ok((pending, html)) = serde_json::from_str::<(bool, String)>(&json) {
            if html.len() > xpage::PAGE_MAX as usize {
                break;
            }
            if !pending && previous == html {
                import::fill_from_html(post, &html);
                if !import::needs_body(post) {
                    return;
                }
            }
            previous = html;
        }
        let (_tx, tick) = channel::<()>();
        pump.wait(&tick, Instant::now() + Duration::from_millis(240));
    }
    // Keep verified text if a media element never finished loading.
    if !previous.is_empty() && pump.fetcher.check_cancel().is_ok() {
        import::fill_from_html(post, &previous);
    }
}

fn on_sta(
    pump: &Pump,
    dir: &std::path::Path,
    id: &str,
    known: Option<ClipPost>,
) -> Option<ClipPost> {
    // SAFETY: a dedicated STA with an unshown, built-in Win32 host window.
    // Drop order releases the view and controller before the window and COM.
    unsafe {
        CoInitializeEx(None, COINIT_APARTMENTTHREADED).ok().ok()?;
    }
    let _apartment = Apartment;
    let host = Host(unsafe {
        CreateWindowExW(
            Default::default(),
            w!("STATIC"),
            w!(""),
            WS_POPUP,
            0,
            0,
            800,
            900,
            None,
            None,
            None,
            None,
        )
        .ok()?
    });
    let controller = create_view(pump, host.0, dir)?;
    let view = unsafe { controller.0.CoreWebView2().ok()? };
    let target = std::rc::Rc::new(std::cell::RefCell::new(widget(id)));
    restrict(&view, target.clone()).ok()?;
    let mut post = match known {
        Some(post) => post,
        None => embedded_post(pump, &view, id)?,
    };
    if import::needs_body(&post) {
        if let Some(page) = post_page(&post) {
            *target.borrow_mut() = page.clone();
            rendered_body(pump, &view, &page, &mut post);
        }
    }
    Some(post)
}

pub(super) fn read(fetcher: Fetcher, id: &str, known: Option<ClipPost>) -> Option<ClipPost> {
    if id.is_empty()
        || id.len() > 20
        || !id.bytes().all(|b| b.is_ascii_digit())
        || known.as_ref().is_some_and(|p| p.id != id)
    {
        return None;
    }
    fetcher.check_cancel().ok()?;
    let id = id.to_owned();
    thread::Builder::new()
        .name("x-public-embed".into())
        .spawn(move || {
            let profile = tempfile::Builder::new()
                .prefix("life-launcher-x-")
                .tempdir()
                .ok()?;
            let pump = Pump {
                fetcher,
                deadline: Instant::now() + SESSION,
            };
            let result = on_sta(&pump, profile.path(), &id, known);
            // The browser process can briefly hold files after Close.
            for _ in 0..20 {
                if std::fs::remove_dir_all(profile.path()).is_ok() {
                    break;
                }
                thread::sleep(Duration::from_millis(50));
            }
            result
        })
        .ok()?
        .join()
        .ok()
        .flatten()
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn only_the_requested_embed_and_official_https_resources_match() {
        let url = "https://cdn.syndication.twimg.com/tweet-result?id=100&lang=ja";
        assert!(embed_result(url, "100"));
        assert!(!embed_result(url, "101"));
        assert!(!embed_result(&format!("{url}&id=100"), "100"));
        assert!(!embed_result("https://x.com/tweet-result?id=100", "100"));
        assert!(allowed_resource("https://pbs.twimg.com/media/sample.jpg"));
        for uri in [
            "http://x.com/",
            "https://x.com.example.org/",
            "https://x.com:444/",
            concat!("https://user", "@", "x.com/"),
            "file:///test",
            "https://localhost/",
            "https://127.0.0.1/",
            "https://example.org/",
        ] {
            assert!(!allowed_resource(uri));
        }
        assert!(read(Fetcher::new(), "1?foo", None).is_none());
    }
}
