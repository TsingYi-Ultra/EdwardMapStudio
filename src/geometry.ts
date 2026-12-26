import { clamp, mod, type Group, type Point, type World } from "./model";
import type { Run, Typesetter } from "./shape";
type Glyph = Point & { id: number; angle: number };
export type Placed = Point & {
  home?: boolean;
  detail?: Placed;
  area?: number;
  sites?: Candidate[];
  key?: string;
  size: number;
  glyphs: Glyph[];
  box: number[];
  bend: number;
  angle: number;
  text: string;
};
export type Layout = {
  id: number;
  placements: Placed[];
  missing: string[];
  invalid: boolean;
  areas: number[];
};
type Area = {
  pixels: Int32Array;
  cut: number;
  left: number;
  right: number;
  top: number;
  bottom: number;
};
type Land = Pick<World, "w" | "h" | "wrap" | "grid"> &
  Partial<Pick<World, "state" | "origin" | "countries" | "cityAtlas" | "vic">>;
// 每个省份的水平连续段只建一次。四连通扫描不跨越海峡或相切顶点。
export class Topology {
  pixels = new Map<number, number>();
  mask: Uint8Array;
  runs: number[][] = [];
  queue = new Int32Array(65536);
  readonly centres = new Map<number, Point & { points: number }>();
  constructor(public w: Land) {
    if (!w.vic && w.state)
      for (const c of w.cityAtlas?.cities ?? []) {
        const state = w.state[c.province];
        if (c.major && (this.centres.get(state)?.points ?? -1) < c.points)
          this.centres.set(state, c);
      }
    this.mask = new Uint8Array(w.grid.length);
    for (let i = 0; i < w.grid.length;) {
      const p = w.grid[i],
        a = i++;
      while (i < w.grid.length && w.grid[i] === p) i++;
      (this.runs[p] ??= []).push(a, i);
    }
  }
  parts(fill: Uint16Array, id: number) {
    const { w, h, wrap } = this.w,
      mask = this.mask;
    const segs: number[][] = [];
    for (let i = 1; i < fill.length; i++)
      if (fill[i] === id && this.runs[i]) {
        const v = this.runs[i];
        segs.push(v);
        for (let r = 0; r < v.length; r += 2) mask.fill(1, v[r], v[r + 1]);
      }
    for (const [pos, g] of this.pixels) {
      if (g === id) {
        mask[pos] = 1;
        segs.push([pos, pos + 1]);
      } else mask[pos] = 0;
    }
    let q = this.queue;
    const parts: Area[] = [];
    for (const a of segs)
      for (let i = 0; i < a.length; i += 2)
        for (let seed = a[i]; seed < a[i + 1]; seed++) {
          if (!mask[seed]) continue;
          let head = 0,
            tail = 0,
            left = w,
            right = 0,
            top = h,
            bottom = 0;
          const push = (v: number) => {
            if (!mask[v]) return;
            if (tail === q.length) {
              const b = new Int32Array(q.length * 2);
              b.set(q);
              q = b;
            }
            mask[v] = 0;
            q[tail++] = v;
          };
          push(seed);
          while (head < tail) {
            const p = q[head++],
              x = p % w,
              y = (p / w) | 0;
            left = Math.min(left, x);
            right = Math.max(right, x);
            top = Math.min(top, y);
            bottom = Math.max(bottom, y);
            if (x) push(p - 1);
            else if (wrap) push(p + w - 1);
            if (x < w - 1) push(p + 1);
            else if (wrap) push(p - w + 1);
            if (y) push(p - w);
            if (y < h - 1) push(p + w);
          }
          let cut = 0;
          if (wrap && right === w - 1 && left === 0) {
            const cols = new Uint8Array(w);
            for (let k = 0; k < tail; k++) cols[q[k] % w] = 1;
            let gap = 0,
              n = 0;
            for (let x = 0; x < w; x++) {
              if (!cols[x]) {
                if (++n > gap) {
                  gap = n;
                  cut = x + 1;
                }
              } else n = 0;
            }
            if (gap) {
              left = cut;
              right = w + cut - gap - 1;
            }
          }
          parts.push({
            pixels: q.slice(0, tail),
            cut,
            left,
            right,
            top,
            bottom,
          });
        }
    this.queue = q;
    return parts.sort(
      (a, b) => b.pixels.length - a.pixels.length || a.pixels[0] - b.pixels[0],
    );
  }
}
type Candidate = Point & { safe: number };
class Interior {
  w: number;
  h: number;
  sum: Uint32Array;
  dist: Float32Array;
  anchors: Candidate[] = [];
  angle = 0;
  constructor(
    public a: Area,
    public width: number,
  ) {
    const w = (this.w = a.right - a.left + 3),
      h = (this.h = a.bottom - a.top + 3);
    const d = (this.dist = new Float32Array(w * h)),
      s = (this.sum = new Uint32Array(w * h));
    let X = 0,
      Y = 0,
      xx = 0,
      yy = 0,
      xy = 0;
    for (const p of a.pixels) {
      const x = this.unwrap(p % width) - a.left + 1,
        y = ((p / width) | 0) - a.top + 1;
      d[y * w + x] = 32768;
      X += x;
      Y += y;
      xx += x * x;
      yy += y * y;
      xy += x * y;
    }
    const n = a.pixels.length;
    this.angle = clamp(
      0.5 * Math.atan2(2 * (xy - (X * Y) / n), xx - yy - (X * X - Y * Y) / n),
      -0.86,
      0.86,
    );
    for (let y = 1; y < h - 1; y++) {
      let count = 0;
      for (let x = 1; x < w - 1; x++) {
        const i = y * w + x;
        if (d[i]) {
          count++;
          d[i] = Math.min(
            d[i - 1] + 1,
            d[i - w] + 1,
            d[i - w - 1] + 1.414,
            d[i - w + 1] + 1.414,
          );
        }
        s[i] = s[i - w] + count;
      }
    }
    const best = new Map<number, Candidate>();
    for (let y = h - 2; y > 0; y--)
      for (let x = w - 2; x > 0; x--) {
        const i = y * w + x;
        if (!d[i]) continue;
        const safe = (d[i] = Math.min(
          d[i],
          d[i + 1] + 1,
          d[i + w] + 1,
          d[i + w - 1] + 1.414,
          d[i + w + 1] + 1.414,
        ));
        const tile = Math.floor((x * 6) / w) + Math.floor((y * 5) / h) * 6;
        if ((best.get(tile)?.safe || 0) < safe)
          best.set(tile, { x: x + a.left - 0.5, y: y + a.top - 0.5, safe });
      }
    this.anchors = [...best.values()]
      .sort((u, v) => v.safe - u.safe || u.y - v.y || u.x - v.x)
      .slice(0, 16);
  }
  // Cache sparse interior samples once. Panning never scans the terrain raster.
  sites() {
    const points: Candidate[] = [];
    const step = Math.min(
      18,
      Math.max(7, Math.floor(Math.sqrt(this.a.pixels.length / 180))),
    );
    for (let y = 1; y < this.h - 1; y += step)
      for (let x = 1; x < this.w - 1; x += step) {
        const safe = this.dist[y * this.w + x];
        if (safe >= 5)
          points.push({
            x: x + this.a.left - 0.5,
            y: y + this.a.top - 0.5,
            safe,
          });
      }
    return points;
  }
  unwrap(x: number) {
    return x < this.a.cut ? x + this.width : x;
  }
  at(x: number, y: number) {
    const u = Math.floor(x) - this.a.left + 1,
      v = Math.floor(y) - this.a.top + 1;
    return u < 1 || v < 1 || u > this.w - 2 || v > this.h - 2
      ? 0
      : this.dist[v * this.w + u];
  }
  // 积分图逐字检查包围盒涵盖的每个像素，孔洞和飞地也计入。
  inside(x0: number, y0: number, x1: number, y1: number) {
    const l = Math.floor(x0) - this.a.left,
      t = Math.floor(y0) - this.a.top,
      r = Math.ceil(x1) - this.a.left,
      b = Math.ceil(y1) - this.a.top,
      w = this.w,
      s = this.sum;
    return (
      l >= 0 &&
      t >= 0 &&
      r <= w - 2 &&
      b <= this.h - 2 &&
      s[b * w + r] - s[t * w + r] - s[b * w + l] + s[t * w + l] ===
        (r - l) * (b - t)
    );
  }
}
function fitAt(
  field: Interior,
  run: Run,
  center: Point,
  sz: number,
  angle: number,
  bend: number,
  save = false,
): Placed | boolean {
  const cos = Math.cos(angle),
    sin = Math.sin(angle),
    glyphs: Glyph[] = [];
  let L = Infinity,
    T = Infinity,
    R = -Infinity,
    B = -Infinity,
    prevX = NaN,
    prevY = 0;
  for (const g of run.letters) {
    const u = g.mid * sz,
      v = bend * ((g.mid * g.mid) / run.span - run.span / 12) * sz;
    const x = center.x + cos * u - sin * v,
      y = center.y + sin * u + cos * v;
    const theta = angle + Math.atan((2 * bend * g.mid) / run.span),
      c = Math.cos(theta),
      s = Math.sin(theta);
    const mx = ((g.l + g.r) * sz) / 2,
      my = ((g.t + g.b) * sz) / 2;
    const rx =
      (Math.abs(c) * (g.r - g.l) + Math.abs(s) * (g.b - g.t)) * 0.5 * sz +
      0.048 * sz;
    const ry =
      (Math.abs(s) * (g.r - g.l) + Math.abs(c) * (g.b - g.t)) * 0.5 * sz +
      0.048 * sz;
    const cx = x + c * mx - s * my,
      cy = y + c * my + s * mx;
    if (!field.inside(cx - rx, cy - ry, cx + rx, cy + ry)) return false;
    if (Number.isFinite(prevX)) {
      const n = Math.ceil(
        Math.max(Math.abs(x - prevX), Math.abs(y - prevY)) * 2,
      );
      for (let k = 1; k < n; k++)
        if (
          !field.at(
            prevX + ((x - prevX) * k) / n,
            prevY + ((y - prevY) * k) / n,
          )
        )
          return false;
    }
    prevX = x;
    prevY = y;
    if (save) {
      glyphs.push({
        x: x + sz * (c * g.dx - s * g.dy),
        y: y + sz * (s * g.dx + c * g.dy),
        angle: theta,
        id: g.id,
      });
      L = Math.min(L, cx - rx);
      T = Math.min(T, cy - ry);
      R = Math.max(R, cx + rx);
      B = Math.max(B, cy + ry);
    }
  }
  return save
    ? {
        ...center,
        size: sz,
        glyphs,
        box: [L, T, R, B],
        angle,
        bend,
        text: run.text,
      }
    : true;
}
function place(
  f: Interior,
  g: Group,
  run: Run,
  prior: Placed | undefined,
  manual: Point | null,
) {
  if (!run.letters.length || !run.span) return;
  const l = g.label,
    curve = Math.tan((l.curve * Math.PI) / 180);
  const mx = Math.min(
    l.max,
    l.size || l.max,
    Math.hypot(f.w, f.h) / Math.max(0.4, run.span - 0.42),
    Math.sqrt(f.a.pixels.length / run.span) * 1.45,
  );
  let record:
      { x: number; y: number; sz: number; a: number; b: number } | undefined,
    score = 0;
  const dirs = [0, f.angle, 0.26, -0.26, 0.53, -0.53];
  const anchors = manual
    ? [{ ...manual, safe: f.at(manual.x, manual.y) }]
    : f.anchors.slice();
  if (!manual && prior && f.at(prior.x, prior.y))
    anchors.unshift({
      x: prior.x - l.dx,
      y: prior.y - l.dy,
      safe: f.at(prior.x, prior.y),
    });
  const maxSafe = f.anchors[0].safe;
  for (const anchor of anchors) {
    const p = { x: anchor.x + l.dx, y: anchor.y + l.dy };
    if (!f.at(p.x, p.y)) continue;
    const weight =
      1 +
      (0.12 * anchor.safe) / maxSafe +
      (l.align === "居中"
        ? 0
        : (l.align === "靠左" ? -1 : 1) *
          0.12 *
          ((p.x - f.a.left) / f.w - 0.5));
    for (const angle of new Set(dirs))
      for (const bend of curve && run.letters.length > 1
        ? [0, curve, -curve]
        : [0]) {
        if (Math.abs(angle) + Math.abs(bend) > 1.08) continue;
        const stable =
          prior &&
          Math.hypot(prior.x - p.x, prior.y - p.y) < 0.8 &&
          Math.abs(prior.angle - angle) < 0.05 &&
          prior.bend === bend;
        const factor =
          weight *
          (1 - Math.abs(angle) * 0.15 - Math.abs(bend) * 0.2) *
          (stable ? 1.045 : 1);
        let lo = Math.max(l.min, score / factor),
          hi = mx;
        if (hi < lo || !fitAt(f, run, p, lo, angle, bend)) continue;
        // 初筛可用已有最高分剪枝，实际二分固定起点。否则相同的陆地
        // 会因前一次排版的候选顺序不同产生细微字号漂移。
        lo = l.min;
        if (fitAt(f, run, p, hi, angle, bend)) lo = hi;
        else
          for (let j = 0; j < 9; j++) {
            const sz = (lo + hi) / 2;
            if (fitAt(f, run, p, sz, angle, bend)) lo = sz;
            else hi = sz;
          }
        if (lo * factor > score && fitAt(f, run, p, lo, angle, bend)) {
          score = lo * factor;
          record = { ...p, sz: lo, a: angle, b: bend };
        }
      }
  }
  if (record)
    return fitAt(
      f,
      run,
      { x: record.x, y: record.y },
      record.sz,
      record.a,
      record.b,
      true,
    ) as Placed;
}
// 缩放时为原本压在首都上的自动国名准备更紧凑的排法。仍需逐字通过领土检查。
function detailPlacement(
  f: Interior,
  run: Run,
  p: Placed,
  city: Point,
  min: number,
) {
  const x = f.unwrap(city.x),
    y = city.y,
    [l, t, r, b] = p.box;
  if (!f.at(x, y) || x < l - 2 || x > r + 2 || y < t - 2 || y > b + 2) return;
  for (const k of [0.8, 0.67, 0.55, 0.44, 0.35]) {
    const sz = p.size * k;
    if (sz < min) break;
    const h = sz * 0.55 + 5,
      w = sz * 0.53 * run.span + 5;
    const distance = (a: Point) => Math.hypot(a.x - p.x, a.y - p.y);
    const options = [
      { x: p.x, y: y - h },
      { x: p.x, y: y + h },
      { x: x - w, y: p.y },
      { x: x + w, y: p.y },
    ].sort((a, b) => distance(a) - distance(b));
    for (const center of options) {
      const q = fitAt(f, run, center, sz, 0, 0, true);
      if (typeof q === "boolean") continue;
      const [left, top, right, bottom] = q.box;
      if (right < x - 3 || bottom < y - 3 || top > y + 3 || left > x + 3)
        return { ...q, home: p.home, key: p.key };
    }
  }
}
export function layout(
  t: Topology,
  fill: Uint16Array,
  g: Group,
  font: Typesetter,
  old?: Layout,
): Layout {
  const l = g.label;
  const result: Layout = {
    id: g.id,
    placements: [],
    areas: [],
    missing: [],
    invalid: false,
  };
  if (!l.text || !l.show) return result;
  const run = font.shape(l.text, l.spacing),
    short = l.short ? font.shape(l.short, l.spacing) : null;
  result.missing = [...new Set([...run.missing, ...(short?.missing || [])])];
  const a = t.parts(fill, g.id);
  result.areas = a.map((c) => c.pixels.length);
  let main = l.component > 0 ? Math.min(l.component - 1, a.length - 1) : 0;
  // 首都所在州优先。只有失去首都才退回面积最大的区域。
  const capital = t.w.countries?.[g.tag]?.capital;
  if (capital && !l.component && a.length > 1) {
    const home = a.findIndex(
      (p) =>
        p.pixels.length >= 6 &&
        p.pixels.some((q) => {
          const b = t.w.grid[q];
          return t.w.state?.[t.w.origin?.[b] ?? b] === capital;
        }),
    );
    if (home >= 0) main = home;
  }
  if (l.anchor) {
    const index =
      Math.floor(l.anchor.y) * t.w.w + mod(Math.floor(l.anchor.x), t.w.w);
    const anchored = a.findIndex((c) => c.pixels.includes(index));
    if (anchored < 0) result.invalid = true;
    else main = anchored;
  }
  const indices = [main];
  if (l.secondary)
    for (let i = 0; i < a.length; i++) if (i !== main) indices.push(i);
  let name = run;
  for (const i of indices) {
    const region = a[i],
      home = i === main;
    // 面积取原图栅格数，额外检查可用厚度和字形。放大也不会给孤立像素标名。
    if (!region || region.pixels.length < (home ? 6 : 64)) continue;
    const f = new Interior(region, t.w.w);
    if (f.anchors[0].safe < (home ? 2 : 3)) continue;
    const manual =
      home && l.anchor && !result.invalid
        ? { x: f.unwrap(l.anchor.x), y: l.anchor.y }
        : null;
    // 依位置匹配原先的区域。岛屿消失或大小排序改变，不会继承邻区的排版。
    const prev = old?.placements.find((p) =>
      f.at(f.unwrap(mod(p.x, t.w.w)), p.y),
    );
    const local = home ? g : { ...g, label: { ...l, dx: 0, dy: 0 } };
    let p = place(f, local, name, prev, manual);
    if (home && short && (!p || p.size < Math.max(10, l.size * 0.6))) {
      const q = place(f, local, short, prev, manual);
      if (q && q.size > (p?.size || 0) * 1.25) {
        p = q;
        name = short;
      }
    }
    if (p) {
      p.home = home;
      p.area = region.pixels.length;
      if (
        home &&
        p.area >= 4500 &&
        !l.anchor &&
        !l.size &&
        !l.dx &&
        !l.dy &&
        !l.component &&
        l.align === "居中"
      )
        p.sites = f.sites();
      p.key = [g.id, p.text, p.x, p.y].join("/");
      const city = capital && t.centres.get(capital);
      if (
        home &&
        city &&
        !l.anchor &&
        !l.size &&
        !l.dx &&
        !l.dy &&
        l.align === "居中" &&
        l.curve === 12
      )
        p.detail = detailPlacement(f, name, p, city, l.min);
      result.placements.push(p);
    } else if (manual) result.invalid = true;
  }
  return result;
}
