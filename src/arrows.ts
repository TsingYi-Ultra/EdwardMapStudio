import {
  clamp,
  mod,
  rgb,
  type AttackLine,
  type Frame,
  type Point,
  type World,
  type View,
} from "./model";

type Bounds = Pick<World, "w" | "h" | "wrap">;
type Surface = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;
const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);
const blend = (a: Point, b: Point, t: number) => ({
  x: a.x + (b.x - a.x) * t,
  y: a.y + (b.y - a.y) * t,
});

// 先在连续的经度上插值，再将路径平移到与当前视口相交的世界副本。
export function unwrapPath(points: Point[], w: Bounds) {
  const path: Point[] = [];
  for (const p of points) {
    const prev = path.at(-1);
    const x =
      prev && w.wrap ? p.x + Math.round((prev.x - p.x) / w.w) * w.w : p.x;
    path.push({ x, y: p.y });
  }
  return path;
}
function flatten(nodes: Point[], px: number) {
  const out = [nodes[0]];
  // 分段三次曲线切线受相邻较短边约束，密集控制点不会把曲线拉出很远。
  const handles = nodes.map((b, i) => {
    const a = nodes[i - 1] ?? b,
      c = nodes[i + 1] ?? b;
    const len = Math.min(
      i ? distance(a, b) : Infinity,
      i + 1 < nodes.length ? distance(b, c) : Infinity,
    );
    const k = len / (3 * (distance(a, c) || 1));
    return { x: (c.x - a.x) * k, y: (c.y - a.y) * k };
  });
  for (let i = 1; i < nodes.length; i++) {
    const a = nodes[i - 1],
      b = nodes[i],
      u = handles[i - 1],
      v = handles[i];
    const n =
      nodes.length === 2
        ? 1
        : clamp(Math.ceil(distance(a, b) / (5 * Math.min(px, 1))), 10, 1024);
    for (let k = 1; k <= n; k++) {
      const t = k / n,
        s = 1 - t,
        p = blend(a, b, t * t * (3 - 2 * t));
      out.push({
        x: p.x + 3 * s * t * (s * u.x - t * v.x),
        y: p.y + 3 * s * t * (s * u.y - t * v.y),
      });
    }
  }
  return out;
}
export function visibleLines(lines: AttackLine[], v: View) {
  return lines.filter((l) =>
    l.kind === "defense" ? v.defenses !== false : v.annotations,
  );
}
type Geometry = { nodes: Point[]; body: Point[]; head: Point[]; width: number };
export function* arrowGeometry(
  line: AttackLine,
  w: Bounds,
  f: Frame,
  px: number,
): Generator<Geometry> {
  const base = unwrapPath(line.points, w);
  if (!base.length) return;
  let min = Infinity,
    max = -Infinity;
  for (const { x } of base) {
    min = Math.min(min, x);
    max = Math.max(max, x);
  }
  const margin = ((line.width * 4 + 10) * px) / f.scale + (max - min) * 0.35;
  const start = w.wrap ? Math.ceil((f.left - max - margin) / w.w) : 0;
  const end = w.wrap
    ? Math.floor((f.left + f.width / f.scale - min + margin) / w.w)
    : 0;
  for (let k = start; k <= end; k++) {
    const nodes = base.map((p) => ({
      x: (p.x + k * w.w - f.left) * f.scale,
      y: (p.y - f.top) * f.scale,
    }));
    const path = line.angular ? nodes : flatten(nodes, px),
      tip = path.at(-1)!;
    let length = 0;
    for (let i = 1; i < path.length; i++)
      length += distance(path[i], path[i - 1]);
    const width = Math.min(line.width * px, length * 0.21);
    if (length < 0.1) {
      yield { nodes, body: [], head: [], width: 0 };
      continue;
    }
    if (line.kind === "defense") {
      yield {
        nodes,
        body: path,
        head: [],
        width: Math.min(line.width * px, length * 0.52),
      };
      continue;
    }
    const headLength = Math.min(length * 0.49, Math.max(width * 3.25, 10 * px));
    let i = path.length - 1,
      remain = headLength;
    while (i > 1 && distance(path[i], path[i - 1]) <= remain) {
      remain -= distance(path[i], path[i - 1]);
      i--;
    }
    const neck = blend(
      path[i],
      path[i - 1],
      remain / (distance(path[i], path[i - 1]) || 1),
    );
    const dx = tip.x - neck.x,
      dy = tip.y - neck.y,
      d = Math.hypot(dx, dy) || 1;
    const wing = Math.max(width * 1.38, headLength * 0.39) / d;
    const head = [
      tip,
      { x: neck.x - dy * wing, y: neck.y + dx * wing },
      blend(neck, tip, 0.135),
      { x: neck.x + dy * wing, y: neck.y - dx * wing },
    ];
    yield {
      nodes,
      body: [...path.slice(0, i), blend(neck, tip, 0.18)],
      head,
      width,
    };
  }
}
function trace(pts: Point[], close = false) {
  const path = new Path2D();
  for (const [i, p] of pts.entries())
    i ? path.lineTo(p.x, p.y) : path.moveTo(p.x, p.y);
  if (close) path.closePath();
  return path;
}
export function drawArrows(
  ctx: Surface,
  lines: AttackLine[],
  w: Bounds,
  f: Frame,
  px = 1,
  selected = -1,
) {
  if (!lines.length) return;
  ctx.save();
  ctx.beginPath();
  ctx.rect(
    f.wrap ? 0 : -f.left * f.scale,
    -f.top * f.scale,
    f.wrap ? f.width : w.w * f.scale,
    w.h * f.scale,
  );
  ctx.clip();
  ctx.lineJoin = "round";
  ctx.lineCap = "round";
  const handles: Point[] = [];
  for (const line of lines)
    for (const { nodes, body, head, width } of arrowGeometry(line, w, f, px)) {
      if (line.id === selected) handles.push(...nodes);
      if (!width) continue;
      const shaft = trace(body),
        tip = trace(head, true);
      const [r, g, b] = rgb(line.color);
      const outline =
        r * 0.25 + g * 0.6 + b * 0.15 > 156 ? "#41352e" : "#fff7e6";
      const rim = Math.min(width * 0.8, 2.5 * px);
      // 在世界接缝和导出分块之前，按整条曲线的弧长计算节距。首尾恰好为实段。
      if (line.kind === "defense") {
        const length = body.reduce(
          (sum, p, i) => sum + (i ? distance(body[i - 1], p) : 0),
          0,
        );
        const n = Math.max(1, Math.round((length / width + 0.95) / 2.85));
        const gap = length / (3 * n - 1);
        ctx.save();
        ctx.lineCap = "butt";
        ctx.lineJoin = "bevel";
        ctx.setLineDash([2 * gap, gap]);
        ctx.strokeStyle = outline;
        ctx.lineWidth = width + Math.min(rim, 1.6 * px);
        ctx.stroke(shaft);
        ctx.lineWidth = width;
        ctx.strokeStyle = line.color;
        ctx.stroke(shaft);
        ctx.restore();
        continue;
      }
      ctx.strokeStyle = outline;
      ctx.lineWidth = width + rim;
      ctx.stroke(shaft);
      ctx.lineWidth = rim;
      ctx.stroke(tip);
      ctx.strokeStyle = ctx.fillStyle = line.color;
      ctx.lineWidth = width;
      ctx.stroke(shaft);
      ctx.fill(tip);
    }
  for (const p of handles) {
    ctx.beginPath();
    ctx.arc(p.x, p.y, 4.2 * px, 0, Math.PI * 2);
    ctx.fillStyle = "#fffaf0";
    ctx.strokeStyle = "#45392e";
    ctx.lineWidth = 1.6 * px;
    ctx.fill();
    ctx.stroke();
  }
  ctx.restore();
}
function near(p: Point, a: Point, b: Point) {
  const x = b.x - a.x,
    y = b.y - a.y;
  return distance(
    p,
    blend(
      a,
      b,
      clamp(((p.x - a.x) * x + (p.y - a.y) * y) / (x * x + y * y || 1), 0, 1),
    ),
  );
}
export function hitArrow(
  lines: AttackLine[],
  w: Bounds,
  f: Frame,
  p: Point,
  selected: number,
) {
  const ordered = [...lines]
    .reverse()
    .sort((a, b) => Number(b.id === selected) - Number(a.id === selected));
  for (const line of ordered)
    for (const { nodes, body, head, width } of arrowGeometry(line, w, f, 1)) {
      const node = nodes.findIndex((n) => distance(n, p) <= 9);
      if (node >= 0) return { line, node };
      if (
        [...body, ...head].some(
          (q, i, list) => i > 0 && near(p, list[i - 1], q) <= width / 2 + 5,
        )
      )
        return { line, node: -1 };
    }
}
export function moved(points: Point[], node: number, delta: Point, w: Bounds) {
  let { x, y } = delta;
  const last = w.h - 1e-6,
    right = w.w - 1e-6;
  for (const [i, p] of points.entries()) {
    if (node >= 0 && node !== i) continue;
    if (!w.wrap) x = clamp(x, -p.x, right - p.x);
    y = clamp(y, -p.y, last - p.y);
  }
  return points.map((p, i) =>
    node >= 0 && node !== i
      ? p
      : {
          x: w.wrap ? mod(p.x + x, w.w) : p.x + x,
          y: p.y + y,
        },
  );
}
