import fs from "node:fs";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
const dir = process.argv[2] || "src-tauri/resources/hoi4";
const baseline = JSON.parse(fs.readFileSync("scripts/hoi4.json", "utf8"));
const pack = JSON.parse(fs.readFileSync(dir + "/manifest.json", "utf8"));
assert.equal(pack.format, 3);
assert.equal(pack.cityCount, pack.cities.cities);
assert.equal(pack.cities.major, 224);
assert.deepEqual(pack.cityLanguages, ["zh-CN", "zh-TW", "en"]);
assert.equal(pack.source, baseline.source);
assert.equal(pack.mapping, baseline.mapping);
assert.deepEqual(fs.readdirSync(dir).sort(), [
  "atlas.png",
  "manifest.json",
  "native.json",
  "serif.ttf",
  "world.bin",
]);
assert.deepEqual(pack.resources.map((a) => a.file).sort(), [
  "atlas.png",
  "native.json",
  "serif.ttf",
  "world.bin",
]);
for (const { file, bytes, sha256 } of pack.resources) {
  const b = fs.readFileSync(dir + "/" + file);
  assert.equal(b.length, bytes);
  assert.equal(createHash("sha256").update(b).digest("hex"), sha256);
  if (file === "serif.ttf") assert.equal(sha256, baseline.fontHash);
}
console.log("已验证内置资源", pack.id, pack.font.release);
const path = dir + "/../vic3/";
const v = JSON.parse(fs.readFileSync(path + "manifest.json", "utf8"));
assert.equal(v.format, 4);
assert.equal(v.id, "vic3-27028128-7890b13deae9cffd");
assert.equal(
  v.source,
  "296375a64c5ccabedc1fc6e9520ebdeab603f05b32d3089c948525d005f595fb",
);
assert.equal(v.font.sha256, baseline.fontHash);
assert.equal(v.cityCount, 3046);
assert.deepEqual(v.cityLanguages, pack.cityLanguages);
assert.equal(v.cities.major, 86);
assert.equal(v.summary.land, 40718);
assert.deepEqual(v.dates, [[1836, 1, 1]]);
assert.deepEqual(v.resources.map((a) => a.file).sort(), [
  "native.json",
  "victoria.png",
  "world.bin",
]);
for (const { file, bytes, sha256 } of v.resources) {
  const b = fs.readFileSync(path + file);
  assert.equal(b.length, bytes);
  assert.equal(createHash("sha256").update(b).digest("hex"), sha256);
}
console.log("已验证内置资源", v.id, v.version);
