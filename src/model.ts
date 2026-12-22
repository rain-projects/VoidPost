// 请求定义不含 UI 状态。用于发送、本地收藏和当前会话历史。
export const methods = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD', 'OPTIONS']
export type Mode = 'none' | 'json' | 'raw' | 'urlencoded' | 'multipart'
/** 有序参数项，重复键和禁用值不会被合并。 */
export interface Row {
  /** 是否参与发送。 */ on: boolean
  /** 参数名。 */ key: string
  /** 参数值或待重选文件名。 */ value: string
  /** 区分文本与用户选择的文件。 */ type: 'text' | 'file'
  /** 仅在当前窗口有效。 */ file?: File
}
/** 单个请求，URL 中的查询部分与参数表双向联动。 */
export interface Draft {
  /** HTTP 方法。 */ method: string
  /** 原始 URL 模板。 */ url: string
  /** 对本条请求覆盖默认的同源重定向设置。 */ follow?: boolean
  /** 查询参数。 */ query: Row[]
  /** 路径占位符。 */ path: Row[]
  /** 请求头。 */ headers: Row[]
  /** 发送格式。 */ kind: Mode
  /** 原始正文。 */ text: string
  /** 表单项。 */ fields: Row[]
  /** 认证模式。 */ auth: 'none' | 'basic' | 'bearer'
  /** Basic 账号。 */ user: string
  /** 仅驻留在内存的密码或令牌。 */ secret: string
}
/** 保存记录与正在编辑的标签页分离。 */
export interface Snapshot {
  /** 本机唯一标识。 */ id: string
  /** 列表名称。 */ name: string
  /** 当时的请求参数。 */ request: Draft
  /** 保存或发送时间。 */ at: number
  /** 内置回显地址在每次启动时使用随机端口。 */ exampleOrigin?: string
}
export const row = (key = '', value = '', type: Row['type'] = 'text'): Row => ({ key, value, on: true, type })
export const blank = (): Draft => ({
  method: 'GET',
  url: '',
  query: [],
  path: [],
  headers: [],
  kind: 'none',
  text: '',
  fields: [],
  auth: 'none',
  user: '',
  secret: '',
})
export const clone = (d: Draft, local = false): Draft => {
  const copy = (items: Row[]) => items.map(({ file, ...x }) => (local ? x : { ...x, file }))
  const r = { ...d, path: copy(d.path), query: copy(d.query), headers: copy(d.headers), fields: copy(d.fields) }
  if (local) {
    r.secret = ''
    for (const h of r.headers)
      if (/authorization|cookie|token|secret|api[-_]?key|password/i.test(h.key)) {
        h.value = ''
        h.on = false
      }
  }
  return r
}
export const enabled = (a: Row[]) => a.filter((r) => r.on && r.key.trim())
export const queryText = (a: Row[]) =>
  enabled(a)
    .map((r) => encodeURIComponent(r.key) + '=' + encodeURIComponent(r.value))
    .join('&')
