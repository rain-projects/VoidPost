import { h, Fragment, createApp, onMounted, onBeforeUnmount, ref, watch } from 'vue'
import {
  Plus,
  X,
  Search,
  Settings2,
  Send,
  Square,
  PanelLeft,
  History,
  Star,
  Trash2,
  Download,
  Terminal,
  ChevronDown,
  ChevronRight,
  Save,
  Clock3,
  Columns2,
  Rows2,
  Sun,
  Moon,
  Check,
} from 'lucide-vue-next'
import { useDesk, invoke, label, type Modal } from './workspace'
import { methods, setUrl } from './model'
import { panels } from './panels'
import { selfTest } from './selftest'

const modalNames: Record<Modal, string> = {
  '': '',
  save: '保存到本机',
  delete: '移除收藏',
  clear: '清空会话历史',
  close: '关闭标签页',
  import: '导入 cURL',
  curl: '复制 cURL',
  settings: '发送设置',
}
const method = (m: string) => <b class={'verb ' + m}>{m}</b>

const App = {
  setup() {
    const d = useDesk(),
      ui = panels(d)
    const { current, sidebar, section, filter, modal, entry, warning, prefs, view } = d
    const clock = ref(''),
      ratio = ref(0.46),
      stack = ref<HTMLDivElement>(),
      showSamples = ref(true),
      maximized = ref(false),
      focused = ref(typeof document === 'undefined' ? true : document.hasFocus()),
      methodOpen = ref(false),
      resizingSide = ref(false)
    let timer = 0,
      resizeTimer = 0,
      lastTitleClick = 0,
      lastTitleX = 0,
      lastTitleY = 0

    function syncMaximized() {
      invoke<boolean>('win_maximized')
        .then((m) => (maximized.value = !!m))
        .catch(() => {})
    }
    function onResize() {
      clearTimeout(resizeTimer)
      resizeTimer = window.setTimeout(syncMaximized, 80)
    }
    function onFocus() {
      focused.value = true
    }
    function onBlur() {
      focused.value = false
      methodOpen.value = false
    }
    function onGlobalPointerDown(e: MouseEvent) {
      if (!(e.target as HTMLElement)?.closest('.method-picker')) methodOpen.value = false
    }
    function onGlobalKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape' && methodOpen.value) methodOpen.value = false
    }
    function toggleMaximize() {
      invoke<boolean>('win_toggle_max')
        .then((m) => (maximized.value = !!m))
        .catch(() => {})
    }
    function onHeaderMouseDown(e: MouseEvent) {
      if (e.button !== 0) return
      if ((e.target as HTMLElement)?.closest('button, input, select, textarea, a')) return
      const now = Date.now()
      const near = Math.hypot(e.screenX - lastTitleX, e.screenY - lastTitleY) < 6
      if (e.detail === 2 || (now - lastTitleClick < 360 && near)) {
        lastTitleClick = 0
        toggleMaximize()
        return
      }
      lastTitleClick = now
      lastTitleX = e.screenX
      lastTitleY = e.screenY
      invoke('win_drag').catch(() => {})
    }
    onMounted(() => {
      syncMaximized()
      window.addEventListener('resize', onResize)
      window.addEventListener('focus', onFocus)
      window.addEventListener('blur', onBlur)
      window.addEventListener('pointerdown', onGlobalPointerDown)
      window.addEventListener('keydown', onGlobalKeyDown)
    })
    watch(
      () => current.value.job,
      (id) => {
        clearInterval(timer)
        clock.value = '0.0 s'
        if (id)
          timer = window.setInterval(
            () => (clock.value = ((Date.now() - current.value.started) / 1000).toFixed(1) + ' s'),
            100,
          )
      },
    )
    watch(d.test, async (active) => {
      if (active) await selfTest(d)
    })
    onBeforeUnmount(() => {
      clearInterval(timer)
      clearTimeout(resizeTimer)
      window.removeEventListener('resize', onResize)
      window.removeEventListener('focus', onFocus)
      window.removeEventListener('blur', onBlur)
      window.removeEventListener('pointerdown', onGlobalPointerDown)
      window.removeEventListener('keydown', onGlobalKeyDown)
    })
    function drag(e: PointerEvent) {
      const target = e.currentTarget as HTMLElement,
        rect = stack.value!.getBoundingClientRect(),
        cols = view.split === 'col'
      target.setPointerCapture(e.pointerId)
      target.onpointermove = (m) => {
        const next = cols ? (m.clientX - rect.x) / rect.width : (m.clientY - rect.y) / rect.height
        ratio.value = Math.min(0.73, Math.max(0.27, next))
      }
      target.onlostpointercapture = () => {
        target.onpointermove = null
      }
    }
    function dragSide(e: PointerEvent) {
      const target = e.currentTarget as HTMLElement,
        startX = e.clientX,
        startW = view.sideWidth
      resizingSide.value = true
      target.setPointerCapture(e.pointerId)
      target.onpointermove = (m) => d.setSideWidth(startW + (m.clientX - startX))
      target.onlostpointercapture = () => {
        resizingSide.value = false
        target.onpointermove = null
      }
    }
    function left() {
      const fav = section.value === 'saved',
        list = fav ? d.saved.value : d.recent.value
      const items = list.filter((s) =>
        (s.name + ' ' + s.request.method + ' ' + s.request.url)
          .toLowerCase()
          .includes(filter.value.trim().toLowerCase()),
      )
      return (
        <>
          <aside class="side" style={{ width: view.sideWidth + 'px' }}>
            <div class="side-head">
              <button class="new" onClick={() => d.open()}>
                <Plus size={16} />
                新建请求
                <div class="spacer" />
                <kbd>Ctrl N</kbd>
              </button>
              <label class="search">
                <Search size={14} />
                <input
                  ref={d.searchInput}
                  spellcheck={false}
                  placeholder="搜索名称或地址"
                  value={filter.value}
                  onInput={(e: any) => (filter.value = e.target.value)}
                />
                {filter.value ? (
                  <button title="清空" class="ico tiny" onClick={() => (filter.value = '')}>
                    <X />
                  </button>
                ) : (
                  <kbd>Ctrl K</kbd>
                )}
              </label>
              <div class="section-nav">
                <button class={fav ? 'chosen' : ''} onClick={() => (section.value = 'saved')}>
                  <Star />
                  收藏
                </button>
                <button class={!fav ? 'chosen' : ''} onClick={() => (section.value = 'recent')}>
                  <History />
                  历史
                </button>
              </div>
            </div>
            <div class="library">
              <div class="caption">
                {fav ? '本地收藏' : '本次会话'}
                <span>{items.length}</span>
                <div class="spacer" />
                {!fav && list.length > 0 && (
                  <button class="ico tiny" title="清空历史" onClick={() => d.show('clear')}>
                    <Trash2 />
                  </button>
                )}
              </div>
              {items.map((s) => (
                <div key={s.id} class={'record ' + (current.value.saved === s.id ? 'on' : '')}>
                  <button class="item" title={s.request.url} onClick={() => d.restore(s, fav)}>
                    {method(s.request.method)}
                    <span>{s.name}</span>
                    {!fav && <small>{new Date(s.at).toTimeString().slice(0, 5)}</small>}
                  </button>
                  {fav && (
                    <button
                      class="ico tiny remove"
                      title="移除收藏"
                      onClick={() => d.show('delete', s.name, s.id)}
                    >
                      <Trash2 />
                    </button>
                  )}
                </div>
              ))}
              {!items.length && (
                <div class="none">
                  {filter.value ? (
                    '未找到匹配的请求'
                  ) : fav ? (
                    <span>
                      按 <kbd>Ctrl S</kbd> 收藏当前请求
                    </span>
                  ) : (
                    '发送的请求会在这里显示'
                  )}
                </div>
              )}
              {!filter.value && (
                <div class="samples">
                  <button class="caption" onClick={() => (showSamples.value = !showSamples.value)}>
                    {showSamples.value ? <ChevronDown /> : <ChevronRight />}本机示例
                  </button>
                  {showSamples.value && (
                    <>
                      <button
                        data-demo="get"
                        class="item"
                        title="在本机启动回显服务并填入示例"
                        onClick={() => d.demo()}
                      >
                        {method('GET')}
                        <span>查询会员</span>
                      </button>
                      <button data-demo="post" class="item" onClick={() => d.demo(true)}>
                        {method('POST')}
                        <span>提交 JSON</span>
                      </button>
                    </>
                  )}
                </div>
              )}
            </div>
            <div class="side-foot">
              <i class={'ws-dot ' + (d.online.value ? 'ready' : '')} />
              {d.online.value ? '本地工作区' : '正在打开工作区'}
              <div class="spacer" />
              <small>v0.2.0</small>
            </div>
          </aside>
          <div
            class={'side-resizer ' + (resizingSide.value ? 'active' : '')}
            title="拖动调整侧栏宽度，双击复原"
            onPointerdown={dragSide}
            onDblclick={() => d.setSideWidth(244)}
          />
        </>
      )
    }
    function editor() {
      const t = current.value,
        r = t.r,
        cols = view.split === 'col'
      const stackStyle = cols
        ? {
            'grid-template-columns':
              'minmax(260px,' + ratio.value + 'fr) 9px minmax(260px,' + (1 - ratio.value) + 'fr)',
            'grid-template-rows': 'minmax(0,1fr)',
          }
        : {
            'grid-template-columns': 'minmax(0,1fr)',
            'grid-template-rows':
              'minmax(114px,' + ratio.value + 'fr) 9px minmax(130px,' + (1 - ratio.value) + 'fr)',
          }
      return (
        <main>
          <div class="tabs">
            <div
              class="strip"
              onWheel={(e: WheelEvent) => {
                if (!e.deltaX) (e.currentTarget as HTMLElement).scrollLeft += e.deltaY
              }}
            >
              {d.tabs.value.map((x) => (
                <div key={x.id} class={'tab ' + (x.id === d.active.value ? 'active' : '')}>
                  <button class="tab-name" title={x.r.url || '新请求'} onClick={() => d.activate(x.id)}>
                    {method(x.r.method)}
                    <span>{x.title || label(x.r.url)}</span>
                  </button>
                  {x.job ? (
                    <span class="spinner tiny-spin" />
                  ) : x.dirty ? (
                    <i title="未保存" class="dirty" />
                  ) : null}
                  <button aria-label="关闭标签页" class="ico tiny" onClick={() => d.close(x.id)}>
                    <X />
                  </button>
                </div>
              ))}
              <button title="新建请求 Ctrl+N" class="ico add" onClick={() => d.open()}>
                <Plus />
              </button>
            </div>
          </div>
          <div class="route">
            <div class="urlbox">
              <div class={'method-picker ' + (methodOpen.value ? 'open' : '')}>
                <button
                  type="button"
                  class={'method-trigger ' + r.method}
                  aria-label="HTTP 方法"
                  aria-haspopup="listbox"
                  aria-expanded={methodOpen.value}
                  onClick={() => (methodOpen.value = !methodOpen.value)}
                >
                  <span>{r.method}</span>
                  <ChevronDown size={14} />
                </button>
                {methodOpen.value && (
                  <div class="menu-pop method-menu" role="listbox" aria-label="选择 HTTP 方法">
                    {methods.map((m) => (
                      <button
                        type="button"
                        role="option"
                        aria-selected={r.method === m}
                        class={'menu-item ' + (r.method === m ? 'active' : '')}
                        onClick={() => {
                          r.method = m
                          methodOpen.value = false
                          d.edit()
                        }}
                      >
                        {method(m)}
                        <div class="spacer" />
                        {r.method === m && <Check size={14} class="menu-check" />}
                      </button>
                    ))}
                  </div>
                )}
              </div>
              <input
                ref={d.urlInput}
                spellcheck={false}
                id="url"
                aria-label="请求地址"
                value={r.url}
                placeholder="输入请求地址，或粘贴 cURL 命令"
                autocomplete="off"
                onInput={(e: any) => {
                  setUrl(r, e.target.value)
                  d.edit()
                }}
                onPaste={(e: ClipboardEvent) => {
                  const text = e.clipboardData?.getData('text/plain')?.trim() || ''
                  if (/^curl(?:\.exe)?\s/i.test(text)) {
                    e.preventDefault()
                    try {
                      d.pasteCurl(text)
                    } catch (err) {
                      d.show('import', text)
                      warning.value = String(err)
                    }
                  }
                }}
                onKeydown={(e: KeyboardEvent) => {
                  if (e.key === 'Enter' && !e.ctrlKey && !e.metaKey && !e.isComposing && !e.repeat && !t.job)
                    d.send()
                }}
              />
            </div>
            <button
              class={'primary send ' + (t.job ? 'stop' : '')}
              id="send"
              title={t.job ? '停止等待' : '发送 Ctrl+Enter'}
              onClick={() => d.send()}
            >
              {t.job ? (
                <>
                  <Square size={14} />
                  取消
                </>
              ) : (
                <>
                  <Send size={15} />
                  发送
                </>
              )}
            </button>
            <button class="outline save" id="save" title="保存到本机 Ctrl+S" onClick={() => d.saveDialog()}>
              <Save />
              保存
            </button>
          </div>
          <div class={'stack ' + (cols ? 'cols' : 'rows')} ref={stack} style={stackStyle}>
            {ui.request(t)}
            <div
              class={'split ' + (cols ? 'v' : 'h')}
              title={cols ? '拖动调整左右宽度，双击复原' : '拖动调整上下高度，双击复原'}
              onPointerdown={drag}
              onDblclick={() => (ratio.value = cols ? 0.48 : 0.46)}
            >
              <i />
            </div>
            {ui.results(t, clock.value)}
          </div>
          <footer>
            <button onClick={() => d.show('settings')} title="发送设置">
              <Clock3 />
              超时 {prefs.timeout}s
            </button>
            <button
              title="切换当前请求的同源重定向策略"
              onClick={() => {
                r.follow = !(r.follow ?? prefs.follow)
                d.edit()
              }}
            >
              {(r.follow ?? prefs.follow) ? '跟随同源重定向' : '不跟随重定向'}
            </button>
            <div class="spacer" />
            {t.job ? '发送中' : t.dirty ? '当前修改未保存' : t.saved ? '已在本地收藏' : ''}
            <button class="copy-curl" onClick={() => d.curlDialog()}>
              <Terminal />
              复制 cURL
            </button>
          </footer>
        </main>
      )
    }
    function dialog() {
      const m = modal.value
      if (!m) return null
      const action = {
        delete: '移除',
        save: '保存',
        import: '导入',
        curl: '复制',
        settings: '确定',
        clear: '清空',
        close: '关闭',
      }
      return (
        <div
          class="veil"
          onClick={(e: MouseEvent) => {
            if (e.target === e.currentTarget) d.dismiss()
          }}
        >
          <div role="dialog" aria-modal="true" class={'dialog ' + m}>
            <h2>
              {modalNames[m]}
              <div class="spacer" />
              <button title="关闭" class="ico" onClick={d.dismiss}>
                <X />
              </button>
            </h2>
            {m === 'settings' ? (
              <div class="setting">
                <label>
                  超时时间（秒）
                  <input
                    type="number"
                    min="1"
                    max="300"
                    value={prefs.timeout}
                    onInput={(e: any) => (prefs.timeout = Number(e.target.value))}
                  />
                </label>
                <label>
                  默认跟随同源重定向，最多 8 次
                  <input
                    type="checkbox"
                    checked={prefs.follow}
                    onChange={() => (prefs.follow = !prefs.follow)}
                  />
                </label>
                <label>
                  编辑器自动换行
                  <input type="checkbox" checked={prefs.wrap} onChange={() => (prefs.wrap = !prefs.wrap)} />
                </label>
                <p>校验 HTTPS 证书。响应预览上限 8 MiB，文件上传总量上限 24 MiB。</p>
              </div>
            ) : m === 'save' ? (
              <>
                <input
                  autofocus
                  placeholder="请求名称"
                  value={entry.value}
                  maxlength="80"
                  onInput={(e: any) => (entry.value = e.target.value)}
                  onKeydown={(e: KeyboardEvent) => {
                    if (e.key === 'Enter' && !e.isComposing) d.confirm()
                  }}
                />
                <p>
                  保存到本机
                  SQLite。认证密码、常见敏感请求头和文件内容会排除。地址、参数和正文按原文保存，请先移除敏感数据。
                </p>
              </>
            ) : m === 'delete' ? (
              <p>确定移除「{entry.value}」？已打开的标签页会保留。</p>
            ) : m === 'clear' ? (
              <p>清空本次会话的请求历史？收藏和标签页不受影响。</p>
            ) : m === 'close' ? (
              <p>关闭将丢弃此标签页未保存的修改，并停止等待请求。已发出的请求可能仍在服务端执行。</p>
            ) : (
              <>
                <textarea
                  autofocus
                  readonly={m === 'curl'}
                  spellcheck={false}
                  placeholder="curl 'https://example.com/api' ..."
                  value={entry.value}
                  onInput={(e: any) => (entry.value = e.target.value)}
                />
                <p>
                  {m === 'curl'
                    ? '命令包含当前请求的认证信息。复制前请检查，上传文件仅保留文件名。'
                    : '仅解析文本，不会自动发送或执行命令。文件需在导入后重新选择。'}
                </p>
              </>
            )}
            {warning.value && <p class="error">{warning.value}</p>}
            <div class="actions">
              <button class="outline" onClick={d.dismiss}>
                取消
              </button>
              <button
                id="confirm"
                class={'primary ' + (['delete', 'clear', 'close'].includes(m) ? 'danger' : '')}
                disabled={d.busy.value}
                onClick={d.confirm}
              >
                {action[m]}
              </button>
            </div>
          </div>
        </div>
      )
    }
    return () => (
      <div
        class={
          'shell' +
          (maximized.value ? ' maximized' : '') +
          (focused.value ? '' : ' unfocused')
        }
      >
        <header onMousedown={onHeaderMouseDown}>
          <div class="brand">
            <span class="logo" aria-hidden="true">
              <svg viewBox="0 0 24 24" fill="none">
                <path
                  d="M4.5 6.5L11.2 18.2C11.55 18.8 12.45 18.8 12.8 18.2L19.5 6.5"
                  stroke="currentColor"
                  stroke-width="2.5"
                  stroke-linecap="round"
                  stroke-linejoin="round"
                />
                <path
                  d="M9.5 6.5L12 11L14.5 6.5"
                  stroke="currentColor"
                  stroke-width="2.2"
                  stroke-linecap="round"
                  stroke-linejoin="round"
                  opacity="0.72"
                />
              </svg>
            </span>
            VoidPost
          </div>
          <button
            class={'ico ' + (sidebar.value ? '' : 'pressed')}
            title={sidebar.value ? '收起侧栏' : '展开侧栏'}
            onClick={() => (sidebar.value = !sidebar.value)}
          >
            <PanelLeft />
          </button>
          <div class="crumb">
            本地工作区
            <i>/</i>
            <span>{current.value.title || label(current.value.r.url)}</span>
          </div>
          <div class="spacer" />
          <button
            class="ico"
            id="split-toggle"
            title={view.split === 'col' ? '切换为上下分栏' : '切换为左右分栏'}
            onClick={() => d.toggleSplit()}
          >
            {view.split === 'col' ? <Rows2 /> : <Columns2 />}
          </button>
          <button
            class="ico"
            id="theme-toggle"
            title={view.theme === 'dark' ? '切换霜白浅色模式' : '切换暗夜曜石模式'}
            onClick={() => d.toggleTheme()}
          >
            {view.theme === 'dark' ? <Sun /> : <Moon />}
          </button>
          <button class="header-btn" title="导入 cURL Ctrl+I" id="import" onClick={() => d.show('import')}>
            <Download />
            导入 cURL
          </button>
          <button class="ico" title="发送设置" onClick={() => d.show('settings')}>
            <Settings2 />
          </button>
          <div class="win-controls">
            <button
              class="win-btn"
              title="最小化"
              aria-label="最小化"
              onClick={() => invoke('win_min').catch(() => {})}
            >
              <svg viewBox="0 0 10 10" fill="none">
                <path d="M1 5h8" stroke="currentColor" stroke-width="1.1" />
              </svg>
            </button>
            <button
              class="win-btn"
              title={maximized.value ? '向下还原' : '最大化'}
              aria-label={maximized.value ? '向下还原' : '最大化'}
              onClick={toggleMaximize}
            >
              {maximized.value ? (
                <svg viewBox="0 0 10 10" fill="none">
                  <path d="M3 3V1.5h5.5V7H7" stroke="currentColor" stroke-width="1.1" />
                  <rect x="1.5" y="3" width="5.5" height="5.5" stroke="currentColor" stroke-width="1.1" />
                </svg>
              ) : (
                <svg viewBox="0 0 10 10" fill="none">
                  <rect x="1.5" y="1.5" width="7" height="7" stroke="currentColor" stroke-width="1.1" />
                </svg>
              )}
            </button>
            <button
              class="win-btn win-close"
              title="关闭"
              aria-label="关闭"
              onClick={() => invoke('win_close').catch(() => {})}
            >
              <svg viewBox="0 0 10 10" fill="none">
                <path d="M1.5 1.5l7 7m0-7l-7 7" stroke="currentColor" stroke-width="1.15" stroke-linecap="round" />
              </svg>
            </button>
          </div>
        </header>
        <div class={'workspace ' + (sidebar.value ? '' : 'no-side')}>
          {sidebar.value && left()}
          {editor()}
        </div>
        {dialog()}
        {d.message.value && (
          <div role="status" class="toast">
            {d.message.value}
          </div>
        )}
      </div>
    )
  },
}
createApp(App).mount('#app')
