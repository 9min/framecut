import { gains, type Tone } from './tone.ts'
type Correction = ReturnType<typeof gains>
import type { Look, Grade } from './grade.ts'
import type { Drawable } from './stills.ts'

type Chroma = NonNullable<Grade['chroma']>
type Context = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D
export function clipShape(ctx: Context, g: Grade, w: number, h: number) {
  maskOutline(ctx, g, w, h)
  ctx.clip()
}
export function maskOutline(ctx: Context, g: Grade, w: number, h: number) {
  const { left = 0, right = 0, top = 0, bottom = 0 } = g.crop ?? {}
  const x = w * (left / 100 - 0.5),
    y = h * (top / 100 - 0.5),
    width = w * (1 - (left + right) / 100),
    height = h * (1 - (top + bottom) / 100)
  ctx.beginPath()
  if (g.polygon) {
    const points = g.polygon
    ctx.moveTo(x + (width * points[0].x) / 100, y + (height * points[0].y) / 100)
    for (let i = 1; i < points.length; i++)
      ctx.lineTo(x + (width * points[i].x) / 100, y + (height * points[i].y) / 100)
    ctx.closePath()
  } else if (g.matte === 'ellipse')
    ctx.ellipse(x + width / 2, y + height / 2, width / 2, height / 2, 0, 0, Math.PI * 2)
  else if (g.matte === 'round') ctx.roundRect(x, y, width, height, Math.min(w, h) * 0.1)
  else ctx.rect(x, y, width, height)
}
const keyRGB = (key?: Chroma) =>
  key ? [1, 3, 5].map((i) => parseInt(key.color.slice(i, i + 2), 16) / 255) : [0, 0, 0]
