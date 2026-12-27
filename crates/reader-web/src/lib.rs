mod edit;
mod render;
use axum::{
    Router,
    body::Body,
    extract::{Request, State},
    http::{HeaderValue, Method, StatusCode, header},
    response::{IntoResponse, Response, Sse, sse::Event},
};
use reader_core::{ReadingPosition, Workspace, decode, encode, is_note};
use render::render;
use serde_json::{Value, json};
use std::{collections::HashMap, io, net::TcpListener, sync::Arc};
use tokio::{
    runtime::{Builder, Runtime},
    sync::watch,
};
use tokio_util::io::ReaderStream;

const CSP: &str = "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; font-src 'self'; img-src 'self' data: https: http:; connect-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'";
const HTML: &str = include_str!("../../../web/index.html");
fn asset(path: &str) -> Option<(&'static str, &'static [u8])> {
    Some(match path {
        "edit.js" => ("text/javascript", include_bytes!("../../../web/edit.js")),
        "graph.js" => ("text/javascript", include_bytes!("../../../web/graph.js")),
        "reader.js" => ("text/javascript", include_bytes!("../../../web/reader.js")),
        "style.css" => ("text/css", include_bytes!("../../../web/style.css")),
        "syntax.css" => (
            "text/css",
            include_bytes!("../../../node_modules/@highlightjs/cdn-assets/styles/github.min.css"),
        ),
        "highlight.js" => (
            "text/javascript",
            include_bytes!("../../../node_modules/@highlightjs/cdn-assets/highlight.min.js"),
        ),
        "purify.js" => (
            "text/javascript",
            include_bytes!("../../../node_modules/dompurify/dist/purify.min.js"),
        ),
        "mermaid.js" => (
            "text/javascript",
            include_bytes!("../../../node_modules/mermaid/dist/mermaid.min.js"),
        ),
        "source-serif-4.woff2" => (
            "font/woff2",
            include_bytes!(
                "../../../node_modules/@fontsource-variable/source-serif-4/files/source-serif-4-latin-wght-normal.woff2"
            ),
        ),
        "source-sans-3.woff2" => (
            "font/woff2",
            include_bytes!(
                "../../../node_modules/@fontsource-variable/source-sans-3/files/source-sans-3-latin-wght-normal.woff2"
            ),
        ),
        _ => return None,
    })
}
fn response(data: impl Into<Body>, mime: &str) -> Response {
    Response::builder()
        .header(header::CONTENT_TYPE, mime)
        .body(data.into())
        .unwrap()
}
fn json_response(data: Value) -> Response {
    response(data.to_string(), "application/json")
}
fn route(site: &Site, uri: &str) -> Option<Response> {
    let ws = &site.ws;
    let (raw, params) = uri.split_once('?').unwrap_or((uri, ""));
    let path = decode(raw.strip_prefix('/')?)?;
    if raw.starts_with("/~/") {
        let api = &path[2..];
        if let Some((mime, data)) = asset(api) {
            return Some(response(data, mime));
        }
        let v2 = api.starts_with("v2/");
        let route = api.strip_prefix("v2/").unwrap_or(api);
        if v2 && route == "saves" && site.token.is_some() {
            return Some(json_response(json!(ws.saves())));
        }
        if route == "index" {
            let c = ws.refresh().ok()?;
            let mut result = json!({"folder":ws.folder,"files":c.files});
            if v2 {
                if let Some(token) = &site.token {
                    result["edit"] = json!(token);
                    result["saves"] = json!(ws.saves());
                }
                result["sync"] = json!(site.pages.is_some());
                result["initial"] = json!(c.initial);
                result["revision"] = json!(c.revision)
            }
            return Some(json_response(result));
        }
        if let Some(file) = route.strip_prefix("page/") {
            let doc = match ws.read(file) {
                Ok(doc) => doc,
                Err(e) if e.kind() == io::ErrorKind::NotFound => return None,
                Err(e) => {
                    let mut res = response(e.to_string(), "text/plain; charset=utf-8");
                    *res.status_mut() = StatusCode::UNPROCESSABLE_ENTITY;
                    return Some(res);
                }
            };
            let tag = if v2 && site.token.is_some() {
                ws.draft(file)
                    .ok()
                    .filter(|draft| draft.text == doc.source.replace("\r\n", "\n"))
                    .map(|d| d.tag)
            } else {
                None
            };
            let hit = params.strip_prefix("hit=").and_then(|v| {
                let mut parts = v.split('-');
                let revision = parts.next()?.parse::<u64>().ok()?;
                let start = parts.next()?.parse().ok()?;
                let end = parts.next()?.parse().ok()?;
                (revision == doc.revision && start < end).then_some(start..end)
            });
            let html = render(&doc, hit);
            return Some(json_response(if v2 {
                let mut data = json!({"revision":doc.revision,"outline":doc.outline,"length":doc.root.span.end,"html":html,"source":doc.source.as_ref()});
                if let Some(tag) = tag {
                    data["tag"] = json!(tag);
                }
                data
            } else {
                json!(html)
            }));
        }
        if v2 && route == "graph" {
            use reader_core::{GraphQuery, Scope};
            let mut query = GraphQuery::default();
            for (name, value) in form_urlencoded::parse(params.as_bytes()) {
                match name.as_ref() {
                    "file" => query.file = value.into_owned(),
                    "q" => query.filter = value.chars().take(256).collect(),
                    "expand" if query.expanded.len() < 32 => {
                        query.expanded.push(value.into_owned())
                    }
                    "scope" => {
                        query.scope = match value.as_ref() {
                            "in" => Scope::Incoming,
                            "out" => Scope::Outgoing,
                            "folder" => Scope::Folder,
                            _ => Scope::Both,
                        }
                    }
                    _ => (),
                }
            }
            return Some(json_response(json!(ws.graph(&query, || false).ok()?)));
        }
        if route == "search" || v2 && route == "files" {
            let args: HashMap<_, _> = form_urlencoded::parse(params.as_bytes()).collect();
            let q = args
                .get("q")
                .map(|s| s.trim().chars().take(256).collect::<String>())
                .unwrap_or_default();
            if route == "files" {
                let c = ws.catalog();
                let results = c
                    .find(&q)
                    .into_iter()
                    .map(|f| json!({"file":f}))
                    .collect::<Vec<_>>();
                return Some(json_response(
                    json!({"results":results,"revision":c.revision,"truncated":false}),
                ));
            }
            let result = ws
                .search(&q, args.get("backlinks").map(|s| s.as_ref()))
                .ok()?;
            return Some(json_response(if v2 {
                json!(result)
            } else {
                Value::Array(
                    result
                        .results
                        .iter()
                        .map(|h| json!({"file":h.file,"excerpt":h.excerpt}))
                        .collect(),
                )
            }));
        }
    }
    if path.is_empty() || is_note(&path) {
        return Some(response(HTML, "text/html; charset=utf-8"));
    }
    let (file, mime) = ws.asset(&path).ok()?;
    let stream = ReaderStream::new(tokio::fs::File::from_std(file));
    Some(response(Body::from_stream(stream), mime))
}
struct Update {
    page: ReadingPosition,
    sender: Option<String>,
}