const splitUrl = (url: string) => url.split('#', 1)[0].split('?')[0]
const decode = (s: string) => {
  try {
    return decodeURIComponent(s.replace(/\+/g, ' '))
  } catch {
    return s
  }
}
export function parsePairs(q: string) {
  if (!q) return []
  return q
    .split('&')
    .filter(Boolean)
    .map((p) => {
      const i = p.indexOf('=')
      return i < 0 ? row(decode(p), '') : row(decode(p.slice(0, i)), decode(p.slice(i + 1)))
    })
}
const placeholder = /\{([A-Za-z_][\w.-]*)\}|\/:([A-Za-z_][\w.-]*)(?=\/|$)/g
/** 只在用户修改 URL 查询部分时重建表，避免覆盖未启用的草稿。 */
export function setUrl(r: Draft, url: string) {
  const q = (u: string) => u.split('#', 1)[0].split('?').slice(1).join('?')
  if (q(r.url) !== q(url)) r.query = [...parsePairs(q(url)), ...r.query.filter((x) => !x.on)]
  r.url = url
  const names = [...new Set(Array.from(splitUrl(url).matchAll(placeholder), (m) => m[1] || m[2]))]
  r.path = names.map((k) => r.path.find((x) => x.key === k) || row(k))
}
export function syncQuery(r: Draft) {
  const i = r.url.indexOf('#'),
    fragment = i < 0 ? '' : r.url.slice(i),
    q = queryText(r.query)
  r.url = splitUrl(r.url) + (q ? '?' + q : '') + fragment
}
export function actualUrl(r: Draft) {
  const raw = r.url.trim().split('#', 1)[0]
  if (!raw) throw Error('请先输入请求地址')
  const path = splitUrl(raw)
  if (path.includes('{{')) throw Error('请将环境变量替换为实际地址')
  const result =
    path.replace(placeholder, (_, a, b) => {
      const p = r.path.find((x) => x.key === (a || b))
      if (!p || !p.value) throw Error('请填写路径参数 ' + (a || b))
      return (b ? '/' : '') + encodeURIComponent(p.value)
    }) + raw.slice(path.length)
  const full = result.includes('://') ? result : 'http://' + result
  let url: URL
  try {
    url = new URL(full)
  } catch {
    throw Error('地址格式无效')
  }
  if (!['http:', 'https:'].includes(url.protocol)) throw Error('仅支持 HTTP / HTTPS')
  if (url.username || url.password) throw Error('请将账号密码移至认证面板')
  return url.href
}
function b64(buf: Uint8Array) {
  let raw = ''
  for (let i = 0; i < buf.length; i += 8192) raw += String.fromCharCode(...buf.subarray(i, i + 8192))
  return btoa(raw)
}
/** 手动 Header 可覆盖默认类型，multipart 边界交给请求引擎生成。 */
function headersOf(r: Draft) {
  const h = enabled(r.headers)
    .filter((x) => !/^(content-length|transfer-encoding)$/i.test(x.key.trim()))
    .filter((x) => r.kind !== 'multipart' || x.key.trim().toLowerCase() !== 'content-type')
    .map((k) => [k.key.trim(), k.value])
  if (r.auth !== 'none') {
    if (!r.secret) throw Error('请在认证面板填写凭据')
    if (h.some(([k]) => /^authorization$/i.test(k)))
      throw Error('Headers 已有 Authorization，请停用其中一种认证')
    h.push([
      'Authorization',
      r.auth === 'bearer'
        ? 'Bearer ' + r.secret
        : 'Basic ' + b64(new TextEncoder().encode(r.user + ':' + r.secret)),
    ])
  }
  if (!h.some(([k]) => k.toLowerCase() === 'content-type')) {
    if (r.kind === 'json') h.push(['Content-Type', 'application/json'])
    if (r.kind === 'urlencoded') h.push(['Content-Type', 'application/x-www-form-urlencoded'])
    if (r.kind === 'raw') h.push(['Content-Type', 'text/plain; charset=utf-8'])
  }
  return h
}
function bodyText(r: Draft) {
  if (r.kind === 'urlencoded') return queryText(r.fields)
  return ['raw', 'json'].includes(r.kind) ? r.text : ''
}
export async function prepare(r: Draft, timeout: number, follow: boolean) {
  const url = actualUrl(r),
    headers = headersOf(r),
    text = bodyText(r)
  const parts = []
  let size = 0
  if (r.kind === 'multipart')
    for (const field of enabled(r.fields)) {
      const key = field.key
      if (field.type === 'file') {
        const file = field.file
        if (!file) throw Error('请为 ' + key + ' 重新选择文件')
        size += file.size
        if (size > 24 * 1024 * 1024) throw Error('文件总量超过 24 MiB')
        parts.push({
          key,
          value: b64(new Uint8Array(await file.arrayBuffer())),
          filename: file.name,
          mime: file.type,
        })
      } else parts.push({ key, value: field.value })
    }
  return { url, method: r.method, headers, kind: r.kind, text, parts, timeout, follow }
}

