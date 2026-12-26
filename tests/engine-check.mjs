// 只生成核对用的脚本副本，不能传入写入目录。用游戏的历史结算器读取分省所有权。
import fs from "node:fs";
import { createHash } from "node:crypto";
import assert from "node:assert/strict";
import path from "node:path";
import { Model } from "../src/model.ts";
import { assignments } from "../src/native.ts";
import { decodeVictoria } from "../src/modules/vic3.ts";
const pack = "src-tauri/resources/vic3/";
const w = decodeVictoria(fs.readFileSync(pack + "world.bin").buffer);
const base = process.argv[2],
  native = process.argv[3],
  logs = process.argv[4];
const sha = (b) => createHash("sha256").update(b).digest("hex");
const vanilla = !native || native === "-";
const folder =
  process.env.EMS_CHECK_OUTPUT ||
  ".local/engine-check/" + (vanilla ? "vanilla" : "export");
fs.mkdirSync(folder, { recursive: true });
const game = path.join(base, "game");
const src = fs.readFileSync(
  path.join(game, "common/history/global/00_global.txt"),
  "utf8",
);
const owners = w.starts[0].owners.slice(),
  ids = w.vic.ids;
if (!vanilla && native.endsWith(".ems")) {
  const project = Model.open(w, JSON.parse(fs.readFileSync(native, "utf8")));
  assignments(project).owners.forEach((tag, p) => (owners[p] = tag));
} else if (!vanilla) {
  const csv = fs
    .readFileSync(native + "/provinces.csv", "utf8")
    .trim()
    .split(/\r?\n/)
    .slice(1);
  const indices = new Map(ids.map((v, p) => [v, p]));
  assert.equal(csv.length, 40718);
  for (const row of csv) {
    const [id, region, key, tag] = row.split(","),
      p = indices.get(id);
    assert.equal(w.state[p], +region);
    assert.equal(w.vic.keys[region], key);
    owners[p] = tag;
  }
}
const special = new Set([
  "xE0A0C0",
  "xD0854D",
  "xD001A0",
  "xD080A0",
  "x904020",
  "xC1B963",
  "x5D7A68",
  "x11C021",
  "x707505",
  "xB031E0",
  "xB5403E",
  "x713C2F",
  "xB01101",
  "xE217B5",
  "x5CC6B6",
  "xFDFB3F",
  "x7543C8",
  "x826376",
  "x0D8236",
  "xFCDEED",
  "x89538D",
  "x5180A0",
  "x587297",
  ...JSON.parse(fs.readFileSync(".local/vic-audit.json"))
    .issues.filter((row) => row[4] !== row[5])
    .map((row) => row[1]),
]);
const tagged = [];
const expected = [];
let output = "\n";
const log = (s) => 'debug_log = "' + s + '"';
const test = (checks, key) => {
  expected.push(key);
  output +=
    "if = { limit = { " +
    checks +
    " } " +
    log(key) +
    " } else = { " +
    log("EMSMISMATCH " + key) +
    " }\n";
};
const condition = (p) => "p:" + ids[p] + ".state.owner = c:" + owners[p];
for (let p = 1; p < ids.length; p++) {
  if (w.kind[p] !== 1) continue;
  assert.match(owners[p], /^[A-Z0-9]{3}$/);
  tagged.push(p);
  if (special.has(ids[p]))
    test(condition(p), "EMSPROVINCE " + ids[p] + " " + owners[p]);
}
for (let i = 0; i < tagged.length; i += 64) {
  const chunk = tagged.slice(i, i + 64);
  test(chunk.map(condition).join("\n"), "EMSGROUP " + i + " " + chunk.length);
}
assert.equal(tagged.length, 40718);
const absent = [...new Set(w.starts[0].owners.filter(Boolean))].filter(
  (tag) => !owners.includes(tag),
);
for (const tag of absent)
  test("NOT = { exists = c:" + tag + " }", "EMSABSENT " + tag);
const first = tagged[0],
  other = tagged.find((p) => owners[p] !== owners[first]);
test(
  other
    ? "NOT = { p:" + ids[first] + ".state.owner = c:" + owners[other] + " }"
    : "NOT = { always = no }",
  "EMSNEGATIVE",
);
test("always = yes", "EMSFINISH");
output += (log("EMSBUFFER") + "\n").repeat(140);
const end = src.lastIndexOf("}");
const result = src.slice(0, end) + output + src.slice(end);
fs.writeFileSync(folder + "/00_global.txt", result);
const reference = tagged.map((p) => ids[p] + "," + owners[p]).join("\n");
fs.writeFileSync(folder + "/expected.csv", reference);
console.log("已生成维三开局核对脚本", folder, expected.length);
if (logs) {
  const s = fs.readFileSync(logs + "/debug.log", "utf8");
  const sys = fs.readFileSync(logs + "/system.log", "utf8");
  const err = fs.readFileSync(logs + "/error.log", "utf8");
  const revision = JSON.parse(fs.readFileSync(pack + "manifest.json")).revision;
  assert.ok(sys.includes(revision));
  const lines = s
    .split(/\r?\n/)
    .filter(
      (line) =>
        line.includes("common/history/global/00_global.txt:") &&
        line.includes("EMS") &&
        !line.includes("EMSBUFFER"),
    );
  const bad = lines.filter((l) => l.includes("EMSMISMATCH"));
  console.log("核查行数", lines.length, "不匹配", bad.length, bad.slice(0, 5));
  assert.equal(bad.length, 0);
  assert.ok(!err.includes("00_global.txt") && !err.includes("00_states.txt"));
  assert.deepEqual(
    lines.map((l) => l.slice(l.indexOf("EMS"))),
    expected,
  );
  const report = {
    revision,
    dataset: w.pack.id,
    scenario: vanilla ? "原版开局" : "原生数据覆盖测试",
    land: tagged.length,
    groups: Math.ceil(tagged.length / 64),
    samples: special.size,
    absent,
    errors: 0,
    expectedHash: sha(reference),
    scriptHash: sha(result),
    comparisonHash: sha(lines.join("\n")),
  };
  fs.writeFileSync(folder + "/result.json", JSON.stringify(report, null, 2));
  fs.writeFileSync(
    folder + "/result.txt",
    sys.split(/\r?\n/).slice(0, 2).join("\n") + "\n" + lines.join("\n") + "\n",
  );
  console.log(report);
}
