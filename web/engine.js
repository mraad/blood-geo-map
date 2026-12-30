// The Blood module of `engine/`, for the Web Worker and for Node.
export const NONE = 0xffffffff

export async function openEngine(bytes) {
  const { instance: { exports: e } } = await WebAssembly.instantiate(bytes, {})
  e.__wasm_call_ctors?.()
  const handle = e.engine_new()
  // Calls f(address) with `size` bytes of WebAssembly memory.
  const withBytes = (size, f) => {
    const at = e.blood_alloc(size, 16) >>> 0
    if (!at) throw Error(`no memory for ${size} bytes`)
    try { return f(at) } finally { e.blood_free(at, size) }
  }
  const read = (f, what) => file => withBytes(file.length, at => {
    new Uint8Array(e.memory.buffer, at, file.length).set(file)
    const n = f(handle, at, file.length) >>> 0
    if (n === NONE) throw Error(`the ${what} can't be read`)
    return n
  })
  return {
    readZones: read(e.engine_read_zones, 'zones'),
    readPoints: read(e.engine_read_points, 'points'),
    // The index of the zone, or NONE.
    locate: (x, y) => e.engine_locate(handle, x, y) >>> 0,
    // Calls f(zones, inside, milliseconds) with a view of WebAssembly memory, which is only valid during the call.
    locateAll: (count, f) => withBytes(4 * count, at => {
      const start = performance.now()
      const inside = e.engine_locate_all(handle, at, count) >>> 0
      const ms = performance.now() - start
      return f(new Uint32Array(e.memory.buffer, at, count), inside, ms)
    }),
    // Calls f(positions) with 4 numbers for each point (engine/engine.blood), also only valid during the call.
    positions: (count, f) => withBytes(16 * count, at => {
      e.engine_positions(handle, at, 4 * count)
      return f(new Float32Array(e.memory.buffer, at, 4 * count))
    }),
    name: zone => withBytes(256, at => new TextDecoder().decode(new Uint8Array(e.memory.buffer, at, e.engine_name(handle, zone, at, 256)).slice())),
    get bytes() { return e.memory.buffer.byteLength },
  }
}
