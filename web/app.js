import { openPanel } from './panel.js'
import { pointLayer } from './points.js'

const worker = new Worker('worker.js', { type: 'module' })
const waiting = new Map()
let last = 0
const started = new Promise(done => waiting.set(0, { done }))
worker.onmessage = ({ data: { id, result, error } }) => {
  const w = waiting.get(id)
  waiting.delete(id)
  if (error) w.failed(Error(error))
  else w.done(result)
}
worker.onerror = e => fail(Error(e.message || 'the worker stopped'))
const ask = async (job, args) => {
  await started
  return new Promise((done, failed) => {
    waiting.set(++last, { done, failed })
    worker.postMessage({ id: last, job, args })
  })
}
const fail = error => {
  console.error(error)
  const box = document.getElementById('error')
  box.hidden = false
  box.textContent = error.message
}

try {
  let zones, points, asked, isFinding = false
  const show = () => {
    if (asked.intro) document.body.classList.add('intro')
    // Blood's host clears the splash screen in this frame. A canvas that gets a new size before it is shown keeps the old picture.
    else requestAnimationFrame(() => requestAnimationFrame(() => document.body.classList.toggle('intro', asked.intro)))
    if (!points) return
    zones.visible = asked.zones
    points.visible = asked.points
    if (points.count !== asked.count) points.show({ count: asked.count, found: undefined })
  }
  const panel = await openPanel(async now => {
    asked = now
    show()
    if (!now.find || isFinding) return
    isFinding = true
    try {
      const r = await ask('find', { count: now.count })
      points.show({ found: r.zones })
      panel.found(r.inside, r.ms, r.top)
    } catch (error) {
      panel.failed()
      fail(error)
    } finally { isFinding = false }
  })
  const loading = ask('load')
  loading.catch(() => {})

  const [ParquetLayer, ParquetFilesData, utils] = await $arcgis.import([
    '@arcgis/core/layers/ParquetLayer.js', '@arcgis/core/layers/support/ParquetFilesData.js', '@arcgis/core/geometry/support/webMercatorUtils.js'])
  const element = document.querySelector('arcgis-map')
  await element.viewOnReady()
  const view = element.view
  zones = new ParquetLayer({
    title: 'Time zones',
    data: new ParquetFilesData({ urls: [new URL('data/zones.parquet', location.href).href] }),
    // The file names no CRS, which means WGS 84 in GeoParquet. Without this line the layer has rows, but no shapes and no error (5.2.13).
    spatialReference: { wkid: 4326 },
    popupEnabled: false,
    renderer: { type: 'simple', symbol: { type: 'simple-fill', color: [120, 140, 175, 0.10], outline: { color: [150, 170, 205, 0.55], width: 0.6 } } },
  })
  points = await pointLayer()
  element.map.addMany([zones, points])
  zones.when(null, fail)
  const data = await loading
  points.show({ points: data.positions })
  show()
  panel.status(`${data.zoneCount} zones and ${data.count.toLocaleString('en')} points, read in ${data.ms.toFixed(0)} ms`)
  panel.ready(data.count)

  // One question at a time, always about the last position.
  let next, isAsking = false
  view.on('pointer-move', async e => {
    next = view.toMap(e)
    if (isAsking) return
    isAsking = true
    try {
      while (next) {
        const [x, y] = utils.xyToLngLat(next.x, next.y)
        next = undefined
        const r = await ask('locate', { x: ((x + 540) % 360 + 360) % 360 - 180, y })
        panel.here(r.name || 'No zone here', r.us)
      }
    } catch (error) { fail(error) } finally { isAsking = false }
  })
} catch (error) { fail(error) }
