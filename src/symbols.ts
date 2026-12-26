import {
  canPick,
  mod,
  projectPoint,
  type Badge,
  type World,
  type Frame,
  type Point,
  type Model,
} from "./model";

// 自绘轮廓共用 40 × 40 画板，(0,0) 是旋转中心。选择器和画布用同一组路径。
export const artwork = {
  交战: {
    body: [
      "M-17 -17 L-9 -15 L10 6 L14 2 L17 5 L12 10 L17 15 L14 18 L9 13 L5 17 L2 14 L6 10 L-15 -9 Z",
      "M17 -17 L15 -9 L-6 10 L-2 14 L-5 17 L-9 13 L-14 18 L-17 15 L-12 10 L-17 5 L-14 2 L-10 6 L9 -15 Z",
    ],
    detail: "M13 -13 L-7 7 M-13 -13 L-4 -4 M4 4 L7 7",
    hint: "在交锋位置标记交战",
  },
  防御: {
    body: [
      "M0 -18 Q8 -13 16 -13 L15 0 Q14 11 0 18 Q-14 11 -15 0 L-16 -13 Q-8 -13 0 -18 Z",
    ],
    detail: "M-10 1 L0 -7 L10 1 M-7 6 L0 0 L7 6",
    hint: "标记防线、据点或防守部队",
  },
  集结: {
    body: [
      "M-14 -12 A3.2 3.2 0 1 1 -9 -12 L-9 17 L-14 17 Z",
      "M-10 -11 Q-4 -18 5 -13 Q12 -10 17 -13 L14 -5 L17 3 Q11 6 4 3 Q-3 -1 -10 5 Z",
    ],
    detail: "M-4 -9 Q0 -11 5 -8 L10 -7",
    hint: "标记集结地点或出发位置",
  },
};
type Surface = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;
const cache = new Map<string, Path2D>();
function path(d: string) {
  if (!cache.has(d)) cache.set(d, new Path2D(d));
  return cache.get(d)!;
}
// A 32-unit marker spans the same map distance as a standard counter.
export function markerSize(
  size: number,
  w: Pick<World, "w">,
  f: Pick<Frame, "scale">,
) {
  return (size * w.w * f.scale) / (32 * 320);
}
// Use one footprint for pointer hits, label clearance and tiled exports.
export function* instances(b: Badge, w: World, f: Frame) {
  const step = w.w * f.scale,
    x = (b.x - f.left) * f.scale,
    y = (b.y - f.top) * f.scale,
    size = markerSize(b.size, w, f),
    r = size * 0.76 + 8;
  if (y < -r || y > f.height + r) return;
  const low = f.wrap ? Math.ceil((-r - x) / step) : 0,
    high = f.wrap ? Math.floor((f.width + r - x) / step) : 0;
  for (let i = low; i <= high; i++) {
    const cx = x + i * step;
    if (cx >= -r && cx <= f.width + r) yield { x: cx, y, size };
  }
}
export function drawSymbols(
  ctx: Surface,
  w: World,
  f: Frame,
  items: Badge[],
  px = 1,
  ox = 0,
  oy = 0,
  selected = 0,
  ghost?: Badge,
) {
  if (!items.length && !ghost) return;
  ctx.save();
  ctx.setTransform(px, 0, 0, px, -ox, -oy);
  ctx.beginPath();
  ctx.rect(
    f.wrap ? 0 : -f.left * f.scale,
    -f.top * f.scale,
    f.wrap ? f.width : w.w * f.scale,
    w.h * f.scale,
  );
  ctx.clip();
  const draw = (s: Badge, preview = false) => {
    const art = artwork[s.shape],
      bodies = art.body.map(path);
    for (const a of instances(s, w, f)) {
      ctx.save();
      ctx.translate(a.x, a.y);
      ctx.rotate((s.angle * Math.PI) / 180);
      if (!preview && selected === s.id) {
        ctx.beginPath();
        ctx.arc(0, 0, a.size * 0.69 + 2, 0, 2 * Math.PI);
        ctx.strokeStyle = "#fffcf3";
        ctx.lineWidth = 2.8;
        ctx.stroke();
        ctx.setLineDash([4, 3]);
        ctx.lineWidth = 1.3;
        ctx.strokeStyle = "#683e30";
        ctx.stroke();
        ctx.setLineDash([]);
      }
      if (preview) ctx.globalAlpha = 0.6;
      ctx.scale(a.size / 40, a.size / 40);
      ctx.lineJoin = "round";
      ctx.lineCap = "round";
      ctx.strokeStyle = "rgba(46,30,23,.55)";
      ctx.lineWidth = 5.2;
      for (const b of bodies) ctx.stroke(b);
      ctx.strokeStyle = "#fffaeb";
      ctx.lineWidth = 3.6;
      for (const b of bodies) ctx.stroke(b);
      ctx.fillStyle = s.color;
      for (const b of bodies) ctx.fill(b);
      ctx.lineWidth = s.shape === "交战" ? 1.25 : 2.1;
      ctx.stroke(path(art.detail));
      ctx.restore();
    }
  };
  for (const item of items) draw(item);
  if (ghost) draw(ghost, true);
  ctx.restore();
}
export function hitSymbol(items: Badge[], w: World, f: Frame, p: Point) {
  let near: Badge | undefined,
    nearest = Infinity;
  for (let i = items.length - 1; i >= 0; i--) {
    const s = items[i];
    for (const a of instances(s, w, f)) {
      const c = Math.cos((s.angle * Math.PI) / 180),
        t = Math.sin((s.angle * Math.PI) / 180),
        x = p.x - a.x,
        y = p.y - a.y;
      const distance = Math.max(
        Math.abs(c * x + t * y),
        Math.abs(c * y - t * x),
      );
      if (distance <= a.size * 0.48) return s;
      if (distance < nearest && distance <= Math.max(4, a.size * 0.48 + 2)) {
        near = s;
        nearest = distance;
      }
    }
  }
  return near;
}
export class SymbolTool {
  selected = 0;
  settings: Pick<Badge, "shape" | "size" | "angle" | "color"> = {
    shape: "交战",
    size: 32,
    angle: 0,
    color: "#97432f",
  };
  private pointer?: Point;
  private downAt?: Point;
  private original?: Badge;
  private moving?: Badge;
  constructor(
    private m: Model,
    private update: (controls: boolean) => void,
  ) {}
  get item() {
    return this.m.symbols.find((b) => b.id === this.selected);
  }
  get items() {
    return this.moving
      ? this.m.symbols.map((b) => (b.id === this.selected ? this.moving! : b))
      : this.m.symbols;
  }
  reset() {
    this.pointer = this.downAt = this.original = this.moving = undefined;
    this.selected = 0;
    this.update(true);
  }
  choose(shape: Badge["shape"]) {
    this.settings = { ...this.settings, shape };
    this.reset();
  }
  style(change: Partial<typeof this.settings>) {
    const b = this.item;
    if (b) this.m.editSymbol(b.id, { ...b, ...change });
    Object.assign(this.settings, change);
    this.update(true);
  }
  remove() {
    if (this.item) this.m.editSymbol(this.selected);
    this.reset();
  }
  hover(p?: Point) {
    this.pointer = p;
    this.update(false);
  }
  private place(f: Frame, p: Point) {
    const q = projectPoint(f, p.x, p.y);
    if (!canPick(f, this.m.w, q)) return;
    return {
      ...this.settings,
      id: 0,
      x: f.wrap ? mod(q.x, this.m.w.w) : q.x,
      y: q.y,
    };
  }
  ghost(f: Frame) {
    if (
      !this.pointer ||
      this.downAt ||
      this.selected ||
      hitSymbol(this.m.symbols, this.m.w, f, this.pointer)
    )
      return;
    return this.place(f, this.pointer);
  }
  down(f: Frame, p: Point) {
    this.pointer = undefined;
    this.downAt = p;
    this.original = hitSymbol(this.m.symbols, this.m.w, f, p);
    this.selected = this.original?.id ?? 0;
    if (this.original) {
      const { shape, size, angle, color } = this.original;
      this.settings = { shape, size, angle, color };
    }
    this.update(true);
  }
  move(f: Frame, p: Point, far: boolean) {
    const b = this.original,
      start = this.downAt;
    if (!b || !start || !far) return;
    const x = b.x + (p.x - start.x) / f.scale,
      y = b.y + (p.y - start.y) / f.scale;
    if (canPick(f, this.m.w, { x, y }))
      this.moving = { ...b, x: f.wrap ? mod(x, this.m.w.w) : x, y };
    else this.moving = undefined;
    this.update(false);
  }
  up(f: Frame, p: Point, far: boolean, inside: boolean) {
    if (inside && this.moving) this.m.editSymbol(this.selected, this.moving);
    else if (
      inside &&
      !this.original &&
      !far &&
      this.downAt &&
      this.place(f, this.downAt)
    ) {
      const b = this.place(f, p);
      if (b) {
        const id = this.m.nextSymbol;
        this.m.editSymbol(id, { ...b, id });
        this.selected = id;
      }
    }
    this.downAt = this.original = this.moving = undefined;
    this.update(true);
  }
}
