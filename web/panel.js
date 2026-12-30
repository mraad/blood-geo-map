// The Blood module of `panel/`. `vendor/host.js` draws it and passes the mouse and the keys on.
import { start } from './vendor/host.js'

const encoder = new TextEncoder()

export async function openPanel(onAsk) {
  await start()
  const { exports: e, handle, send } = globalThis.bloodPanel
  const withText = (text, f) => {
    const b = encoder.encode(text)
    const at = e.blood_alloc(b.length + 1, 16) >>> 0
    if (!at) throw Error('no memory')
    try {
      new Uint8Array(e.memory.buffer, at, b.length).set(b)
      f(at, b.length)
    } finally { e.blood_free(at, b.length + 1) }
  }
  const ask = () => {
    const bits = e.panel_take(handle) >>> 0
    onAsk({ find: !!(bits & 1), zones: !!(bits & 2), points: !!(bits & 4), intro: !!(bits & 8), count: e.panel_count(handle) >>> 0 })
  }
  globalThis.bloodPanel.onFrame = () => queueMicrotask(ask)
  ask()
  const shown = f => (...args) => { f(...args); send() }
  return {
    status: shown(text => withText(text, (at, n) => e.panel_status(handle, at, n))),
    ready: shown(total => e.panel_ready(handle, total)),
    failed: shown(() => e.panel_failed(handle)),
    here: shown((name, us) => withText(name, (at, n) => e.panel_here(handle, at, n, us))),
    found: shown((inside, ms, rows) => {
      e.panel_found(handle, inside, ms)
      for (const [name, zone, count] of rows) withText(name, (at, n) => e.panel_row(handle, at, n, zone, count))
    }),
  }
}
