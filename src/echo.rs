//! 仅当用户选择本地示例时启动，不访问外网，也不记录请求。
use serde_json::{json, Value};
use std::{thread, time::Duration};
use tiny_http::{Header, Response, Server};

/// 创建随机回环端口，只返回当前请求数据。拒绝其他 Host。
pub fn start() -> Result<String, String> {
    let server = Server::http("127.0.0.1:0").map_err(|_| "本地端口不可用")?;
    let host = server.server_addr().to_string();
    let origin = format!("http://{host}");
    thread::spawn(move || {
        for mut req in server.incoming_requests() {
            if !req
                .headers()
                .iter()
                .any(|h| h.field.equiv("Host") && h.value.as_str() == host)
            {
                let _ = req.respond(Response::empty(403));
                continue;
            }
            let method = req.method().to_string();
            let path = req.url().to_owned();
            if path == "/slow" {
                thread::spawn(move || {
                    thread::sleep(Duration::from_secs(4));
                    let _ = req.respond(Response::from_string("done"));
                });
                continue;
            }
            let ct = req
                .headers()
                .iter()
                .find(|h| h.field.equiv("Content-Type"))
                .map(|h| h.value.as_str().to_string())
                .unwrap_or_default();
            if req.body_length().is_some_and(|n| n > 26 * 1024 * 1024) {
                let _ = req.respond(Response::empty(413));
                continue;
            }
            let mut body = Vec::new();
            use std::io::Read;
            if req
                .as_reader()
                .take(26 * 1024 * 1024)
                .read_to_end(&mut body)
                .is_err()
            {
                continue;
            }
            let content: Value = if ct.starts_with("multipart/") {
                json!({"type":"multipart","bytes":body.len()})
            } else if body.is_empty() {
                Value::Null
            } else {
                serde_json::from_slice(&body)
                    .unwrap_or_else(|_| json!(String::from_utf8_lossy(&body)))
            };
            let json =
                json!({"ok":true,"method":method,"path":path,"contentType":ct,"body":content});
            let _ = req.respond(
                Response::from_string(json.to_string())
                    .with_header(
                        Header::from_bytes("Content-Type", "application/json; charset=utf-8")
                            .unwrap(),
                    )
                    .with_header(Header::from_bytes("Cache-Control", "no-store").unwrap()),
            );
        }
    });
    Ok(origin)
}
