import test from 'node:test'
import assert from 'node:assert/strict'
test('常见的 --location 写法仅启用同源跟随', () => {
  assert.equal(parseCurl('curl --location https://example.invalid/').follow, true)
})
import {
  blank,
  row,
  setUrl,
  syncQuery,
  actualUrl,
  clone,
  parseCurl,
  toCurl,
  pretty,
  prepare,
} from '../src/model.ts'
test('URL 双向联动、重复键、加号与禁用', () => {
  const r = blank()
  setUrl(r, 'localhost:8765/a?x=1&x=a%2Bb&v=1+2#test')
  assert.deepEqual(
    r.query.map((x) => x.value),
    ['1', 'a+b', '1 2'],
  )
  r.query[0].on = false
  syncQuery(r)
  assert.equal(actualUrl(r), 'http://localhost:8765/a?x=a%2Bb&v=1%202')
})
test('两种路径参数均编码且不错误识别端口', () => {
  const r = blank()
  setUrl(r, 'http://localhost:8080/api/{id}/:tag/{id}?x=1')
  assert.throws(() => actualUrl(r))
  r.path[0].value = 'abc/789'
  r.path[1].value = 'a b'
  assert.equal(actualUrl(r), 'http://localhost:8080/api/abc%2F789/a%20b/abc%2F789?x=1')
})
test('cURL JSON 及单引号可往返', () => {
  const r = parseCurl(
    "curl 'https://example.invalid/items' -H 'Content-Type: application/json' --data-raw '{\"n\":12}'",
  )
  assert.equal(r.method, 'POST')
  assert.equal(r.kind, 'json')
  r.text = JSON.stringify({ note: "it's fine" })
  assert.equal(parseCurl(toCurl(r)).text, r.text)
})
test('浏览器换行、Cookie、重复 Header 与 -X', () => {
  const r = parseCurl("curl 'http://localhost/' \\\n -XPUT -H 'X-A: one' -H 'X-A: two' -b 'uid=12'")
  assert.deepEqual(
    r.headers.map((x) => x.value),
    ['one', 'two', 'uid=12'],
  )
  assert.equal(r.method, 'PUT')
})
test('不执行 shell、不读路径、不丢弃未知选项', () => {
  for (const bad of [
    'curl http://localhost -d @a.txt',
    'curl http://localhost -k',
    'curl http://localhost ; whoami',
    'curl -o file http://localhost',
  ])
    assert.throws(() => parseCurl(bad))
  const r = parseCurl("curl http://localhost -F 'file=@logs.txt'")
  assert.equal(r.fields[0].file, undefined)
})
test('认证信息不会隐式保存', async () => {
  const d = parseCurl("curl -u 'demo:pw' -b 'sid=secret' http://localhost")
  assert.equal((await prepare(d, 10, false)).headers[1][1], 'Basic ZGVtbzpwdw==')
  const c = clone(d, true)
  assert(!c.secret)
  assert(!c.headers[0].value)
  assert(!c.headers[0].on)
})
test('表单保留顺序和重复键', async () => {
  const r = parseCurl("curl http://localhost -d 'a=1' -d 'a=%E4%B8%AD%E6%96%87'")
  assert.equal(r.kind, 'urlencoded')
  assert.equal((await prepare(r, 10, false)).text, 'a=1&a=%E4%B8%AD%E6%96%87')
})
test('保留大整数、转义、同名字段与科学计数法', () => {
  const t = String.raw`{"x":18446744073709551615,"n":"hi \" world","x":2.0e-6,"a":[{},[]]}`
  const formatted = pretty(t)
  assert(formatted.includes('18446744073709551615'))
  assert(formatted.includes('2.0e-6'))
  assert.equal(formatted.match(/"x":/g).length, 2)
  assert.deepEqual(JSON.parse(formatted), JSON.parse(t))
})
test('导入不会读取文件，选择后发送可控字节', async () => {
  const r = parseCurl("curl http://localhost -F 'upload=@file.txt'")
  await assert.rejects(prepare(r, 5, false))
  r.fields[0].file = new File([new Uint8Array([0, 1, 255])], 'file.txt')
  assert.equal((await prepare(r, 5, false)).parts[0].value, 'AAH/')
  assert(!clone(r, true).fields[0].file)
})
test('Windows cURL 换行复制', () => {
  const r = parseCurl('curl.exe "https://example.invalid/?a=3^&b=4" ^\r\n -H "X-Lab: test"')
  assert.equal(r.query[1].key, 'b')
  assert.equal(r.headers[0].value, 'test')
})
