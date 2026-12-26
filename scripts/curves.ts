// 在相邻像素中心构成的对偶网格上构造全图共享的边。每条原始边只有一个
// 交点和一条切线，沿链的两个方向复用同一编号。三岔、四岔及地图端点固定。
type Grid = { w: number; h: number; wrap: boolean; grid: Uint16Array };
export function fitCurves({ w, h, wrap, grid }: Grid) {
  const n = w * h,
    ports = new Int32Array(n * 2),
    pairs = new Set<number>();
  let count = 0;
  const add = (p: number, q: number, k: number) => {
    const a = grid[p],
      b = grid[q];
    if (a === b) return;
    ports[2 * p + k] = ++count;
    pairs.add(Math.min(a, b) * 65536 + Math.max(a, b));
  };
  for (let i = 0; i < n; i++) {
    if (i % w !== w - 1) add(i, i + 1, 0);
    else if (wrap) add(i, i - w + 1, 0);
    if (i + w < n) add(i, i + w, 1);
  }
  const size = count + 1,
    tight = new Uint8Array(size),
    ends = new Uint8Array(size),
    prev = new Int32Array(size),
    next = new Int32Array(size),
    vertical = new Uint8Array(size),
    x = new Float64Array(size),
    y = new Float64Array(size);
  for (let i = 0; i < ports.length; i++) {
    const id = ports[i];
    if (!id) continue;
    const p = i >> 1;
    vertical[id] = 1 - (i & 1);
    const first = p % w === 0,
      last = p % w === w - 1;
    // 只有一格宽的海峡或陆桥，禁止两侧同时向内大幅收缩。
    const before = vertical[id]
      ? first
        ? wrap
          ? p + w - 1
          : -1
        : p - 1
      : p - w;
    const after = vertical[id]
      ? last
        ? wrap
          ? p + 1 - w
          : -1
        : p + 1
      : p + w;
    tight[id] = +(
      !!ports[2 * before + (i & 1)] || !!ports[2 * after + (i & 1)]
    );
    x[id] = (p % w) + (vertical[id] ? 1 : 0.5);
    y[id] = Math.floor(p / w) + (vertical[id] ? 0.5 : 1);
  }
  const indices: number[] = [],
    left: number[] = [],
    right: number[] = [],
    types: number[] = [];
  let fixed = 0;
  const junctions: number[][] = [];
  for (let p = 0; p < n - w; p++) {
    if (!wrap && p % w === w - 1) continue;
    const q = p % w === w - 1 ? p + 1 - w : p + 1;
    const t = ports[p * 2],
      r = ports[q * 2 + 1],
      b = ports[(p + w) * 2],
      l = ports[p * 2 + 1];
    const degree = +!!t + +!!r + +!!b + +!!l;
    if (!degree) continue;
    if (degree !== 2) {
      fixed++;
      junctions.push([p, t, r, b, l]);
      if (t) ends[t] |= 2;
      if (l) ends[l] |= 2;
      if (b) ends[b] |= 1;
      if (r) ends[r] |= 1;
      continue;
    }
    if (t) next[t] = b || l || r;
    if (b) prev[b] = t || l || r;
    if (l) next[l] = r || t || b;
    if (r) prev[r] = l || t || b;
    // 1 水平，2 垂直，4~7 单一角的镜像变换。记录从左向右或从上向下的方向。
    indices.push(p);
    types.push(l && r ? 1 : t && b ? 2 : 4 + (r ? 1 : 0) + (b ? 2 : 0));
    left.push(l && r ? l : t && b ? t : l || r);
    right.push(l && r ? r : t && b ? b : t || b);
  }
  let delta = new Float64Array(size),
    temp = delta.slice();
  function dx(i: number, j: number) {
    const d = x[j] - x[i];
    return (
      (wrap && Math.abs(d) > w / 2 ? d - Math.sign(d) * w : d) +
      vertical[j] * delta[j]
    );
  }
  function dy(i: number, j: number) {
    return y[j] - y[i] + (1 - vertical[j]) * delta[j];
  }
  function local(i: number, j: number) {
    return vertical[i] ? dx(i, j) : dy(i, j);
  }
  function along(i: number, j: number) {
    return vertical[i] ? dy(i, j) : dx(i, j);
  }
  // 沿链松弛，优先消除像素台阶。短回折、窄处与交汇处收紧位移上限。
  for (let step = 0; step < 9; step++) {
    for (let i = 1; i <= count; i++) {
      const p = prev[i],
        q = next[i];
      if (!p || !q) {
        // 交点原位锁定，半段可转向邻接的曲线。若另一侧也是交点则保持直线。
        const j = p || q;
        if (j && ends[i]) {
          const shift = (0.46 * local(i, j)) / (0.5 + Math.abs(along(i, j)));
          temp[i] = Math.max(-0.15625, Math.min(0.15625, shift));
        }
        continue;
      }
      const a = along(i, p),
        b = along(i, q),
        c = local(i, p),
        d = local(i, q);
      const line = (b * c - a * d) / (b - a);
      const limit =
        vertical[p] !== vertical[i] && vertical[q] !== vertical[i] && c * d > 0
          ? 0.1
          : tight[i]
            ? 0.16
            : 0.375;
      temp[i] = Math.max(
        -limit,
        Math.min(limit, 0.26 * delta[i] + 0.705 * line),
      );
    }
    [delta, temp] = [temp, delta];
  }
  for (let i = 1; i <= count; i++) {
    const units = ends[i] ? 64 : 128;
    delta[i] = Math.round(delta[i] * units) / units;
  }
  const slopes = new Int16Array(size);
  for (let i = 1; i <= count; i++) {
    const p = prev[i],
      q = next[i];
    if (!p || !q) {
      slopes[i] = (p ? -1 : 1) * Math.round(delta[i] * 64);
      continue;
    }
    let slope = (local(i, q) - local(i, p)) / (along(i, q) - along(i, p));
    for (const j of [p, q]) {
      const sign = j === q ? 1 : -1;
      let bound = 1.96;
      if (vertical[i] === vertical[j]) {
        // 对边穿越的贝塞尔控制点不超出中心格。
        bound = Math.min(
          bound,
          2.75 * (0.5 - Math.sign(sign * slope) * delta[i]),
        );
      } else {
        const toward = local(i, j) - delta[i],
          run = Math.abs(along(i, j));
        if (sign * slope * toward < 0) slope = 0;
        // 在旋转坐标系中限制角曲线的切线，避免穿过同一格的其他边。
        const gap = Math.abs(toward);
        if (run > 1.8 * gap)
          bound = Math.min(bound, (2.8 * gap) / (run - 1.8 * gap));
      }
      slope = Math.sign(slope) * Math.min(bound, Math.abs(slope));
    }
    slopes[i] = Math.trunc(slope * 32);
  }
  // 每格一个共享的三次 Hermite 段。偏移精度 1/128，斜率精度 1/32。
  const sparse = new Uint32Array((indices.length + fixed) * 2);
  for (let k = 0; k < indices.length; k++) {
    const i = left[k],
      j = right[k],
      type = types[k];
    sparse[k * 2] = indices[k];
    sparse[k * 2 + 1] =
      type |
      ((64 + delta[i] * 128) << 4) |
      ((64 + delta[j] * 128) << 11) |
      ((64 + slopes[i]) << 18) |
      ((64 + slopes[j]) << 25);
  }
  let pos = indices.length * 2;
  for (const [index, t, r, b, l] of junctions) {
    const encode = (i: number) => (i ? 64 + delta[i] * 128 : 0);
    sparse[pos++] = index;
    sparse[pos++] =
      3 |
      (encode(t) << 4) |
      (encode(r) << 11) |
      (encode(b) << 18) |
      (encode(l) << 25);
  }
  return {
    sparse,
    fixed,
    count,
    neighbors: [...pairs]
      .sort((a, b) => a - b)
      .map((v) => [v >>> 16, v & 65535]),
  };
}
