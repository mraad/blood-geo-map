// Runs the geometry beside the page, so the map never waits for it.
import { NONE, openEngine } from './engine.js'

const get = async path => {
  const r = await fetch(path)
  if (!r.ok) throw Error(`${path}: HTTP ${r.status}`)
  return new Uint8Array(await r.arrayBuffer())
}

const engine = openEngine(await get('engine.wasm'))
const jobs = {
  async load() {
    const e = await engine
    const [zones, points] = await Promise.all([get('data/zones.parquet'), get('data/points.parquet')])
    const start = performance.now()
    const zoneCount = e.readZones(zones)
    const count = e.readPoints(points)
    const ms = performance.now() - start
    // One copy out of WebAssembly memory. The page gets this buffer without another copy, and gives it to the graphics card.
    const positions = e.positions(count, view => view.slice())
    return [{ zoneCount, count, ms, positions }, [positions.buffer]]
  },
  async locate({ x, y }) {
    const e = await engine
    // The clock of a browser is too coarse for one question.
    const start = performance.now()
    let zone
    for (let i = 0; i < 1000; i++) zone = e.locate(x, y)
    return [{ name: zone === NONE ? '' : e.name(zone), us: performance.now() - start }]
  },
  async find({ count }) {
    const e = await engine
    const r = e.locateAll(count, (view, inside, ms) => ({ zones: view.slice(), inside, ms }))
    const counts = new Map()
    for (const z of r.zones) if (z !== NONE) counts.set(z, (counts.get(z) ?? 0) + 1)
    const top = [...counts].sort((a, b) => b[1] - a[1]).slice(0, 6).map(([z, n]) => [e.name(z), z, n])
    return [{ ...r, top }, [r.zones.buffer]]
  },
}
onmessage = async ({ data: { id, job, args } }) => {
  try {
    const [result, transfer] = await jobs[job](args)
    postMessage({ id, result }, transfer ?? [])
  } catch (error) {
    postMessage({ id, error: error.message })
  }
}
postMessage({ id: 0 })
