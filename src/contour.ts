import { cell, mod, type World, type Point } from "./model";

// 坐标 (i+.5, j+.5) 到 (i+1.5, j+1.5) 的对偶格。零表示同色或锁定交叉点。
function curveAt(w: World, i: number, j: number) {
  return !w.curves ||
    j < 0 ||
    j >= w.h - 1 ||
    (!w.wrap && (i < 0 || i >= w.w - 1))
    ? 0
    : w.curves[j * w.w + mod(i, w.w)];
}
function arm(code: number, k: number) {
  const n = (code >>> (4 + k * 7)) & 127;
  return n ? (n - 64) / 64 : 0;
}
export function unpack(code: number) {
  const type = code & 15,
    sx = type & 1 ? -1 : 1,
    sy = type & 2 ? -1 : 1;
  let a = ((code >>> 4) & 127) / 128,
    b = ((code >>> 11) & 127) / 128,
    p = (((code >>> 18) & 127) - 64) / 32,
    q = (((code >>> 25) & 127) - 64) / 32;
  const corner = type >= 4;
  if (corner) {
    // 单角在左上时 u=x-y，v=x+y，其他三角镜像。两端共享相邻曲线的切线。
    if (sy < 0) a = 1 - a;
    if (sx < 0) b = 1 - b;
    p *= sx * sy;
    q *= sx * sy;
    p = ((1 + p) / (1 - p)) * (a + b);
    q = (-(1 + q) / (1 - q)) * (a + b);
  }
  return { type, sx, sy, a, b, p, q, corner };
}
type Segment = ReturnType<typeof unpack>;
function hermite(s: Segment, t: number) {
  return (
    s.a +
    t *
      (s.p +
        t *
          (3 * (s.b - s.a) - 2 * s.p - s.q + t * (2 * (s.a - s.b) + s.p + s.q)))
  );
}
function coords(s: Segment, x: number, y: number) {
  if (!s.corner) return s.type === 1 ? [x, y] : [y, x];
  if (s.sx < 0) x = 1 - x;
  if (s.sy < 0) y = 1 - y;
  return [(x - y + s.a) / (s.a + s.b), x + y];
}
// 同一条有向曲线的两面使用相反的不等式。等距时取正向，中心永远保留原编号。
export function visibleCell(w: World, x: number, y: number) {
  const i = Math.floor(x - 0.5),
    j = Math.floor(y - 0.5),
    code = curveAt(w, i, j);
  if (!code) return cell(w, x, y);
  let a = x - i - 0.5,
    b = y - j - 0.5;
  if ((code & 15) === 3) {
    const u = a - 0.5,
      v = b - 0.5;
    return cell(
      w,
      i + +(u >= Math.abs(v) * arm(code, v < 0 ? 0 : 2)),
      j + +(v >= Math.abs(u) * arm(code, u < 0 ? 3 : 1)),
    );
  }
  const s = unpack(code);
  if (!s.corner) {
    if (s.type === 1)
      return cell(w, i + +(a >= 0.5), j + +(b >= hermite(s, a)));
    return cell(w, i + +(a >= hermite(s, b)), j + +(b >= 0.5));
  }
  if (s.sx < 0) a = 1 - a;
  if (s.sy < 0) b = 1 - b;
  const t = (a - b + s.a) / (s.a + s.b);
  let dx = 0,
    dy = 0;
  if (t <= 0 || t >= 1 || a + b >= hermite(s, t)) {
    // 弯角外若干原像素属于同一块，依最近的合法像素分配细节。
    dx = +(a >= 0.5 || a >= b);
    dy = +(b >= 0.5 || b > a);
  }
  return cell(w, i + (s.sx < 0 ? 1 - dx : dx), j + (s.sy < 0 ? 1 - dy : dy));
}
// 在每个对偶格内把笔画与三次曲线相交。沿笔画的差仍为三次多项式，
// 先按导数根分段，再在单调段内二分。短暂穿过尖角或小岛也能捕捉。
function intersections(
  s: Segment,
  x: number,
  y: number,
  dx: number,
  dy: number,
  cuts: number[],
) {
  const [u, v] = coords(s, x, y),
    [u1, v1] = coords(s, x + dx, y + dy),
    du = u1 - u,
    dv = v1 - v;
  const c = 3 * (s.b - s.a) - 2 * s.p - s.q,
    d = 2 * (s.a - s.b) + s.p + s.q;
  const A = 3 * d * du ** 3,
    B = 2 * du * du * (c + 3 * d * u),
    C = du * (s.p + 2 * c * u + 3 * d * u * u) - dv;
  const ranges = [0, 1];
  const add = (t: number) => {
    if (t > 0 && t < 1) ranges.push(t);
  };
  if (s.corner) {
    add(-u / du);
    add((1 - u) / du);
    const diff = (x - 0.5) * s.sx - (y - 0.5) * s.sy;
    const k = -diff / (dx * s.sx - dy * s.sy);
    if (k > 0 && k < 1) cuts.push(k);
  }
  if (Math.abs(A) < 1e-12) add(-C / B);
  else if (B * B >= 4 * A * C) {
    const root = Math.sqrt(B * B - 4 * A * C);
    add((-B - root) / (2 * A));
    add((-B + root) / (2 * A));
  }
  ranges.sort((a, b) => a - b);
  const diff = (t: number) => hermite(s, u + du * t) - v - dv * t;
  for (let k = 1; k < ranges.length; k++) {
    let a = ranges[k - 1],
      b = ranges[k];
    const mid = u + du * (a + b) * 0.5;
    if (mid < 0 || mid > 1) continue;
    const d = diff(a),
      e = diff(b);
    if (d === 0) cuts.push(a);
    if (e === 0) cuts.push(b);
    if (d * e >= 0) continue;
    for (let it = 0; it < 32; it++) {
      const m = (a + b) * 0.5;
      if (diff(m) > 0 === d > 0) a = m;
      else b = m;
    }
    cuts.push((a + b) * 0.5);
  }
}
export function walkVisible(
  w: World,
  a: Point,
  b: Point,
  visit: (index: number, t: number) => void,
) {
  const dx = b.x - a.x,
    dy = b.y - a.y;
  function sample(t: number) {
    visit(visibleCell(w, a.x + dx * t, a.y + dy * t), t);
  }
  sample(0);
  if (dx === 0 && dy === 0) return;
  // 半格切分也保留单像素编辑的原始直线边。
  const steps = [0, 1];
  for (const [u, v] of [
    [a.x, b.x],
    [a.y, b.y],
  ]) {
    for (
      let i = Math.floor(2 * Math.min(u, v)) + 1;
      i < 2 * Math.max(u, v);
      i++
    )
      steps.push((0.5 * i - u) / (v - u));
  }
  steps.sort((a, b) => a - b);
  for (let k = 1; k < steps.length; k++) {
    const t = steps[k - 1],
      h = steps[k] - t;
    if (h < 1e-12) continue;
    const x = a.x + t * dx,
      y = a.y + t * dy,
      i = Math.floor(x + dx * h * 0.5 - 0.5),
      j = Math.floor(y + dy * h * 0.5 - 0.5),
      code = curveAt(w, i, j);
    if (!code) {
      sample(t + h * 0.5);
      continue;
    }
    const cuts = [0, 1];
    if ((code & 15) === 3) {
      const u = x - i - 1,
        v = y - j - 1;
      for (let a = 0; a < 4; a++) {
        const slope = arm(code, a) * (a === 0 || a === 3 ? -1 : 1);
        const cut =
          (a % 2 === 0
            ? (slope * v - u) / (dx - slope * dy)
            : (slope * u - v) / (dy - slope * dx)) / h;
        if (cut > 0 && cut < 1) cuts.push(cut);
      }
    } else
      intersections(
        unpack(code),
        x - i - 0.5,
        y - j - 0.5,
        dx * h,
        dy * h,
        cuts,
      );
    cuts.sort((p, q) => p - q);
    for (let n = 1; n < cuts.length; n++)
      if (cuts[n] - cuts[n - 1] > 1e-10)
        sample(t + h * (cuts[n] + cuts[n - 1]) * 0.5);
  }
  sample(1);
}
