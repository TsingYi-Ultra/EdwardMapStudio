import type {
  Branch,
  UnitValues,
  Counter,
  Echelon,
  Specialty,
} from "./counterData";
import type { Frame, World } from "./model";

type Context = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;
const paths = new Map<string, Path2D>();
function path(d: string) {
  if (!paths.has(d)) paths.set(d, new Path2D(d));
  return paths.get(d)!;
}

// Fixed dimensions keep the hit area and export independent of fonts or locale.
export const pieceWidth = 62;
export const pieceHeight = 58;
const infantry = "M-15 -9 L15 9 M15 -9 L-15 9";
const tracks =
  "M-5.75 -5.25 H5.75 A5.25 5.25 0 0 1 5.75 5.25 H-5.75 A5.25 5.25 0 0 1 -5.75 -5.25 Z";
const shell = "M-3.35 0 A3.35 3.35 0 1 0 3.35 0 A3.35 3.35 0 1 0 -3.35 0Z";
const wheels =
  "M-9 6.4a2.45 2.45 0 1 0 4.9 0a2.45 2.45 0 1 0 -4.9 0 M4.1 6.4a2.45 2.45 0 1 0 4.9 0a2.45 2.45 0 1 0 -4.9 0";
export const marks: Record<Branch, { line?: string; fill?: string }> = {
  步兵: { line: infantry },
  炮兵: { fill: shell },
  装甲兵: { line: tracks },
  摩托化步兵: { line: infantry, fill: wheels },
  机械化步兵: { line: infantry + " " + tracks },
  自行火炮: { line: tracks, fill: shell },
};
export const specialtyMarks: Record<Exclude<Specialty, "常规">, string> = {
  海军陆战:
    "M0 38v14 M-6 41h12 M-9 46Q-7 52 0 52Q7 52 9 46 M-3 36a3 3 0 1 0 6 0a3 3 0 1 0 -6 0",
  山地: "M-13 49L0 33 13 49 M-6 49L0 41 6 49",
  空降: "M-17 42Q-9 54 0 42Q9 30 17 42",
};
export const specialtyHeight = 25;
const hqLetters =
  "M-25 6v9 M-19 6v9 M-25 10.5h6 M-13 6h1q3 0 3 3v3q0 3 -3 3h-1q-3 0 -3 -3v-3q0 -3 3 -3 M-12 12l4 4";

const crossMark = (x: number) => `M${x - 6} -28l12 13 M${x + 6} -28l-12 13`;
export const rankPaths: Record<Echelon, string> = {
  营: "M-4 -28v13 M4 -28v13",
  团: "M-8 -28v13 M0 -28v13 M8 -28v13",
  旅: crossMark(0),
  师: crossMark(-8.5) + " " + crossMark(8.5),
};
// 以世界宽度的 1/320 为标准高度。任何缩放等级都不钳制屏幕尺寸。
export function counterHeight(
  world: Pick<World, "w">,
  f: Pick<Frame, "scale">,
  size: number,
) {
  return (world.w * f.scale * (size / 100)) / 320;
}

export function counterInk(color: string) {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const n = parseInt(color.slice(i, i + 2), 16) / 255;
    return n <= 0.04045 ? n / 12.92 : ((n + 0.055) / 1.055) ** 2.4;
  });
  const luminance = r * 0.2126 + g * 0.7152 + b * 0.0722;
  if (luminance > 0.56) return "#282420";
  return luminance > 0.179 ? "#000000" : "#ffffff";
}

export function detail(height: number) {
  return height < 7 ? "色块" : height < 13 ? "兵种" : "完整";
}