fn publish(pages: &watch::Sender<Update>, file: &str, fragment: &str, sender: Option<String>) {
    pages.send_if_modified(|current| {
        if current.page.file == file
            && current.page.fragment == fragment
            && current.page.offset.is_none()
        {
            return false;
        }
        current.page = ReadingPosition {
            file: file.into(),
            fragment: fragment.into(),
            offset: None,
        };
        current.sender = sender;
        true
    });
}

// A delayed scroll must never navigate back to a previous document or heading.
fn scroll(
    pages: &watch::Sender<Update>,
    file: &str,
    fragment: Option<&str>,
    offset: usize,
    sender: Option<String>,
) {
    pages.send_if_modified(|current| {
        if current.page.file != file
            || fragment.is_some_and(|f| f != current.page.fragment)
            || current.page.offset == Some(offset)
        {
            return false;
        }
        current.page.offset = Some(offset);
        current.sender = sender;
        true
    });
}

// Send the latest page on connection and reconnect. Slow tabs can skip
// intermediate pages without accumulating a queue of obsolete destinations.
fn events(pages: &watch::Sender<Update>) -> Response {
    let mut rx = pages.subscribe();
    rx.mark_changed();
    let stream = futures_util::stream::unfold(rx, |mut rx| async move {
        rx.changed().await.ok()?;
        let event = {
            let update = rx.borrow_and_update();
            serde_json::to_string(&(&update.page, &update.sender))
                .map(|data| Event::default().data(data))
        };
        Some((event, rx))
    });
    Sse::new(stream).into_response()
}

