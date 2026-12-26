import test from "node:test";
import assert from "node:assert/strict";
import {
  Model,
  frame,
  projectPoint,
  walk,
  pick,
  baseLabel,
  type World,
} from "../src/model";
import { Topology, layout } from "../src/geometry";
import type { Typesetter } from "../src/shape";
import { arrowGeometry, hitArrow, moved, unwrapPath } from "../src/arrows";
import { ArrowTool } from "../src/arrowTool";
import { visible } from "../src/lettering";

function fixture(): World {
  return {
    w: 6,
    h: 3,
    wrap: true,
    grid: Uint16Array.from([
      1, 1, 2, 3, 4, 1, 1, 5, 2, 3, 4, 1, 3, 3, 2, 6, 4, 1,
    ]),
    key: "a".repeat(64),
    kind: [0, 1, 1, 1, 1, 2, 3],
    state: [0, 1, 1, 2, 3, 0, 0],
    states: {},
    countries: {},
    config: { dlc: [], mods: [], last: "" },
    starts: [],
    version: "测试地图",
    notes: [],
    adjacent: 0,
    shore: 0,
  };
}
test("测试地图 · 边界、孤岛、湖泊和东西接缝", () => {
  const w = fixture(),
    m = new Model(w);
  assert.equal(pick(w, 2, 1), 2);
  assert.equal(pick(w, 1.999, 1), 5);
  assert.equal(pick(w, 3.001, 2), 6);
  assert.equal(pick(w, 6.1, 2), 3);
  assert.equal(pick(w, -0.01, 0.5), 1);
  assert.equal(pick(w, 3, -1), 0);
  m.paint(3, "省份", 2);
  m.commit();
  assert.equal(m.fill[pick(w, 0.5, 2.5)], 2);
  for (const p of [0, 5, 6]) m.paint(p, "州", 1);
  assert.equal(m.commit(), 0);
  w.wrap = false;
  assert.equal(pick(w, -0.1, 0.1), 0);
});
test("测试地图 · 快速拖动逐格通过单像素省份，整笔撤销重做", () => {
  const w = fixture(),
    m = new Model(w);
  for (const [a, b] of [
    [0.5, 5.1],
    [5.1, 0.5],
  ])
    walk({ x: a, y: 0.5 }, { x: b, y: 0.5 }, (x, y) =>
      m.paint(pick(w, x, y), "省份", 3),
    );
  assert.equal(m.commit(), 4);
  assert.deepEqual([...m.fill], [0, 3, 3, 3, 3, 0, 0]);
  m.history(false);
  assert.equal(
    m.fill.reduce((a, b) => a + b),
    0,
  );
  m.history(true);
  assert.equal(m.fill[2], 3);
  m.paint(2, "省份", 0);
  m.commit();
  assert.ok(m.mixed(1));
  m.paint(2, "州", 5);
  m.cancel();
  assert.ok(m.mixed(1));
  m.paint(2, "州", 5);
  assert.equal(m.commit(), 2);
  assert.equal(m.fill[1], 5);
});
test("测试地图 · 角点不误涂，跨缩放与 DPI 保持同一命中", () => {
  const cells: number[] = [];
  walk({ x: 0, y: 0 }, { x: 3, y: 3 }, (x, y) => cells.push(x + 10 * y));
  assert.deepEqual(cells, [0, 11, 22, 33]);
  const w = fixture();
  for (const z of [1, 2, 9, 200])
    for (const dpi of [1, 1.25, 1.5, 2]) {
      const f = frame(w, { x: 2.5, y: 1.5, zoom: z }, 1200 * dpi, 800 * dpi);
      const p = projectPoint(
        f,
        (2.5 - f.left) * f.scale,
        (1.5 - f.top) * f.scale,
      );
      assert.equal(pick(w, p.x, p.y), 2);
    }
});
test("测试地图 · 同色组独立、改名改色撤销、项目往返及版本保护", () => {
  const m = new Model(fixture());
  m.add(m.group.color);
  const g = m.group;
  m.paint(1, "省份", 1);
  m.paint(2, "省份", g.id);
  m.commit();
  m.replace({ ...g, name: "新区域", label: baseLabel("大明 · Beiping 1936") });
  m.replace({ ...m.group, color: "#000000" });
  m.history(false);
  assert.equal(m.group.color, m.groups.get(1)?.color);
  assert.equal(m.group.label.text, "大明 · Beiping 1936");
  assert.notEqual(m.fill[1], m.fill[2]);
  const d = m.document("full");
  assert.deepEqual(Model.open(m.w, d).document("full"), d);
  assert.throws(() => Model.open(m.w, { ...d, map: "x".repeat(64) }));
  assert.throws(() => Model.open(m.w, { ...d, edits: [[5, 3]] }));
});
const fake = {
  shape: () => ({
    text: "测试",
    missing: [],
    span: 2,
    letters: [-0.5, 0.5].map((mid) => ({
      mid,
      dx: 0,
      dy: 0,
      id: 1,
      l: -0.43,
      r: 0.43,
      t: -0.43,
      b: 0.43,
    })),
  }),
} as unknown as Typesetter;
function land(fn: (x: number, y: number) => boolean, wrap = false) {
  const grid = Uint16Array.from({ length: 64 * 40 }, (_, i) =>
    fn(i % 64, Math.floor(i / 64)) ? 1 : 0,
  );
  return new Topology({ grid, w: 64, h: 40, wrap });
}
const group = {
  id: 1,
  name: "测试",
  color: "#555555",
  tag: "",
  label: baseLabel("测试"),
};
const fit = (t: Topology, g = group) =>
  layout(t, Uint16Array.of(0, 1), g, fake);
