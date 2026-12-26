import { pieces, drawCounters } from "./counterFace";
import type { Counter } from "./counterData";
import { Zlib } from "fflate";
import { drawSymbols } from "./symbols";
import { maxEdge } from "./framing";
import { MapGL } from "./render";
import { CityLayer, drawCities } from "./cities";
import { drawArrows, visibleLines } from "./arrows";
import type { AttackLine, Badge, Frame, Group, View, World } from "./model";
import { lettering, visible } from "./lettering";
import type { Layout } from "./geometry";
const lut = Uint32Array.from({ length: 256 }, (_, n) => {
  for (let i = 0; i < 8; i++) n = n & 1 ? (n >>> 1) ^ 0xedb88320 : n >>> 1;
  return n;
});
function chunk(tag: string, data: Uint8Array) {
  const block = new Uint8Array(12 + data.length),
    v = new DataView(block.buffer);
  v.setUint32(0, data.length);
  block.set(new TextEncoder().encode(tag), 4);
  block.set(data, 8);
  let crc = 0xffffffff;
  for (let i = 4; i < block.length - 4; i++)
    crc = lut[(crc ^ block[i]) & 255] ^ (crc >>> 8);
  v.setUint32(block.length - 4, ~crc);
  return block;
}
export type Job = {
  frame: Frame;
  logical?: Frame;
  preset?: number;
  view: View;
  transparent: boolean;
  arrows?: AttackLine[];
  previous?: Set<string>;
  symbols?: Badge[];
  counters?: Counter[];
  wide?: boolean;
  tileSize?: [number, number];
  whole?: boolean;
};
export async function exportMap(
  w: World,
  groups: Map<number, Group>,
  fill: Uint16Array,
  pixels: Map<number, number>,
  paths: Map<number, Path2D>,
  labels: Layout[],
  {
    frame: f,
    logical = f,
    preset = 0,
    view,
    transparent,
    arrows = [],
    previous,
    symbols = [],
    counters = [],
    tileSize,
    whole = false,
  }: Job,
  progress: (n: number) => void,
  cancelled: () => boolean = () => false,
  info?: (s: string) => void,
) {
  const { width, height, scale } = f;
  if (
    !Number.isInteger(width) ||
    width < 1 ||
    width > maxEdge ||
    !Number.isInteger(height) ||
    height < 1 ||
    height > maxEdge
  )
    throw Error("PNG 长边不能超过 15,360 像素，请检查图像尺寸");
  const h = new Uint8Array(13),
    v = new DataView(h.buffer);
  v.setUint32(0, width);
  v.setUint32(4, height);
  h.set([8, 6, 0, 0, 0], 8);
  const bytes = [
    new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk("IHDR", h),
  ];
  const zip = new Zlib({ level: 3 }, (data) => {
    bytes.push(chunk("IDAT", data));
  });
  const pixelRatio = scale / logical.scale;
  const lines = visibleLines(arrows, view);
  const layoutFrame = logical;
  const list = view.labels
    ? visible(
        labels,
        groups,
        layoutFrame,
        w.w,
        w.wrap,
        1,
        whole ? undefined : previous,
        !w.vic && view.cityMode !== "关闭",
      )
    : [];
  const units =
    view.counters !== false ? [...pieces(counters, w, logical)] : [];
  const cities = new CityLayer(w).plan(
    logical,
    whole ? { ...view, zoom: 1 } : view,
    preset,
    list,
    arrows,
    1,
    symbols,
    units,
    groups,
    fill,
  );
  // 导出线程的领地字形还要回传给主窗口，单独缓存城市字形。
  const cityPaths = new Map<number, Path2D>();
  const surface = new OffscreenCanvas(1, 1);
  const gl = new MapGL(surface, w),
    g = gl.gl;
  const check = () => {
    if (cancelled()) throw Error("已取消导出 PNG");
  };
  const pause = async () => {
    await new Promise((r) => setTimeout(r, 0));
    check();
  };
  try {
    const tex = g.getParameter(g.MAX_TEXTURE_SIZE),
      buffer = g.getParameter(g.MAX_RENDERBUFFER_SIZE);
    const [vw, vh] = g.getParameter(g.MAX_VIEWPORT_DIMS);
    // Place layers in global coordinates. Discard tile padding before encoding.
    const pad = 48,
      tw = Math.floor(
        Math.min(
          2048,
          tileSize?.[0] ?? 2048,
          width,
          Math.min(vw, tex, buffer) - 2 * pad,
        ),
      ),
      th = Math.floor(
        Math.min(
          512,
          tileSize?.[1] ?? 512,
          height,
          Math.min(vh, tex, buffer) - 2 * pad,
        ),
      );
    if (!(tw > 0 && th > 0))
      throw Error("显卡可用绘图区过小，无法生成所选 PNG");
    const sw = tw + 2 * pad,
      sh = th + 2 * pad;
    surface.width = sw;
    surface.height = sh;
    const tile = new OffscreenCanvas(sw, sh),
      ctx = tile.getContext("2d", { willReadFrequently: true });
    if (!ctx || g.drawingBufferWidth !== sw || g.drawingBufferHeight !== sh)
      throw Error("无法分配所需的绘图区，未降低清晰度。请释放显存后重试");
    info?.(
      `纹理 ${tex}，渲染缓冲 ${buffer}，视口 ${vw}×${vh}，分块 ${tw}×${th}，留边 ${pad}，城市 ${cities.marks.length}，城市名称 ${cities.marks.filter((p) => p.label).length}，领地名 ${list.length}`,
    );
    gl.sync(fill, groups.values(), view, pixels);
    const stride = width * 4 + 1;
    const band = new Uint8Array(th * stride);
    for (let y = 0; y < height; y += th) {
      const rows = Math.min(th, height - y);
      for (let x = 0; x < width; x += tw) {
        await pause();
        const cols = Math.min(tw, width - x),
          ox = x - pad,
          oy = y - pad;
        gl.draw(f, view, pixelRatio, 0, 0, 0, transparent, ox, oy, true);
        if (g.isContextLost() || g.getError() !== 0)
          throw Error("显卡无法按原尺寸绘制 PNG，请释放显存后重试");
        ctx.clearRect(0, 0, sw, sh);
        ctx.drawImage(surface, 0, 0);
        lettering(
          ctx,
          paths,
          list,
          {
            ...f,
            left: f.left + ox / scale,
            top: f.top + oy / scale,
            width: sw,
            height: sh,
          },
          w.w,
        );
        drawCities(ctx, w.cityAtlas, cityPaths, cities, pixelRatio, ox, oy);
        ctx.save();
        ctx.translate(-ox, -oy);
        drawArrows(ctx, lines, w, f, pixelRatio);
        ctx.restore();
        if (view.symbols !== false)
          drawSymbols(ctx, w, logical, symbols, pixelRatio, ox, oy);
        if (units.length)
          drawCounters(ctx, units, pixelRatio, ox, oy, 0, 0, pixelRatio);
        const data = ctx.getImageData(pad, pad, cols, rows).data;
        if (ctx.isContextLost() || g.isContextLost())
          throw Error("绘图中断，未生成 PNG，请重试");
        for (let j = 0; j < rows; j++)
          band.set(
            data.subarray(j * cols * 4, (j + 1) * cols * 4),
            j * stride + x * 4 + 1,
          );
        progress(Math.floor((96 * (y + (rows * (x + cols)) / width)) / height));
      }
      // Apply the PNG Sub filter across the entire row, including tile seams.
      for (let r = 0; r < rows; r++) {
        const pos = r * stride;
        band[pos] = 1;
        for (let k = pos + stride - 1; k > pos + 4; k--) band[k] -= band[k - 4];
      }
      zip.push(band.subarray(0, rows * stride), y + rows === height);
      await pause();
    }
  } finally {
    gl.destroy();
    gl.gl.getExtension("WEBGL_lose_context")?.loseContext();
  }
  bytes.push(chunk("IEND", new Uint8Array()));
  const out = new Uint8Array(bytes.reduce((n, b) => n + b.length, 0));
  let offset = 0;
  for (const block of bytes) {
    out.set(block, offset);
    offset += block.length;
  }
  check();
  progress(100);
  return out.buffer;
}
