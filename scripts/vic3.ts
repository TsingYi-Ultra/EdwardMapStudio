import { localizeCountries } from "./countryNames";
import fs from "node:fs";
import path from "node:path";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { PNG } from "pngjs";
import { blocks, body, code, codes, stateHistory } from "../src/modules/jomini";
import { cell, type World, type City, type CityAtlas } from "../src/model";
import { visibleCell } from "../src/contour";
import { fitCurves } from "./curves";
import { fontAtlas } from "./fontAtlas";
const root = process.argv[2] || process.env.EMS_VIC3;
if (!root) throw Error("请提供维多利亚 3 安装根目录");
const dir = path.join(root, "game"),
  out = "src-tauri/resources/vic3/";
const hash = (b: Buffer | string) =>
  createHash("sha256").update(b).digest("hex");
const inputs: Record<string, string> = {};
function data(file: string) {
  const b = fs.readFileSync(path.join(dir, file));
  inputs[file] = hash(b);
  return b;
}
const read = (file: string) =>
  data(file)
    .toString("utf8")
    .replace(/^\uFEFF/, "");
const list = (folder: string) =>
  fs
    .readdirSync(path.join(dir, folder))
    .filter((f) => f.endsWith(".txt"))
    .sort();
const revision = read("../caligula_rev.txt").trim();
assert.equal(read("../caligula_branch.txt").trim(), "release/1.15.3");
assert.equal(revision, "95a042d0b25a664a55c2d2e8e3675742945b0e2d");
const date = read("common/defines/00_defines.txt")
  .match(/\bSTART_DATE\s*=\s*"([0-9.]+)"/)![1]
  .split(".")
  .map(Number);
assert.deepEqual(date, [1836, 1, 1]);
const base = read("map_data/default.map");
assert.match(base, /wrap_x\s*=\s*yes/);
const water = (key: string) =>
  new Set(
    codes(
      body(
        base,
        blocks(base).find((b) => b.key === key)!,
      ),
    ),
  );
const sea = water("sea_starts"),
  lakes = water("lakes");
const terrain = new Map(
  Array.from(
    read("map_data/province_terrains.txt").matchAll(
      /(x[0-9a-f]{6})\s*=\s*"(\w+)"/gi,
    ),
    (m) => [codes(m[1])[0], m[2]],
  ),
);
const special = read("map_data/adjacencies.csv")
  .split(/\r?\n/)
  .slice(1)
  .filter((l) => /^x/i.test(l))
  .map((s) => s.split(";"));
const img = PNG.sync.read(data("map_data/provinces.png"));
const { width: w, height: h } = img;
assert.equal(w, 8192);
assert.equal(h, 3616);
const grid = new Uint16Array(w * h);
const colorIndex = new Uint16Array(1 << 24);
const ids = [""],
  state = [0],
  kind = [0],
  areas = [0];
for (let i = 0, j = 0; i < grid.length; i++, j += 4) {
  const rgb = (img.data[j] << 16) | (img.data[j + 1] << 8) | img.data[j + 2];
  let p = colorIndex[rgb];
  if (!p) {
    p = ids.length;
    assert.ok(p < 65534);
    const c = code(rgb);
    colorIndex[rgb] = p;
    ids.push(c);
    state.push(0);
    areas.push(0);
    kind.push(lakes.has(c) ? 3 : sea.has(c) ? 2 : 1);
  }
  grid[i] = p;
  areas[p]++;
}
const pid = (id: string) => colorIndex[parseInt(id.slice(1), 16)];
const get = (s: string, k: string) =>
  s.match(new RegExp("\\b" + k + '\\s*=\\s*"?([a-z0-9_]+)', "i"))?.[1] || "";
const issues: any[] = [];
const keyNames: Record<number, string> = {},
  sid = new Map<string, number>();
const regions: Record<string, string> = {};