/** 用词法分割处理浏览器复制的 cURL，不启动 shell，不展开变量。 */
function words(raw: string) {
  const win = /\^\r?\n|\^"/.test(raw)
  let s = raw.replace(/(?:\\|\^|\x60)\r?\n/g, ' ')
  if (win) s = s.replace(/\^([&|<>()^%])/g, '$1').replace(/\^"/g, '"')
  let active = false,
    quote = '',
    w = ''
  const out: string[] = []
  for (let i = 0; i < s.length; i++) {
    let c = s[i]
    if (!quote && /\s/.test(c)) {
      if (active) {
        out.push(w)
        active = false
        w = ''
      }
      continue
    }
    active = true
    if (!quote && c === '$' && s[i + 1] === "'") {
      quote = 'ansi'
      i++
      continue
    }
    if (!quote && (c === "'" || c === '"')) {
      quote = c
      continue
    }
    if (c === quote || (quote === 'ansi' && c === "'")) {
      quote = ''
      continue
    }
    if (c === '\\' && quote !== "'" && i + 1 < s.length) {
      const n = s[i + 1]
      if (quote === 'ansi') {
        w += ({ n: '\n', t: '\t', r: '\r' } as Record<string, string>)[n] ?? n
        i++
        continue
      }
      if (quote === '"' && !['"', '$', '\\', '\x60'].includes(n)) {
        w += c
        continue
      }
      if (!quote && win && /[A-Za-z]/.test(n)) {
        w += c
        continue
      }
      w += n
      i++
      continue
    }
    w += c
  }
  if (quote) throw Error('cURL 引号未闭合')
  if (active) out.push(w)
  return out
}
export function parseCurl(raw: string) {
  const args = words(raw.trim()),
    r = blank()
  if (!/^curl(?:\.exe)?$/i.test(args.shift() || '')) throw Error('请粘贴以 curl 开头的命令')
  let url = '',
    explicit = '',
    query = false
  const data: string[] = []
  const addUrl = (v: string) => {
    if (url) throw Error('一次只支持导入一个 URL')
    url = v
  }
  while (args.length) {
    let f = args.shift()!
    if (/^--[\w-]+=/.test(f)) {
      const i = f.indexOf('=')
      args.unshift(f.slice(i + 1))
      f = f.slice(0, i)
    } else if (/^-[XHdbFuA].+/.test(f)) {
      args.unshift(f.slice(2))
      f = f.slice(0, 2)
    }
    const param = () => {
      if (!args.length) throw Error(f + ' 缺少参数')
      return args.shift()!
    }
    if (f === '-X' || f === '--request') explicit = param().toUpperCase()
    else if (f === '-H' || f === '--header') {
      const v = param(),
        i = v.indexOf(':')
      if (i <= 0) throw Error('无法识别请求头')
      r.headers.push(row(v.slice(0, i).trim(), v.slice(i + 1).trimStart()))
    } else if (f === '--url') addUrl(param())
    else if (f === '-u' || f === '--user') {
      const [user, ...password] = param().split(':')
      r.auth = 'basic'
      r.user = user
      r.secret = password.join(':')
    } else if (f === '-A' || f === '--user-agent') r.headers.push(row('User-Agent', param()))
    else if (f === '-e' || f === '--referer') r.headers.push(row('Referer', param()))
    else if (f === '-b' || f === '--cookie') {
      const v = param()
      if (!v.includes('=')) throw Error('不读取本机 Cookie 文件')
      r.headers.push(row('Cookie', v))
    } else if (f === '-F' || f === '--form' || f === '--form-string') {
      const v = param(),
        i = v.indexOf('=')
      if (i <= 0) throw Error('表单格式应为 key=value')
      const value = v.slice(i + 1),
        file = f !== '--form-string' && value.startsWith('@')
      if (!file && f !== '--form-string' && value.startsWith('<')) throw Error('不自动读取本机文件')
      r.kind = 'multipart'
      r.fields.push(
        row(v.slice(0, i), file ? value.slice(1).split(/[\\/]/).pop()! : value, file ? 'file' : 'text'),
      )
    } else if (
      ['-d', '--data', '--data-raw', '--data-binary', '--data-ascii', '--json', '--data-urlencode'].includes(f)
    ) {
      const v = param()
      if (f !== '--data-raw' && v.startsWith('@')) throw Error('不能自动读取文件，请选择 form-data 手动上传')
      if (f === '--data-urlencode') {
        const i = v.indexOf('=')
        if (i < 0 && v.includes('@')) throw Error('不支持从文件读取参数')
        data.push(i < 0 ? encodeURIComponent(v) : v.slice(0, i + 1) + encodeURIComponent(v.slice(i + 1)))
      } else data.push(v)
      if (f === '--json') {
        r.kind = 'json'
        if (!r.headers.some((x) => /^accept$/i.test(x.key))) r.headers.push(row('Accept', 'application/json'))
      }
    } else if (f === '-G' || f === '--get') query = true
    else if (f === '-I' || f === '--head') explicit = 'HEAD'
    else if (f === '-L' || f === '--location') r.follow = true
    else if (
      [
        '--compressed',
        '--silent',
        '-s',
        '-S',
        '-i',
        '--include',
        '--show-error',
        '--globoff',
        '-g',
        '-sS',
        '-v',
        '--verbose',
      ].includes(f)
    )
      continue
    else if (f.startsWith('-')) throw Error('暂不支持选项 ' + f + '，请移除后再导入')
    else addUrl(f)
  }
  if (!url) throw Error('未找到 URL')
  if (data.length && r.kind === 'multipart') throw Error('不能同时导入两种请求体')
  if (query && data.length) url += (url.includes('?') ? '&' : '?') + data.join('&')
  else if (data.length) {
    const ct = r.headers.find((x) => /^content-type$/i.test(x.key))?.value.toLowerCase()
    const value = data.join('&')
    if (r.kind === 'json' || ct?.includes('json')) {
      r.kind = 'json'
      r.text = value
    } else if (
      (!ct || ct.includes('x-www-form-urlencoded')) &&
      value.includes('=') &&
      value.split('&').every((s) => s.includes('='))
    ) {
      r.kind = 'urlencoded'
      r.fields = parsePairs(value)
    } else {
      r.kind = 'raw'
      r.text = value
      if (!ct) r.headers.push(row('Content-Type', 'application/x-www-form-urlencoded'))
    }
  }
  r.method = explicit || (r.kind === 'none' ? 'GET' : 'POST')
  if (!methods.includes(r.method)) throw Error('暂不支持方法 ' + r.method)
  setUrl(r, url)
  return r
}
const quote = (s: string) => "'" + s.replaceAll("'", "'\\''") + "'"
/** 生成 POSIX cURL，文件仅导出文件名，不能访问浏览器未提供的路径。 */
export function toCurl(r: Draft) {
  const lines = ['curl -X ' + r.method + ' ' + quote(actualUrl(r))]
  for (const [k, v] of headersOf(r)) lines.push('-H ' + quote(k + ': ' + v))
  if (r.kind === 'multipart') {
    for (const f of enabled(r.fields)) {
      if (f.type === 'file' && !f.file) throw Error('请先重选文件')
      lines.push(
        f.type === 'file'
          ? '-F ' + quote(f.key + '=@' + f.file!.name)
          : '--form-string ' + quote(f.key + '=' + f.value),
      )
    }
  } else if (r.kind !== 'none') lines.push('--data-raw ' + quote(bodyText(r)))
  return lines.join(' \\\n  ')
}
/** 只调整 JSON 空白。保留长整型 ID、数字精度、重复字段与原始转义。 */
export function pretty(s: string) {
  JSON.parse(s)
  const tokens = s.match(/"(?:[^"\\]|\\.)*"|[^\s"{}\[\],:]+|[{}\[\],:]/g) || []
  let out = '',
    depth = 0
  const br = () => '\n' + '  '.repeat(Math.min(64, depth))
  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i]
    if (t === '[' || t === '{') {
      out += t
      if (tokens[i + 1] === (t === '[' ? ']' : '}')) out += tokens[++i]
      else {
        depth++
        out += br()
      }
    } else if (t === ']' || t === '}') {
      depth--
      out += br() + t
    } else if (t === ',') out += ',' + br()
    else out += t === ':' ? ': ' : t
  }
  return out
}
