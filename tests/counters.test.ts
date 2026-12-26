import fs from "node:fs";
import assert from "node:assert/strict";
import test from "node:test";
import { framing } from "../src/framing";
import { frame, Model, pick } from "../src/model";
import { decodeMap } from "../src/modules/hoi4";
import { decodeVictoria } from "../src/modules/vic3";
import {
  rankPaths,
  pieces,
  pieceWidth,
  counterHeight,
  counterInk,
  detail,
} from "../src/counterFace";
import { CounterTool } from "../src/counterTool";
import {
  branches,
  specialties,
  describe,
  echelons,
  insignia,
  type Counter,
} from "../src/counterData";
const read = (f: string) =>
  fs.readFileSync("src-tauri/resources/" + f).buffer as ArrayBuffer;
const v = {
  branch: "装甲兵",
  echelon: "旅",
  size: 100,
  color: "#fff6df",
} as const;
test("营、团、旅、师四种编制各有唯一的矢量标记", () => {
  assert.equal(describe(v), "装甲兵 · 旅 X");
  assert.deepEqual(
    echelons.map((k) => insignia[k]),
    ["II", "III", "X", "XX"],
  );
  assert.equal(new Set(Object.values(rankPaths)).size, 4);
  assert.equal(pieceWidth, 62);
});
test("棋面保持足够对比，细节分档不改变比例", () => {
  assert.equal(counterInk("#fff6df"), "#282420");
  assert.equal(counterInk("#27466b"), "#ffffff");
  assert.equal(counterInk("#d76852"), "#000000");
  assert.deepEqual([2, 10, 32, 60].map(detail), [
    "色块",
    "兵种",
    "完整",
    "完整",
  ]);
});
for (const name of ["hoi4", "vic3"]) {
  const w = (name === "hoi4" ? decodeMap : decodeVictoria)(
    read(name + "/world.bin"),
  );
  const tool = (m: Model) => {
    const t = new CounterTool(m, () => {});
    return t;
  };
  test(name + " 空白地图湖泊、陆地、海洋上保存小数坐标，预览不写入项目", () => {
    const m = new Model(w, 0),
      t = tool(m);
    for (const kind of [3, 1, 2]) {
      const n = w.grid.findIndex(
        (p, i) =>
          w.kind[p] === kind &&
          i % w.w > w.w / 6 &&
          i % w.w < (w.w * 5) / 6 &&
          i > (w.w * w.h) / 6 &&
          i < (w.w * w.h * 5) / 6,
      );
      assert.ok(n >= 0);
      const x = (n % w.w) + 0.375,
        y = Math.floor(n / w.w) + 0.125;
      const f = frame(w, { x, y, zoom: 12 }, 1480, 745),
        a = { x: 740, y: 372.5 };
      const unchanged = JSON.stringify(m.document("full"));
      t.open();
      t.confirm(v);
      t.hover(f, a);
      assert.ok(t.ghost(f));
      assert.equal(JSON.stringify(m.document("full")), unchanged);
      t.down(f, a);
      t.up(f, a, false, true);
      const c = t.item!;
      assert.equal(w.kind[pick(w, c.x, c.y)], kind);
      assert.ok(Math.abs(c.x - x) < 1e-6 && Math.abs(c.y - y) < 1e-6);
    }
    assert.equal(m.undo.length, 3);
    const d = m.document("full");
    assert.equal(d.version, 8);
    const loaded = Model.open(w, JSON.parse(JSON.stringify(d)));
    assert.deepEqual(loaded.counters, m.counters);
    assert.equal(loaded.nextCounter, 4);
    const c = d.counters![0];
    for (const patch of [
      { x: -1 },
      { x: w.w },
      { y: w.h },
      { branch: "未知" },
      { echelon: undefined },
      { echelon: "排" },
      { echelon: "XX" },
      { id: 0 },
      { size: 0 },
      { size: -1 },
      { hq: "true" },
      { specialty: "常规" },
      { specialty: "未知" },
      { size: 301 },
      { size: 50.1 },
      { size: undefined },
      { size: NaN },
      { color: "red" },
      { color: "#fff" },
      { color: "#fffffff" },
      { color: "#a0xy00" },
      { color: undefined },
      { legacyStats: { attack: 1000, defense: 0, movement: 1 } },
    ]) {
      const bad = { ...c, ...patch } as Counter;
      assert.throws(() => Model.open(w, { ...d, counters: [bad] }));
      assert.throws(() => m.editCounter(1, bad));
    }
    assert.throws(() => Model.open(w, { ...d, counters: [c, c] }));
    assert.throws(() => Model.open(w, { ...d, counters: undefined }));
    assert.equal(m.undo.length, 3);
  });
  test(name + " 六类兵种与特殊标记、HQ 可独立组合，1% 工程精确往返", () => {
    const m = new Model(w, 1);
    for (const branch of branches)
      for (const kind of specialties)
        for (const hq of [false, true]) {
          const id = m.nextCounter;
          m.editCounter(id, {
            ...v,
            id,
            x: w.w / 2,
            y: w.h / 2,
            branch,
            size: 1,
            ...(kind === "常规" ? {} : { specialty: kind }),
            hq,
          });
        }
    assert.equal(m.counters.length, 48);
    const d = m.document("full");
    assert.equal(d.version, 9);
    assert.deepEqual(
      Model.open(w, JSON.parse(JSON.stringify(d))).counters,
      m.counters,
    );
    const c = m.counters.at(-1)!;
    const f = frame(w, { x: c.x, y: c.y, zoom: 256 }, 1920, 1080);
    const [u] = [...pieces([c], w, f)];
    assert.ok(u.tail > 0);
    assert.equal(
      tool(m).hits(f, { x: u.x, y: u.y + u.h / 2 + u.tail / 2 })[0].id,
      c.id,
    );
    m.editCounter(c.id, { ...c, hq: false, specialty: "山地" });
    m.history(false);
    assert.deepEqual(m.counters.at(-1), c);
    m.history(true);
    assert.equal(m.counters.at(-1)?.specialty, "山地");
  });
  test(name + " 基础兵棋按旧版保存，新特性启用第九版，撤销后恢复", () => {
    const m = new Model(w, 1);
    const c = { ...v, id: 1, x: 50, y: 50 };
    m.editCounter(1, c);
    for (const changed of [
      { size: 9 },
      { branch: "自行火炮" as const },
      { specialty: "空降" as const },
      { hq: true },
    ]) {
      m.editCounter(1, { ...c, ...changed });
      assert.equal(m.document("full").version, 9);
      m.history(false);
      assert.equal(m.document("full").version, 8);
    }
  });
  test(name + " 固定地图上的大小与任意缩放、窗口、导出比例一致", () => {
    const c = { ...v, id: 1, x: w.w / 2, y: w.h / 2 };
    for (const size of [1, 2, 9, 10, 41, 100, 250, 300]) {
      for (const [width, height] of [
        [940, 485],
        [1480, 745],
        [2880, 1080],
      ]) {
        let prev = 0;
        for (const zoom of [1, 2, 4, 8, 16, 32, 64, 128, 256]) {
          const f = frame(w, { x: c.x, y: c.y, zoom }, width, height);
          const [p] = [...pieces([{ ...c, size }], w, f)];
          assert.ok(
            p &&
              Math.abs(p.y - height / 2) < 1e-6 &&
              Math.abs(p.x - width / 2) < 1e-6,
          );
          assert.ok(Math.abs(p.h / f.scale - (w.w * size) / 32000) < 1e-7);
          assert.ok(Math.abs(p.w / p.h - 62 / 58) < 1e-7);
          if (prev) assert.ok(Math.abs(p.h - 2 * prev) < 1e-6);
          prev = p.h;
          assert.ok(
            Math.abs(counterHeight(w, { scale: f.scale * 4 }, size) - p.h * 4) <
              1e-7,
          );
        }
      }
    }
  });
  test(name + " 读取第六版兵棋，调整纯外观、取消预览、撤销重做与重开", () => {
    const base = new Model(w, 1).document("full");
    const old = {
      version: 6,
      counters: [
        {
          branch: "步兵",
          attack: 1,
          defense: 2,
          movement: 3,
          x: 50.5,
          y: 34.25,
          id: 6,
        },
      ],
    };
    const m = Model.open(w, JSON.parse(JSON.stringify({ ...base, ...old }))),
      t = tool(m);
    const a = m.counters[0];
    const { attack, defense, movement, ...unit } = old.counters[0];
    const migrated = {
      ...unit,
      legacyStats: { attack, defense, movement },
      echelon: "营",
      size: 100,
      color: "#fff6df",
    };
    assert.deepEqual(a, migrated);
    const seventh = Model.open(
      w,
      JSON.parse(
        JSON.stringify({
          ...base,
          version: 7,
          counters: [{ ...old.counters[0], size: 65, color: "#27466b" }],
        }),
      ),
    );
    assert.deepEqual(seventh.counters[0], {
      ...migrated,
      size: 65,
      color: "#27466b",
    });
    assert.deepEqual(
      Model.open(w, seventh.document("full")).counters,
      seventh.counters,
    );
    const b = { ...a, size: 10, color: "#000000" };
    t.open(a);
    t.preview(b);
    assert.deepEqual(t.items, [b]);
    assert.deepEqual(m.counters, [a]);
    t.cancelForm();
    assert.deepEqual(t.items, [a]);
    assert.equal(m.undo.length, 0);
    t.open(a);
    t.confirm(b);
    assert.equal(m.undo.length, 1);
    m.history(false);
    assert.deepEqual(m.counters, [a]);
    m.history(true);
    assert.deepEqual(m.counters, [b]);
    assert.deepEqual(Model.open(w, m.document("full")).counters, [b]);
    assert.deepEqual(m.document("full").groups, base.groups);
    assert.equal(m.document("full").version, 8);
  });
  test(name + " 同屏密集部署时命中真实棋面优先于相邻小棋子的留边", () => {
    const m = new Model(w, 1),
      t = tool(m);
    const f = frame(w, { x: w.w / 2, y: w.h / 2, zoom: 8 }, 1480, 745);
    const a = { ...v, id: 1, x: w.w / 2, y: w.h / 2, size: 10 };
    m.editCounter(1, a);
    m.editCounter(2, { ...a, id: 2, x: a.x + 5 / f.scale });
    assert.deepEqual(
      t.hits(f, { x: 741.2, y: 372.5 }).map((c) => c.id),
      [1],
    );
    assert.deepEqual(
      t.hits(f, { x: 743.8, y: 372.5 }).map((c) => c.id),
      [2],
    );
    assert.deepEqual(t.hits(f, { x: 740, y: 379 }), []);
  });
  test(name + " 世界边缘、重叠切换、中断拖动与隐藏", () => {
    const m = new Model(w, 1),
      t = tool(m);
    const f = frame(w, { x: 0, y: w.h / 2, zoom: 4 }, 1480, 745);
    const p = { x: 735.25, y: 372.5 },
      q = { x: 749.25, y: 381 };
    assert.ok(f.wrap);
    for (const echelon of ["营", "师"] as const) {
      t.open();
      t.confirm({ ...v, echelon });
      t.down(f, p);
      t.up(f, p, false, true);
    }
    assert.deepEqual(
      t.hits(f, p).map((c) => c.id),
      [2, 1],
    );
    const orig = m.counters[0];
    assert.ok(orig.x > w.w - 9);
    assert.ok(t.overlapping);
    t.cycle();
    assert.equal(t.selected, 1);
    t.down(f, p);
    t.move(f, q, true);
    assert.ok(t.items[0].x < 16);
    assert.deepEqual(m.document("full").counters![0], orig);
    t.abort();
    assert.deepEqual(t.items[0], orig);
    t.down(f, p);
    t.move(f, q, true);
    t.up(f, q, true, true);
    assert.ok(m.counters[0].x < 16);
    assert.deepEqual(
      m.counters.map((c) => c.id),
      [1, 2],
    );
    m.history(false);
    assert.equal(m.counters[0], orig);
    m.view.counters = false;
    assert.deepEqual(t.hits(f, p), []);
    if (w.wrap)
      assert.equal([...pieces([orig], w, framing(w, f, true))].length, 2);
  });
}
