import { heartsNames, localizeCountries } from "./countryNames";
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import assert from "node:assert/strict";
import { makeCities } from "./cities";
import { fitCurves } from "./curves";
import { indexBlocks, type World } from "../src/model";
const input = process.argv[2] || process.env.EMS_HOI4;
const fontPath =
  process.argv[3] ||
  process.env.EMS_FONT ||
  ".tools/AnthropicSerifWebText-Full.ttf";
if (!input) throw Error("构建时请提供游戏源目录和完整版字体路径，见 README.md");
const config = JSON.parse(fs.readFileSync("scripts/hoi4.json", "utf8"));
const out = "src-tauri/resources/hoi4/";
fs.mkdirSync(out, { recursive: true });
fs.mkdirSync(".local", { recursive: true });
const hash = (b: Uint8Array) => createHash("sha256").update(b).digest("hex");
const font = fs.readFileSync(fontPath);
assert.equal(hash(font), config.fontHash, "完整版字体校验失败");
const source = path.resolve(".local/reference.index");
const job = spawnSync(
  "cargo",
  [
    "run",
    "--release",
    "--locked",
    "--manifest-path",
    "src-tauri/Cargo.toml",
    "--example",
    "map_source",
    "--",
    path.resolve(input),
    source,
  ],
  { stdio: "inherit" },
);
if (job.status !== 0) throw job.error || Error("未能构建源索引");
const raw = fs.readFileSync(source),
  size = raw.readUInt32LE();
assert.equal(hash(raw.subarray(0, -32)), raw.subarray(-32).toString("hex"));
const m = JSON.parse(raw.subarray(4, 4 + size).toString());
const raster = raw.subarray(4 + size, -32);
assert.equal(m.version, config.version);
assert.equal(m.key, config.source, "源文件与版本记录不匹配");
assert.deepEqual(m.config.dlc, config.dlc);
const mapping = createHash("sha256")
  .update(raster)
  .update(JSON.stringify([m.kind, m.state, m.fragments, m.wrap, m.starts]))
  .digest("hex");
assert.equal(
  mapping,
  config.mapping,
  "原图、分块或开局归属与旧版基准不同，不能沿用项目编号",
);
const world: World = {
  ...m,
  grid: new Uint16Array(raster.buffer, raster.byteOffset, m.w * m.h),
};
indexBlocks(world);
const { sparse, fixed, count, neighbors } = fitCurves(world);
const read = (p: string) =>
  fs.readFileSync(path.join(input, p), "utf8").replace(/^\uFEFF/, "");
// Unlanded and civil war tags cannot be reused by custom countries.
const reservedTags = fs
  .readdirSync(path.join(input, "common/country_tags"))
  .filter((file) => file.endsWith(".txt"))
  .flatMap((file) =>
    Array.from(
      read("common/country_tags/" + file).matchAll(
        /^[ \t]*([A-Z0-9]{3})\s*=/gm,
      ),
      (m) => m[1],
    ),
  )
  .sort();
assert.ok(
  Object.keys(world.countries).every((tag) => reservedTags.includes(tag)),
);
localizeCountries(
  world.countries,
  heartsNames(read),
  Object.keys(world.countries),
);
const special = read("map/adjacencies.csv")
  .split(/\r?\n/)
  .filter((l) => /^\d+;/.test(l))
  .map((l) => l.split(";").slice(0, 9));
assert.equal(special.length, m.adjacent);
world.curves = new Uint32Array(world.grid.length);
for (let i = 0; i < sparse.length; i += 2)
  world.curves[sparse[i]] = sparse[i + 1];
const { atlas: cityAtlas, names, stats } = makeCities(input, world, font);
console.log("城市记录复核", stats);
const id = "hoi4-27391996-" + mapping.slice(0, 16);
const pack = {
  format: 3,
  cityCount: stats.cities,
  id,
  source: m.key,
  mapping,
  legacy: config.legacy,
  steamBuild: config.steamBuild,
  scenarios: ["blank", "1936", "1939"],
  curves: sparse.length / 2 - fixed,
  locked: fixed,
  edges: count,
};
const header = Buffer.from(
  JSON.stringify({
    ...m,
    reservedTags,
    pack,
    neighbors,
    special,
    names,
    cityAtlas,
  }),
);
const padded = Buffer.alloc(Math.ceil(header.length / 4) * 4 + 4, 32);
padded.writeUInt32LE(padded.length - 4);
header.copy(padded, 4);
const payload = Buffer.concat([padded, raster, Buffer.from(sparse.buffer)]);
const stateDir = path.join(input, "history", "states");
const states = Object.fromEntries(
  fs
    .readdirSync(stateDir)
    .sort()
    .filter((f) => f.endsWith(".txt"))
    .map((f) => [f, fs.readFileSync(path.join(stateDir, f), "utf8")]),
);
const resources = {
  "native.json": Buffer.from(
    JSON.stringify({ states, buildings: read("map/buildings.txt") }),
  ),
  "world.bin": Buffer.concat([
    payload,
    createHash("sha256").update(payload).digest(),
  ]),
  "serif.ttf": font,
  "atlas.png": fs.readFileSync("assets/atlas.png"),
};
const manifest = {
  ...pack,
  module: "hoi4",
  version: m.version,
  config: m.config,
  dates: m.starts.map((s) => s.date),
  dimensions: [m.w, m.h],
  wrap: m.wrap,
  language: "zh-CN",
  inputs: [
    "map/provinces.bmp",
    "map/definition.csv",
    "map/adjacencies.csv",
    "history/states/*.txt",
    "map/buildings.txt",
    "common/countries",
    "common/country_tags",
    "history/countries",
    "localisation",
    "common/bookmarks",
    "map/terrain.bmp",
  ],
  cities: stats,
  cityLanguages: ["zh-CN", "zh-TW", "en"],
  font: {
    family: "Anthropic Serif CJK Extension",
    release: config.fontRelease,
    variant: "full",
  },
  resources: Object.entries(resources).map(([file, b]) => ({
    file,
    bytes: b.length,
    sha256: hash(b),
  })),
};
for (const [name, b] of Object.entries(resources))
  fs.writeFileSync(out + name, b);
fs.writeFileSync(
  out + "manifest.json",
  JSON.stringify(manifest, null, 2) + "\n",
);
console.log(
  "资源包完成",
  id,
  manifest.resources,
  "共享段",
  pack.curves,
  "锁定交汇",
  fixed,
  "邻接",
  neighbors.length,
  special.length,
  "地名",
  Object.keys(names).length,
);
