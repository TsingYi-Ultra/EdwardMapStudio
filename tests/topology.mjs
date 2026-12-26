import fs from "node:fs";
import assert from "node:assert/strict";
import { decodeMap } from "../src/modules/hoi4.ts";
import { unpack, visibleCell, walkVisible } from "../src/contour.ts";
import { createHash } from "node:crypto";
import { decodeVictoria } from "../src/modules/vic3.ts";
const vic = process.argv.includes("--vic3");
const f = fs.readFileSync(
  "src-tauri/resources/" + (vic ? "vic3" : "hoi4") + "/world.bin",
);
const world = (vic ? decodeVictoria : decodeMap)(
  f.buffer.slice(f.byteOffset, f.byteOffset + f.byteLength),
);
const { w, h, kind, state, fragments, wrap, grid, starts, curves, pack } =
  world;
if (!vic) {
  const hash = createHash("sha256")
    .update(grid)
    .update(JSON.stringify([kind, state, fragments, wrap, starts]))
    .digest("hex");
  assert.equal(hash, pack.mapping);
  assert.equal(
    starts[0].owners.filter((v, i) => v !== starts[1].owners[i]).length,
    395,
  );
  assert.deepEqual(
    starts.map((s) => s.owners.filter((v, i) => v !== s.controls[i]).length),
    [0, 216],
  );
  for (const [p, a, b] of [
    [704, "AUS", "GER"],
    [445, "CZE", "GER"],
    [9551, "CZE", "POL"],
    [7014, "CHI", "JAP"],
    [4619, "CHI", "JAP"],
    [12467, "CHI", "CHI"],
  ]) {
    assert.deepEqual(
      starts.map((s) => s.controls[p]),
      [a, b],
    );
  }
} else {
  assert.equal(world.vic.ids.length, 40876);
}
let locked = 0,
  simple = 0,
  checks = 0,
  minimum = 1;
const offsets = new Uint8Array(grid.length * 2);
function record(i, pos) {
  const value = pos * 128;
  if (!(value >= 16 && value <= 112 && Number.isInteger(value)))
    throw Error("越界交点 " + pos);
  if (offsets[i]) {
    if (offsets[i] !== value) throw Error("共享边交点不一致 " + i);
    checks++;
  } else offsets[i] = value;
}
for (let p = 0; p < grid.length; p++) {
  const x = p % w,
    y = Math.floor(p / w),
    q = x === w - 1 ? p + 1 - w : p + 1;
  const result = visibleCell(world, x + 0.5, y + 0.5);
  if (result !== p) throw Error("像素中心丢失 " + p + " " + result);
  if (y === h - 1) continue;
  const code = curves[p];
  const t = grid[p] !== grid[q],
    r = grid[q] !== grid[q + w],
    b = grid[p + w] !== grid[q + w],
    l = grid[p] !== grid[p + w];
  const degree = +t + +r + +b + +l;
  if (!code) {
    if (degree !== 0) throw Error("缺失地理边 " + p);
    continue;
  }
  const ports = [p * 2, q * 2 + 1, (p + w) * 2, p * 2 + 1];
  if ((code & 15) === 3) {
    if (degree < 3) throw Error("交汇编号无效");
    locked++;
    for (let k = 0; k < 4; k++) {
      const value = (code >>> (4 + 7 * k)) & 127;
      if (!!value !== [t, r, b, l][k]) throw Error("交汇拓扑改变");
      if (value) record(ports[k], value / 128);
    }
  } else {
    if (degree !== 2) throw Error("曲线跨过交点");
    simple++;
    const s = unpack(code);
    const { a, b: end, p: m, q: n } = s;
    if (!s.corner) {
      record(ports[s.type === 1 ? 3 : 0], a);
      record(ports[s.type === 1 ? 1 : 2], end);
      const controls = [a, a + m / 3, end - n / 3, end];
      minimum = Math.min(minimum, ...controls, ...controls.map((v) => 1 - v));
    } else {
      record(ports[s.sx === 1 ? 3 : 1], s.sy > 0 ? a : 1 - a);
      record(ports[s.sy === 1 ? 0 : 2], s.sx > 0 ? end : 1 - end);
      // 三次贝塞尔凸包在本格内且旋转后的参数严格递增，排除自交及跨格。
      const c = [a, a + m / 3, end - n / 3, end];
      for (let i = 1; i < 3; i++) {
        const u = ((a + end) * i) / 3 - a,
          v = c[i];
        const X = (v + u) / 2,
          Y = (v - u) / 2;
        if (X < -1e-12 || Y < -1e-12 || X > 1 || Y > 1)
          throw Error("控制点越界 " + [p, X, Y]);
      }
    }
  }
}
assert.ok(minimum >= 0);
assert.equal(locked, pack.locked);
assert.equal(simple, pack.curves);
assert.equal(offsets.filter(Boolean).length, pack.edges);
let seed = 49,
  tests = 0;
const rand = () => (seed = (1664525 * seed + 1013904223) >>> 0) / 4294967296;
for (let k = 0; k < 280; k++) {
  const a = {
      x: (vic ? 4020 : 2700) + rand() * 500,
      y: (vic ? 610 : 360) + rand() * 400,
    },
    b = { x: a.x + rand() * 60 - 30, y: a.y + rand() * 60 - 30 };
  const crossed = new Set();
  walkVisible(world, a, b, (i) => crossed.add(i));
  const reverse = new Set();
  walkVisible(world, b, a, (i) => reverse.add(i));
  assert.deepEqual(crossed, reverse);
  for (let i = 0; i < 1500; i++) {
    const u = i / 1500;
    const p = visibleCell(world, a.x + (b.x - a.x) * u, a.y + (b.y - a.y) * u);
    if (!crossed.has(p)) throw Error("笔画漏选 " + p);
    tests++;
  }
}
console.log("原图中心、共享端点、交汇与曲线凸包通过", {
  pixels: grid.length,
  locked,
  simple,
  checks,
  minimum,
  tests,
});
