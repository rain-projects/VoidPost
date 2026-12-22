import { computed, nextTick, onMounted, onBeforeUnmount, reactive, ref } from 'vue'
import { type Draft, type Snapshot, blank, clone, parseCurl, prepare, setUrl, toCurl, pretty } from './model.ts'

/** Rust 命令仅通过应用内 IPC 调用。 */
export const invoke = <T = any>(cmd: string, args?: object): Promise<T> =>
  (window as any).__TAURI__.core.invoke(cmd, args)
export type RequestView = 'query' | 'path' | 'headers' | 'body' | 'auth'
export type ResultView = 'body' | 'headers' | 'sent'
export type Modal = 'import' | 'settings' | 'save' | 'delete' | 'close' | 'clear' | 'curl' | ''
type Pair = [string, string]
/** 已发送快照单独保留，修改编辑器不会改变上次请求。 */
interface Reply {
  /** 状态码及描述。 */ status: number
  reason: string
  /** 读取耗时与到达响应头的时间。 */ ms: number
  firstMs: number
  /** 响应体总览。 */ body: string
  bytes: number
  truncated: boolean
  binary: boolean
  /** 所有响应头和构建请求的显式头。 */ headers: Pair[]
  outgoing: Pair[]
  /** 跳转结束时的地址。 */ finalUrl: string
}
/** 每个标签独立保存编辑、在途请求和响应状态。 */
export interface Tab {
  /** 与本地收藏 ID 解耦。 */ id: string
  saved: string
  title: string
  /** 编辑器内容和未保存提示。 */ r: Draft
  dirty: boolean
  /** 活动面板。 */ panel: RequestView
  page: ResultView
  /** 取消时按发送标识隔离，不清掉其他标签。 */ job: string
  preparing: boolean
  started: number
  /** 最近一次结果。 */ error: string
  reply?: Reply
  prettyBody?: string
  sent?: Draft
  sentUrl?: string
  raw: boolean
}
const uid = () => crypto.randomUUID()
const tab = (r = blank(), name = '', saved = ''): Tab => ({
  id: uid(),
  saved,
  title: name,
  r,
  dirty: false,
  panel: r.kind === 'none' ? (r.path.length ? 'path' : 'query') : 'body',
  page: 'body',
  job: '',
  preparing: false,
  started: 0,
  error: '',
  raw: false,
})
export const label = (url: string) => {
  const base = url
    .trim()
    .split(/[?#]/)[0]
    .replace(/^https?:\/\//i, '')
    .replace(/\/$/, '')
  return base.split('/').filter(Boolean).slice(-2).join('/') || '新请求'
}
export const size = (n: number) =>
  n >= 1048576 ? (n / 1048576).toFixed(2) + ' MiB' : n >= 1024 ? (n / 1024).toFixed(1) + ' KiB' : n + ' B'
export function useDesk() {
  const tabs = ref<Tab[]>([tab()]),
    active = ref(tabs.value[0].id)
  const current = computed(() => tabs.value.find((t) => t.id === active.value) || tabs.value[0])
  const saved = ref<Snapshot[]>([]),
    recent = ref<Snapshot[]>([])
  const sidebar = ref(true),
    section = ref<'saved' | 'recent'>('saved'),
    filter = ref('')
  const prefs = reactive({ timeout: 30, follow: false, wrap: true })
  const view = reactive<{ theme: 'light' | 'dark'; split: 'row' | 'col'; sideWidth: number }>({
    theme: 'light',
    split: 'row',
    sideWidth: 244,
  })
  function applyTheme(dark: boolean) {
    document.documentElement.dataset.theme = dark ? 'dark' : 'light'
    invoke('win_bg', { dark }).catch(() => {})
  }
  function saveView() {
    try {
      localStorage.setItem('ui-v1', JSON.stringify(view))
    } catch {}
  }
  function loadView() {
    try {
      const saved = JSON.parse(localStorage.getItem('ui-v1') || '{}')
      if (saved.theme === 'dark' || saved.theme === 'light') view.theme = saved.theme
      if (saved.split === 'row' || saved.split === 'col') view.split = saved.split
      if (typeof saved.sideWidth === 'number' && saved.sideWidth >= 195 && saved.sideWidth <= 360)
        view.sideWidth = Math.round(saved.sideWidth)
    } catch {}
    applyTheme(view.theme === 'dark')
  }
  function toggleTheme() {
    view.theme = view.theme === 'dark' ? 'light' : 'dark'
    applyTheme(view.theme === 'dark')
    saveView()
  }
  function toggleSplit() {
    view.split = view.split === 'row' ? 'col' : 'row'
    saveView()
  }
  function setSideWidth(w: number) {
    view.sideWidth = Math.round(Math.min(360, Math.max(195, w)))
    saveView()
  }
  const modal = ref<Modal>(''),
    entry = ref(''),
    warning = ref(''),
    message = ref('')
  const candidate = ref(''),
    urlInput = ref<HTMLInputElement>(),
    searchInput = ref<HTMLInputElement>()
  const test = ref(false),
    online = ref(false),
    busy = ref(false)
  let echo = ''
  async function sampleOrigin() {
    if (!echo) echo = await invoke<string>('example')
    return echo
  }
  let toastId: number
  function toast(text: string) {
    clearTimeout(toastId)
    message.value = text
    toastId = window.setTimeout(() => (message.value = ''), 3500)
  }
  function show(mode: Modal, value = '', target = '') {
    entry.value = value
    warning.value = ''
    candidate.value = target
    modal.value = mode
    nextTick(() => document.querySelector<HTMLInputElement>('.dialog [autofocus]')?.focus())
  }
  function activate(id: string) {
    active.value = id
    nextTick(() =>
      document.querySelector('.tab.active')?.scrollIntoView({ block: 'nearest', inline: 'nearest' }),
    )
  }
  function open(next: Tab = tab(), reuse = false) {
    const t = current.value
    if (reuse && !t.dirty && !t.job && !t.r.url && !t.saved && !t.reply)
      tabs.value.splice(tabs.value.indexOf(t), 1, next)
    else tabs.value.push(next)
    activate(next.id)
    if (!next.r.url) nextTick(() => urlInput.value?.focus())
  }
  function close(id: string, force = false) {
    const i = tabs.value.findIndex((t) => t.id === id)
    if (i < 0) return
    const t = tabs.value[i]
    if (!force && (t.dirty || t.job)) {
      show('close', '', id)
      return
    }
    if (t.job) stop(t)
    tabs.value.splice(i, 1)
    if (!tabs.value.length) tabs.value.push(tab())
    if (active.value === id) activate(tabs.value[Math.min(i, tabs.value.length - 1)].id)
  }
  function edit() {
    current.value.dirty = true
  }
  async function restore(s: Snapshot, local: boolean) {
    const existing = local && tabs.value.find((t) => t.saved === s.id)
    if (existing) {
      activate(existing.id)
      return
    }
    const request = clone(s.request)
    // 只替换原本就属于本机示例的端口，用户填写的 localhost 地址保持原样。
    if (local && s.exampleOrigin && request.url.startsWith(s.exampleOrigin + '/')) {
      try {
        request.url = (await sampleOrigin()) + request.url.slice(s.exampleOrigin.length)
      } catch (e) {
        toast(String(e))
        return
      }
    }
    open(tab(request, local ? s.name : '', local ? s.id : ''), true)
  }
  function saveDialog() {
    const t = current.value
    if (!t.r.url.trim()) {
      toast('先输入请求地址')
      urlInput.value?.focus()
      return
    }
    show('save', t.title || label(t.r.url))
  }
  function pasteCurl(text: string) {
    const t = tab(parseCurl(text))
    t.dirty = true
    open(t, true)
    toast(
      t.r.fields.some((x) => x.type === 'file') ? '已导入，发送前请重新选择文件' : '已导入 cURL，请核对后发送',
    )
  }
  async function copy(text: string) {
    try {
      await navigator.clipboard.writeText(text)
      toast('已复制到剪贴板')
      return true
    } catch {
      toast('无法写入剪贴板，请手动复制')
      return false
    }
  }
  function curlDialog() {
    try {
      show('curl', toCurl(current.value.r))
    } catch (e) {
      toast(String(e))
    }
  }
  async function confirm() {
    if (busy.value) return
    busy.value = true
    warning.value = ''
    try {
      const t = current.value
      switch (modal.value) {
        case 'save': {
          if (!entry.value.trim()) throw Error('请输入请求名称')
          const item: Snapshot = {
            id: t.saved || uid(),
            name: entry.value.trim(),
            request: clone(t.r, true),
            at: Date.now(),
          }
          if (echo && t.r.url.startsWith(echo + '/')) item.exampleOrigin = echo
          await invoke('save', { id: item.id, doc: JSON.stringify(item) })
          saved.value = [item, ...saved.value.filter((s) => s.id !== item.id)]
          t.saved = item.id
          t.title = item.name
          t.dirty = false
          section.value = 'saved'
          filter.value = ''
          toast('已保存到本机')
          break
        }
        case 'delete': {
          const id = candidate.value
          await invoke('forget', { id })
          saved.value = saved.value.filter((x) => x.id !== id)
          for (const v of tabs.value)
            if (v.saved === id) {
              v.saved = ''
              v.dirty = true
            }
          break
        }
        case 'settings': {
          if (!Number.isInteger(prefs.timeout) || prefs.timeout < 1 || prefs.timeout > 300)
            throw Error('超时请填 1 至 300 的整数')
          localStorage.setItem('prefs-v1', JSON.stringify(prefs))
          break
        }
        case 'clear':
          recent.value = []
          break
        case 'close':
          close(candidate.value, true)
          break
        case 'import':
          pasteCurl(entry.value)
          break
        case 'curl':
          if (!(await copy(entry.value))) return
      }
      modal.value = ''
    } catch (e) {
      warning.value = String(e).replace(/^Error: /, '')
    } finally {
      busy.value = false
    }
  }
  function settings() {
    try {
      Object.assign(
        prefs,
        { timeout: 30, follow: false, wrap: true },
        JSON.parse(localStorage.getItem('prefs-v1') || '{}'),
      )
    } catch {}
  }
  function dismiss() {
    if (busy.value) return
    if (modal.value === 'settings') settings()
    modal.value = ''
  }
  async function demo(post = false) {
    try {
      const origin = await sampleOrigin()
      const r = blank()
      if (post) {
        r.method = 'POST'
        r.kind = 'json'
        r.text = pretty(
          JSON.stringify({ name: '示例会员', level: 'Gold', enabled: true, groups: ['demo', 'local'] }),
        )
        setUrl(r, origin + '/members')
      } else setUrl(r, origin + '/members?name=Alice&limit=10')
      open(tab(r, post ? '提交 JSON' : '查询会员'), true)
    } catch (e) {
      toast(String(e))
    }
  }
  // 非 2xx 状态保留响应正文。取消和重发必须绑定发送当时的标签及标识。
  async function send(t: Tab = current.value) {
    if (t.job) {
      stop(t)
      return
    }
    if (!t.r.url.trim()) {
      urlInput.value?.focus()
      toast('请输入 URL，或粘贴 cURL 命令')
      return
    }
    const id = uid(),
      snap = clone(t.r)
    t.job = id
    t.started = Date.now()
    t.error = ''
    t.reply = undefined
    t.prettyBody = undefined
    t.sent = undefined
    t.page = 'body'
    t.raw = false
    t.preparing = true
    try {
      const wire = await prepare(snap, prefs.timeout, snap.follow ?? prefs.follow)
      if (t.job !== id) return
      t.preparing = false
      t.sent = snap
      t.sentUrl = wire.url
      // 会话历史不落盘，去除文件引用，避免多次上传导致长期占用内存。
      const mem = clone(snap)
      mem.fields.forEach((f) => delete f.file)
      recent.value.unshift({ id, name: t.title || label(snap.url), request: mem, at: Date.now() })
      if (recent.value.length > 50) recent.value.length = 50
      const out = await invoke<Reply>('dispatch', { id, request: wire })
      if (t.job !== id) return
      t.reply = out
      if (!out.binary && !out.truncated && out.body.length < 1024 * 1024) {
        try {
          t.prettyBody = pretty(out.body)
        } catch {}
      }
    } catch (e) {
      if (t.job === id) t.error = String(e).replace(/^Error: /, '')
    } finally {
      if (t.job === id) {
        t.job = ''
        t.preparing = false
      }
    }
  }
  async function stop(t: Tab) {
    if (!t.job) return
    if (t.preparing) {
      t.job = ''
      t.error = '已取消，未发送。'
      return
    }
    const id = t.job
    try {
      if (!(await invoke('cancel', { id })) && t.job === id) await invoke('cancel', { id })
    } catch (e) {
      toast(String(e))
    }
  }
  function key(e: KeyboardEvent) {
    if (e.key === 'F5' || (e.ctrlKey && e.key.toLowerCase() === 'r')) {
      e.preventDefault()
      return
    }
    if (e.key === 'Escape' && modal.value) {
      dismiss()
      return
    }
    if (!e.ctrlKey && !e.metaKey) return
    const code = e.key.toLowerCase()
    if (modal.value) {
      if (code === 'enter') {
        e.preventDefault()
        confirm()
      }
      return
    }
    if (!['enter', 's', 'n', 'l', 'k', 'i'].includes(code)) return
    e.preventDefault()
    if (e.repeat) return
    if (code === 'enter') send()
    if (code === 's') saveDialog()
    if (code === 'n') open()
    if (code === 'l') {
      urlInput.value?.focus()
      urlInput.value?.select()
    }
    if (code === 'k') {
      sidebar.value = true
      nextTick(() => searchInput.value?.focus())
    }
    if (code === 'i') show('import')
  }
  onMounted(async () => {
    settings()
    loadView()
    window.addEventListener('keydown', key, true)
    urlInput.value?.focus()
    try {
      const init = await invoke('initialize')
      test.value = init.testing
      saved.value = init.docs.map((s: string) => JSON.parse(s))
      online.value = true
    } catch (e) {
      toast('读取本地工作区失败：' + String(e))
    }
  })
  onBeforeUnmount(() => window.removeEventListener('keydown', key, true))
  return {
    tabs,
    active,
    current,
    saved,
    recent,
    prefs,
    view,
    section,
    sidebar,
    filter,
    modal,
    entry,
    warning,
    message,
    online,
    busy,
    urlInput,
    searchInput,
    test,
    toast,
    show,
    activate,
    open,
    close,
    edit,
    restore,
    saveDialog,
    pasteCurl,
    copy,
    curlDialog,
    confirm,
    dismiss,
    demo,
    send,
    stop,
    toggleTheme,
    toggleSplit,
    setSideWidth,
  }
}
