import { setLocale } from "../src/i18n";
import fs from "node:fs";
import assert from "node:assert/strict";
import test from "node:test";
import { unzipSync, zipSync } from "fflate";
import { Model } from "../src/model";
import { Typesetter } from "../src/shape";
import { decodeMap } from "../src/modules/hoi4";
import { heartsArchive } from "../src/modules/hoiArchive";
import { decodeVictoria } from "../src/modules/vic3";
import { assignments } from "../src/native";
import { archive, inspectArchive } from "../src/modules/vicArchive";
import { stateHistory } from "../src/modules/jomini";
const root = "src-tauri/resources/vic3/";
const src = JSON.parse(fs.readFileSync(root + "native.json", "utf8"));
const w = decodeVictoria(
  fs.readFileSync(root + "world.bin").buffer as ArrayBuffer,
);
const make = (m: Model) => archive(m, src, assignments(m));
const optionalPiece = (m: Model) =>
  m.editCounter(1, {
    id: 1,
    x: 1.51,
    y: 27.26,
    branch: "装甲兵",
    size: 65,
    color: "#274680",
    echelon: "师",
  });
const g = (m: Model, t: string) =>
  [...m.groups.values()].find((x) => x.tag === t)!;
const paint = (m: Model, p: string, tag: string) => {
  m.paint(w.vic!.ids.indexOf(p), "省份", g(m, tag).id);
  m.commit();
};
test("原版直解 ZIP • 单一州拆分、多国分治、颜色、名称、整州合并", async () => {
  const m = new Model(w, 1);
  paint(m, "xE0A0C0", "BEL");
  paint(m, "x904020", "FRA");
  paint(m, "xD080A0", "FRA");
  m.replace({ ...g(m, "BEL"), name: "低地联邦", color: "#199764" });
  m.replace({ ...g(m, "NET"), color: "#963cb0" });
  const a = await make(m);
  optionalPiece(m);
  assert.deepEqual((await make(m)).zip, a.zip, "维三兵棋不得改变原版文件");
  console.log(a.files);
  const raw = unzipSync(a.zip),
    state = "game/common/history/states/00_states.txt";
  const owners = (data: typeof raw) =>
    stateHistory(new TextDecoder().decode(data[state]))
      .find((r) => r.key === "STATE_RHINELAND")!
      .parts.map((x) => [x.owner, x.ids.length]);
  assert.deepEqual(owners(raw), [
    ["PRU", 2],
    ["BAV", 2],
    ["FRA", 2],
  ]);
  assert.ok(
    a.files.every((f) => f.startsWith("game/") && !f.includes("map_data/")),
  );
  assert.ok(
    new TextDecoder()
      .decode(
        raw["game/localization/simp_chinese/countries_l_simp_chinese.yml"],
      )
      .includes('BEL: "低地联邦"'),
  );
  assert.ok(a.files.includes("game/common/history/pops/00_west_europe.txt"));
  const other = new Model(w, 1);
  paint(other, "x11C021", "PRU");
  paint(other, "x707505", "PRU");
  const b = await make(other);
  console.log(b.files);
  assert.deepEqual(owners(unzipSync(b.zip)), [["PRU", 6]]);
  assert.notDeepEqual(a.zip, b.zip);
  assert.throws(() =>
    inspectArchive(zipSync({ "game/../fake.txt": new Uint8Array() }), {}, {}),
  );
});
test("未映射的领地阻止导出，映射后允许转交一国的最后一省", async () => {
  const m = new Model(w, 1);
  await assert.rejects(make(m), /没有可写入/);
  m.add("#ff2222");
  m.paint(w.vic!.ids.indexOf("xD080A0"), "省份", m.active);
  m.commit();
  assert.throws(() => assignments(m), /需要映射/);
  m.replace({ ...m.group, nativeTag: "BEL" });
  assert.ok((await make(m)).moves[0].includes("BEL"));
  paint(m, "xD001A0", "FRA");
  const result = await make(m);
  assert.match(result.receipt, /卢森堡 \(LUX\)/);
  assert.ok(result.moves.some((line) => line.includes("LUX → FRA")));
  const raw = unzipSync(result.zip);
  for (const [path, bytes] of Object.entries(raw)) {
    const script = new TextDecoder().decode(bytes).replace(/#.*/g, "");
    assert.doesNotMatch(script, /\b(?:c|region_state):LUX\b/, path);
  }
});
test("关闭加拿大开局色后 123 个附属国家均按本国色显示，宗主国改色和重开不变", () => {
  const m = new Model(w, 1),
    sub = w.vic!.subjects;
  m.view.canadaTint = false;
  assert.equal(Object.keys(sub).length, 123);
  assert.equal(w.vic!.decentralized.length, 158);
  const check = (a: Model) => {
    for (const key of Object.keys(sub)) {
      const group = g(a, key);
      assert.equal(
        a.displayed.get(group.id)!.color,
        w.countries[key].color,
        key,
      );
    }
  };
  check(m);
  for (const key of ["CHI", "RUS", "GBR", "NET"])
    m.replace({ ...g(m, key), color: "#0bdadd" });
  check(m);
  check(Model.open(w, m.document("full")));
  const tib = g(m, "TIB");
  m.replace({ ...tib, color: "#D09F21" });
  assert.equal(m.displayed.get(tib.id)!.color, "#D09F21");
  m.history(false);
  check(m);
  const d = m.document("full");
  Object.assign(
    d.groups.find((g) => g.tag === "FIN")!,
    { independent: true },
  );
  check(Model.open(w, d));
});
test("钢四两个书签 ZIP 支持单省、三国分州与整州，拒绝无变化项目", async () => {
  const root = "src-tauri/resources/hoi4/";
  const w = decodeMap(
    fs.readFileSync(root + "world.bin").buffer as ArrayBuffer,
  );
  const data = JSON.parse(fs.readFileSync(root + "native.json", "utf8"));
  for (const preset of [1, 2]) {
    const m = new Model(w, preset);
    const make = () => heartsArchive(m, data, assignments(m));
    await assert.rejects(make, /没有可写入/);
    const b = m.parts.get(9575)![0];
    m.paint(b, "省份", g(m, "FRA").id);
    m.commit();
    const partial = await make();
    const contents = unzipSync(partial.zip);
    const original = new TextDecoder().decode(
      contents["history/states/42-Rhineland.txt"],
    );
    const single = new TextDecoder().decode(
      contents["history/states/1082-EMS-42-FRA.txt"],
    );
    assert.match(single, /provinces = \{ 9575 \}/);
    assert.match(single, /9575 3/);
    assert.match(single, /9575\s*=\s*\{\s*bunker/);
    assert.doesNotMatch(original, /\b9575\b/);
    assert.doesNotMatch(single, /industrial_complex\s*=/);
    assert.match(original, /industrial_complex\s*=\s*3/);
    assert.match(partial.receipt, /新增文件/);
    const models = new TextDecoder().decode(contents["map/buildings.txt"]);
    assert.doesNotMatch(models, /\s$/, "钢四会把末尾空行解析成额外的建筑");
    assert.ok(models.includes("1082;supply_node;2912.00;"));
    assert.match(models, /1082;air_base;/);
    m.paint(m.parts.get(11435)![0], "省份", g(m, "BEL").id);
    m.commit();
    const multi = unzipSync((await make()).zip);
    const parts = Object.keys(multi)
      .filter((k) => k.startsWith("history/"))
      .map((k) => new TextDecoder().decode(multi[k]));
    assert.equal(parts.length, 3);
    for (const [key, n] of Object.entries({
      manpower: 3027739,
      steel: 50,
      aluminium: 14,
      coal: 14,
    })) {
      assert.equal(
        parts.reduce(
          (sum, text) =>
            sum + Number(text.match(new RegExp(key + "\\s*=\\s*(\\d+)"))?.[1]),
          0,
        ),
        n,
      );
    }
    m.paint(b, "州", g(m, "FRA").id);
    m.commit();
    const result = await make();
    optionalPiece(m);
    assert.deepEqual(
      (await make()).zip,
      result.zip,
      "钢四兵棋不得改变原版文件",
    );
    assert.deepEqual(result.files, ["history/states/42-Rhineland.txt"]);
    const text = new TextDecoder().decode(
      unzipSync(result.zip)[result.files[0]],
    );
    const date = preset === 1 ? "1936.1.1" : "1939.8.14";
    assert.ok(text.includes(date + " = { owner = FRA }"));
    assert.ok(result.receipt.includes(date));
    const nation = new Model(w, preset, "所有权");
    const lux = nation.start!.owners.indexOf("LUX");
    nation.paint(nation.parts.get(lux)![0], "州", g(nation, "BEL").id);
    nation.commit();
    const owners = assignments(nation);
    assert.ok(!owners.owners.includes("LUX"));
    const absorbed = await heartsArchive(nation, data, owners);
    assert.equal(absorbed.files.length, 1);
    assert.ok(
      new TextDecoder()
        .decode(unzipSync(absorbed.zip)[absorbed.files[0]])
        .includes(date + " = { owner = BEL }"),
    );
  }
});
test("英属北美五个标签独立着色，非加拿大属国、旧项目手工改色和原版 ZIP 互不干扰", async () => {
  const m = new Model(w, 1);
  const expected: Record<string, string> = {
    HBC: "#f19398",
    ONT: "#ed757c",
    QUE: "#ef868c",
    NBS: "#f2a0a5",
    NVS: "#ed7b81",
  };
  for (const c of m.groups.values())
    assert.equal(
      m.displayed.get(c.id)!.color,
      expected[c.tag] ?? c.color,
      c.tag,
    );
  const a = g(m, "ONT"),
    b = g(m, "QUE"),
    from = m.start!.owners;
  assert.equal(from.filter((t) => t === "CAN").length, 0);
  assert.equal(from.filter((t) => t === a.tag).length, 94);
  assert.equal(from.filter((t) => t === b.tag).length, 220);
  assert.deepEqual([a.color, b.color], ["#88485b", "#c28c56"]);
  m.view.canadaTint = false;
  assert.equal(m.displayed.get(a.id)?.color, a.color);
  m.view.canadaTint = true;
  assert.equal(m.displayed.get(a.id)?.color, expected.ONT);
  m.editSymbol(1, {
    id: 1,
    x: 2395,
    y: 940,
    angle: 17.5,
    size: 38,
    shape: "交战",
    color: "#893121",
  });
  await assert.rejects(make(m), /没有可写入/);
  m.replace({ ...b, color: "#0a5d61" });
  const old = Model.open(w, JSON.parse(JSON.stringify(m.document("full"))));
  assert.equal(old.displayed.get(b.id)?.color, "#0a5d61");
  assert.equal(old.displayed.get(a.id)?.color, expected.ONT);
  const { zip, files } = await make(old);
  const raw = unzipSync(zip);
  assert.equal(files.length, 1);
  const entries = new TextDecoder().decode(raw[files[0]]);
  assert.match(entries, /QUE\s*=\s*\{[^}]*color\s*=\s*\{ 10 93 97 \}/);
  assert.doesNotMatch(entries, /color = \{ 237 117 124 \}|893121|交战/);
});
test("开局翻译国名和标签，切换语言和重开项目保留所有已存文字", async () => {
  const hearts = decodeMap(
    fs.readFileSync("src-tauri/resources/hoi4/world.bin").buffer as ArrayBuffer,
  );
  const font = new Typesetter(
    fs.readFileSync("src-tauri/resources/hoi4/serif.ttf").buffer as ArrayBuffer,
  );
  const scenarios: [typeof w, number, string, string[]][] = [
    [hearts, 1, "GER", ["德国", "Germany", "德國"]],
    [hearts, 2, "ITA", ["意大利", "Italy", "義大利"]],
    [w, 1, "GBR", ["大不列颠", "Great Britain", "大不列顛"]],
  ];
  const languages = ["zh-CN", "en-US", "zh-TW"];
  try {
    for (const [world, preset, tag, names] of scenarios) {
      for (const [i, language] of languages.entries()) {
        setLocale(language);
        const m = new Model(world, preset);
        for (const group of m.groups.values()) {
          assert.equal(group.label.text, group.name);
          assert.ok(group.name.trim() && group.name !== group.tag);
          if (language === "en-US")
            assert.doesNotMatch(group.name, /\p{Script=Han}/u);
          assert.deepEqual(
            font.shape(group.name, 0.012).missing,
            [],
            group.name,
          );
        }
        assert.equal(g(m, tag).name, names[i]);
        if (world.vic) {
          paint(m, "xD001A0", "FRA");
          const result = await make(m);
          assert.ok(result.files.every((f) => !f.includes("localization/")));
          assert.equal(result.notes.length, 1);
        }
        const saved = structuredClone(m.document("full"));
        setLocale(languages[(i + 1) % 3]);
        assert.deepEqual(m.document("full"), saved);
        const reloaded = Model.open(world, saved);
        assert.deepEqual(reloaded.document("full").groups, saved.groups);
        assert.equal(reloaded.defaultCountryName(tag), names[i]);
        if (world.vic) {
          const a = g(reloaded, "ONT");
          reloaded.replace({
            ...a,
            name: "安大略",
            label: { ...a.label, text: "安大略" },
          });
          const doc = reloaded.document("full");
          const copy = Model.open(world, doc);
          assert.deepEqual(g(copy, "ONT"), g(reloaded, "ONT"));
          assert.ok(
            (await make(copy)).files.some((f) => f.includes("localization/")),
          );
        }
      }
    }
  } finally {
    setLocale();
  }
});
test("同一国家分给多个接收国，保留人口、建筑、无关外交与现有工程", async () => {
  const m = new Model(w, 1);
  const tags = ["NET", "TEX", "HBC", "LUX", "PRU", "PHI"];
  const counts = new Map<string, number>();
  for (const [p, owner] of m.start!.owners.entries()) {
    if (!tags.includes(owner)) continue;
    const n = counts.get(owner) ?? 0;
    counts.set(owner, n + 1);
    m.paint(m.parts.get(p)![0], "省份", g(m, n % 2 ? "BEL" : "FRA").id);
  }
  m.commit();
  const before = structuredClone(m.document("full"));
  const a = await make(m);
  assert.deepEqual(m.document("full"), before);
  for (const tag of tags) assert.ok(a.notes[0].includes(tag));
  assert.match(a.notes.join(" "), /DEI/);
  const raw = unzipSync(a.zip);
  const file = (name: string) =>
    new TextDecoder().decode(raw["game/common/history/" + name]);
  const pact = file("diplomacy/00_subject_relationships.txt");
  assert.match(pact, /c:GBR/);
  assert.doesNotMatch(pact, /c:(LUX|NET|HBC|PHI)\b/);
  assert.doesNotMatch(
    file("military_deployments/00_military_deployments.txt"),
    /c:(MEX|TEX)\b/,
  );
  assert.match(
    file("military_deployments/00_military_deployments.txt"),
    /c:BRZ/,
  );
  const history = stateHistory(file("states/00_states.txt"));
  const mapped = new Map(
    history.flatMap((s) =>
      s.parts.flatMap((b) => b.ids.map((id) => [id, b.owner] as const)),
    ),
  );
  const expected = assignments(m).owners;
  assert.equal(mapped.size, 40718);
  for (const [p, code] of w.vic!.ids.entries())
    if (w.kind[p] === 1) assert.equal(mapped.get(code), expected[p]);
});
test("语言只改变说明和预览，不修改工程、脚本或 ZIP 字节", async () => {
  const vic = new Model(w, 1);
  paint(vic, "xE0A0C0", "BEL");
  const root = "src-tauri/resources/hoi4/";
  const h = new Model(
    decodeMap(fs.readFileSync(root + "world.bin").buffer as ArrayBuffer),
    1,
  );
  const source = JSON.parse(fs.readFileSync(root + "native.json", "utf8"));
  h.paint(h.parts.get(h.w.state.indexOf(42))![0], "州", g(h, "FRA").id);
  h.commit();
  const run = () =>
    Promise.all([make(vic), heartsArchive(h, source, assignments(h))]);
  const before = [vic.document("full"), h.document("full")];
  const base = await run();
  try {
    for (const l of ["en-US", "zh-TW"]) {
      setLocale(l);
      const results = await run();
      for (const [i, result] of results.entries()) {
        assert.deepEqual(result.zip, base[i].zip);
        assert.notEqual(result.receipt, base[i].receipt);
        assert.ok(
          result.receipt.includes(i ? "Steam 27391996" : "Steam 27028128"),
        );
        assert.notEqual(result.summary, base[i].summary);
        assert.deepEqual([vic, h][i].document("full"), before[i]);
      }
    }
  } finally {
    setLocale();
  }
});
