import type { Frame, Group } from "./model";
import type { Layout, Placed } from "./geometry";
import { rgb } from "./model";
export type Ink = { p: Placed; shift: number; g: Group };
function transform(p: Placed, ratio: number, x = p.x, y = p.y): Placed {
  const tx = (n: number) => x + (n - p.x) * ratio;
  const ty = (n: number) => y + (n - p.y) * ratio;
  return {
    ...p,
    x,
    y,
    size: p.size * ratio,
    box: p.box.map((n, i) => (i % 2 ? ty(n) : tx(n))),
    glyphs: p.glyphs.map((a) => ({ ...a, x: tx(a.x), y: ty(a.y) })),
  };
}

// Shift only clipped automatic labels. The full box must fit in a safe interior disk.
function inView(
  p: Placed,
  sites: NonNullable<Placed["sites"]>,
  f: Frame,
  shift: number,
  px: number,
) {
  const x0 = f.left - shift,
    y0 = f.top,
    width = f.width / f.scale,
    height = f.height / f.scale;
  const cx = x0 + width / 2,
    cy = y0 + height / 2;
  const [l, t, r, b] = p.box;
  if (l >= x0 && r <= x0 + width && t >= y0 && b <= y0 + height) return p;
  const rx = Math.max(p.x - l, r - p.x),
    ry = Math.max(p.y - t, b - p.y),
    radius = Math.hypot(rx, ry);
  let best = 0,
    target;
  for (const q of sites) {
    const dx = Math.abs(q.x - cx),
      dy = Math.abs(q.y - cy);
    if (dx > width * 0.45 || dy > height * 0.45) continue;
    const ratio = Math.min(
      1,
      ((q.safe - 1) * 0.88) / radius,
      (width * 0.48 - dx) / rx,
      (height * 0.48 - dy) / ry,
    );
    const size = (ratio * p.size * f.scale) / px;
    if (size < 11) continue;
    const score = ratio * (1 - 0.9 * Math.hypot(dx / width, dy / height));
    if (score > best) {
      best = score;
      target = { ...q, ratio };
    }
  }
  if (target) return transform(p, target.ratio, target.x, target.y);
  // At very high zoom the entire viewport can fall between cached samples.
  if (
    Math.min(width, height) < 50 &&
    rx < width * 0.46 &&
    ry < height * 0.46 &&
    sites.some(
      (q) => Math.hypot(q.x - cx, q.y - cy) + radius < (q.safe - 1) * 0.88,
    )
  ) {
    return transform(p, 1, cx, cy);
  }
  return p;
}
export function visible(
  all: Layout[],
  groups: Map<number, Group>,
  f: Frame,
  w: number,
  wrap: boolean,
  px = 1,
  previous?: Set<string>,
  cityRoom = false,
) {
  const paint: Ink[] = [],
    boxes: number[][] = [];
  const list = all
    .filter((l) => groups.has(l.id))
    .flatMap((l) => l.placements.map((p) => ({ p, g: groups.get(l.id)! })))
    .sort(
      (a, b) =>
        Number(!!b.p.home) - Number(!!a.p.home) ||
        b.p.size - a.p.size ||
        a.g.id - b.g.id,
    );
  for (const { p: primary, g } of list) {
    const original =
      cityRoom &&
      primary.detail &&
      f.scale >= 0.8 * px &&
      primary.detail.size * f.scale >= 10 * px
        ? primary.detail
        : primary;
    if (!g.label.show) continue;
    const automatic =
      !g.label.anchor && !g.label.size && !g.label.dx && !g.label.dy;
    const medium =
      primary.home && (primary.area ?? 0) >= Math.max(400, w * w * 0.00007);
    const minimum = medium ? 5.15 : 9;
    const screenSize = (original.size * f.scale) / px;
    if (screenSize < minimum * (previous?.has(primary.key!) ? 0.9 : 1))
      continue;
    const fitted =
      automatic && (medium || cityRoom) && screenSize > 44
        ? transform(original, 44 / screenSize)
        : original;
    for (const shift of wrap ? [-2 * w, -w, 0, w, 2 * w] : [0]) {
      const p =
        primary.sites &&
        automatic &&
        screenSize > 12 &&
        f.scale * w > f.width * 1.25
          ? inView(fitted, primary.sites, f, shift, px)
          : fitted;
      const [a, b, c, d] = p.box,
        x = (a + shift - f.left) * f.scale,
        y = (b - f.top) * f.scale,
        u = (c + shift - f.left) * f.scale,
        v = (d - f.top) * f.scale;
      if (x >= f.width || u <= 0 || y >= f.height || v <= 0) continue;
      if (
        boxes.some(
          ([l, t, r, b]) =>
            x < r + 2 * px &&
            u > l - 2 * px &&
            v > t - 2 * px &&
            y < b + 2 * px,
        )
      )
        continue;
      boxes.push([x, y, u, v]);
      paint.push({ p, shift, g });
    }
  }
  return paint;
}
export function lettering(
  ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D,
  paths: Map<number, Path2D>,
  list: Ink[],
  f: Frame,
  worldWidth: number,
) {
  ctx.save();
  if (!f.wrap) {
    ctx.beginPath();
    ctx.rect(-f.left * f.scale, 0, worldWidth * f.scale, f.height);
    ctx.clip();
  }
  for (const { g, p, shift } of list) {
    const [r, v, b] = rgb(g.color),
      light = r * 0.23 + v * 0.68 + b * 0.09 > 144;
    ctx.fillStyle = g.label.ink || (light ? "#29241E" : "#FFFBED");
    const text = rgb(String(ctx.fillStyle));
    ctx.strokeStyle =
      text[0] + text[1] + text[2] > 395
        ? "rgba(38,26,15,.46)"
        : "rgba(255,250,235,.56)";
    ctx.lineJoin = "round";
    ctx.lineWidth = 94;
    for (const a of p.glyphs) {
      const path = paths.get(a.id);
      if (!path) continue;
      const x = (a.x + shift - f.left) * f.scale,
        y = (a.y - f.top) * f.scale,
        s = (p.size * f.scale) / 2000;
      const c = Math.cos(a.angle) * s,
        t = Math.sin(a.angle) * s;
      ctx.setTransform(c, t, t, -c, x, y);
      if (g.label.halo) ctx.stroke(path);
      ctx.fill(path);
    }
  }
  ctx.restore();
}
