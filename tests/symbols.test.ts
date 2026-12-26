import fs from "node:fs";
import assert from "node:assert/strict";
import test from "node:test";
import { framing, scaled } from "../src/framing";
import { frame, Model, type Badge } from "../src/model";
import { decodeMap } from "../src/modules/hoi4";
import { SymbolTool, hitSymbol, instances, markerSize } from "../src/symbols";
const w = decodeMap(
  fs.readFileSync("src-tauri/resources/hoi4/world.bin").buffer as ArrayBuffer,
);
const f = frame(w, { x: 0, y: w.h / 2, zoom: 4 }, 1480, 745);
test("16∶9 居中，原比例输出及竖版最长边", () => {
  const wide = framing(w, f, false, true);
  const a = scaled(wide, 15360),
    b = scaled(wide, 3840);
  assert.equal(a.width, 15360);
  assert.equal(a.height, 8640);
  assert.equal(b.width, 3840);
  assert.equal(b.height, 2160);
  assert.equal(a.scale, b.scale * 4);
  assert.equal(
    a.left + a.width / (2 * a.scale),
    f.left + f.width / (2 * f.scale),
  );
  const whole = scaled(framing(w, f, true), 15360);
  assert.equal(whole.height, Math.round((15360 * w.h) / w.w));
  assert.equal(whole.left, 0);
  assert.equal(scaled({ ...f, width: 300, height: 700 }, 15360).height, 15360);
});
test("三种战斗图标跟随地图比例，旋转命中和导出范围一致", () => {
  const center = { x: w.w / 2, y: w.h / 2 };
  for (const shape of ["交战", "防御", "集结"] as const)
    for (const size of [1, 5, 14, 32, 128]) {
      const b: Badge = {
        ...center,
        size,
        id: 1,
        color: "#ab3717",
        shape,
        angle: 45,
      };
      for (const zoom of [1, 4, 7, 32, 256]) {
        const logical = frame(w, { ...center, zoom }, 1480, 745);
        const [p] = [...instances(b, w, logical)];
        const distance = p.size / Math.SQRT2;
        assert.ok(Math.abs(p.size - (1480 * zoom * size) / 10240) < 1e-9);
        assert.equal(
          hitSymbol([b], w, logical, {
            x: p.x + distance * 0.43,
            y: p.y + distance * 0.43,
          }),
          b,
        );
        assert.ok(
          !hitSymbol([b], w, logical, {
            x: p.x + distance + 6,
            y: p.y + distance + 6,
          }),
        );
        const pic = scaled(logical, 5920);
        assert.ok(Math.abs(markerSize(size, w, pic) - 4 * p.size) < 1e-9);
      }
    }
});
test("战斗图标跨接缝拖动、同坐标拾取、历史顺序、损坏项目保护", () => {
  const m = new Model(w, 1),
    tool = new SymbolTool(m, () => {});
  const p = { x: f.width / 2 - 8, y: f.height / 2 },
    q = { ...p, x: p.x + 22 };
  tool.down(f, p);
  tool.up(f, p, false, true);
  assert.ok(m.symbols[0].x > w.w - 12);
  assert.equal(hitSymbol(m.symbols, w, f, p)?.id, 1);
  tool.down(f, p);
  tool.move(f, q, true);
  tool.up(f, q, true, true);
  assert.ok(m.symbols[0].x < 15);
  assert.equal(hitSymbol(m.symbols, w, f, q)?.id, 1);
  assert.equal([...instances(m.symbols[0], w, framing(w, f, true))].length, 2);
  tool.style({ size: 71, angle: 360, color: "#badbad" });
  const top: Badge = { ...m.symbols[0], id: 2, shape: "防御" };
  m.editSymbol(2, top);
  assert.equal(hitSymbol(m.symbols, w, f, q)?.id, 2);
  m.editSymbol(1);
  m.history(false);
  assert.deepEqual(
    m.symbols.map((b) => b.id),
    [1, 2],
  );
  for (const size of [1, 128]) {
    m.editSymbol(2, { ...top, size });
    assert.equal(Model.open(w, m.document("full")).symbols[1].size, size);
  }
  const doc = m.document("full");
  assert.deepEqual(Model.open(w, doc).symbols, m.symbols);
  for (const s of [
    { id: 1 },
    { x: -1 },
    { x: w.w },
    { angle: 361 },
    { size: 0 },
    { size: 129 },
    { color: "red" },
    { shape: "其他" },
  ]) {
    assert.throws(() =>
      Model.open(w, {
        ...doc,
        symbols: [m.symbols[0], { ...top, ...s } as Badge],
      }),
    );
  }
  tool.reset();
  tool.down(f, { x: 5, y: 0 });
  tool.up(f, { x: 5, y: 0 }, false, false);
  assert.equal(m.symbols.length, 2);
});
