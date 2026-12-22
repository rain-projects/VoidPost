//! HTTP 传输。传入的内容已经过参数展开，文件只接受用户在 WebView 中选择的字节。
use base64::{engine::general_purpose::STANDARD, Engine};
use reqwest::{
    header::{HeaderName, HeaderValue, CONTENT_TYPE},
    multipart::{Form, Part},
    Client, Method, Url,
};
use serde::{Deserialize, Serialize};
use std::{
    collections::HashMap,
    sync::Mutex,
    time::{Duration, Instant},
};
use tokio::sync::oneshot;

/// 界面预览解压后的前 8 MiB，避免大响应冻结窗口。
const PREVIEW: usize = 8 * 1024 * 1024;
/// 表单中的一个文本或文件字段。重复键保持输入顺序。
#[derive(Deserialize, Debug)]
pub struct Field {
    /// 表单字段名。
    pub key: String,
    /// 文本值或文件的 Base64 字节。
    pub value: String,
    /// 存在时按文件发送，不读取磁盘路径。
    pub filename: Option<String>,
    /// 浏览器识别的文件 MIME。
    pub mime: Option<String>,
}

/// 单次发送的不可变快照。
#[derive(Deserialize, Debug)]
#[serde(rename_all = "camelCase")]
pub struct Input {
    /// 包含查询参数的绝对地址。
    pub url: String,
    /// 标准 HTTP 方法。
    pub method: String,
    /// 可重复的请求头。
    pub headers: Vec<(String, String)>,
    /// none、raw、json、urlencoded 或 multipart。
    pub kind: String,
    /// 文本或已编码的表单。
    pub text: String,
    /// 文件和普通字段。
    pub parts: Vec<Field>,
    /// 包括读取响应体在内的超时秒数。
    pub timeout: u64,
    /// 是否跟随同源跳转。
    pub follow: bool,
}

/// 交给 UI 的响应与实际构建的请求摘要。
#[derive(Serialize, Debug)]
#[serde(rename_all = "camelCase")]
pub struct Reply {
    /// HTTP 状态码，包括非 2xx。
    pub status: u16,
    /// 标准状态描述。
    pub reason: String,
    /// 最终访问地址。
    pub final_url: String,
    /// 首次提交时由请求构造器设置的头。
    pub outgoing: Vec<(String, String)>,
    /// 不合并重复的 Set-Cookie。
    pub headers: Vec<(String, String)>,
    /// 解码文本或十六进制预览。
    pub body: String,
    /// 已保留的响应体字节数。
    pub bytes: usize,
    /// 是否超过上限。
    pub truncated: bool,
    /// 是否按二进制展示。
    pub binary: bool,
    /// 到响应头的耗时，毫秒。
    pub first_ms: u128,
    /// 从发出到接收完成或截断，毫秒。
    pub ms: u128,
}

