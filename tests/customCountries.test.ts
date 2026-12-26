import assert from "node:assert/strict";
import test from "node:test";
import fs from "node:fs";
import { unzipSync } from "fflate";
import { Model, type World } from "../src/model";
import { assignments, nativeFiles } from "../src/native";
import { decodeMap } from "../src/modules/hoi4";
import { decodeVictoria } from "../src/modules/vic3";
import { heartsArchive } from "../src/modules/hoiArchive";
import { archive } from "../src/modules/vicArchive";
import { importProfile } from "../src/modules/countryProfile";
import {
  dimensions,
  encodeBase64,
  type ImageKind,
} from "../src/modules/countryMedia";
import { newCountries } from "../src/modules/customCountries";
import { setLocale } from "../src/i18n";
import { CityLayer } from "../src/cities";

const data = (game: string, name: string) =>
  fs.readFileSync("src-tauri/resources/" + game + "/" + name);
const hoi = decodeMap(data("hoi4", "world.bin").buffer as ArrayBuffer);
const vic = decodeVictoria(data("vic3", "world.bin").buffer as ArrayBuffer);
const script = (game: string) =>
  JSON.parse(data(game, "native.json").toString());
function image(kind: ImageKind) {
  const [w, h] = dimensions[kind];
  const rgb = new Uint8Array(w * h * 3);
  for (let i = 0; i < w * h; i++)
    rgb.set(i < (w * h) / 2 ? [90, 20, 10] : [180, 213, 115], 3 * i);
  return encodeBase64(rgb);
}
function create(m: Model, tag = "QZX", name = "莱茵自由邦") {
  m.add("#317CA4");
  m.replace({
    ...m.group,
    customTag: tag,
    name,
    label: { ...m.group.label, text: name },
  });
}
function paint(m: Model, p: number, id = m.active) {
  m.paint(m.parts.get(p)![0], "省份", id);
  m.commit();
}
const reopen = (w: World, m: Model) =>
  Model.open(w, JSON.parse(JSON.stringify(m.document("full"))));
const str = (bytes: Uint8Array) => new TextDecoder().decode(bytes);

test("国家代码防冲突，防止脚本注入，旧工程保持原格式", () => {
  for (const w of [hoi, vic]) {
    const m = new Model(w, 1, "所有权");
    assert.equal(m.document("full").version, 4);
    m.add("#135771");
    for (const customTag of [
      "FRA",
      "D00",
      "D01",
      "Q",
      "ZZZZ",
      "1AB",
      "qzx",
      "A/B",
      "CON",
      "AUX",
      "T%A",
      w.reservedTags!.find((t) => !Object.hasOwn(w.countries, t))!,
    ])
      assert.throws(
        () => m.replace({ ...m.group, name: "海国", customTag }),
        /代码/,
      );
    for (const name of [
      "",
      "甲国\n乙国",
      "注入#国家",
      'A" = {',
      "§Y",
      "国".repeat(49),
    ])
      assert.throws(() => m.replace({ ...m.group, name, customTag: "QZX" }));
    m.replace({ ...m.group, name: "海国", customTag: "QZX" });
    assert.equal(m.document("full").version, 10);
    m.history(false);
    assert.equal(m.group.customTag, undefined);
    m.history(true);
    assert.equal(m.group.customTag, "QZX");
    m.add("#123156");
    assert.throws(
      () => m.replace({ ...m.group, name: "新国", customTag: "QZX" }),
      /已分配/,
    );
    const doc = structuredClone(m.document("full"));
    doc.groups.at(-1)!.customTag = "QZX";
    assert.throws(() => Model.open(w, doc));
    const old = { ...m.document("full"), version: 9 };
    assert.throws(() => Model.open(w, old));
    assert.throws(() =>
      m.replace({ ...m.group, customTag: "QZ1", nativeTag: "FRA" }),
    );
    assert.deepEqual([...newCountries(m, assignments(m).owners)], []);
  }
});

test("国家资料按字段导入，错误数据不会变成游戏脚本", () => {
  const p = importProfile(
    vic,
    '{"capital":"xD080A0","tier":"kingdom","leader":"林清川","birthYear":1798}',
  );
  assert.equal(p.capital, vic.vic!.ids.indexOf("xD080A0"));
  assert.equal(importProfile(vic, '{"biography":"记录"}', p).leader, "林清川");
  for (const value of [
    null,
    [],
    { capital: "xFFFFFF" },
    { capital: 0 },
    { stability: -4 },
    { technology: 10 },
    { ideology: "toString" },
    { tier: "x }" },
    { national_focus: "other" },
    { leader: "$tag" },
    { biography: "\\n" },
    { flag: "bad" },
    { portrait: "bad", leader: "林清川" },
    { birthYear: 1913 },
    { female: "yes" },
  ])
    assert.throws(() => importProfile(vic, JSON.stringify(value)));
});

