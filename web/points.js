// A layer that draws points from two typed arrays: 4 numbers for each position (engine/engine.blood) and a zone.
// Both go to the graphics card once. It draws the first `count` points. To move the map only changes numbers in the shader.
const WORLD = 2 * Math.PI * 6378137

const VERTEX = `#version 300 es
precision highp float;
layout(location = 0) in vec4 a_position;
layout(location = 1) in uint a_zone;
uniform vec4 u_center;
uniform vec4 u_turn;
uniform float u_world, u_size, u_found;
out vec4 v_color;
vec3 color(float hue) { return 0.55 + 0.45 * cos(6.2832 * (hue + vec3(0.0, 0.33, 0.67))); }
void main() {
  vec2 d = (a_position.xy - u_center.xy) + (a_position.zw - u_center.zw) + vec2(u_world, 0.0);
  gl_Position = vec4(mat2(u_turn.xy, u_turn.zw) * d, 0.0, 1.0);
  bool is_in = u_found > 0.5 && a_zone != 0xffffffffu;
  gl_PointSize = u_size;
  v_color = is_in ? vec4(color(fract(float(a_zone) * 0.61803)), 1.0) * 0.9 : vec4(0.62, 0.66, 0.74, 1.0) * (u_found > 0.5 ? 0.18 : 0.45);
}`
const FRAGMENT = `#version 300 es
precision mediump float;
in vec4 v_color;
out vec4 color;
void main() { color = v_color; }`

export async function pointLayer() {
  const [Layer, BaseLayerViewGL2D] = await $arcgis.import(['@arcgis/core/layers/Layer.js', '@arcgis/core/views/2d/layers/BaseLayerViewGL2D.js'])

  const View = BaseLayerViewGL2D.createSubclass({
    attach() {
      const gl = this.context
      const program = this.program = gl.createProgram()
      for (const [type, text] of [[gl.VERTEX_SHADER, VERTEX], [gl.FRAGMENT_SHADER, FRAGMENT]]) {
        const shader = gl.createShader(type)
        gl.shaderSource(shader, text)
        gl.compileShader(shader)
        gl.attachShader(program, shader)
        gl.deleteShader(shader)
      }
      gl.linkProgram(program)
      if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw Error(gl.getProgramInfoLog(program))
      this.at = Object.fromEntries(['center', 'turn', 'world', 'size', 'found'].map(n => [n, gl.getUniformLocation(program, `u_${n}`)]))
      this.positions = gl.createBuffer()
      this.zones = gl.createBuffer()
      this.vao = gl.createVertexArray()
      gl.bindVertexArray(this.vao)
      gl.bindBuffer(gl.ARRAY_BUFFER, this.positions)
      gl.vertexAttribPointer(0, 4, gl.FLOAT, false, 0, 0)
      gl.enableVertexAttribArray(0)
      gl.bindBuffer(gl.ARRAY_BUFFER, this.zones)
      gl.vertexAttribIPointer(1, 1, gl.UNSIGNED_INT, 0, 0)
      gl.enableVertexAttribArray(1)
      gl.bindVertexArray(null)
    },
    render({ state }) {
      const { points, found, count } = this.layer
      if (!points || !count) return
      const gl = this.context
      if (this.points !== points) {
        this.points = points
        this.found = null
        gl.bindBuffer(gl.ARRAY_BUFFER, this.positions)
        gl.bufferData(gl.ARRAY_BUFFER, points, gl.STATIC_DRAW)
      }
      if (this.found !== found || this.count !== count) {
        this.found = found
        this.count = count
        gl.bindBuffer(gl.ARRAY_BUFFER, this.zones)
        gl.bufferData(gl.ARRAY_BUFFER, found ?? 4 * count, gl.STATIC_DRAW)
      }
      const [x, y] = state.center, hx = Math.fround(x), hy = Math.fround(y)
      const [w, h] = state.size, r = state.resolution, a = state.rotation * Math.PI / 180
      const cos = Math.cos(a), sin = Math.sin(a)
      gl.useProgram(this.program)
      gl.uniform4f(this.at.center, hx, hy, x - hx, y - hy)
      // From meters to -1..1: columns of a matrix that turns and scales.
      gl.uniform4f(this.at.turn, 2 * cos / (r * w), -2 * sin / (r * h), 2 * sin / (r * w), 2 * cos / (r * h))
      gl.uniform1f(this.at.size, state.pixelRatio * Math.min(4, Math.max(1, 1 + Math.log2(20000 / r) / 3)))
      gl.uniform1f(this.at.found, found ? 1 : 0)
      gl.enable(gl.BLEND)
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA)
      gl.bindVertexArray(this.vao)
      const half = Math.hypot(w, h) * r / 2
      for (let k = Math.ceil((x - half) / WORLD - 0.5); k <= Math.floor((x + half) / WORLD + 0.5); k++) {
        gl.uniform1f(this.at.world, k * WORLD)
        gl.drawArrays(gl.POINTS, 0, count)
      }
      gl.bindVertexArray(null)
    },
    detach() {
      const gl = this.context
      gl.deleteProgram(this.program)
      gl.deleteBuffer(this.positions)
      gl.deleteBuffer(this.zones)
      gl.deleteVertexArray(this.vao)
      this.points = undefined
    },
  })
  const Points = Layer.createSubclass({
    properties: { points: {}, found: {}, count: {} },
    createLayerView(view) {
      if (view.type !== '2d') return
      const v = new View({ view, layer: this })
      this.drawn = v
      return v
    },
    show(change) {
      Object.assign(this, change)
      this.drawn?.requestRender()
    },
  })
  return new Points({ title: 'Points' })
}