/// 上限与同源限制防止自定义鉴权字段跟随跳转发送给其他主机。
fn client(follow: bool) -> Client {
    let policy = if follow {
        reqwest::redirect::Policy::custom(|attempt| {
            if attempt.previous().len() >= 8 {
                return attempt.error("重定向次数超过 8 次");
            }
            if attempt
                .previous()
                .first()
                .is_some_and(|u| u.origin() == attempt.url().origin())
            {
                attempt.follow()
            } else {
                attempt.stop()
            }
        })
    } else {
        reqwest::redirect::Policy::none()
    };
    Client::builder()
        .redirect(policy)
        .pool_idle_timeout(Duration::from_secs(45))
        .user_agent("VoidPost/0.2")
        .build()
        .expect("本机 HTTP 服务初始化失败")
}
/// 支持并行标签页，按照本次发送的唯一标识取消。
pub struct Http {
    /// 保留连接池，按跟随策略复用。
    clients: [std::sync::OnceLock<Client>; 2],
    /// 取消后丢弃正在等待的 future，不重新发送。
    pending: Mutex<HashMap<String, oneshot::Sender<()>>>,
}
impl Default for Http {
    fn default() -> Self {
        Self {
            clients: Default::default(),
            pending: Default::default(),
        }
    }
}
impl Http {
    pub fn stop(&self, id: &str) -> bool {
        self.pending
            .lock()
            .unwrap()
            .remove(id)
            .is_some_and(|tx| tx.send(()).is_ok())
    }
    pub async fn send(&self, id: String, input: Input) -> Result<Reply, String> {
        let (tx, rx) = oneshot::channel();
        {
            let mut map = self.pending.lock().unwrap();
            if map.contains_key(&id) {
                return Err("该请求正在发送".into());
            }
            map.insert(id.clone(), tx);
        }
        let result = tokio::select! {
            biased;
            _=rx=>Err("已停止等待。服务端可能已收到请求。".into()),
            result=self.execute(input)=>result,
        };
        self.pending.lock().unwrap().remove(&id);
        result
    }
    async fn execute(&self, input: Input) -> Result<Reply, String> {
        let url = Url::parse(input.url.trim()).map_err(|_| "请输入完整的 HTTP 或 HTTPS 地址")?;
        if !matches!(url.scheme(), "http" | "https") || url.host().is_none() {
            return Err("仅支持 http:// 和 https:// 地址".into());
        }
        if url.password().is_some() || !url.username().is_empty() {
            return Err("请将地址里的用户名和密码移到「认证」中".into());
        }
        let method = Method::from_bytes(input.method.as_bytes()).map_err(|_| "请求方法错误")?;
        if !matches!(
            method.as_str(),
            "GET" | "POST" | "PUT" | "HEAD" | "PATCH" | "DELETE" | "OPTIONS"
        ) {
            return Err("不支持此方法".into());
        }
        let http = self.clients[input.follow as usize].get_or_init(|| client(input.follow));
        let mut builder = http
            .request(method, url)
            .timeout(Duration::from_secs(input.timeout.clamp(1, 300)));
        let mut content = false;
        for (key, value) in input.headers {
            let k = HeaderName::from_bytes(key.trim().as_bytes())
                .map_err(|_| format!("请求头名称无效：{key}"))?;
            if matches!(k.as_str(), "content-length" | "transfer-encoding") {
                continue;
            }
            if k == CONTENT_TYPE {
                if input.kind == "multipart" {
                    continue;
                }
                content = true;
            }
            let v = HeaderValue::from_bytes(value.as_bytes())
                .map_err(|_| format!("请求头 {key} 不能包含换行或控制字符"))?;
            builder = builder.header(k, v);
        }
        match input.kind.as_str() {
            "none" => {}
            "json" | "raw" | "urlencoded" => {
                let ct = match input.kind.as_str() {
                    "json" => "application/json",
                    "urlencoded" => "application/x-www-form-urlencoded",
                    _ => "text/plain; charset=utf-8",
                };
                if !content {
                    builder = builder.header(CONTENT_TYPE, ct)
                }
                builder = builder.body(input.text);
            }
            "multipart" => {
                let mut form = Form::new();
                let mut size = 0;
                for row in input.parts {
                    if row.key.contains(['\r', '\n']) {
                        return Err("表单字段名不允许换行".into());
                    }
                    if let Some(name) = row.filename {
                        if name.contains(['\r', '\n']) {
                            return Err("文件名不允许换行".into());
                        }
                        let bytes = STANDARD.decode(row.value).map_err(|_| "所选文件读取失败")?;
                        size += bytes.len();
                        if size > 24 * 1024 * 1024 {
                            return Err("文件总量超过 24 MiB".into());
                        }
                        let part = Part::bytes(bytes)
                            .file_name(name)
                            .mime_str(
                                row.mime
                                    .as_deref()
                                    .filter(|x| !x.is_empty())
                                    .unwrap_or("application/octet-stream"),
                            )
                            .map_err(|_| "文件类型无效")?;
                        form = form.part(row.key, part);
                    } else {
                        form = form.text(row.key, row.value)
                    }
                }
                builder = builder.multipart(form);
            }
            _ => return Err("不支持的请求体格式".into()),
        }
        let request = builder
            .build()
            .map_err(|_| "请求构建失败，请检查地址和参数")?;
        let outgoing = header_rows(request.headers());
        let start = Instant::now();
        let mut response = http.execute(request).await.map_err(describe)?;
        let first_ms = start.elapsed().as_millis();
        let status = response.status();
        let headers = header_rows(response.headers());
        let ct = response
            .headers()
            .get(CONTENT_TYPE)
            .and_then(|v| v.to_str().ok())
            .unwrap_or_default()
            .to_lowercase();
        let mut bytes = Vec::new();
        let mut truncated = false;
        while let Some(chunk) = response.chunk().await.map_err(describe)? {
            let remain = PREVIEW - bytes.len();
            bytes.extend_from_slice(&chunk[..remain.min(chunk.len())]);
            if chunk.len() > remain {
                truncated = true;
                break;
            }
        }
        let ms = start.elapsed().as_millis();
        let (body, binary) = decode_body(&bytes, &ct);
        Ok(Reply {
            status: status.as_u16(),
            reason: status.canonical_reason().unwrap_or("").into(),
            headers,
            outgoing,
            final_url: response.url().to_string(),
            body,
            bytes: bytes.len(),
            truncated,
            binary,
            first_ms,
            ms,
        })
    }
}

fn header_rows(h: &reqwest::header::HeaderMap) -> Vec<(String, String)> {
    h.iter()
        .map(|(k, v)| {
            (
                k.to_string(),
                String::from_utf8_lossy(v.as_bytes()).into_owned(),
            )
        })
        .collect()
}
/// 对非文本类型只显示首段，不把响应作为 HTML 或 JavaScript 执行。
fn decode_body(bytes: &[u8], ct: &str) -> (String, bool) {
    let enc = ct.split(';').find_map(|s| {
        let (k, v) = s.split_once('=')?;
        if k.trim() == "charset" {
            encoding_rs::Encoding::for_label(v.trim().trim_matches('"').as_bytes())
        } else {
            None
        }
    });
    let binary = ct.starts_with("image/") && !ct.contains("svg")
        || ct.starts_with("audio/")
        || ct.starts_with("video/")
        || ct.starts_with("application/octet-stream")
        || ct.starts_with("application/pdf")
        || (enc.is_none() && bytes.iter().take(256).any(|b| *b == 0));
    if binary {
        let text = bytes
            .chunks(16)
            .take(256)
            .enumerate()
            .map(|(i, c)| {
                format!(
                    "{:08x}  {}",
                    i * 16,
                    c.iter()
                        .map(|b| format!("{b:02x}"))
                        .collect::<Vec<_>>()
                        .join(" ")
                )
            })
            .collect::<Vec<_>>()
            .join("\n");
        return (text, true);
    }
    (
        enc.unwrap_or(encoding_rs::UTF_8)
            .decode(bytes)
            .0
            .into_owned(),
        false,
    )
}
fn describe(e: reqwest::Error) -> String {
    use std::error::Error;
    if e.is_timeout() {
        return "请求超时。请检查服务状态，或调大超时时间。".into();
    }
    let mut reason = e.source();
    let mut details = String::new();
    while let Some(err) = reason {
        details = err.to_string();
        reason = err.source()
    }
    if e.is_connect() {
        format!("连接失败，请检查地址、端口和证书。{details}")
    } else if e.is_decode() {
        format!("响应解码失败。{details}")
    } else {
        format!("请求未完成。{details}")
    }
}
