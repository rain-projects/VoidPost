#![windows_subsystem = "windows"]
//! 本地工作台。只有明确点击保存时才把请求写入 SQLite。
mod echo;
mod http;
#[cfg(test)]
mod tests;
use http::{Http, Input, Reply};
use rusqlite::{params, Connection};
use serde_json::{json, Value};
use std::sync::Mutex;
use tauri::{Manager, State, WebviewUrl, WebviewWindowBuilder};

/// 窗口共享的本机资源，不包含 Apipost 账号。
struct Desk {
    /// 收藏到本地的快照。
    db: Mutex<Connection>,
    /// 用户主动启用的示例服务。
    sample: Mutex<Option<String>>,
    /// 仅用于独立的端到端验证。
    testing: bool,
}
fn database(path: &std::path::Path) -> rusqlite::Result<Connection> {
    let conn = Connection::open(path)?;
    conn.execute_batch(
        "CREATE TABLE IF NOT EXISTS saved
        (id TEXT PRIMARY KEY NOT NULL, doc TEXT NOT NULL, touched INTEGER NOT NULL)",
    )?;
    Ok(conn)
}
#[tauri::command]
async fn dispatch(http: State<'_, Http>, id: String, request: Input) -> Result<Reply, String> {
    http.send(id, request).await
}
#[tauri::command]
fn cancel(http: State<Http>, id: String) -> bool {
    http.stop(&id)
}
#[tauri::command]
fn example(d: State<Desk>) -> Result<String, String> {
    let mut sample = d.sample.lock().unwrap();
    if let Some(base) = sample.as_ref() {
        return Ok(base.clone());
    }
    let base = echo::start()?;
    *sample = Some(base.clone());
    Ok(base)
}
fn list(conn: &Connection) -> rusqlite::Result<Vec<String>> {
    let mut stmt = conn.prepare("SELECT doc FROM saved ORDER BY touched DESC")?;
    let rows = stmt.query_map([], |r| r.get::<_, String>(0))?;
    rows.collect()
}
#[tauri::command]
fn initialize(d: State<Desk>) -> Result<Value, String> {
    let docs = list(&d.db.lock().unwrap()).map_err(|e| e.to_string())?;
    Ok(json!({"docs":docs,"testing":d.testing}))
}
fn upsert(conn: &Connection, id: &str, doc: &str) -> Result<(), String> {
    if doc.len() > 1024 * 1024 {
        return Err("本地单条收藏上限 1 MiB，请精简请求体".into());
    }
    let v: Value = serde_json::from_str(doc).map_err(|_| "收藏数据格式错误")?;
    if id.is_empty() || v["id"] != id {
        return Err("请求标识不匹配".into());
    }
    conn.execute(
        "INSERT INTO saved VALUES(?1,?2,unixepoch('subsec')*1000)
     ON CONFLICT(id) DO UPDATE SET doc=excluded.doc,touched=excluded.touched",
        params![id, doc],
    )
    .map_err(|e| e.to_string())?;
    Ok(())
}
#[tauri::command]
fn save(d: State<Desk>, id: String, doc: String) -> Result<(), String> {
    upsert(&d.db.lock().unwrap(), &id, &doc)
}
#[tauri::command]
fn forget(d: State<Desk>, id: String) -> Result<(), String> {
    d.db.lock()
        .unwrap()
        .execute("DELETE FROM saved WHERE id=?1", [id])
        .map_err(|e| e.to_string())?;
    Ok(())
}
/// 仅在显式运行自测时写固定文件，并关闭隐藏的自测窗口。
#[tauri::command]
fn checked(d: State<Desk>, app: tauri::AppHandle, report: Value) {
    if d.testing {
        std::fs::write("self-test-result.json", report.to_string()).unwrap();
        app.exit(0)
    }
}
#[tauri::command]
fn win_drag(win: tauri::WebviewWindow) -> Result<(), String> {
    win.start_dragging().map_err(|e| e.to_string())
}
#[tauri::command]
fn win_min(win: tauri::WebviewWindow) -> Result<(), String> {
    win.minimize().map_err(|e| e.to_string())
}
#[tauri::command]
fn win_toggle_max(win: tauri::WebviewWindow) -> Result<bool, String> {
    let max = win.is_maximized().map_err(|e| e.to_string())?;
    if max {
        win.unmaximize().map_err(|e| e.to_string())?;
    } else {
        win.maximize().map_err(|e| e.to_string())?;
    }
    Ok(!max)
}
#[tauri::command]
fn win_maximized(win: tauri::WebviewWindow) -> Result<bool, String> {
    win.is_maximized().map_err(|e| e.to_string())
}
#[tauri::command]
fn win_close(win: tauri::WebviewWindow) -> Result<(), String> {
    win.close().map_err(|e| e.to_string())
}
#[tauri::command]
fn win_bg(win: tauri::WebviewWindow, dark: bool) -> Result<(), String> {
    let c = if dark {
        tauri::window::Color(11, 12, 16, 255)
    } else {
        tauri::window::Color(244, 245, 247, 255)
    };
    win.set_background_color(Some(c)).map_err(|e| e.to_string())
}
fn main() {
    let testing = std::env::args().any(|arg| arg == "--self-test");
    tauri::Builder::default()
        .manage(Http::default())
        .invoke_handler(tauri::generate_handler![
            dispatch,
            cancel,
            example,
            initialize,
            save,
            forget,
            checked,
            win_drag,
            win_min,
            win_toggle_max,
            win_maximized,
            win_close,
            win_bg
        ])
        .setup(move |app| {
            let root = if testing {
                std::env::current_dir()?.join("isolated-profile")
            } else {
                app.path().app_local_data_dir()?
            };
            std::fs::create_dir_all(&root)?;
            let db = database(&root.join("requests.db"))?;
            app.manage(Desk {
                db: Mutex::new(db),
                sample: Mutex::new(None),
                testing,
            });
            WebviewWindowBuilder::new(app, "main", WebviewUrl::default())
                .title("VoidPost  ·  接口调试")
                .inner_size(1250., 828.)
                .min_inner_size(860., 595.)
                .decorations(false)
                .shadow(true)
                .background_color(tauri::window::Color(244, 245, 247, 255))
                .center()
                .data_directory(root.join("webview"))
                .visible(!testing)
                .focused(!testing)
                .skip_taskbar(testing)
                .disable_drag_drop_handler()
                .build()?;
            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("启动 VoidPost 失败");
}