test("钢四双开局支持自创国家、三种旗帜、领袖、首都拆州和默认国策", async () => {
  const source = script("hoi4");
  for (const date of [1, 2]) {
    const m = new Model(hoi, date, "所有权");
    create(m);
    const p = 9575;
    paint(m, p);
    m.replace({
      ...m.group,
      profile: {
        capital: p,
        city: "新莱茵城",
        leader: "林清川",
        female: true,
        portrait: image("portrait"),
        flag: image("flag"),
        biography: "任职第一年。\n来自北方。",
        ideology: "democratic",
        stability: 72,
        support: 51,
      },
    });
    create(m, "QZ1", "云海共和国");
    paint(m, 11531);
    const restored = reopen(hoi, m);
    const result = await heartsArchive(restored, source, assignments(restored));
    const z = unzipSync(result.zip);
    assert.ok(!result.files.some((n) => n.includes("national_focus")));
    assert.match(
      str(z["common/country_tags/01_ems_countries.txt"]),
      /QZX = "countries\/EMS_QZX.txt"/,
    );
    assert.match(str(z["common/characters/EMS_leaders.txt"]), /conservatism/);
    assert.match(
      str(z["history/countries/QZX - EMS.txt"]),
      /set_stability = 0\.72/,
    );
    const capital = str(z["history/countries/QZX - EMS.txt"]).match(
      /capital = (\d+)/,
    )![1];
    const state = str(z["history/states/" + capital + "-EMS-42-QZX.txt"]);
    assert.match(state, /add_core_of = QZX/);
    assert.match(state, /owner = QZX/);
    assert.match(state, /provinces = \{ 9575 \}/);
    const yml = z["localisation/simp_chinese/ems_countries_l_simp_chinese.yml"];
    assert.deepEqual([...yml.slice(0, 3)], [239, 187, 191]);
    assert.match(str(yml), /莱茵自由邦/);
    assert.match(str(yml), /林清川/);
    assert.match(str(yml), /新莱茵城/);
    assert.equal(
      str(z["gfx/leaders/EMS/Portrait_QZX.dds"].slice(0, 4)),
      "DDS ",
    );
    for (const [dir, w, h] of [
      ["", 82, 52],
      ["medium/", 41, 26],
      ["small/", 10, 7],
    ] as const) {
      const flag = z["gfx/flags/" + dir + "QZX.tga"];
      assert.equal(flag.length, 18 + w * h * 4);
      assert.deepEqual([...flag.slice(18, 22)], [115, 213, 180, 255]);
      assert.deepEqual([...flag.slice(-4)], [10, 20, 90, 255]);
    }
    assert.match(result.receipt, /默认国策树/);
    const native = nativeFiles(restored, source);
    assert.deepEqual(
      Buffer.from(native["gfx/flags/QZX.tga"], "base64"),
      Buffer.from(z["gfx/flags/QZX.tga"]),
    );
    paint(restored, 11435, restored.groups.size - 1);
    paint(restored, p, restored.active);
    assert.throws(
      () => newCountries(restored, assignments(restored).owners),
      /首都/,
    );
  }
});

test("维三分省建国、原属国退出、首都与领袖资料、双语文件和 DDS 回读", async () => {
  const m = new Model(vic, 1, "所有权");
  const src = script("vic3");
  const capital = vic.vic!.ids.indexOf("xD080A0");
  create(m);
  paint(m, capital);
  m.replace({
    ...m.group,
    profile: {
      capital,
      city: "新莱茵城",
      leader: "林清川",
      female: true,
      portrait: image("portrait"),
      flag: image("flag"),
      birthYear: 1798,
      technology: 3,
      tier: "kingdom",
    },
  });
  create(m, "QZ1", "云海共和国");
  paint(m, vic.vic!.ids.indexOf("xD001A0"));
  const restored = reopen(vic, m);
  const a = await archive(restored, src, assignments(restored));
  assert.match(a.receipt, /卢森堡 \(LUX\)/);
  const z = unzipSync(a.zip);
  const def = str(z["game/common/country_definitions/90_ems_countries.txt"]);
  assert.match(def, /capital = STATE_RHINELAND/);
  assert.match(def, /tier = kingdom/);
  assert.match(
    str(z["game/common/history/characters/90_ems_countries.txt"]),
    /birth_date = 1798\.1\.1/,
  );
  assert.match(
    str(z["game/common/history/countries/90_ems_countries.txt"]),
    /tier_3_tech/,
  );
  assert.match(
    str(z["game/localization/simp_chinese/ems_countries_l_simp_chinese.yml"]),
    /林清川/,
  );
  assert.match(
    str(z["game/localization/english/ems_countries_l_english.yml"]),
    /云海共和国/,
  );
  assert.ok(!a.files.some((n) => n.includes("Portrait_")));
  const flag = z["game/gfx/coat_of_arms/textured_emblems/te_ems_QZX.dds"];
  assert.equal(flag.length, 128 + 384 * 256 * 4);
  assert.deepEqual([...flag.slice(128, 132)], [10, 20, 90, 255]);
  try {
    setLocale("en-US");
    const b = await archive(restored, src, assignments(restored));
    assert.deepEqual(b.zip, a.zip);
  } finally {
    setLocale();
  }
});

test("空白地图可以单省建国，城市避让使用自定首都", () => {
  const m = new Model(hoi, 0);
  create(m);
  paint(m, 9575);
  m.replace({ ...m.group, profile: { capital: 9575, city: "新莱茵城" } });
  const c = hoi.cityAtlas!.cities.find((c) => c.province === 9575)!;
  const plan = new CityLayer(hoi).plan(
    {
      left: c.x - 4,
      top: c.y - 4,
      scale: 80,
      width: 640,
      height: 640,
      wrap: false,
    },
    { ...m.view, zoom: 40, cityMode: "仅大城市" },
    0,
    [],
    [],
    1,
    [],
    [],
    m.groups,
    m.fill,
  );
  assert.ok(plan.marks.some((p) => p.label?.text === "新莱茵城"));
  const own = assignments(m);
  assert.equal(own.owners[9575], "QZX");
  assert.equal(own.owners[11531], hoi.starts[0].owners[11531]);
});
