import { h, Fragment, ref, computed, onBeforeUnmount } from 'vue'
import {
  Plus,
  X,
  Search,
  Copy,
  Check,
  ChevronDown,
  WrapText,
  Braces,
  ArrowRight,
  Inbox,
  CircleAlert,
  Timer,
  Paperclip,
} from 'lucide-vue-next'
import { row, syncQuery, enabled, pretty, type Row, type Mode } from './model'
import { size, type RequestView, type ResultView, type Tab, useDesk } from './workspace'
import { CodePane } from './editor'
import './style.css'

const authOptions: [Tab['r']['auth'], string][] = [
  ['none', '无认证'],
  ['bearer', 'Bearer Token'],
  ['basic', 'Basic Auth'],
]

export function panels(d: ReturnType<typeof useDesk>) {
  const editor = ref<{ find: () => void }>()
  const reqEditor = ref<{ find: () => void }>()
  const copied = ref(false)
  const authOpen = ref(false)
  let copyTimer = 0

  function closeAuthMenu(e: MouseEvent) {
    if (!(e.target as HTMLElement)?.closest('.auth-picker')) authOpen.value = false
  }
  function onAuthKey(e: KeyboardEvent) {
    if (e.key === 'Escape') authOpen.value = false
  }
  window.addEventListener('pointerdown', closeAuthMenu)
  window.addEventListener('keydown', onAuthKey)
  onBeforeUnmount(() => {
    clearTimeout(copyTimer)
    window.removeEventListener('pointerdown', closeAuthMenu)
    window.removeEventListener('keydown', onAuthKey)
  })

  async function copyResult(text: string) {
    if (await d.copy(text)) {
      copied.value = true
      clearTimeout(copyTimer)
      copyTimer = window.setTimeout(() => (copied.value = false), 1600)
    }
  }

  const body = computed(() => {
    const t = d.current.value
    return (t.raw ? t.reply?.body : (t.prettyBody ?? t.reply?.body)) || ''
  })
  function grid(rows: Row[], p: RequestView, files = false) {
    const path = p === 'path'
    if (path && !rows.length)
      return (
        <div class="path-tip">
          <Braces size={22} />
          <span>
            在地址中使用 <code>{'/members/{id}'}</code> 或 <code>/members/:id</code>，即可在此填写路径参数。
          </span>
        </div>
      )
    const commit = () => {
      if (p === 'query') syncQuery(d.current.value.r)
      d.edit()
    }
    const items = path ? rows : [...rows, row()]
    function touch(x: Row, i: number) {
      if (i === rows.length) rows.push(x)
      commit()
    }
    return (
      <div class={'gridbox ' + (files ? 'files ' : '') + (path ? 'ispath' : '')} key={p + files}>
        <div class="kv hd">
          <div></div>
          <div>参数名</div>
          {files && <div>类型</div>}
          <div>参数值</div>
          <div></div>
        </div>
        {items.map((x, i) => {
          const fresh = i === rows.length
          return (
            <div class={'kv ' + (x.on ? '' : 'off') + (fresh ? ' fresh' : '')} key={i}>
              <div>
                {path ? null : fresh ? (
                  <Plus size={14} />
                ) : (
                  <input
                    type="checkbox"
                    aria-label="参与发送"
                    checked={x.on}
                    onChange={() => {
                      x.on = !x.on
                      commit()
                    }}
                  />
                )}
              </div>
              <input
                aria-label={'参数名 ' + (i + 1)}
                spellcheck={false}
                readonly={path}
                value={x.key}
                placeholder={fresh ? '添加参数名' : 'Key'}
                onInput={(e: any) => {
                  x.key = e.target.value
                  touch(x, i)
                }}
              />
              {files && (
                <div class="cell-select">
                  <select
                    aria-label="字段类型"
                    value={x.type}
                    onChange={(e: any) => {
                      x.type = e.target.value
                      x.value = ''
                      delete x.file
                      touch(x, i)
                    }}
                  >
                    <option value="text">文本</option>
                    <option value="file">文件</option>
                  </select>
                  <ChevronDown size={13} />
                </div>
              )}
              {files && x.type === 'file' ? (
                <label class="pick-file">
                  <Paperclip size={14} />
                  <span>
                    {x.file
                      ? x.file.name + ' · ' + size(x.file.size)
                      : x.value
                        ? '重新选择 ' + x.value
                        : '选择文件'}
                  </span>
                  <input
                    type="file"
                    onChange={(e: any) => {
                      const f = e.target.files[0]
                      if (f) {
                        x.file = f
                        x.value = f.name
                        touch(x, i)
                      }
                      e.target.value = ''
                    }}
                  />
                </label>
              ) : (
                <input
                  spellcheck={false}
                  aria-label={'参数值 ' + (i + 1)}
                  value={x.value}
                  placeholder={path ? '填写实际路径值' : fresh ? '输入参数值' : 'Value'}
                  onInput={(e: any) => {
                    x.value = e.target.value
                    touch(x, i)
                  }}
                />
              )}
              <div>
                {fresh || path ? null : (
                  <button
                    class="ico tiny row-del"
                    title="移除此行"
                    onClick={() => {
                      rows.splice(i, 1)
                      commit()
                    }}
                  >
                    <X size={14} />
                  </button>
                )}
              </div>
            </div>
          )
        })}
      </div>
    )
  }
  function request(t: Tab) {
    const r = t.r
    const dark = d.view.theme === 'dark'
    const sections: [RequestView, string, number][] = [
      ['query', 'Query', enabled(r.query).length],
      ['path', '路径参数', r.path.length],
      ['headers', 'Headers', enabled(r.headers).length],
      ['body', 'Body', r.kind !== 'none' ? 1 : 0],
      ['auth', '认证', r.auth !== 'none' ? 1 : 0],
    ]
    const modes: [Mode, string][] = [
      ['none', '无'],
      ['json', 'JSON'],
      ['urlencoded', 'x-www-form-urlencoded'],
      ['multipart', 'form-data'],
      ['raw', '文本'],
    ]
    const fmt = () => {
      try {
        r.text = pretty(r.text)
        d.edit()
      } catch {
        d.toast('JSON 格式无效，已保留原文')
      }
    }
    const ctx = t.panel
    const authLabel = authOptions.find(([k]) => k === r.auth)?.[1] || '无认证'
    return (
      <section class="request" key={t.id}>
        <div class="switches">
          {sections.map(([key, text, n]) => (
            <button
              key={key}
              data-panel={key}
              class={ctx === key ? 'selected' : ''}
              onClick={() => (t.panel = key)}
            >
              {text}
              {n > 0 && (key === 'auth' || key === 'body' ? <i class="dot" /> : <span class="badge">{n}</span>)}
            </button>
          ))}
          <div class="spacer" />
          {ctx === 'body' && r.kind === 'json' && (
            <button class="soft" title="格式化 JSON" onClick={fmt}>
              <Braces />
              格式化
            </button>
          )}
        </div>
        {ctx === 'query' && grid(r.query, 'query')}
        {ctx === 'path' && grid(r.path, 'path')}
        {ctx === 'headers' && grid(r.headers, 'headers')}
        {ctx === 'auth' && (
          <div class="auth-panel">
            <div class="auth-row">
              <span>认证方式</span>
              <div class={'auth-picker ' + (authOpen.value ? 'open' : '')}>
                <button
                  type="button"
                  class="picker-trigger"
                  aria-haspopup="listbox"
                  aria-expanded={authOpen.value}
                  onClick={() => (authOpen.value = !authOpen.value)}
                >
                  <span>{authLabel}</span>
                  <ChevronDown size={14} />
                </button>
                {authOpen.value && (
                  <div class="menu-pop auth-menu" role="listbox">
                    {authOptions.map(([k, text]) => (
                      <button
                        type="button"
                        role="option"
                        aria-selected={r.auth === k}
                        class={'menu-item ' + (r.auth === k ? 'active' : '')}
                        onClick={() => {
                          r.auth = k
                          authOpen.value = false
                          d.edit()
                        }}
                      >
                        <span>{text}</span>
                        <div class="spacer" />
                        {r.auth === k && <Check size={14} class="menu-check" />}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </div>
            {r.auth === 'basic' && (
              <label>
                用户名
                <input
                  value={r.user}
                  autocomplete="off"
                  onInput={(e: any) => {
                    r.user = e.target.value
                    d.edit()
                  }}
                />
              </label>
            )}
            {r.auth !== 'none' && (
              <label>
                {r.auth === 'bearer' ? 'Token' : '密码'}
                <input
                  type="password"
                  value={r.secret}
                  autocomplete="new-password"
                  placeholder="凭据只在当前会话中使用"
                  onInput={(e: any) => {
                    r.secret = e.target.value
                    d.edit()
                  }}
                />
              </label>
            )}
          </div>
        )}
        {ctx === 'body' && (
          <div class="body-editor">
            <div class="modes">
              {modes.map(([k, s]) => (
                <button
                  data-mode={k}
                  class={r.kind === k ? 'on' : ''}
                  onClick={() => {
                    r.kind = k
                    d.edit()
                  }}
                >
                  {s}
                </button>
              ))}
              <div class="spacer" />
              {['json', 'raw'].includes(r.kind) && (
                <button class="ico" title="查找和替换" onClick={() => reqEditor.value?.find()}>
                  <Search />
                </button>
              )}
            </div>
            {r.kind === 'none' ? (
              <div class="path-tip">当前不会发送请求体</div>
            ) : r.kind === 'multipart' || r.kind === 'urlencoded' ? (
              grid(r.fields, 'body', r.kind === 'multipart')
            ) : (
              <CodePane
                ref={reqEditor}
                value={r.text}
                wrap={d.prefs.wrap}
                isJson={r.kind === 'json'}
                dark={dark}
                onEdit={(v: string) => {
                  r.text = v
                  d.edit()
                }}
              />
            )}
          </div>
        )}
      </section>
    )
  }
  function results(t: Tab, elapsed: string) {
    const r = t.reply
    const dark = d.view.theme === 'dark'
    const out =
      t.page === 'headers'
        ? r?.headers.map((x) => x.join(': ')).join('\n')
        : t.page === 'sent' && t.sent
          ? [
              t.sent.method + ' ' + t.sentUrl,
              ...(r?.outgoing || []).map(
                ([k, v]) => k + ': ' + (/authorization|cookie|token|api-key|secret/i.test(k) ? '••••••' : v),
              ),
              '',
              ...(['json', 'raw'].includes(t.sent.kind)
                ? [t.sent.text]
                : ['urlencoded', 'multipart'].includes(t.sent.kind)
                  ? enabled(t.sent.fields).map(
                      (x) => x.key + ' = ' + (x.type === 'file' ? '[文件] ' : '') + x.value,
                    )
                  : []),
              ...(r && r.finalUrl !== t.sentUrl ? ['', '最终地址 ' + r.finalUrl] : []),
            ].join('\n')
          : body.value
    const tabs: [ResultView, string][] = [
      ['body', '响应体'],
      ['headers', '响应头'],
      ['sent', '请求详情'],
    ]
    return (
      <section class="response" key={'response' + t.id}>
        <div class="switches">
          {tabs.map(([key, text]) => (
            <button
              disabled={!r && key !== 'body' && !(key === 'sent' && t.sent)}
              data-view={key}
              class={t.page === key ? 'selected' : ''}
              onClick={() => (t.page = key)}
            >
              {text}
              {key === 'headers' && r && <span class="badge">{r.headers.length}</span>}
            </button>
          ))}
          <div class="spacer" />
          {t.job ? (
            <span class="status progress">
              <Timer />
              {elapsed}
            </span>
          ) : (
            r && (
              <div class="status">
                <b class={r.status < 300 ? 'good' : r.status < 400 ? 'mid' : 'bad'}>
                  {r.status} {r.reason}
                </b>
                <span class="timing" tabindex="0">
                  {r.ms} ms
                  <div class="tip" role="tooltip">
                    <div>
                      <span>首字节 (TTFB)</span>
                      <code>{r.firstMs} ms</code>
                    </div>
                    <div>
                      <span>接收耗时</span>
                      <code>{Math.max(0, r.ms - r.firstMs)} ms</code>
                    </div>
                    <div class="tip-total">
                      <span>总耗时</span>
                      <code>{r.ms} ms</code>
                    </div>
                  </div>
                </span>
                <span class="metric-size" title="解码后响应体大小">
                  {r.truncated && '≥ '}
                  {size(r.bytes)}
                </span>
              </div>
            )
          )}
        </div>
        {t.job ? (
          <div class="blank">
            <div class="spinner" />
            <strong>正在发送请求</strong>
            <button class="soft" onClick={() => d.stop(t)}>
              停止等待
            </button>
          </div>
        ) : t.error && t.page !== 'sent' ? (
          <div class="blank failed">
            <CircleAlert size={28} />
            <strong>{t.error}</strong>
            <button class="soft" onClick={() => d.send()}>
              再次发送 <ArrowRight />
            </button>
          </div>
        ) : !r && t.page !== 'sent' ? (
          <div class="blank">
            <div class="flight">
              <svg viewBox="0 0 154 64" fill="none">
                <path
                  d="M3 47C28 15 67 24 52 42C41 56 27 27 82 29"
                  stroke="var(--flight-dash)"
                  stroke-width="1.7"
                  stroke-dasharray="4 4"
                  stroke-linecap="round"
                />
                <path
                  d="m68 24 55-17-13 48-15-16-11 8 2-15z"
                  fill="var(--flight-fill)"
                  stroke="var(--flight-stroke)"
                  stroke-width="1.9"
                  stroke-linejoin="round"
                />
                <path
                  d="m86 32 37-25-28 32-11 8z"
                  fill="var(--flight-wing)"
                  stroke="var(--flight-stroke)"
                  stroke-width="1.8"
                  stroke-linejoin="round"
                />
                <path
                  d="M135 10h10m-5-5v10m-15 26h7m-3-4v8"
                  stroke="var(--flight-dash)"
                  stroke-width="2"
                  stroke-linecap="round"
                />
              </svg>
            </div>
            <strong>等待发送请求</strong>
            <span>
              输入地址后按 <kbd>Ctrl</kbd> + <kbd>Enter</kbd> 发送
            </span>
          </div>
        ) : (
          <div class="result">
            <div class="tools">
              {t.page === 'body' && t.prettyBody !== undefined ? (
                <div class="toggle">
                  <button class={!t.raw ? 'chosen' : ''} onClick={() => (t.raw = false)}>
                    格式化
                  </button>
                  <button class={t.raw ? 'chosen' : ''} onClick={() => (t.raw = true)}>
                    原文
                  </button>
                </div>
              ) : (
                <span>
                  {t.page === 'sent'
                    ? '初始请求 · 显式请求头及正文'
                    : t.page === 'headers'
                      ? '响应头'
                      : r?.binary
                        ? '二进制 · 前 4 KiB'
                        : r && r.bytes >= 1048576
                          ? '大响应 · 原文模式'
                          : '原文'}
                </span>
              )}
              {r?.truncated && <small class="warn">响应超过 8 MiB，仅预览开头</small>}
              <div class="spacer" />
              {t.page !== 'headers' && (
                <button
                  title="自动换行"
                  class={'ico ' + (d.prefs.wrap ? 'pressed' : '')}
                  onClick={() => (d.prefs.wrap = !d.prefs.wrap)}
                >
                  <WrapText />
                </button>
              )}
              {t.page !== 'headers' && (
                <button class="ico" title="查找内容" onClick={() => editor.value?.find()}>
                  <Search />
                </button>
              )}
              <button
                class={'ico ' + (copied.value ? 'copied' : '')}
                title={copied.value ? '已复制' : '复制当前内容'}
                onClick={() => copyResult(out || '')}
              >
                {copied.value ? <Check /> : <Copy />}
              </button>
            </div>
            {t.page === 'headers' ? (
              <div class="headers">
                {r?.headers.map(([k, v]) => (
                  <div>
                    <b>{k}</b>
                    <span>{v}</span>
                  </div>
                ))}
              </div>
            ) : out ? (
              <CodePane
                key={t.page}
                ref={editor}
                readonly
                value={out}
                isJson={t.page === 'body' && t.prettyBody !== undefined && !t.raw}
                wrap={d.prefs.wrap}
                dark={dark}
              />
            ) : (
              <div class="blank">
                <Inbox />
                <span>响应体为空</span>
              </div>
            )}
          </div>
        )}
      </section>
    )
  }
  return { request, results }
}
