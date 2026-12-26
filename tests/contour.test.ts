import test from "node:test";
import assert from "node:assert/strict";
import { fitCurves } from "../scripts/curves";
import { visibleCell, walkVisible } from "../src/contour";
import type { World } from "../src/model";
function build(rows: string[], wrap = false) {
  const w = rows[0].length,
    h = rows.length,
    grid = Uint16Array.from(rows.join("").split("").map(Number));
  const { sparse } = fitCurves({ grid, w, h, wrap });
  const curves = new Uint32Array(grid.length);
  for (let i = 0; i < sparse.length; i += 2) curves[sparse[i]] = sparse[i + 1];
  return { grid, w, h, curves, wrap } as World;
}
test("曲线 · 保留单像素岛、孔洞、飞地和狭窄地峡", () => {
  const w = build([
    "1111111111",
    "1211333131",
    "1111313131",
    "1441333331",
    "1441111111",
  ]);
  for (let i = 0; i < w.grid.length; i++)
    assert.equal(visibleCell(w, (i % w.w) + 0.5, Math.floor(i / w.w) + 0.5), i);
  const ids = new Set<number>();
  walkVisible(w, { x: 0.1, y: 1.5 }, { x: 9.9, y: 1.5 }, (i) =>
    ids.add(w.grid[i]),
  );
  assert.deepEqual([...ids], [1, 2, 3]);
});
test("曲线 · 对角交汇锁定，确定性边缘与跨接缝拖动", () => {
  const w = build(["11221", "21332", "41142", "34123"], true);
  const id = (x: number, y: number) => w.grid[visibleCell(w, x, y)];
  for (let y = 0; y < 4; y += 0.13)
    for (let x = -0.49; x < 0.51; x += 0.013)
      assert.equal(id(x, y), id(x + w.w, y));
  const forward = new Set<number>(),
    reverse = new Set<number>();
  walkVisible(w, { x: 4.1, y: 3.5 }, { x: 6.9, y: 0.5 }, (i) => forward.add(i));
  walkVisible(w, { x: 6.9, y: 0.5 }, { x: 4.1, y: 3.5 }, (i) => reverse.add(i));
  assert.deepEqual(forward, reverse);
  const t = build(["12", "34"]);
  assert.equal(visibleCell(t, 1, 1), 3);
  const d = build(["12", "21"]);
  const trace = new Set<number>();
  walkVisible(d, { x: 0.5, y: 0.5 }, { x: 1.5, y: 1.5 }, (i) => trace.add(i));
  assert.deepEqual([...trace], [0, 3]);
});
test("曲线 · 鼠标处于弧线与原始折角之间时只填可见的一边", () => {
  const w = build(["1111", "1221", "1221", "1111"]);
  const point = { x: 1.04, y: 1.04 },
    i = visibleCell(w, point.x, point.y);
  assert.equal(w.grid[i], 1);
  const trace = new Set<number>();
  walkVisible(w, point, { x: 1.07, y: 1.05 }, (i) => trace.add(w.grid[i]));
  assert.deepEqual([...trace], [1]);
});
