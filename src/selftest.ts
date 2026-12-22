import { nextTick } from 'vue'
import { invoke, type useDesk } from './workspace'

/** 仅 --self-test 在隔离工作目录中调用。用按钮和输入框跑完整的本机流程。 */
export async function selfTest(d: ReturnType<typeof useDesk>) {
  const cases: string[] = []
  const t = () => d.current.value
  const ready = performance.now()
  const find = (s: string) => {
    const el = document.querySelector<HTMLElement>(s)
    if (!el) throw Error('缺少元素 ' + s)
    return el
  }
  const click = async (s: string) => {
    find(s).click()
    await nextTick()
  }
  const wait = async (done: () => boolean) => {
    for (let i = 0; i < 180; i++) {
      if (done()) {
        await nextTick()
        return
      }
      await new Promise((resolve) => setTimeout(resolve, 20))
    }
    throw Error('等待超时 ' + t().error)
  }
  const input = async (s: string, value: string) => {
    const el = find(s) as HTMLInputElement
    el.value = value
    el.dispatchEvent(new Event('input', { bubbles: true }))
    await nextTick()
  }
  const ok = (pass: unknown, label: string) => {
    if (!pass) throw Error(label + ' ' + t().error)
    cases.push(label)
  }
  const run = async () => {
    await click('#send')
    await wait(() => !t().job)
  }
  let error = ''
  try {
    await nextTick()
    ok(!find('#url').hasAttribute('disabled') && !!find('#send'), 'editor-ready')
    ok(!find('.gridbox').textContent?.includes('false'), 'empty-row')
    await click('[data-demo=get]')
    await wait(() => t().r.url.includes('/members?'))
    const origin = new URL(t().r.url).origin
    if (!origin.startsWith('http://127.0.0.1:')) throw Error('非本机服务')
    await input('.gridbox input[aria-label="参数值 1"]', 'a b+2')
    ok(t().r.url.includes('a%20b%2B2'), 'query-sync')
    await run()
    ok(t().reply?.status === 200 && t().reply?.body.includes('a%20b%2B2'), 'send-get')
    await click('[data-view=headers]')
    ok(!!find('.headers').textContent?.includes('application/json'), 'headers')
    await click('[data-view=sent]')
    ok(find('.response .cm-content').textContent?.includes('GET'), 'outgoing')
    await click('[data-demo=post]')
    await wait(() => t().r.method === 'POST')
    await run()
    ok(JSON.parse(t().reply!.body).body.level === 'Gold', 'send-json')
    await click('#save')
    await click('#confirm')
    await wait(() => !!t().saved)
    const persisted = await invoke('initialize')
    ok(persisted.docs.length === 1, 'sqlite-save')
    await click('#import')
    await input('.dialog textarea', "curl -X PUT '" + origin + "/items/{id}' -d 'name=lab&n=7'")
    await click('#confirm')
    await click('[data-panel=path]')
    await input('.gridbox input[aria-label="参数值 1"]', '5')
    await run()
    ok(t().reply?.body.includes('/items/5') && t().reply?.body.includes('name=lab&n=7'), 'curl-path-and-form')
    await input('#url', origin + '/slow')
    await click('#send')
    await wait(() => !t().preparing)
    await click('#send')
    await wait(() => !t().job)
    ok(t().error.includes('停止'), 'cancel')
    await input('#url', origin + '/again')
    await run()
    ok(t().reply?.status === 200 && d.recent.value.length === 5, 'resend-history')
    await click('[data-panel=body]')
    await click('[data-mode=multipart]')
    await input('.gridbox input[aria-label="参数名 1"]', 'upload')
    const mode = find('.gridbox select') as HTMLSelectElement
    mode.value = 'file'
    mode.dispatchEvent(new Event('change'))
    await nextTick()
    const pick = find('.gridbox input[type=file]') as HTMLInputElement
    const files = new DataTransfer()
    files.items.add(new File(['file-demo'], 'file.txt', { type: 'text/plain' }))
    pick.files = files.files
    pick.dispatchEvent(new Event('change'))
    await run()
    ok(JSON.parse(t().reply!.body).body.type === 'multipart', 'file-upload')
    ok(
      document.documentElement.scrollWidth === innerWidth &&
        document.documentElement.scrollHeight === innerHeight,
      'window-fit',
    )
  } catch (e) {
    error = String(e)
  }
  await invoke('checked', { report: { cases, error, ready, viewport: [innerWidth, innerHeight] } })
}
