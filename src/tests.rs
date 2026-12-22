//! 使用回环地址验证真实 HTTP 请求，不接触用户服务。
use super::*;
use std::time::Duration;
use tiny_http::{Header, Response, Server};

/// 单独运行的 HTTPS 连通性测试，只读取公共示例页，无用户数据。
#[tokio::test]
#[ignore]
async fn public_https() {
    let req = request("https://example.com/".into());
    let reply = Http::default().send("public".into(), req).await.unwrap();
    assert_eq!(reply.status, 200);
    assert!(reply.body.contains("Example Domain"));
}
fn request(url: String) -> Input {
    Input {
        method: "GET".into(),
        url,
        headers: vec![],
        kind: "none".into(),
        text: String::new(),
        parts: vec![],
        timeout: 3,
        follow: false,
    }
}
/// 每次测试独立端口，避免并行测试共享状态。
fn once(f: impl FnOnce(tiny_http::Request) + Send + 'static) -> String {
    let server = Server::http("127.0.0.1:0").unwrap();
    let url = format!("http://{}/test", server.server_addr());
    std::thread::spawn(move || {
        let r = server
            .recv_timeout(Duration::from_secs(3))
            .unwrap()
            .unwrap();
        f(r)
    });
    url
}
#[tokio::test]
async fn json_query_and_headers() {
    let mut r = request(
        once(|mut req| {
            assert_eq!(req.method().as_str(), "PATCH");
            assert_eq!(req.url(), "/test?a=1&a=2");
            assert_eq!(
                req.headers()
                    .iter()
                    .filter(|h| h.field.equiv("X-Lab"))
                    .count(),
                2
            );
            assert!(req
                .headers()
                .iter()
                .any(|h| h.field.equiv("content-type") && h.value.as_str() == "application/json"));
            let mut body = String::new();
            req.as_reader().read_to_string(&mut body).unwrap();
            assert_eq!(body, "{\"值\":1}");
            let h = Header::from_bytes("Set-Cookie", "x=1").unwrap();
            req.respond(
                Response::from_string("不存在")
                    .with_status_code(404)
                    .with_header(h.clone())
                    .with_header(h),
            )
            .unwrap()
        }) + "?a=1&a=2",
    );
    r.method = "PATCH".into();
    r.kind = "json".into();
    r.text = "{\"值\":1}".into();
    r.headers = vec![("X-Lab".into(), "1".into()), ("X-Lab".into(), "2".into())];
    let reply = Http::default().send("json".into(), r).await.unwrap();
    assert_eq!(reply.status, 404);
    assert_eq!(reply.bytes, 9);
    assert_eq!(reply.body, "不存在");
    assert_eq!(
        reply
            .headers
            .iter()
            .filter(|(k, _)| k == "set-cookie")
            .count(),
        2
    );
}
#[tokio::test]
async fn multipart_preserves_file_bytes() {
    let mut r = request(once(|mut req| {
        assert!(req.headers().iter().any(|h| h.field.equiv("content-type")
            && h.value.as_str().contains("multipart/form-data; boundary=")));
        let mut buf = Vec::new();
        req.as_reader().read_to_end(&mut buf).unwrap();
        assert!(buf.windows(3).any(|x| x == [0, 0xff, 1]));
        let text = String::from_utf8_lossy(&buf);
        assert!(text.contains("alice") && text.contains("a.bin"));
        req.respond(Response::empty(204)).unwrap()
    }));
    r.method = "POST".into();
    r.kind = "multipart".into();
    r.headers
        .push(("Content-Type".into(), "multipart/form-data".into()));
    r.parts.push(http::Field {
        key: "name".into(),
        value: "alice".into(),
        filename: None,
        mime: None,
    });
    r.parts.push(http::Field {
        key: "file".into(),
        value: "AP8B".into(),
        filename: Some("a.bin".into()),
        mime: None,
    });
    assert_eq!(
        Http::default().send("f".into(), r).await.unwrap().status,
        204
    )
}
#[tokio::test]
async fn encoded_body_and_charset() {
    let mut r = request(once(|mut req| {
        let mut text = String::new();
        req.as_reader().read_to_string(&mut text).unwrap();
        assert_eq!(text, "a=1%202&a=%2B");
        req.respond(
            Response::from_data(vec![0xd6, 0xd0, 0xce, 0xc4]).with_header(
                Header::from_bytes("Content-Type", "text/plain; charset=GBK").unwrap(),
            ),
        )
        .unwrap()
    }));
    r.method = "POST".into();
    r.kind = "urlencoded".into();
    r.text = "a=1%202&a=%2B".into();
    assert_eq!(
        Http::default().send("gb".into(), r).await.unwrap().body,
        "中文"
    )
}
#[tokio::test]
async fn cancel_one_tab_only() {
    let origin = echo::start().unwrap();
    let http = Http::default();
    let slow = http.send("a".into(), request(format!("{origin}/slow")));
    let cancel = async {
        tokio::time::sleep(Duration::from_millis(60)).await;
        assert!(http.stop("a"))
    };
    let fast = http.send("b".into(), request(format!("{origin}/ok")));
    let (stopped, _, reply) = tokio::join!(slow, cancel, fast);
    assert!(stopped.unwrap_err().contains("停止"));
    assert_eq!(reply.unwrap().status, 200);
    assert!(!http.stop("a"));
}
#[tokio::test]
async fn total_timeout() {
    let mut r = request(echo::start().unwrap() + "/slow");
    r.timeout = 1;
    assert!(Http::default()
        .send("slow".into(), r)
        .await
        .unwrap_err()
        .contains("超时"));
}
#[tokio::test]
async fn invalid_input_fails_before_request() {
    let h = Http::default();
    for url in [
        "file:///C:/invalid",
        "xxx",
        "ftp://invalid",
        "https://user:pass@example.invalid",
    ] {
        assert!(h.send("x".into(), request(url.into())).await.is_err());
    }
    let mut r = request("http://localhost".into());
    r.headers.push(("X-Id".into(), "a\nb".into()));
    assert!(h.send("x".into(), r).await.unwrap_err().contains("请求头"));
}
#[tokio::test]
async fn limit_large_response() {
    let r = request(once(|req| {
        let _ = req.respond(Response::from_data(vec![65; 8 * 1024 * 1024 + 1]));
    }));
    let res = Http::default().send("large".into(), r).await.unwrap();
    assert!(res.truncated);
    assert_eq!(res.bytes, 8 * 1024 * 1024);
}
#[tokio::test]
async fn no_cross_origin_redirect() {
    let mut r = request(once(|req| {
        req.respond(
            Response::empty(302)
                .with_header(Header::from_bytes("Location", "http://127.0.0.1:1/other").unwrap()),
        )
        .unwrap()
    }));
    r.follow = true;
    assert_eq!(
        Http::default().send("r".into(), r).await.unwrap().status,
        302
    )
}
#[test]
fn persistence() {
    let db = database(std::path::Path::new(":memory:")).unwrap();
    let doc = json!({"id":"one","name":"试用"}).to_string();
    upsert(&db, "one", &doc).unwrap();
    upsert(&db, "one", &doc).unwrap();
    assert_eq!(list(&db).unwrap(), vec![doc.clone()]);
    assert!(upsert(&db, "another", &doc).is_err());
}