const groups: Record<number, Record<string, string>> = {};
let count = 0;
for (const file of list("map_data/state_regions")) {
  const src = (regions[file] = read("map_data/state_regions/" + file));
  for (const b of blocks(src)) {
    const text = body(src, b),
      n = +get(text, "id");
    assert.ok(n && !keyNames[n], b.key);
    keyNames[n] = b.key;
    sid.set(b.key, n);
    const prov = b.children.find((x) => x.key === "provinces")!;
    for (const id of codes(body(src, prov))) {
      const p = pid(id);
      count++;
      if (!p) {
        issues.push(["无对应色块", id, b.key]);
        continue;
      }
      if (state[p] && state[p] !== n) issues.push(["州重复", id, state[p], n]);
      state[p] = n;
      if (file === "99_seas.txt" && kind[p] !== 2)
        issues.push(["海区", id, kind[p]]);
    }
    groups[n] = {};
    for (const k of ["city", "port", "farm", "mine", "wood"]) {
      const val = get(text, k);
      if (val) groups[n][k] = codes(val)[0];
    }
  }
}
for (const id of ids.slice(1)) {
  const p = pid(id),
    type = terrain.get(id);
  if (!type || kind[p] !== (type === "lakes" ? 3 : type === "ocean" ? 2 : 1))
    issues.push(["地形", id, kind[p], type]);
  if (!state[p] && kind[p] === 1) issues.push(["未分州", id, areas[p]]);
}
const history = read("common/history/states/00_states.txt");
const polities = stateHistory(history);
const owners = ids.map(() => "");
let split = 0,
  parts = 0;
for (const r of polities) {
  const n = sid.get(r.key);
  if (!n) issues.push(["未知州", r.key]);
  if (r.parts.length > 1) split++;
  for (const part of r.parts) {
    parts++;
    for (const id of part.ids) {
      const p = pid(id);
      assert.ok(p && state[p] === n && kind[p] === 1, "归属越界 " + id);
      if (owners[p])
        issues.push(["重复声明", id, r.key, state[p], part.owner, owners[p]]);
      owners[p] = part.owner;
    }
  }
}
const unowned = ids.filter((c, i) => kind[i] === 1 && !owners[i]);
console.log(
  "原图",
  w,
  h,
  ids.length - 1,
  kind.filter((n) => n === 1).length,
  sea.size,
  lakes.size,
  "州",
  sid.size,
  "归属",
  polities.length,
  parts,
  split,
  "未归属",
  unowned.length,
  "异常",
  issues.length,
  issues.slice(0, 8),
);
function loc(lang: string) {
  const dict = new Map<string, string>();
  for (const k of [
    "countries",
    "hub_names",
    "dynamic_state_and_hub_names",
    "map/states",
    "map/strategic_regions",
  ]) {
    const s = read("localization/" + lang + "/" + k + "_l_" + lang + ".yml");
    for (const m of s.matchAll(/^\s*([A-Za-z0-9_]+):\d*\s*"([^"]*)"/gm))
      dict.set(m[1], m[2].trim().normalize("NFC"));
  }
  return (k: string) => {
    let s = dict.get(k) || "";
    for (let i = 0; i < 5 && s.includes("$"); i++)
      s = s.replace(/\$([a-z0-9_]+)\$/gi, (_, v) => dict.get(v) || "");
    return s;
  };
}
const zh = loc("simp_chinese"),
  en = loc("english");
const states: World["states"] = {};
for (const [k, id] of sid)
  states[id] = {
    name: zh(k) || en(k) || "州区 " + id,
    impassable: false,
    link: 0,
  };
