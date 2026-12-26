import fs from "node:fs";
import path from "node:path";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { PNG } from "pngjs";
import { decodeVictoria } from "../src/modules/vic3.ts";
const root = path.join(process.argv[2] || process.env.EMS_VIC3, "game");
const pack = process.argv[3] || "src-tauri/resources/vic3";
const manifest = JSON.parse(
  fs.readFileSync(path.join(pack, "manifest.json"), "utf8"),
);
const world = decodeVictoria(
  fs.readFileSync(path.join(pack, "world.bin")).buffer,
);
const hash = (b) => createHash("sha256").update(b).digest("hex");
for (const [file, digest] of Object.entries({
  ...manifest.inputs,
  ...manifest.politicalInputs,
})) {
  assert.equal(hash(fs.readFileSync(path.join(root, file))), digest, file);
}
const bmp = PNG.sync.read(
  fs.readFileSync(path.join(root, "map_data/provinces.png")),
);
assert.equal(bmp.width, world.w);
assert.equal(bmp.height, world.h);
const ids = world.vic.ids.map((x) => Number.parseInt(x.slice(1), 16));
let seam = 0;
for (let i = 0; i < world.grid.length; i++) {
  if (ids[world.grid[i]] !== bmp.data.readUInt32BE(i * 4) >>> 8)
    throw Error("原图色码不匹配 " + i);
  if (i % world.w === 0 && world.grid[i] !== world.grid[i + world.w - 1])
    seam++;
}
if (fs.existsSync(".local/engine-check/vanilla/expected.csv")) {
  const rows = fs
    .readFileSync(".local/engine-check/vanilla/expected.csv", "utf8")
    .trim()
    .split(/\r?\n/);
  assert.deepEqual(
    rows,
    world.vic.ids.flatMap((id, p) =>
      world.kind[p] === 1 ? [id + "," + world.starts[0].owners[p]] : [],
    ),
  );
  console.log(
    "原版输入文件",
    Object.keys(manifest.inputs).length +
      Object.keys(manifest.politicalInputs).length,
    "逐像素对照",
    bmp.width * bmp.height,
    "跨接缝异色行",
    seam,
    "引擎核对表逐项一致",
    rows.length,
  );
} else {
  console.log(
    "原版输入文件",
    Object.keys(manifest.inputs).length +
      Object.keys(manifest.politicalInputs).length,
    "逐像素对照",
    bmp.width * bmp.height,
    "跨接缝异色行",
    seam,
  );
}