const vertex = `#version 300 es
void main(){
 vec2 point=vec2((gl_VertexID<<1)&2,gl_VertexID&2);
 gl_Position=vec4(point*2.0-1.0,0.0,1.0);
}`
const fragment = `#version 300 es
precision highp float;
uniform sampler2D image;
uniform highp sampler3D lut;
uniform float amount;
uniform vec3 key;
uniform vec2 bounds;
uniform vec3 gain;
uniform vec2 tones;
vec3 linearLight(vec3 v){
 return mix(pow((v+.055)/1.055, vec3(2.4)),v/12.92,lessThanEqual(v,vec3(.04045)));
}
vec3 srgb(vec3 v){
 return mix(1.055*pow(v,vec3(1./2.4))-.055,12.92*v,lessThanEqual(v,vec3(.0031308)));
}
out vec4 pixel;
void main(){
 vec4 c=texelFetch(image,ivec2(gl_FragCoord.xy),0);
 float a=c.a;
 if(bounds.x>=0.)a*=smoothstep(bounds.x,bounds.y,distance(c.rgb,key));
 if(gain.r>0.){
  float y=dot(c.rgb,vec3(.2126,.7152,.0722));
  float stops=tones.x*(1.-smoothstep(0.,.65,y))+tones.y*smoothstep(.35,1.,y);
  c.rgb=srgb(min(vec3(1.),linearLight(c.rgb)*gain*exp2(stops)));
 }
 if(amount>0.){
  float n=float(textureSize(lut,0).x);
  c.rgb=mix(c.rgb,texture(lut,(c.rgb*(n-1.)+.5)/n).rgb,amount);
 }
 pixel=vec4(c.rgb*a,a);
}`
function makeGPU() {
  const canvas = new OffscreenCanvas(1, 1)
  const gl = canvas.getContext('webgl2', {
    alpha: true,
    premultipliedAlpha: true,
    depth: false,
    antialias: false,
    stencil: false,
  })
  if (!gl) return
  const program = gl.createProgram()!
  for (const [kind, code] of [
    [gl.VERTEX_SHADER, vertex],
    [gl.FRAGMENT_SHADER, fragment],
  ] as const) {
    const shader = gl.createShader(kind)!
    gl.shaderSource(shader, code)
    gl.compileShader(shader)
    gl.attachShader(program, shader)
    gl.deleteShader(shader)
  }
  gl.linkProgram(program)
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) return
  gl.useProgram(program)
  const uniform = (name: string) => gl.getUniformLocation(program, name)
  const key = uniform('key'),
    bounds = uniform('bounds'),
    gain = uniform('gain'),
    tones = uniform('tones'),
    strength = uniform('amount')
  gl.uniform1i(uniform('image'), 0)
  gl.uniform1i(uniform('lut'), 1)
  gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1)
  gl.activeTexture(gl.TEXTURE1)
  gl.bindTexture(gl.TEXTURE_3D, gl.createTexture())
  gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_MIN_FILTER, gl.LINEAR)
  gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_MAG_FILTER, gl.LINEAR)
  for (const wrap of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T, gl.TEXTURE_WRAP_R])
    gl.texParameteri(gl.TEXTURE_3D, wrap, gl.CLAMP_TO_EDGE)
  gl.texImage3D(gl.TEXTURE_3D, 0, gl.RGB8, 1, 1, 1, 0, gl.RGB, gl.UNSIGNED_BYTE, null)
  gl.activeTexture(gl.TEXTURE0)
  gl.bindTexture(gl.TEXTURE_2D, gl.createTexture())
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST)
  let active: Uint8Array | undefined
  return {
    dispose() {
      gl.getExtension('WEBGL_lose_context')?.loseContext()
    },
    render(
      input: OffscreenCanvas,
      cube: Uint8Array | undefined,
      n: number,
      amount: number,
      color: number[],
      lo: number,
      hi: number,
      correction?: Correction,
    ) {
      if (gl.isContextLost()) throw Error('GPU unavailable')
      if (input.width !== canvas.width || input.height !== canvas.height) {
        canvas.width = input.width
        canvas.height = input.height
        gl.viewport(0, 0, input.width, input.height)
      }
      if (cube && active !== cube) {
        gl.activeTexture(gl.TEXTURE1)
        gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false)
        gl.texImage3D(
          gl.TEXTURE_3D,
          0,
          gl.RGB8,
          n,
          n,
          n,
          0,
          gl.RGB,
          gl.UNSIGNED_BYTE,
          cube as Uint8Array<ArrayBuffer>,
        )
        gl.activeTexture(gl.TEXTURE0)
        active = cube
      }
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true)
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, input)
      if (correction) {
        gl.uniform3f(gain, correction.r, correction.g, correction.b)
        gl.uniform2f(tones, correction.low, correction.high)
      } else gl.uniform3f(gain, 0, 0, 0)
      gl.uniform1f(strength, cube ? amount : 0)
      gl.uniform3fv(key, color)
      gl.uniform2f(bounds, lo, hi)
      gl.drawArrays(gl.TRIANGLES, 0, 3)
      return canvas
    },
  }
}
const cubes = new WeakMap<Look, Uint8Array>()
function bytes(l: Look) {
  let a = cubes.get(l)
  if (!a) {
    a = Uint8Array.from(atob(l.rgb), (c) => c.charCodeAt(0))
    cubes.set(l, a)
  }
  return a
}
// Build the transfer tables once, and only when CPU color correction is
// needed. Keep the intermediate values unquantized until after the LUT.
const resolution = 16384
function transferTables() {
  const decode = Float32Array.from({ length: 256 }, (_, i) => {
    const v = i / 255
    return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4
  })
  const encode = Float32Array.from({ length: resolution + 1 }, (_, i) => {
    const v = i / resolution
    return v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055
  })
  return { decode, encode }
}
let transfer: ReturnType<typeof transferTables> | undefined
function smooth(x: number) {
  return x <= 0 ? 0 : x >= 1 ? 1 : x * x * (3 - 2 * x)
}
export function cpuColor(
  rgba: Uint8ClampedArray,
  cube: Uint8Array | undefined,
  n: number,
  amount: number,
  color: number[],
  lo: number,
  hi: number,
  correction?: Correction,
) {
  const tables = correction ? (transfer ??= transferTables()) : undefined
  const stride = n * 3,
    plane = stride * n
  for (let i = 0; i < rgba.length; i += 4) {
    let r = rgba[i] / 255,
      g = rgba[i + 1] / 255,
      b = rgba[i + 2] / 255
    if (lo >= 0) {
      const d = Math.sqrt((r - color[0]) ** 2 + (g - color[1]) ** 2 + (b - color[2]) ** 2)
      const x = Math.max(0, Math.min(1, (d - lo) / (hi - lo)))
      rgba[i + 3] *= x * x * (3 - 2 * x)
    }
    if (correction && tables) {
      const { decode, encode } = tables
      const y = 0.2126 * r + 0.7152 * g + 0.0722 * b
      const shift = correction.low * (1 - smooth(y / 0.65)) + correction.high * smooth((y - 0.35) / 0.65)
      const f = resolution * (shift ? 2 ** shift : 1)
      r = encode[Math.min(resolution, Math.round(decode[rgba[i]] * correction.r * f))]
      g = encode[Math.min(resolution, Math.round(decode[rgba[i + 1]] * correction.g * f))]
      b = encode[Math.min(resolution, Math.round(decode[rgba[i + 2]] * correction.b * f))]
      if (!cube || amount === 0) {
        rgba[i] = r * 255
        rgba[i + 1] = g * 255
        rgba[i + 2] = b * 255
        continue
      }
    }
    if (!cube || amount === 0) continue
    const x = r * (n - 1),
      y = g * (n - 1),
      z = b * (n - 1)
    const lx = Math.min(n - 2, Math.floor(x)),
      ly = Math.min(n - 2, Math.floor(y)),
      lz = Math.min(n - 2, Math.floor(z))
    const fx = x - lx,
      fy = y - ly,
      fz = z - lz
    const base = lx * 3 + ly * stride + lz * plane
    for (let j = 0; j < 3; j++) {
      let k = base + j
      const a =
        (cube[k] * (1 - fx) + cube[k + 3] * fx) * (1 - fy) +
        (cube[k + stride] * (1 - fx) + cube[k + stride + 3] * fx) * fy
      k += plane
      const upper =
        (cube[k] * (1 - fx) + cube[k + 3] * fx) * (1 - fy) +
        (cube[k + stride] * (1 - fx) + cube[k + stride + 3] * fx) * fy
      rgba[i + j] =
        (correction ? 255 * (j === 0 ? r : j === 1 ? g : b) : rgba[i + j]) * (1 - amount) +
        (a * (1 - fz) + upper * fz) * amount
    }
  }
}
export class ColorPipeline {
  private scratch = new OffscreenCanvas(1, 1)
  private gpu = makeGPU()
  get accelerated() {
    return !!this.gpu
  }
  dispose() {
    this.gpu?.dispose()
    this.gpu = undefined
    this.scratch.width = 1
    this.scratch.height = 1
  }
  filter(sample: Drawable, w: number, h: number, g: Grade, l?: Look, tone?: Tone) {
    const canvas = this.scratch
    const width = Math.max(1, Math.round(w)),
      height = Math.max(1, Math.round(h))
    if (width !== canvas.width || height !== canvas.height) {
      canvas.width = width
      canvas.height = height
    }
    const ctx = canvas.getContext('2d', { willReadFrequently: !this.gpu })!
    ctx.clearRect(0, 0, width, height)
    sample.draw(ctx, 0, 0, width, height)
    const k = g.chroma,
      color = keyRGB(k)
    const lo = k ? k.tolerance / 100 : -1,
      hi = lo + Math.max(0.001, (k?.softness ?? 0) / 100)
    const correction = tone ? gains(tone) : undefined
    const cube = l ? bytes(l) : undefined,
      n = l?.size ?? 0,
      amount = (g.amount ?? 100) / 100
    if (this.gpu) {
      try {
        return this.gpu.render(canvas, cube, n, amount, color, lo, hi, correction)
      } catch {
        this.gpu.dispose()
        this.gpu = undefined
      }
    }
    const pic = ctx.getImageData(0, 0, width, height)
    cpuColor(pic.data, cube, n, amount, color, lo, hi, correction)
    ctx.putImageData(pic, 0, 0)
    return canvas
  }
}