function color(s: string) {
  const m = s.match(/\bcolor\s*=\s*(hsv360|hsv|rgb)?\s*\{([^}]+)\}/);
  if (!m) throw Error(s.slice(0, 100));
  let [r, g, b] = m[2].trim().split(/\s+/).map(Number);
  if (m[1]?.startsWith("hsv")) {
    const [h, s, v] =
      m[1] === "hsv360" ? [r / 360, g / 100, b / 100] : [r, g, b];
    const channel = (n: number) => {
      const k = (n + h * 6) % 6;
      return 255 * v * (1 - s * Math.max(0, Math.min(k, 4 - k, 1)));
    };
    [r, g, b] = [channel(5), channel(3), channel(1)];
  }
  return (
    "#" +
    [r, g, b]
      .map((x) => {
        assert.ok(x >= 0 && x <= 255, m[0]);
        return Math.round(x).toString(16).padStart(2, "0");
      })
      .join("")
  );
}
const countries: World["countries"] = {};
const dyn: Record<string, string> = {
  ONT: "dyn_c_upper_canada",
  QUE: "dyn_c_lower_canada",
  CHI: "dyn_c_great_qing",
  TUR: "dyn_c_ottoman_empire",
  BIC: "dyn_c_east_india_company",
  JAP: "dyn_c_tokugawa_shogunate",
  KOR: "dyn_c_korea_joseon",
  USA: "dyn_c_united_states",
};
const countryScript = read(
  "common/dynamic_country_names/00_dynamic_country_names.txt",
);
const dynamicColors = read("common/dynamic_country_map_colors/00_default.txt");
const namedColors = read("common/named_colors/00_country_colors.txt").replace(
  /=\s*rgb\s*\{/g,
  "= {",
);
const laws = (file: string) =>
  read("common/history/countries/" + file + ".txt");
const japan = laws("jap - japan"),
  korea = laws("kor - korea");
assert.ok(
  japan.includes("law_type:law_monarchy") &&
    japan.includes("law_type:law_bakufu"),
);
assert.ok(
  korea.includes("law_type:law_monarchy") &&
    !korea.includes("KOR_korean_empire_declared"),
);
assert.ok(laws("usa - usa").includes("Presidential Republic"));
assert.ok(countryScript.includes("game_date < 1836.1.2"));
function openingColor(rule: string) {
  const group = blocks(dynamicColors).find((x) => x.key === rule)!;
  const key = get(body(dynamicColors, group), "color");
  const entry = blocks(namedColors)[0].children.find((b) => b.key === key)!;
  const values = body(namedColors, entry).trim().split(/\s+/).map(Number);
  assert.ok(values.length === 3 && values.every((n) => n >= 0 && n <= 1));
  return color(
    "color = { " + values.map((n) => Math.round(n * 255)).join(" ") + " }",
  );
}
const reservedTags: string[] = [];
for (const f of list("common/country_definitions")) {
  const src = read("common/country_definitions/" + f);
  for (const b of blocks(src)) {
    const t = body(src, b),
      tag = b.key;
    reservedTags.push(tag);
    if (/dynamic_country_definition\s*=\s*yes/.test(t) && !t.includes("color"))
      continue;
    const key = dyn[tag] && countryScript.includes(dyn[tag]) ? dyn[tag] : tag;
    countries[tag] = {
      name: zh(key) || zh(tag) || en(tag) || tag,
      color: color(t),
      capital: sid.get(get(t, "capital")),
      category: get(t, "country_type"),
      cultures:
        t
          .replace(/#.*/g, "")
          .match(/\bcultures\s*=\s*\{([^}]*)\}/)?.[1]
          .match(/\w+/g) ?? [],
    };
  }
}
countries.JAP.color = openingColor("japanese_shogunate");
countries.KOR.color = openingColor("korea_monarchy_blue");
const tags = [...new Set(owners.filter(Boolean))].sort();
localizeCountries(countries, (tag) => en(dyn[tag] || tag) || en(tag), tags);
console.log(
  "国家",
  tags.length,
  "缺失",
  tags.filter((t) => !countries[t]),
  "名称",
  tags
    .filter((t) => countries[t]?.name === t || countries[t]?.name.includes("["))
    .slice(0, 12),
);
// 使用本版战略地区的州清单和城市所在省的开局国家，不对整个混合州作归属推断。
const africa = new Set<string>(),
  americas = new Set<string>();
const majorAfrica = new Set([
  "STATE_LOWER_EGYPT",
  "STATE_MARRAKECH",
  "STATE_ALGIERS",
  "STATE_TUNISIA",
  "STATE_TRIPOLI",
  "STATE_ZANZIBAR",
  "STATE_CAPE_COLONY",
]);
const minorAmerican = (owner: string) =>
  countries[owner]?.category === "decentralized" ||
  ["SEQ", "IQU", "MKT"].includes(owner);
let africanMinor = 0,
  americanMinor = 0;
const strategic: Record<string, string[]> = {};
for (const f of list("common/strategic_regions")) {
  const src = read("common/strategic_regions/" + f);
  for (const b of blocks(src)) {
    const set = b.children.find((c) => c.key === "states");
    if (set) {
      strategic[b.key] = body(src, set).match(/STATE_[A-Z0-9_]+/g) ?? [];
      for (const key of strategic[b.key]) {
        if (f.startsWith("african_")) africa.add(key);
        if (/^(north|south)_america_/.test(f)) americas.add(key);
      }
    }
  }
}
const config = {
  dlc: fs.readdirSync(path.join(dir, "dlc")).sort(),
  mods: [],
  last: "1836.1.1",
};
const hubList: any[] = [],
  missing: any[] = [];
const map = {
  w,
  h,
  grid,
  kind,
  state,
  states,
  countries,
  wrap: true,
  version: "1.15.3",
  starts: [{ date, owners, controls: owners }],
  config,
  notes: [],
  adjacent: special.length,
  shore: 0,
} as unknown as World;
for (const k of ["city", "port", "farm", "mine", "wood"]) {
  const raw = read(
    "gfx/map/map_object_data/generated_map_object_locators_" + k + ".txt",
  );
  const locators = new Map(
    Array.from(
      raw.matchAll(
        /\bid\s*=\s*(\d+)\s+position\s*=\s*\{\s*([\d.-]+)\s+[\d.-]+\s+([\d.-]+)/g,
      ),
      (m) => [+m[1], [+m[2], h - Number(m[3])]],
    ),
  );
  const accuracy = [0, 0, 0, 0];
  for (const [key, n] of sid) {
    const id = groups[n][k];
    if (!id) continue;
    const p = pid(id),
      name = "HUB_NAME_" + key + "_" + k;
    const [x, y] = locators.get(n) || [-1, -1];
    const z = zh(name),
      e = en(name);
    const item = {
      id: "hub-" + n + "-" + k,
      n,
      k,
      province: p,
      ref: id,
      x,
      y,
      zh: z,
      en: e,
    };
    if (
      !z ||
      !e ||
      !p ||
      !z.match(/\p{Script=Han}/u) ||
      /\[|\$|#|@/.test(z + e) ||
      state[p] !== n ||
      kind[p] !== 1
    ) {
      missing.push(item);
      continue;
    }
    if (grid[cell(map, x, y)] === p) accuracy[0]++;
    if (grid[cell(map, x, h - y)] === p) accuracy[1]++;
    if (grid[cell(map, x, y - 1)] === p) accuracy[2]++;
    if (x < 0) accuracy[3]++;
    hubList.push(item);
  }
  console.log(k, locators.size, accuracy);
}
const dup = hubList.filter((c, i) =>
  hubList
    .slice(0, i)
    .some((b) => b.n === c.n && (b.zh === c.zh || b.en === c.en)),
);
console.log(
  "城市源",
  hubList.length,
  "名称或省份待核",
  missing.length,
  "同州同名",
  dup.length,
);
fs.mkdirSync(".local", { recursive: true });
const report = {
  issues,
  unowned,
  missing,
  dup,
  hubList,
  countries,
  keyNames,
  owners: Object.fromEntries(ids.map((id, p) => [id, owners[p]])),
};
fs.writeFileSync(".local/vic-probe.json", JSON.stringify(report));
if (process.argv.includes("--probe")) process.exit(0);
assert.equal(issues.filter((i) => i[0] !== "重复声明").length, 0);
assert.equal(unowned.length, 0);
assert.equal(ids.length, 40876);
assert.equal(sid.size, 782);
assert.equal(parts, 1156);
assert.ok(tags.every((t) => countries[t]));
for (const row of special)
  for (const id of row.slice(0, 2)) assert.ok(pid(id), id);
const { sparse, fixed, count: edges, neighbors } = fitCurves(map);
map.curves = new Uint32Array(grid.length);
for (let i = 0; i < sparse.length; i += 2)
  map.curves[sparse[i]] = sparse[i + 1];
const curated = JSON.parse(fs.readFileSync("scripts/vic3-majors.json", "utf8"));
let oldMajor = 0;
const cities: City[] = [],
  used = new Set<number>();
const situated = (p: number, x: number, y: number) =>
  grid[cell(map, x, y)] === p && grid[visibleCell(map, x, y)] === p;
const sites = hubList.filter(
  (c) => c.en !== "NAME" && c.id !== "hub-1003-mine" && c.id !== "hub-174-wood",
);
const need = new Map(
  sites
    .filter((c) => !situated(c.province, c.x, c.y))
    .map((c) => [c.province, [] as number[]]),
);
for (let i = 0; i < grid.length; i++) need.get(grid[i])?.push(i);
const moved: any[] = [];
for (const c of sites) {
  const { n, k, province: p } = c;
  let x = c.x,
    y = c.y;
  if (!situated(p, x, y) || used.has(cell(map, x, y))) {
    const spots = need.get(p)!;
    assert.ok(spots?.length, c.id);
    const cx =
      x < 0 ? spots.reduce((a, i) => a + (i % w) + 0.5, 0) / spots.length : x;
    const cy =
      y < 0
        ? spots.reduce((a, i) => a + Math.floor(i / w) + 0.5, 0) / spots.length
        : y;
    let best = Infinity;
    for (const i of spots) {
      if (used.has(i)) continue;
      const a = (i % w) + 0.5,
        b = Math.floor(i / w) + 0.5,
        dx = Math.abs(a - cx);
      const rim = [-1, 1, -w, w].filter((d) => grid[i + d] !== p).length;
      const dist = Math.hypot(Math.min(dx, w - dx), b - cy) + rim * 1.35;
      if (dist < best && situated(p, a, b)) {
        best = dist;
        x = a;
        y = b;
      }
    }
    assert.ok(Number.isFinite(best), c.id);
    moved.push([c.id, c.ref, c.zh, c.x, c.y, x, y]);
  }
  const key = keyNames[n];
  const inAfrica = africa.has(key) && !majorAfrica.has(key);
  const native = americas.has(key) && minorAmerican(owners[p]);
  const eligible = k === "city" && !inAfrica && !native;
  if (eligible) oldMajor++;
  const major = Object.hasOwn(curated, c.id);
  if (major) {
    assert.ok(eligible);
    assert.deepEqual(curated[c.id].slice(0, 2), [c.zh, c.en]);
  }
  if (k === "city" && inAfrica) africanMinor++;
  if (k === "city" && native) americanMinor++;
  const score = major
    ? countries[owners[p]]?.capital === n
      ? 30
      : 10
    : k === "port"
      ? 5
      : 1;
  assert.ok(situated(p, x, y) && !used.has(cell(map, x, y)), c.id);
  used.add(cell(map, x, y));
  cities.push({
    id: c.id,
    province: p,
    zh: c.zh,
    en: c.en,
    major,
    points: score,
    x,
    y,
    anchor: x === c.x && y === c.y ? "locator" : "interior",
  });
}
assert.equal(cities.filter((c) => c.major).length, Object.keys(curated).length);
assert.equal(oldMajor, 577);
const font = fs.readFileSync("src-tauri/resources/hoi4/serif.ttf");
const atlas = fontAtlas(cities, font, "vic3");
const names: Record<number, string> = {};
for (const c of cities)
  names[c.province] =
    (names[c.province] ? names[c.province] + "、" : "") + c.zh;
const stats = {
  oldMajor,
  africanMinor,
  americanMinor,
  majorAfrica: [...majorAfrica],
  count: cities.length,
  major: cities.filter((c) => c.major).length,
  locator: cities.length - moved.length,
  adjusted: moved.length,
  missing: missing.length,
  unique: Object.keys(names).length,
  runs: Object.keys(atlas.runs).length,
};
const source = hash(JSON.stringify(inputs));
const mapping = hash(
  JSON.stringify([
    ids,
    keyNames,
    hash(Buffer.from(grid.buffer)),
    state,
    owners,
  ]),
);
const pack = {
  format: 4,
  id: "vic3-27028128-" + mapping.slice(0, 16),
  source,
  mapping,
  legacy: [],
  steamBuild: "27028128",
  scenarios: ["blank", "1836"],
  curves: sparse.length / 2 - fixed,
  locked: fixed,
  edges,
  cityCount: cities.length,
};
const { grid: _, curves: __, ...meta } = map;
const originalInputs = { ...inputs };
const files: Record<string, string> = {};
for (const folder of [
  "common/country_definitions",
  "common/named_colors",
  "common/dynamic_country_map_colors",
  "common/country_types",
  "common/subject_types",
  "common/history/ai",
  "common/history/characters",
  "common/history/diplomacy",
  "common/history/governments",
  "common/history/lobbies",
  "common/history/military_deployments",
  "common/history/military_formations",
  "common/history/population",
  "common/history/power_blocs",
  "common/history/pops",
  "common/history/buildings",
  "common/history/countries",
  "common/history/diplomatic_plays",
  "common/history/global",
  "common/history/production_methods",
  "common/history/trade",
  "common/history/treaties",
]) {
  for (const f of list(folder)) {
    const file = folder + "/" + f,
      src = data(file).toString("utf8");
    files["game/" + file] = src;
  }
}
for (const lang of ["simp_chinese", "english"]) {
  const name = "localization/" + lang + "/countries_l_" + lang + ".yml";
  files["game/" + name] = data(name).toString("utf8");
}
const rule = "game/common/subject_types/00_subject_types.txt",
  countryRule = "game/common/country_types/00_country_types.txt";
const types = new Map(
  blocks(files[rule]).map((b) => [
    b.key.replace(/^subject_type_/, ""),
    get(body(files[rule], b), "use_overlord_map_color") === "yes",
  ]),
);
const subjects: Record<
  string,
  { overlord: string; type: string; sharesColor: boolean }
> = {};
for (const [f, txt] of Object.entries(files)) {
  if (!txt.includes("create_diplomatic_pact")) continue;
  for (const root of blocks(txt))
    for (const c of root.children)
      for (const pact of c.children.filter(
        (b) => b.key === "create_diplomatic_pact",
      )) {
        const rel = body(txt, pact),
          type = get(rel, "type");
        if (!types.has(type)) continue;
        const overlord = c.key.slice(2),
          tag = rel.match(/country\s*=\s*c:(\w+)/)![1];
        assert.ok(
          tags.includes(overlord) &&
            tags.includes(tag) &&
            (!subjects[tag] ||
              (subjects[tag].overlord === overlord &&
                subjects[tag].type === type)),
          [f, tag, overlord, type].join(" "),
        );
        subjects[tag] = { overlord, type, sharesColor: types.get(type)! };
      }
}
console.log(
  "附属关系",
  Object.keys(subjects).length,
  [...types].map(([type, shares]) => [
    type,
    shares,
    Object.values(subjects).filter((a) => a.type === type).length,
  ]),
);
const tribal = body(
  files[countryRule],
  blocks(files[countryRule]).find((b) => b.key === "decentralized")!,
);
assert.ok(
  get(tribal, "is_colonizable") === "yes" &&
    get(tribal, "has_politics") === "no" &&
    get(tribal, "has_economy") === "no",
);
assert.equal(types.size, 9);
assert.ok(Object.keys(subjects).length >= 120);
// 原版选国图在该区域使用英国色。色阶为制图取值，保留本国原始定义供导出使用。
const canada = { HBC: 0.42, ONT: 0.26, QUE: 0.35, NBS: 0.49, NVS: 0.29 };
for (const tag of Object.keys(canada)) {
  const rel = subjects[tag];
  assert.ok(
    tags.includes(tag) &&
      rel?.sharesColor &&
      rel.overlord === "GBR" &&
      rel.type === (tag === "HBC" ? "chartered_company" : "colony"),
    "英属北美开局关系不符 " + tag,
  );
}
assert.ok(!tags.includes("CAN"));
const vic = {
  canada,
  ids,
  keys: keyNames,
  strategic,
  subjects,
  decentralized: tags.filter((t) => countries[t].category === "decentralized"),
};
const header = Buffer.from(
  JSON.stringify({
    ...meta,
    reservedTags: reservedTags.sort(),
    key: source,
    pack,
    names,
    special,
    neighbors,
    cityAtlas: atlas,
    vic,
    notes: [
      "原版 1836 年 1 月 1 日，按分省建州记录生成。外交关系和是否并入不改变归属。",
      "重复列出的省份按文件内最后一条建州记录处理。",
      "地名优先采用渲染定位点，偏离所属省份或缺少坐标时采用省内陆格。",
      "非洲战略区保留七处大城市，美洲原住民政体的聚落按小城市显示。选择「所有城市」后放大可查看。",
    ],
  }),
);
const padded = Buffer.alloc(Math.ceil(header.length / 4) * 4 + 4, 32);
padded.writeUInt32LE(padded.length - 4);
header.copy(padded, 4);
const payload = Buffer.concat([
  padded,
  Buffer.from(grid.buffer),
  Buffer.from(sparse.buffer),
]);
const resources = {
  "world.bin": Buffer.concat([
    payload,
    createHash("sha256").update(payload).digest(),
  ]),
  "victoria.png": fs.readFileSync("assets/victoria.png"),
  "native.json": Buffer.from(
    JSON.stringify({
      history,
      regions,
      files,
      digests: inputs,
      revision,
      config,
      dyn,
    }),
  ),
};
const summary = {
  provinces: ids.length - 1,
  land: kind.filter((x) => x === 1).length,
  sea: sea.size,
  lakes: lakes.size,
  regions: sid.size,
  landRegions: polities.length,
  parts,
  split,
  tags: tags.length,
  decentralized: tags.filter((t) => countries[t]?.category === "decentralized")
    .length,
  unassigned: unowned.length,
  duplicate: issues.length,
  conflicts: new Set(issues.filter((i) => i[4] !== i[5]).map((i) => i[1])).size,
  special: special.length,
  neighbors: neighbors.length,
};
const manifest = {
  canada,
  ...pack,
  module: "vic3",
  version: map.version,
  revision,
  dimensions: [w, h],
  wrap: true,
  dates: [date],
  config,
  inputs: originalInputs,
  politicalInputs: Object.fromEntries(
    Object.entries(inputs).filter(([k]) => !(k in originalInputs)),
  ),
  relationships: Object.keys(subjects).length,
  summary,
  cities: stats,
  cityLanguages: ["zh-CN", "zh-TW", "en"],
  font: { shared: "hoi4/serif.ttf", sha256: hash(font) },
  resources: Object.entries(resources).map(([file, b]) => ({
    file,
    bytes: b.length,
    sha256: hash(b),
  })),
};
fs.mkdirSync(out, { recursive: true });
for (const [file, b] of Object.entries(resources))
  fs.writeFileSync(out + file, b);
fs.writeFileSync(
  out + "manifest.json",
  JSON.stringify(manifest, null, 2) + "\n",
);
fs.writeFileSync(
  ".local/vic-audit.json",
  JSON.stringify({ summary, stats, moved, issues, missing, dup, cities }),
);
console.log("就绪", pack.id, summary, stats, manifest.resources[0]);
