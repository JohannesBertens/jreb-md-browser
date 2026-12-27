mod render;
use axum::{
    Router,
    body::Body,
    extract::{Request, State},
    http::{HeaderValue, Method, StatusCode, header},
    response::Response,
};
use reader_core::{Workspace, decode, encode, is_note};
use render::render;
use serde_json::{Value, json};
use std::{collections::HashMap, io, net::TcpListener, sync::Arc};
use tokio::runtime::{Builder, Runtime};
use tokio_util::io::ReaderStream;

const CSP: &str = "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; font-src 'self'; img-src 'self' data: https: http:; connect-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'";
const HTML: &str = include_str!("../../../web/index.html");
fn asset(path: &str) -> Option<(&'static str, &'static [u8])> {
    Some(match path {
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
fn route(ws: &Workspace, uri: &str) -> Option<Response> {
    let (raw, params) = uri.split_once('?').unwrap_or((uri, ""));
    let path = decode(raw.strip_prefix('/')?)?;
    if raw.starts_with("/~/") {
        let api = &path[2..];
        if let Some((mime, data)) = asset(api) {
            return Some(response(data, mime));
        }
        let v2 = api.starts_with("v2/");
        let route = api.strip_prefix("v2/").unwrap_or(api);
        if route == "index" {
            let c = ws.refresh().ok()?;
            let mut result = json!({"folder":ws.folder,"files":c.files});
            if v2 {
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
            let hit = params.strip_prefix("hit=").and_then(|v| {
                let mut parts = v.split('-');
                let revision = parts.next()?.parse::<u64>().ok()?;
                let start = parts.next()?.parse().ok()?;
                let end = parts.next()?.parse().ok()?;
                (revision == doc.revision && start < end).then_some(start..end)
            });
            let html = render(&doc, hit);
            return Some(json_response(if v2 {
                json!({"revision":doc.revision,"outline":doc.outline,"html":html})
            } else {
                json!(html)
            }));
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
struct Site {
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
    let valid = req.method() == Method::GET
        && hosts.iter().count() == 1
        && hosts.iter().any(|h| {
            site.hosts
                .iter()
                .any(|host| h.as_bytes() == host.as_bytes())
        });
    let mut reply = if valid {
        let uri = req.uri().to_string();
        tokio::task::spawn_blocking(move || route(&site.ws, &uri))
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
pub struct Service {
    pub urls: Vec<String>,
    runtime: Option<Runtime>,
}
impl Service {
    pub fn start(ws: Arc<Workspace>, lan: bool) -> io::Result<Self> {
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
        let site = Arc::new(Site { ws, hosts });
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
            "{}{}{}",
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