struct Site {
    token: Option<String>,
    pages: Option<watch::Sender<Update>>,
    ws: Arc<Workspace>,
    hosts: Vec<String>,
}
fn error(status: StatusCode) -> Response {
    let mut res = response(status.canonical_reason().unwrap_or("Error"), "text/plain");
    *res.status_mut() = status;
    res
}
async fn respond(State(site): State<Arc<Site>>, req: Request) -> Response {
    let hosts = req.headers().get_all(header::HOST);
    let valid = hosts.iter().count() == 1
        && hosts.iter().any(|h| {
            site.hosts
                .iter()
                .any(|host| h.as_bytes() == host.as_bytes())
        });
    let mut reply = if !valid {
        error(StatusCode::FORBIDDEN)
    } else if req.uri().path().starts_with("/~/v2/edit/") {
        edit::respond(site, req).await
    } else if let Some(pages) = &site.pages
        && req.uri().path() == "/~/v2/navigation"
    {
        if req.method() == Method::GET {
            events(pages)
        } else if req.method() == Method::POST
            && req
                .headers()
                .get(header::ORIGIN)
                .is_some_and(|origin| origin == &format!("http://{}", site.hosts[0]))
        {
            let args: HashMap<_, _> =
                form_urlencoded::parse(req.uri().query().unwrap_or("").as_bytes()).collect();
            let file = args.get("file").map_or("", |v| v.as_ref());
            let fragment = args.get("fragment").map_or("", |v| v.as_ref());
            if is_note(file)
                && site.ws.catalog().contains(file)
                && !fragment.chars().any(char::is_control)
            {
                let sender = Some(args.get("client").map_or("", |v| v.as_ref()).to_owned());
                if let Some(raw) = args.get("offset") {
                    match raw.parse::<usize>() {
                        Ok(offset) if offset <= 32 * 1024 * 1024 => {
                            scroll(pages, file, Some(fragment), offset, sender);
                            StatusCode::NO_CONTENT.into_response()
                        }
                        _ => error(StatusCode::BAD_REQUEST),
                    }
                } else {
                    publish(pages, file, fragment, sender);
                    StatusCode::NO_CONTENT.into_response()
                }
            } else {
                error(StatusCode::NOT_FOUND)
            }
        } else {
            error(StatusCode::FORBIDDEN)
        }
    } else if req.method() == Method::GET {
        let uri = req.uri().to_string();
        tokio::task::spawn_blocking(move || route(&site, &uri))
            .await
            .map(|page| page.unwrap_or_else(|| error(StatusCode::NOT_FOUND)))
            .unwrap_or_else(|_| error(StatusCode::INTERNAL_SERVER_ERROR))
    } else {
        error(StatusCode::FORBIDDEN)
    };
    let image = reply
        .headers()
        .get(header::CONTENT_TYPE)
        .is_some_and(|h| h.as_bytes().starts_with(b"image/"));
    let headers = reply.headers_mut();
    headers.insert(
        header::X_CONTENT_TYPE_OPTIONS,
        HeaderValue::from_static("nosniff"),
    );
    headers.insert(
        header::REFERRER_POLICY,
        HeaderValue::from_static("no-referrer"),
    );
    headers.insert(header::CACHE_CONTROL, HeaderValue::from_static("no-store"));
    headers.insert(
        header::CONTENT_SECURITY_POLICY,
        HeaderValue::from_static(if image {
            "sandbox; default-src 'none'; style-src 'unsafe-inline'"
        } else {
            CSP
        }),
    );
    reply
}
pub struct Navigation {
    tx: watch::Sender<Update>,
    rx: watch::Receiver<Update>,
}
impl Navigation {
    pub fn new(file: &str, fragment: &str) -> Self {
        let (tx, rx) = watch::channel(Update {
            page: ReadingPosition {
                file: file.into(),
                fragment: fragment.into(),
                offset: None,
            },
            sender: None,
        });
        Self { tx, rx }
    }
    pub fn set(&mut self, file: &str, fragment: &str) {
        if is_note(file) {
            publish(&self.tx, file, fragment, None);
        }
    }
    pub fn scroll(&self, file: &str, offset: usize) {
        scroll(&self.tx, file, None, offset, None)
    }
    pub fn changed(&mut self) -> Option<ReadingPosition> {
        if !self.rx.has_changed().ok()? {
            return None;
        }
        let update = self.rx.borrow_and_update();
        update.sender.as_ref().map(|_| update.page.clone())
    }
}
pub struct Service {
    pub urls: Vec<String>,
    runtime: Option<Runtime>,
}
impl Service {
    pub fn start(
        ws: Arc<Workspace>,
        lan: bool,
        navigation: Option<&Navigation>,
    ) -> io::Result<Self> {
        if lan && ws.editing() {
            return Err(io::Error::other("Editing requires loopback"));
        }
        let token = if ws.editing() {
            let mut bytes = [0u8; 16];
            getrandom::fill(&mut bytes).map_err(|_| io::Error::other("No session randomness"))?;
            Some(format!("{:032x}", u128::from_le_bytes(bytes)))
        } else {
            None
        };
        let server = TcpListener::bind((if lan { "0.0.0.0" } else { "127.0.0.1" }, 0))?;
        server.set_nonblocking(true)?;
        let port = server.local_addr()?.port();
        let mut hosts = vec![format!("127.0.0.1:{port}")];
        if lan {
            for interface in if_addrs::get_if_addrs()? {
                if interface.ip().is_ipv4() && !interface.is_loopback() {
                    hosts.push(format!("{}:{port}", interface.ip()))
                }
            }
        }
        let urls = hosts.iter().map(|h| format!("http://{h}/")).collect();
        let site = Arc::new(Site {
            token,
            ws,
            hosts,
            pages: navigation.filter(|_| !lan).map(|nav| nav.tx.clone()),
        });
        let runtime = Builder::new_multi_thread()
            .worker_threads(2)
            .max_blocking_threads(8)
            .enable_all()
            .build()?;
        let listener = {
            let _guard = runtime.enter();
            tokio::net::TcpListener::from_std(server)?
        };
        let app = Router::new().fallback(respond).with_state(site);
        runtime.spawn(async move {
            if let Err(e) = axum::serve(listener, app).await {
                eprintln!("Web server stopped: {e}")
            }
        });
        Ok(Self {
            urls,
            runtime: Some(runtime),
        })
    }
    pub fn url(&self, file: &str, fragment: &str) -> String {
        format!(
            "{}{}?sync{}",
            self.urls[0],
            encode(file),
            if fragment.is_empty() {
                String::new()
            } else {
                format!("#{}", encode(fragment))
            }
        )
    }
}
impl Drop for Service {
    fn drop(&mut self) {
        if let Some(rt) = self.runtime.take() {
            rt.shutdown_background()
        }
    }
}
