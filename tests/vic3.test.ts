import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";
import { decodeVictoria } from "../src/modules/vic3";
import { decodeMap } from "../src/modules/hoi4";
import { Model, cell } from "../src/model";
import { arrowGeometry, visibleLines } from "../src/arrows";
import { visibleCell } from "../src/contour";
import { stateHistory } from "../src/modules/jomini";
import { nativeFiles } from "../src/native";
const root = "src-tauri/resources/";
const src = JSON.parse(fs.readFileSync(root + "vic3/native.json", "utf8"));
const w = decodeVictoria(
  fs.readFileSync(root + "vic3/world.bin").buffer as ArrayBuffer,
);
const id = (s: string) => w.vic!.ids.indexOf(s);
const start = w.starts[0];
test("1836 年 1 月 1 日逐省归属，包含莱茵兰、海外领土、小岛和分权国家", () => {
  assert.deepEqual(start.date, [1836, 1, 1]);
  assert.equal(new Set(w.vic!.ids).size, 40876);
  assert.equal(w.kind.filter((k) => k === 1).length, 40718);
  assert.equal(w.countries.JAP.name, "德川幕府");
  assert.equal(w.countries.JAP.color, "#2e5c4f");
  assert.equal(w.countries.KOR.name, "朝鲜");
  assert.equal(w.countries.KOR.color, "#1a36b0");
  assert.equal(w.vic!.keys[63], "STATE_RHINELAND");
  assert.equal(w.state.filter((n) => n === 63).length, 6);
  for (const [code, tag] of Object.entries({
    xD080A0: "PRU",
    x904020: "PRU",
    xC1B963: "PRU",
    x5D7A68: "PRU",
    x11C021: "BAV",
    x707505: "BAV",
    xB031E0: "POR",
    x713C2F: "FRA",
    xB5403E: "HAW",
    xE217B5: "USA",
    xB01101: "CHI",
    xFDFB3F: "NSW",
    x5CC6B6: "DEI",
  }))
    assert.equal(start.owners[id(code)], tag);
  assert.equal(
    new Set(
      start.owners.filter((t) => w.countries[t]?.category === "decentralized"),
    ).size,
    158,
  );
  const m = new Model(w, 1);
  assert.equal(m.mixed(id("xD080A0")), true);
  assert.equal(m.members.get(63)?.length, 6);
  const rows = stateHistory(src.history);
  assert.equal(rows.length, 676);
  assert.equal(rows.filter((r) => r.parts.length > 1).length, 222);
});
test("维三三语聚落全部可定位，非洲与美洲分级", () => {
  const cities = w.cityAtlas!.cities;
  assert.equal(cities.filter((c) => c.major).length, 86);
  assert.equal(cities.length, 3046);
  assert.equal(new Set(cities.map((c) => c.id)).size, cities.length);
  for (const c of cities) {
    assert.equal(w.grid[cell(w, c.x, c.y)], c.province);
    assert.equal(w.grid[visibleCell(w, c.x, c.y)], c.province);
    assert.ok(
      c.zh &&
        c.en &&
        c.tw &&
        w.cityAtlas!.runs[c.zh] &&
        w.cityAtlas!.runs[c.en] &&
        w.cityAtlas!.runs[c.tw],
    );
  }
  for (const name of [
    "丹佛",
    "塔尔萨",
    "皮尔",
    "内乌肯",
    "喀土穆",
    "金沙萨",
    "圣路易",
    "亚穆苏克罗",
    "哈拉雷",
  ])
    assert.ok(
      cities.some((c) => c.zh === name && !c.major),
      name,
    );
  for (const name of [
    "开罗",
    "马拉喀什",
    "阿尔及尔",
    "桑给巴尔",
    "突尼斯",
    "开普敦",
    "的黎波里",
    "伦敦",
    "上海",
  ])
    assert.ok(cities.some((c) => c.major && c.zh === name));
});
test("空白图按国家代码导出，色值、像素和标注脱离所有权", () => {
  const m = new Model(w);
  const p = id("xD080A0"),
    native = "common/history/states/00_states.txt";
  m.paint(p, "省份", 1);
  m.commit();
  assert.throws(() => nativeFiles(m, src), /国家代码/);
  m.group.nativeTag = "FRA";
  const files = nativeFiles(m, src);
  const rows = stateHistory(files[native]).find(
    (c) => c.key === "STATE_RHINELAND",
  )!.parts;
  assert.equal(rows.length, 3);
  assert.deepEqual(rows.find((i) => i.owner === "FRA")!.ids, ["xD080A0"]);
  assert.equal(rows.find((i) => i.owner === "BAV")!.ids.length, 2);
  const q = Model.open(w, m.document("full"));
  q.group.color = "#eeeeee";
  q.paintAt(w.grid.indexOf(p), "像素", 2);
  q.commit();
  q.editArrow(1, {
    id: 1,
    kind: "defense",
    color: "#b56570",
    width: 8,
    points: [
      { x: 8190, y: 10 },
      { x: 3, y: 20 },
    ],
  });
  assert.deepEqual(nativeFiles(q, src), files);
  const d = q.document("full");
  assert.equal(d.module, "vic3");
  assert.equal(d.version, 4);
  assert.equal(Model.open(w, d).arrows[0].kind, "defense");
  assert.throws(() => Model.open(w, { ...d, module: "hoi4" }));
  assert.throws(() => Model.open(w, { ...d, version: 3 }));
  assert.throws(() =>
    Model.open(w, { ...d, arrows: [{ ...q.arrows[0], kind: "bad" } as any] }),
  );
  const tokens = Array.from(
    arrowGeometry(
      q.arrows[0],
      w,
      { left: 0, top: 0, width: w.w, height: w.h, wrap: true, scale: 1 },
      1,
    ),
  );
  assert.equal(tokens.length, 2);
  assert.ok(tokens.every((t) => !t.head.length && t.body.length === 2));
  assert.equal(
    visibleLines(q.arrows, { ...q.view, annotations: false }).length,
    1,
  );
  assert.equal(
    visibleLines(q.arrows, { ...q.view, defenses: false }).length,
    0,
  );
});
test("钢四原生数据支持省份及全州变更，保留原始控制和所有权差别", () => {
  const h = decodeMap(
    fs.readFileSync(root + "hoi4/world.bin").buffer as ArrayBuffer,
  );
  const raw = JSON.parse(fs.readFileSync(root + "hoi4/native.json", "utf8"));
  const m = new Model(h, 2);
  assert.deepEqual(
    JSON.parse(nativeFiles(m, raw)["manifest.json"]).changed,
    [],
  );
  m.paint(3838, "省份", m.active);
  m.commit();
  const split = nativeFiles(m, raw);
  assert.ok(split["map/buildings.txt"]);
  assert.ok(split["history/states/1082-EMS-1-CHI.txt"]);
  assert.match(split["provinces.csv"], /3838,1082,,CHI/);
  m.paint(3838, "州", m.active);
  m.commit();
  assert.match(
    nativeFiles(m, raw)["history/states/1-France.txt"],
    /1939\.8\.14 = \{ owner = CHI/,
  );
});
