// Usage: node tools/test.mjs   Compares the zone of each point with the label in the data (tools/data.py), and shows the times.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { NONE, openEngine } from '../web/engine.js'

const file = name => readFileSync(new URL(`../web/${name}`, import.meta.url))
const timed = (name, f) => { const t = performance.now(), r = f(); console.log(name, (performance.now() - t).toFixed(0), 'ms'); return r }
const e = await openEngine(file('engine.wasm'))
assert.throws(() => e.readZones(new Uint8Array(100)), /can't be read/)
assert.throws(() => e.readZones(file('data/zones.parquet').subarray(0, 1e6)), /can't be read/)
assert.equal(e.locate(0, 0), NONE)
const zones = timed('read zones', () => e.readZones(file('data/zones.parquet')))
const count = timed('read points', () => e.readPoints(file('data/points.parquet')))
const label = file('data/labels.bin')
const labels = new Uint32Array(label.buffer, label.byteOffset, label.length / 4)
assert.equal(count, labels.length)
for (let i = 0; i < 5; i++) e.locateAll(count, (found, inside, ms) => {
  let wrong = 0
  for (let k = 0; k < count; k++) wrong += found[k] !== labels[k]
  assert.equal(wrong, 0)
  console.log(`${count} points, ${inside} in ${zones} zones, ${ms.toFixed(1)} ms, all as in the labels`)
})
assert.equal(e.name(e.locate(2.35, 48.86)), 'Europe/Paris')
assert.equal(e.name(NONE), '')
for (const [x, y] of [[NaN, 0], [Infinity, 5], [1e300, -1e300]]) assert.equal(e.locate(x, y), NONE)
console.log('memory', (e.bytes / 1e6).toFixed(0), 'MB')
