use super::*;

pub(super) async fn respond(site: Arc<Site>, req: Request) -> Response {
    let (parts, body) = req.into_parts();
    let headers = parts.headers;
    let Some(token) = site.token.as_ref() else {
        return error(StatusCode::FORBIDDEN);
    };
    if headers.get("x-md-edit").map(|v| v.as_bytes()) != Some(token.as_bytes())
        || headers
            .get(header::ORIGIN)
            .is_none_or(|origin| origin != &format!("http://{}", site.hosts[0]))
        || !(parts.method == Method::PUT || parts.method == Method::POST)
    {
        return error(StatusCode::FORBIDDEN);
    }
    let Some(file) = decode(&parts.uri.path()["/~/v2/edit/".len()..]) else {
        return error(StatusCode::BAD_REQUEST);
    };
    let Ok(bytes) = axum::body::to_bytes(body, reader_core::EDIT_LIMIT).await else {
        return error(StatusCode::PAYLOAD_TOO_LARGE);
    };
    tokio::task::spawn_blocking(move || {
        let Ok(text) = std::str::from_utf8(&bytes) else {
            return error(StatusCode::BAD_REQUEST);
        };
        if parts.method == Method::POST {
            return match site.ws.preview(&file, text) {
                Ok(doc) => json_response(json!(render(&doc, None))),
                Err(_) => error(StatusCode::UNPROCESSABLE_ENTITY),
            };
        }
        let Some(tag) = headers.get(header::IF_MATCH).and_then(|v| v.to_str().ok()) else {
            return error(StatusCode::PRECONDITION_REQUIRED);
        };
        match site.ws.save(&file, tag, text) {
            Ok(()) => StatusCode::NO_CONTENT.into_response(),
            Err(e) => error(match e.kind() {
                io::ErrorKind::AlreadyExists => StatusCode::PRECONDITION_FAILED,
                io::ErrorKind::InvalidData => StatusCode::UNPROCESSABLE_ENTITY,
                io::ErrorKind::NotFound => StatusCode::NOT_FOUND,
                _ => StatusCode::CONFLICT,
            }),
        }
    })
    .await
    .unwrap_or_else(|_| error(StatusCode::INTERNAL_SERVER_ERROR))
}
