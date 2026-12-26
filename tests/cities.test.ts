import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { cell, frame, Model, type CityLanguage, type View } from "../src/model";
import { visibleCell } from "../src/contour";
import { decodeMap } from "../src/modules/hoi4";
import { CityLayer, cityName, overlaps, type Box } from "../src/cities";
import { Typesetter } from "../src/shape";
import { visible, type Ink } from "../src/lettering";
import { layout, Topology } from "../src/geometry";
import { countryBox } from "../src/cities";

const root = "src-tauri/resources/hoi4/";
const w = decodeMap(fs.readFileSync(root + "world.bin").buffer as ArrayBuffer);
const atlas = w.cityAtlas!,
  cities = atlas.cities,
  layer = new CityLayer(w),
  base = new Model(w);
function view(
  zoom: number,
  cityLanguage: CityLanguage = "中文",
  x = 4600,
  y = 800,
): View {
  return { ...base.view, cityMode: "所有城市", zoom, x, y, cityLanguage };
}
const at = (v: View, ink: Ink[] = []) =>
  layer.plan(frame(w, v, 1480, 745), v, 0, ink).marks;
test("台湾城市译名和历史名称随工程保存", () => {
  const tw = "繁体中文（台湾）";
  for (const [id, name] of [
    [9671, "舊金山"],
    [12406, "雪梨"],
    [4345, "蒙特婁"],
    [7552, "紐奧良"],
  ] as const) {
    assert.equal(
      cityName(
        cities.find((c) => c.province === id)!,
        1,
        tw,
      ),
      name,
    );
  }
  const beijing = cities.find((c) => c.province === 9843)!;
  assert.deepEqual(
    [1, 2].map((i) => cityName(beijing, i, tw)),
    ["北平", "北京"],
  );
  const m = new Model(w, 1);
  m.view.cityLanguage = tw;
  assert.equal(Model.open(w, m.document("full")).view.cityLanguage, tw);
});
test("内置城市的唯一性、三语字形、分级和省份内点", () => {
  assert.equal(cities.length, 1679);
  assert.equal(new Set(cities.map((m) => m.id)).size, cities.length);
  assert.equal(
    new Set(cities.map((m) => cell(w, m.x, m.y))).size,
    cities.length,
  );
  assert.equal(layer.byProvince.size, 1676);
  assert.deepEqual(
    [...layer.byProvince]
      .filter(([, c]) => c.length > 1)
      .map(([p]) => p)
      .sort((a, b) => a - b),
    [749, 3488, 4361],
  );
  const font = new Typesetter(
    fs.readFileSync(root + "serif.ttf").buffer as ArrayBuffer,
  );
  for (const c of cities) {
    assert.equal(w.grid[cell(w, c.x, c.y)], c.province, c.id);
    assert.equal(w.grid[visibleCell(w, c.x, c.y)], c.province, c.id);
    assert.equal(w.kind[c.province], 1);
    assert.equal(c.major, c.points >= 10);
    for (const n of [c, ...Object.values(c.historical ?? {})]) {
      assert.match(n.zh, /\p{Script=Han}/u);
      assert.doesNotMatch(n.en, /\p{Script=Han}/u);
      assert.ok(n.tw);
      for (const text of [n.zh, n.tw, n.en]) {
        const r = atlas.runs[text];
        assert.ok(r.width > 0 && r.height > 0 && r.glyphs.length % 3 === 0);
        for (let j = 0; j < r.glyphs.length; j += 3)
          assert.ok(atlas.outlines[r.glyphs[j]]);
      }
    }
  }
  for (const [id, path] of Object.entries(atlas.outlines))
    assert.equal(font.font.glyphToPath(+id), path, id);
  const names = new Set(
    cities.flatMap((c) =>
      [c, ...Object.values(c.historical ?? {})].flatMap((n) => [
        n.zh,
        n.tw,
        n.en,
      ]),
    ),
  );
  assert.equal(Object.keys(atlas.runs).length, names.size);
  for (const p of [283, 513, 3870, 13257]) assert.ok(!layer.byProvince.has(p));
});
test("项目默认值、三版旧偏好、历史名称和手动偏好恢复", () => {
  assert.equal(base.view.cityLanguage, "中文");
  assert.equal(base.view.cityMode, "仅大城市");
  const p = layer.byProvince.get(9843)![0];
  assert.deepEqual(
    [1, 2].map((i) => [cityName(p, i, "中文"), cityName(p, i, "英文")]),
    [
      ["北平", "Beiping"],
      ["北京", "Peking"],
    ],
  );
  for (const version of [1, 2, 3]) {
    const d = base.document("full");
    d.version = version;
    if (version === 1) d.map = w.pack!.legacy[0];
    Reflect.deleteProperty(d.view, "cityMode");
    Reflect.deleteProperty(d.view, "cityLanguage");
    const m = Model.open(w, d);
    assert.equal(m.view.cityMode, "关闭");
    assert.equal(m.view.cityLanguage, "中文");
    assert.equal(at(m.view).length, 0);
    Object.assign(m.view, view(8, "英文"));
    assert.deepEqual(Model.open(w, m.document("full")).view, m.view);
  }
});
test("500% 两侧与缩放往返，城市等级不随名字、涂色或精度变化", () => {
  for (const z of [1, 4.999, 5, 15, 4.999, 1, 5]) {
    const v = view(z);
    const all = at(v),
      major = at({ ...v, cityMode: "仅大城市" });
    assert.ok(major.length && major.every((m) => m.major));
    if (z === 1) assert.equal(major.length, 224);
    assert.equal(
      all.some((m) => !m.major && m.label),
      z >= 5,
    );
    assert.deepEqual(
      all.filter((m) => m.major).map((m) => m.id),
      major.map((m) => m.id),
    );
    if (z < 5) assert.deepEqual(all, major);
    assert.deepEqual(
      at({ ...v, cityLanguage: "英文" }).map((m) => m.id),
      all.map((m) => m.id),
    );
    assert.deepEqual(at({ ...v, cityMode: "关闭" }), []);
  }
  const m = new Model(w);
  m.view = view(12);
  const before = at(m.view);
  const c = layer.byProvince.get(7014)![0];
  for (const unit of ["像素", "省份", "州"] as const) {
    m.unit = unit;
    m.paintAt(cell(w, c.x, c.y), unit, m.active);
    m.commit();
    assert.deepEqual(at(m.view), before);
  }
});
test("西欧密集区与世界视图避让城市点、其他地名及领地文字", () => {
  for (const lang of ["中文", "繁体中文（台湾）", "英文"] as const)
    for (const z of [1, 5, 10, 18]) {
      const v = view(z, lang, 2899, 510),
        f = frame(w, v, 1480, 745);
      const box: Box = [540, 340, 720, 386];
      const ink = {
        shift: 0,
        p: { box: box.map((x, i) => x / f.scale + (i % 2 ? f.top : f.left)) },
      } as Ink;
      const marks = at(v, [ink]);
      const names = marks.flatMap((m) => (m.label ? [m.label.box] : []));
      assert.ok(names.length > 10 && marks.length > names.length);
      for (const [i, a] of names.entries()) {
        assert.ok(!overlaps(a, box));
        for (const b of names.slice(i + 1)) assert.ok(!overlaps(a, b));
        for (const { x, y, radius: r } of marks)
          assert.ok(!overlaps(a, [x - r, y - r, x + r, y + r]));
      }
      assert.deepEqual(at(v, [ink]), marks);
    }
});
test("沿世界接缝平移不丢点，两个同省聚落保持独立位置", () => {
  const v = view(10, "中文", 5, 1685);
  const suva = at(v).find((m) => m.province === 4286)!;
  assert.equal(suva.label?.text, "苏瓦");
  const shifted = at({ ...v, x: w.w - 5 }).filter((m) => m.province === 4286);
  assert.equal(shifted.length, 1);
  assert.ok(
    Math.abs(shifted[0].x - suva.x - 10 * frame(w, v, 1480, 745).scale) < 1e-6,
  );
  for (const p of [749, 3488, 4361]) {
    const [a, b] = layer.byProvince.get(p)!;
    const group = at(view(80, "英文", a.x, a.y)).filter(
      (m) => m.province === p,
    );
    assert.equal(group.length, 2);
    assert.deepEqual(
      new Set(group.map((m) => m.label?.text)),
      new Set([a.en, b.en]),
    );
  }
});
test("完成进攻线后地名让位，点位、选择和箭头不变，隐藏后恢复原位", () => {
  const v = view(22, "英文", 4700.5, 882.5);
  const f = frame(w, v, 1480, 745);
  const mark = at(v).find((m) => m.province === 7014)!;
  const box = mark.label!.box;
  const line = [
    {
      id: 1,
      color: "#fa3321",
      width: 9,
      points: [box[0], box[2] + 42].map((x) => ({
        x: x / f.scale + f.left,
        y: (box[1] + box[3]) / (2 * f.scale) + f.top,
      })),
    },
  ];
  const before = JSON.stringify(line);
  const planned = layer
    .plan(f, v, 0, [], line)
    .marks.find((m) => m.province === 7014)!;
  assert.equal(planned.x, mark.x);
  assert.equal(planned.y, mark.y);
  assert.ok(planned.label && !overlaps(box, planned.label.box));
  assert.deepEqual(
    layer.plan(f, { ...v, annotations: false }, 0, [], line).marks,
    at(v),
  );
  assert.equal(JSON.stringify(line), before);
});
test("钢四 1936 开启国名时近点排字，遮挡隐藏，反复缩放按空位显示", () => {
  const m = new Model(w, 1),
    t = new Topology({ ...w, grid: w.blocks || w.grid });
  const font = new Typesetter(
    fs.readFileSync(root + "serif.ttf").buffer as ArrayBuffer,
  );
  const plans = [...m.groups.values()].map((g) => layout(t, m.fill, g, font));
  const atZoom = (zoom: number) =>
    visible(
      plans,
      m.displayed,
      frame(w, { ...m.view, x: 3940, y: 370, zoom }, 1480, 745),
      w.w,
      w.wrap,
      1,
      undefined,
      true,
    );
  const tags = atZoom(1).map((i) => i.g.tag);
  for (const tag of [
    "USA",
    "GER",
    "POL",
    "SOV",
    "SPR",
    "JAP",
    "SWE",
    "VEN",
    "IRQ",
  ])
    assert.ok(tags.includes(tag), tag);
  for (const zoom of [10, 22, 54, 128, 256]) {
    const placement = atZoom(zoom).find((i) => i.g.tag === "SOV")!;
    assert.ok(placement);
    assert.equal(
      m.fill[(w.blocks ?? w.grid)[cell(w, placement.p.x, placement.p.y)]],
      placement.g.id,
    );
  }
  for (const lang of ["中文", "繁体中文（台湾）", "英文"] as const) {
    for (const zoom of [1, 5.5, 1, 5.5, 10]) {
      const v = { ...m.view, x: 2960, y: 574, zoom, cityLanguage: lang },
        f = frame(w, v, 1480, 745);
      const ink = visible(
        plans,
        m.displayed,
        f,
        w.w,
        w.wrap,
        1,
        undefined,
        true,
      );
      const marks = layer.plan(f, v, 1, ink).marks;
      for (const [id, zh, tw, en] of [
        [6521, "柏林", "柏林", "Berlin"],
        [3938, "马德里", "馬德里", "Madrid"],
        [3544, "华沙", "華沙", "Warsaw"],
      ] as const) {
        const mark = marks.find((a) => a.province === id);
        if (zoom === 10 && !mark) continue;
        assert.ok(mark, zh);
        assert.equal(
          mark.label?.text,
          zoom === 1
            ? undefined
            : lang === "中文"
              ? zh
              : lang === "英文"
                ? en
                : tw,
          zh + " " + zoom,
        );
      }
      const obstacles = ink.map((i) => countryBox(i, f));
      for (const { x, y, label, radius } of marks) {
        if (!label) continue;
        const [l, t, r, b] = label.box;
        const d = Math.hypot(
          Math.max(l - x, x - r, 0),
          Math.max(t - y, y - b, 0),
        );
        assert.ok(d >= radius && d <= radius + 6, label.text + " 离开圆点");
        assert.ok(
          !obstacles.some((box) => overlaps(label.box, box)),
          label.text + " 压到文字",
        );
        obstacles.push(label.box);
      }
    }
  }
});
