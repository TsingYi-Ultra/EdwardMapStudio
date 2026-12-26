import { decentralized } from "./modules/politics";
import { type Frame, type Group, type View, type World } from "./model";
const vs = `#version 300 es
void main(){gl_Position=vec4(gl_VertexID==1?3.:-1.,gl_VertexID==2?3.:-1.,0.,1.);}`;
import fs from "./contour.glsl?raw";
import { rgb } from "./model";
export type Surface = HTMLCanvasElement | OffscreenCanvas;
export class MapGL {
  gl: WebGL2RenderingContext;
  program: WebGLProgram;
  textures: WebGLTexture[] = [];
  uniforms = new Map<string, WebGLUniformLocation>();
  overrides?: Uint16Array;
  info = new Uint16Array(65536 * 4);
  table = new Uint8Array(65536 * 4);
  constructor(
    public canvas: Surface,
    public w: World,
  ) {
    const g = canvas.getContext("webgl2", {
      antialias: false,
      alpha: true,
      premultipliedAlpha: true,
      depth: false,
      stencil: false,
      preserveDrawingBuffer: false,
    }) as WebGL2RenderingContext | null;
    if (!g)
      throw Error(
        "此设备无法启动 WebGL 2。请更新显卡驱动和 WebView2 后重新打开。",
      );
    this.gl = g;
    if (g.getParameter(g.MAX_TEXTURE_SIZE) < Math.max(w.w, w.h))
      throw Error("显卡纹理上限不足以加载这张地图，请切换至独立显卡");
    const p = g.createProgram()!;
    this.program = p;
    for (const [type, src] of [
      [g.VERTEX_SHADER, vs],
      [g.FRAGMENT_SHADER, fs],
    ] as const) {
      const s = g.createShader(type)!;
      g.shaderSource(s, src);
      g.compileShader(s);
      if (!g.getShaderParameter(s, g.COMPILE_STATUS)) {
        console.error(g.getShaderInfoLog(s));
        throw Error("显卡无法编译地图着色器，请更新驱动");
      }
      g.attachShader(p, s);
      g.deleteShader(s);
    }
    g.linkProgram(p);
    if (!g.getProgramParameter(p, g.LINK_STATUS))
      throw Error("无法链接地图着色器");
    g.useProgram(p);
    g.disable(g.DITHER);
    g.pixelStorei(g.UNPACK_ALIGNMENT, 1);
    for (const name of [
      "ids",
      "info",
      "paint",
      "details",
      "curves",
      "hasDetails",
      "extent",
      "origin",
      "tileOffset",
      "finalOutput",
      "scale",
      "px",
      "height",
      "flags",
      "selectId",
      "transparentSea",
    ])
      this.uniforms.set(name, g.getUniformLocation(p, name)!);
    for (let i = 0; i < 5; i++) {
      const tex = g.createTexture()!;
      this.textures.push(tex);
      g.activeTexture(g.TEXTURE0 + i);
      g.bindTexture(g.TEXTURE_2D, tex);
      for (const f of [g.TEXTURE_MIN_FILTER, g.TEXTURE_MAG_FILTER])
        g.texParameteri(g.TEXTURE_2D, f, g.NEAREST);
      g.uniform1i(this.u(["ids", "info", "paint", "details", "curves"][i]), i);
      if (!i)
        g.texImage2D(
          g.TEXTURE_2D,
          0,
          g.R16UI,
          w.w,
          w.h,
          0,
          g.RED_INTEGER,
          g.UNSIGNED_SHORT,
          w.blocks || w.grid,
        );
      else if (i === 4)
        g.texImage2D(
          g.TEXTURE_2D,
          0,
          g.R32UI,
          w.w,
          w.h,
          0,
          g.RED_INTEGER,
          g.UNSIGNED_INT,
          w.curves ?? null,
        );
      else if (i === 3) g.texStorage2D(g.TEXTURE_2D, 1, g.R16UI, w.w, w.h);
      else
        g.texStorage2D(
          g.TEXTURE_2D,
          1,
          i === 1 ? g.RGBA16UI : g.RGBA8,
          256,
          256,
        );
    }
    for (let i = 0; i < (w.origin?.length || w.kind.length); i++) {
      const p = w.origin?.[i] ?? i;
      this.info[i * 4] = w.state[p];
      this.info[i * 4 + 1] = w.kind[p];
      this.info[i * 4 + 3] = p;
    }
    g.uniform2f(this.u("extent"), w.w, w.h);
  }
  u(name: string) {
    return this.uniforms.get(name)!;
  }
  sync(
    fill: Uint16Array,
    groups: Iterable<Group>,
    v: View,
    pixels: Map<number, number>,
    changes?: Set<number>,
  ) {
    const g = this.gl;
    for (let i = 0; i < fill.length; i++) this.info[i * 4 + 2] = fill[i];
    g.uniform1i(this.u("hasDetails"), +!!pixels.size);
    if (pixels.size || this.overrides) {
      const width = this.w.w,
        dirty = this.overrides && changes ? changes : pixels.keys();
      this.overrides ??= new Uint16Array(this.w.grid.length);
      let left = width,
        right = -1,
        top = this.w.h,
        bottom = -1;
      for (const i of dirty) {
        this.overrides[i] = (pixels.get(i) ?? -1) + 1;
        const x = i % width,
          y = (i / width) | 0;
        left = Math.min(left, x);
        right = Math.max(right, x);
        top = Math.min(top, y);
        bottom = Math.max(bottom, y);
      }
      if (right >= left) {
        g.activeTexture(g.TEXTURE3);
        g.pixelStorei(g.UNPACK_ROW_LENGTH, width);
        g.texSubImage2D(
          g.TEXTURE_2D,
          0,
          left,
          top,
          right - left + 1,
          bottom - top + 1,
          g.RED_INTEGER,
          g.UNSIGNED_SHORT,
          this.overrides,
          top * width + left,
        );
        g.pixelStorei(g.UNPACK_ROW_LENGTH, 0);
      }
    }
    changes?.clear();
    const entry = (i: number, c: string) =>
      this.table.set([...rgb(c), 255], i * 4);
    entry(0, v.land);
    entry(65534, v.ocean);
    entry(65535, "#A8C2CC");
    for (const a of groups) {
      entry(a.id, a.color);
      if (decentralized(this.w, a)) this.table[a.id * 4 + 3] = 0;
    }
    g.activeTexture(g.TEXTURE1);
    g.texSubImage2D(
      g.TEXTURE_2D,
      0,
      0,
      0,
      256,
      Math.ceil(fill.length / 256),
      g.RGBA_INTEGER,
      g.UNSIGNED_SHORT,
      this.info,
    );
    g.activeTexture(g.TEXTURE2);
    g.texSubImage2D(
      g.TEXTURE_2D,
      0,
      0,
      0,
      256,
      256,
      g.RGBA,
      g.UNSIGNED_BYTE,
      this.table,
    );
  }
  draw(
    f: Frame,
    v: View,
    px = 1,
    hover = 0,
    selected = 0,
    mode = 0,
    transparent = false,
    offsetX = 0,
    offsetY = 0,
    finalOutput = false,
  ) {
    const g = this.gl;
    g.viewport(0, 0, this.canvas.width, this.canvas.height);
    g.uniform2f(this.u("origin"), f.left, f.top);
    g.uniform2f(this.u("tileOffset"), offsetX, offsetY);
    g.uniform1i(
      this.u("finalOutput"),
      +(finalOutput && f.scale >= 1.3 && px >= 2 && f.scale / px >= 0.09),
    );
    g.uniform1f(this.u("scale"), f.scale);
    g.uniform1f(this.u("px"), px);
    g.uniform1f(this.u("height"), this.canvas.height);
    g.uniform4i(
      this.u("flags"),
      +v.provinces,
      +v.states,
      +f.wrap,
      +this.w.wrap,
    );
    g.uniform4i(this.u("selectId"), hover, selected, mode, 0);
    g.uniform1i(this.u("transparentSea"), +transparent);
    g.drawArrays(g.TRIANGLES, 0, 3);
  }
  destroy() {
    for (const t of this.textures) this.gl.deleteTexture(t);
    this.gl.deleteProgram(this.program);
  }
}