export function face(ctx: Context, c: UnitValues, height = pieceHeight) {
  const ink = counterInk(c.color);
  const level = detail(height);
  const weight = Math.min(5, Math.max(2.5, (0.9 * pieceHeight) / height));
  ctx.save();
  ctx.lineCap = "butt";
  ctx.lineJoin = "miter";
  if (level === "完整") {
    // A light keyline keeps the echelon readable across dark borders.
    const symbol = path(rankPaths[c.echelon]);
    const bottom = c.specialty && path(specialtyMarks[c.specialty]);
    ctx.strokeStyle = "#fffaf0";
    ctx.lineWidth = weight + 3.2;
    ctx.lineCap = "square";
    ctx.stroke(symbol);
    if (bottom) ctx.stroke(bottom);
    ctx.strokeStyle = "#211e1a";
    ctx.lineCap = "butt";
    ctx.lineWidth = weight + 0.7;
    ctx.stroke(symbol);
    if (bottom) ctx.stroke(bottom);
  }
  // The friendly land-unit frame is centred below the echelon.
  ctx.translate(0, 9);
  ctx.fillStyle = c.color;
  ctx.fillRect(-30, -19, 60, 38);
  ctx.strokeStyle = ctx.fillStyle = ink;
  ctx.lineWidth = weight;
  ctx.strokeRect(-31 + weight / 2, -20 + weight / 2, 62 - weight, 40 - weight);
  if (level !== "色块") {
    ctx.save();
    ctx.scale(2, 19 / 9);
    ctx.lineWidth = weight / 2;
    const { line, fill } = marks[c.branch];
    if (line) ctx.stroke(path(line));
    if (fill) ctx.fill(path(fill));
    ctx.restore();
    if (c.hq) {
      ctx.fillStyle = c.color;
      ctx.fillRect(-28, 4, 23, 13);
      ctx.fillStyle = "#c23629";
      ctx.fillRect(25, -18, 4, 36);
      ctx.strokeStyle = ink;
      ctx.lineWidth = 1.85;
      ctx.stroke(path(hqLetters));
    }
  }
  ctx.restore();
}
export function* pieces(items: Counter[], world: Pick<World, "w">, f: Frame) {
  const step = world.w * f.scale;
  for (const c of items) {
    const h = counterHeight(world, f, c.size),
      scale = h / pieceHeight,
      w = pieceWidth * scale,
      x = (c.x - f.left) * f.scale,
      y = (c.y - f.top) * f.scale;
    const tail = c.specialty ? specialtyHeight * scale : 0;
    const vertical = h / 2 + 2 * scale + tail + 6;
    if (y < -vertical || y > f.height + vertical) continue;
    const r = w / 2 + 6;
    const first = f.wrap ? Math.ceil((-x - r) / step) : 0;
    const last = f.wrap ? Math.floor((f.width - x + r) / step) : 0;
    for (let j = first; j <= last; j++) {
      const cx = x + j * step;
      if (cx >= -r && cx <= f.width + r)
        yield { c, x: cx, y, w, h, scale, tail };
    }
  }
}
export type PiecePosition =
  ReturnType<typeof pieces> extends Generator<infer P> ? P : never;
export function drawCounters(
  ctx: Context,
  positions: PiecePosition[],
  px: number,
  ox = 0,
  oy = 0,
  selected = 0,
  hover = 0,
  detailRatio = 1,
) {
  ctx.save();
  ctx.setTransform(px, 0, 0, px, -ox, -oy);
  // 选中的底层棋子在编辑时临时前置，数组顺序与 PNG 不受影响。
  const ordered = selected
    ? [
        ...positions.filter((p) => p.c.id !== selected),
        ...positions.filter((p) => p.c.id === selected),
      ]
    : positions;
  for (const { x, y, w, h, scale, tail, c } of ordered) {
    if (
      (x + w / 2 + 6) * px < ox ||
      (x - w / 2 - 6) * px > ox + ctx.canvas.width ||
      (y + h / 2 + tail + 2 * scale + 6) * px < oy ||
      (y - h / 2 - 6) * px > oy + ctx.canvas.height
    )
      continue;
    ctx.save();
    ctx.translate(x, y);
    if (!c.id) ctx.globalAlpha = 0.74;
    else if (c.id === selected || c.id === hover) {
      const gap = 2.5;
      ctx.beginPath();
      ctx.roundRect(
        -w / 2 - gap,
        -h / 2 - gap,
        w + 2 * gap,
        h + tail + 2 * gap,
        4 * scale + gap,
      );
      ctx.strokeStyle = "#fffaf0";
      ctx.lineWidth = 3.5;
      ctx.stroke();
      ctx.strokeStyle = c.id === selected ? "#b03914" : "#68533c";
      ctx.lineWidth = c.id === selected ? 1.9 : 1.2;
      ctx.stroke();
    }
    ctx.scale(scale, scale);
    face(ctx, c, h * detailRatio);
    ctx.restore();
  }
  ctx.restore();
}
