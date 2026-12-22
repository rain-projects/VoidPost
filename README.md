# VoidPost

A lightweight HTTP client for Windows, built with Rust, Tauri and Vue. Paste a cURL command, edit the request and inspect the response. No account required.

VoidPost 是一款轻量的 Windows 接口调试工具。输入 URL 或粘贴 cURL 即可开始。你可以在多个标签页里测试不同请求，查看响应头和 JSON 原文，再把常用请求收藏到本机。

**0.2.0 试用版** · Windows x64 · [从源码构建](#从源码构建) · [MIT 许可证](LICENSE)

## 试试第一个请求

1. 按下方步骤构建并启动程序，选择左侧「本机示例 → 查询会员」。
2. 把 Query 表中的 `limit` 改为 `5`，观察地址栏同步更新。
3. 按 `Ctrl+Enter` 发送，在响应的 `path` 中核对参数。示例服务仅监听本机回环地址，无需外部 API。

## 调试功能

- 请求和响应可以上下或左右分栏，支持浅色与深色主题。顶部可一键切换布局和主题。
- 在地址栏输入 URL 或粘贴常见 cURL 命令。左边的「查询会员」与「提交 JSON」可选用本机示例，点发送才会发业务请求。示例使用随机回环端口，应用退出后停止。
- 在地址中填 `/members/{id}` 或 `/members/:id`，进入「路径参数」给 id 赋值。Query 表和地址栏双向更新。支持重复键，取消勾选即可临时排除某一项。
- 正文可选 JSON、文本、x-www-form-urlencoded、form-data。上传时选择 form-data，把字段类型改为「文件」再选择本地文件。多文件合计上限 24 MiB。
- 「认证」可选 Basic 或 Bearer。手动提供 Authorization 时请关掉另一种认证。取消只会停止客户端等待，服务端可能已经收到请求。
- 响应支持查看状态、时间、大小、原文、格式化 JSON、搜索和复制。可拖动中间的分隔条，双击复原。请求详情显示发出时构建的请求头及参数，不是底层网络抓包。
- 默认超时 30 秒，右上角可调整至 1–300 秒。默认不自动跟随跳转，可在底部为单条请求启用同源跳转。HTTPS 校验证书。

## 本地记录

快捷键包括 `Ctrl+Enter` 发送或取消、`Ctrl+L` 定位地址、`Ctrl+N` 新标签、`Ctrl+I` 导入、`Ctrl+K` 搜索侧栏、`Ctrl+S` 收藏当前请求。不要在调试过程中直接关闭整个程序，未保存标签页不会恢复。

「历史」仅在当前会话保留最近 50 次请求的参数，可重新载入后再发送。文件需重新选择。

「收藏」保存在 `%LOCALAPPDATA%\local.apilab.desktop\requests.db`。认证密码、Bearer 凭据、常见敏感请求头值和文件内容排除在收藏之外。URL、Query、正文、普通参数和其他请求头均可能含业务数据，按原文存放。保存前请检查。复制 cURL 会显示认证信息。

## 当前范围

支持常用 cURL 参数和浏览器复制形式，导入不会执行命令或读取本机路径。输出为 POSIX 引号形式。自定义 multipart 文件只复制文件名，重用时需提供实际路径。运行时的超时和跳转配置不随复制导出。遇到不支持的 cURL 选项会明确提示。

响应预览最多 8 MiB，二进制显示前 4 KiB 的十六进制。大文本关闭自动 JSON 格式化。当前版本专注本地 HTTP 调试，暂未包含环境管理、自动 Cookie 会话、前后置脚本或云端同步。

## 从源码构建

准备 Windows x64、Rust MSVC、Visual Studio C++ 构建工具、Node.js 24 和 WebView2。使用 PowerShell 执行以下命令。

```powershell
git clone https://github.com/rain-projects/VoidPost.git
Set-Location VoidPost
npm ci --ignore-scripts
npm test
npm run typecheck
npm run build
cargo test --release --locked
cargo build --release --locked
.\target\release\voidpost.exe
```

输出在 `target\release\voidpost.exe`。普通测试只使用本机回环服务。单独的 `cargo test --release --locked tests::public_https -- --ignored` 会访问公开示例页。桌面自测参数 `--self-test` 仅用于空的可写工作目录，在该目录内创建隔离的测试数据、隐藏窗口和 self-test-result.json。

## 工程结构

- `src/http.rs`、`src/echo.rs`、`src/main.rs` 分别处理请求、示例回显、桌面命令与本地存储。
- `src/model.ts` 处理参数、cURL 和请求快照。`src/workspace.ts` 管理标签页和收藏。
- `src/app.tsx`、`src/panels.tsx`、`src/editor.ts` 实现工作台、请求响应面板和代码编辑器。
- `tests/requests.test.mjs`、`src/tests.rs`、`src/selftest.ts` 覆盖前端模型、传输与桌面流程。

## 反馈与贡献

欢迎通过 [Issues](https://github.com/rain-projects/VoidPost/issues) 提交问题。请附上 Windows 版本、复现步骤及预期结果。分享请求或截图前请移除真实凭据、内部地址和个人信息。提交 Pull Request 前请运行上方的测试和类型检查。

## 许可证

VoidPost 源码按 [MIT License](LICENSE) 发布。第三方依赖沿用各自的许可证。