test("测试地图 · 孔洞、新月、长条和狭长区域的字形处处在界内", () => {
  for (const t of [
    land(
      (x, y) =>
        x > 15 &&
        x < 50 &&
        y > 4 &&
        y < 35 &&
        !(x > 24 && x < 40 && y > 13 && y < 27),
    ),
    land(
      (x, y) =>
        Math.hypot(x - 30, y - 20) < 19 && Math.hypot(x - 41, y - 19) > 16,
    ),
    land((_, y) => y > 10 && y < 14),
    land((x, y) => Math.abs(y - x * 0.45 - 3) < 3),
  ]) {
    const one = fit(t),
      p = one.placements[0];
    assert.ok(p);
    assert.deepEqual(fit(t), one);
    for (const a of p.glyphs)
      for (const u of [-0.43, 0, 0.43])
        for (const v of [-0.43, 0, 0.43]) {
          const x =
              a.x + p.size * (Math.cos(a.angle) * u - Math.sin(a.angle) * v),
            y = a.y + p.size * (Math.cos(a.angle) * v + Math.sin(a.angle) * u);
          assert.equal(t.w.grid[Math.floor(y) * 64 + Math.floor(x)], 1);
        }
  }
});
test("测试地图 · 分离区域、角点与跨接缝连通", () => {
  const t = land((x) => x < 5 || x > 56, true);
  assert.equal(fit(t).areas.length, 1);
  const diagonal = land((x, y) => (x < 20 && y < 20) || (x >= 20 && y >= 20));
  assert.equal(fit(diagonal).areas.length, 2);
  assert.equal(
    fit(diagonal, { ...group, label: { ...group.label, secondary: true } })
      .placements.length,
    2,
  );
  assert.ok(
    fit(diagonal, {
      ...group,
      label: { ...group.label, anchor: { x: 40, y: 12 } },
    }).invalid,
  );
});
test("测试地图 · 领地增长和收缩改变字号，屏幕碰撞去重", () => {
  const a = fit(land((x, y) => x > 10 && x < 20 && y > 10 && y < 20)),
    b = fit(land((x) => x > 8 && x < 56));
  assert.ok(b.placements[0].size > a.placements[0].size * 2);
  const f = { scale: 1, left: 0, top: 0, width: 64, height: 40, wrap: false };
  assert.equal(visible([b, b], new Map([[1, group]]), f, 64, false).length, 1);
  assert.equal(visible([a], new Map([[1, group]]), f, 64, false).length, 0);
});
test("测试地图 · 同省断岛、单像素覆盖和跨层撤销", () => {
  const w = fixture();
  w.wrap = false;
  // 在水域中用编号 1 的两个独立小岛构造测试地图。
  w.grid = Uint16Array.from([
    1, 1, 5, 5, 1, 1, 1, 1, 5, 5, 1, 1, 2, 2, 2, 5, 5, 5,
  ]);
  w.fragments = [
    [
      1,
      [
        [4, 6],
        [10, 12],
      ],
    ],
  ];
  const m = Model.open(w, {
    ...new Model(w).document("full"),
    unit: "小区块",
    edits: [[7, 1]],
  });
  assert.equal(m.unit, "省份");
  assert.equal(m.groupAt(11), 1);
  assert.equal(m.groupAt(0), 0);
  m.paintAt(4, "像素", 0);
  m.paintAt(5, "像素", 3);
  m.paintAt(2, "像素", 1);
  m.commit();
  assert.deepEqual(
    [4, 5, 10, 2].map((i) => m.groupAt(i)),
    [0, 3, 1, 0],
  );
  assert.equal(m.pixels.size, 2);
  const d = m.document("full");
  const n = Model.open(w, d);
  assert.deepEqual(n.document("full"), d);
  assert.equal(n.groupAt(5), 3);
  assert.equal(n.groupAt(4), 0);
  assert.throws(() => Model.open(w, { ...d, pixels: [[2, 3, 1]] }));
  m.paintAt(0, "省份", 4);
  m.commit();
  assert.equal(m.groupAt(5), 4);
  assert.equal(m.pixels.size, 0);
  assert.equal(m.groupAt(12), 0);
  m.history(false);
  assert.equal(m.groupAt(4), 0);
  assert.equal(m.groupAt(5), 3);
  assert.equal(m.groupAt(0), 0);
  m.paintAt(12, "州", 6);
  m.cancel();
  assert.equal(m.groupAt(5), 3);
  m.paintAt(12, "州", 6);
  m.commit();
  assert.deepEqual(
    [0, 4, 5, 12].map((i) => m.groupAt(i)),
    [6, 6, 6, 6],
  );
});
test("测试地图 · 逐像素切分后重算两侧领地并保留孔洞", () => {
  const t = land(() => true),
    fill = Uint16Array.of(0, 1);
  for (let y = 0; y < 40; y++) t.pixels.set(y * 64 + 31, 2);
  assert.deepEqual(
    t.parts(fill, 1).map((a) => a.pixels.length),
    [1280, 1240],
  );
  assert.equal(t.parts(fill, 2)[0].pixels.length, 40);
  t.pixels.clear();
  assert.equal(t.parts(fill, 1)[0].pixels.length, 2560);
});
test("测试地图 · 适应全图有留白时连续放大锁定像素", () => {
  const w = fixture(),
    v = { x: 3, y: 1.5, zoom: 1 };
  const a = projectPoint(frame(w, v, 600, 600), 440, 370);
  for (let i = 0; i < 16; i++) {
    v.zoom *= 1.25;
    const next = frame(w, v, 600, 600);
    v.x = a.x + (300 - 440) / next.scale;
    v.y = a.y + (300 - 370) / next.scale;
    const b = projectPoint(frame(w, v, 600, 600), 440, 370);
    assert.ok(Math.hypot(a.x - b.x, a.y - b.y) < 1e-9);
  }
});
test("海外领地 · 七个合格区域、两格小岛和细长滩头，无总数限制", () => {
  const t = land(
    (x, y) =>
      (y < 26 && x < 60 && y % 14 < 10 && x % 15 < 12 && (x < 45 || y < 10)) ||
      (y === 32 && x < 2) ||
      (y > 35 && y < 38 && x < 40),
  );
  const f = Uint16Array.of(0, 1);
  const a = layout(t, f, group, fake);
  assert.equal(a.placements.length, 7);
  assert.equal(a.placements.filter((p) => p.home).length, 1);
  assert.ok(a.placements.every((p) => p.text === a.placements[0].text));
  // 孤立像素不参与排版，也不交换同面积的本土。
  t.pixels.set(31 * 64 + 58, 1);
  const b = layout(t, f, group, fake, a);
  assert.deepEqual(b.placements, a.placements);
  for (let y = 0; y < 10; y++)
    for (let x = 45; x < 57; x++) t.pixels.set(y * 64 + x, 0);
  const c = layout(t, f, group, fake, b);
  assert.equal(c.placements.length, 6);
  assert.deepEqual(c.placements[0], a.placements[0]);
  for (let x = 12; x < 15; x++) t.pixels.set(4 * 64 + x, 1);
  assert.equal(layout(t, f, group, fake, c).placements.length, 5);
  for (let x = 12; x < 15; x++) t.pixels.delete(4 * 64 + x);
  assert.equal(layout(t, f, group, fake, c).placements.length, 6);
});
test("首都、手动锚点、无效锚点回退与本土碰撞优先", () => {
  const t = land((x, y) => x < 34 || (x > 47 && y > 24));
  for (let i = 0; i < t.w.grid.length; i++)
    if (t.w.grid[i] && i % 64 > 47) t.w.grid[i] = 2;
  const geo = new Topology({
    ...t.w,
    state: [0, 8, 9],
    countries: { ABC: { capital: 9, name: "示例", color: "#333333" } },
  });
  const g = { ...group, tag: "ABC" };
  const f = Uint16Array.of(0, 1, 1);
  const a = layout(geo, f, g, fake);
  assert.equal(a.placements.length, 2);
  assert.ok(a.placements[0].home && a.placements[0].x > 47);
  const b = layout(
    geo,
    f,
    { ...g, label: { ...g.label, anchor: { x: 12, y: 16 } } },
    fake,
  );
  assert.equal(b.placements[0].x, 12);
  const c = layout(
    geo,
    f,
    { ...g, label: { ...g.label, anchor: { x: 39, y: 16 } } },
    fake,
  );
  assert.ok(c.invalid && c.placements[0].x > 47);
  const home = a.placements[0];
  const conflict = {
    ...a,
    placements: [{ ...home, home: false, size: home.size * 2 }, home],
  };
  const view = {
    left: 0,
    top: 0,
    width: 640,
    height: 400,
    scale: 10,
    wrap: false,
  };
  const v = visible([conflict], new Map([[1, g]]), view, 64, false);
  assert.equal(v.length, 1);
  assert.equal(v[0].p, home);
});
test("进攻线 · 接缝按短路径绘制，命中、反向、加点、取消以及跨层历史独立", () => {
  const w = fixture(),
    m = new Model(w),
    tool = new ArrowTool(m, () => {});
  const f = {
    left: 4,
    top: 0,
    width: 400,
    height: 300,
    scale: 100,
    wrap: true,
  };
  const a = { x: 150, y: 120 },
    b = { x: 250, y: 120 };
  tool.down(f, a);
  tool.move(f, b, true);
  assert.equal(m.arrows.length, 0);
  tool.cancel();
  assert.equal(m.undo.length, 0);
  tool.down(f, a);
  tool.up(f, a, false);
  tool.down(f, b);
  tool.up(f, b, false);
  const line = m.arrows[0];
  assert.deepEqual(
    line.points.map((p) => p.x),
    [5.5, 0.5],
  );
  assert.deepEqual(
    unwrapPath(line.points, w).map((p) => p.x),
    [5.5, 6.5],
  );
  const path = [...arrowGeometry(line, w, f, 1)][0];
  assert.equal(path.head[0].x, 250);
  assert.equal(hitArrow(m.arrows, w, f, { x: 194, y: 120 }, 0)?.node, -1);
  assert.equal(hitArrow(m.arrows, w, f, b, 0)?.node, 1);
  assert.equal(
    [...arrowGeometry(line, w, { ...f, width: 600, left: 0 }, 1)].length,
    2,
  );
  assert.deepEqual(
    moved(line.points, -1, { x: 1, y: 0 }, w).map((p) => p.x),
    [0.5, 1.5],
  );
  tool.addPoint();
  assert.equal(m.arrows[0].points[1].x, 0);
  tool.reverse();
  tool.style({ width: 11, color: "#ffdd00" });
  assert.equal(m.arrows[0].points[0].x, 0.5);
  m.paintAt(0, "像素", 2);
  m.commit();
  tool.remove();
  m.history(false);
  assert.equal(m.arrows.length, 1);
  assert.equal(m.groupAt(0), 2);
  m.history(false);
  assert.equal(m.groupAt(0), 0);
  assert.equal(m.arrows[0].width, 11);
  const d = m.document("full");
  assert.deepEqual(Model.open(w, d).arrows, m.arrows);
  for (const arrows of [
    [{ ...line, width: -1 }],
    [line, line],
    [{ ...line, points: [a, b] }],
    [{ ...line, points: [] }],
    [{ ...line, color: "red" }],
  ])
    assert.throws(() => Model.open(w, { ...d, arrows }));
});
test("进攻线 · 多点控制、拖动节点、拖动整线，每个手势一次撤销", () => {
  const w = fixture(),
    m = new Model(w),
    t = new ArrowTool(m, () => {}),
    f = frame(w, m.view, 600, 300);
  t.mode(true);
  for (const p of [
    { x: 95, y: 160 },
    { x: 200, y: 60 },
    { x: 340, y: 150 },
  ]) {
    t.down(f, p);
    t.up(f, p, false);
  }
  t.finish();
  assert.equal(m.undo.length, 1);
  const before = m.arrows[0];
  t.down(f, { x: 200, y: 60 });
  t.move(f, { x: 185, y: 80 }, true);
  t.up(f, { x: 185, y: 80 }, true);
  assert.deepEqual(m.arrows[0].points[0], before.points[0]);
  assert.notDeepEqual(m.arrows[0].points[1], before.points[1]);
  assert.equal(m.undo.length, 2);
  m.history(false);
  const path = [...arrowGeometry(m.arrows[0], w, f, 1)][0];
  const p = path.body[12];
  t.down(f, p);
  t.move(f, { x: p.x + 10, y: p.y + 8 }, true);
  t.up(f, p, true);
  assert.ok(
    m.arrows[0].points.every(
      (a, i) => Math.abs(a.x - before.points[i].x - 0.1) < 1e-8,
    ),
  );
  m.history(false);
  assert.deepEqual(m.arrows, [before]);
});
test("迁出首都后只涂回孤立一格，不挤掉本土标签", () => {
  const grid = Uint16Array.from({ length: 64 * 40 }, (_, i) =>
    i % 64 < 40 ? 1 : 2,
  );
  const t = new Topology({
    w: 64,
    h: 40,
    wrap: false,
    grid,
    state: [0, 7, 8],
    countries: { XYZ: { name: "测试", color: "#222222", capital: 8 } },
  });
  const g = { ...group, tag: "XYZ" },
    f = Uint16Array.of(0, 1, 0);
  const before = layout(t, f, g, fake);
  t.pixels.set(19 * 64 + 56, 1);
  assert.deepEqual(layout(t, f, g, fake, before).placements, before.placements);
  assert.equal(fit(land((_, y) => y === 7)).placements.length, 0);
});
