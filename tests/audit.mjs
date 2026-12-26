// 针对本机原版 1.20.2.1 的只读复核。整个脚本独立于渲染器和 Rust 位图读取实现。
import fs from "node:fs";
import assert from "node:assert/strict";
import path from "node:path";
import * as hb from "harfbuzzjs";
const root = process.argv[2];
if (!root) throw Error("请在命令行提供本机游戏目录");
const bytes = fs.readFileSync("src-tauri/resources/hoi4/world.bin");
const n = bytes.readUInt32LE(),
  m = JSON.parse(bytes.subarray(4, n + 4)),
  grid = new Uint16Array(bytes.buffer, bytes.byteOffset + 4 + n, m.w * m.h);
const bmp = fs.readFileSync(path.join(root, "map/provinces.bmp")),
  offset = bmp.readUInt32LE(10);
assert.equal(bmp.readInt32LE(22), m.h);
assert.equal(bmp.readInt32LE(18), m.w);
assert.equal(bmp.readUInt16LE(28), 24);
const rgb = [],
  kind = [];
for (const line of fs
  .readFileSync(path.join(root, "map/definition.csv"), "utf8")
  .trim()
  .split(/\r?\n/)) {
  const [id, r, g, b, t] = line.split(";");
  rgb[+id] = +r * 65536 + g * 256 + +b;
  kind[+id] = t;
}
const counts = new Uint32Array(m.kind.length),
  blocks = grid.slice(),
  islandIds = new Set(),
  origin = m.kind.map((_, i) => i);
for (const [id, runs] of m.fragments) {
  islandIds.add(id);
  const block = origin.length;
  origin.push(id);
  for (const [a, b] of runs) blocks.fill(block, a, b);
}
let land = 0,
  water = 0,
  seam = 0;
for (let i = 0; i < grid.length; i++) {
  const x = i % m.w,
    y = Math.floor(i / m.w),
    p = offset + 3 * ((m.h - y - 1) * m.w + x),
    id = grid[i];
  if (bmp.readUIntLE(p, 3) !== rgb[id] || origin[blocks[i]] !== id)
    throw Error("原图与索引不一致 " + x + "，" + y);
  if (m.kind[id] === 1) {
    land++;
    counts[id]++;
    assert.ok(m.states[m.state[id]]);
  } else water++;
  if (x === 0 && m.kind[id] === 1) seam++;
}
const seen = new Uint8Array(grid.length),
  queue = new Int32Array(grid.length),
  unique = new Set();
for (let seed = 0; seed < grid.length; seed++) {
  const id = grid[seed];
  if (seen[seed] || kind[id] !== "land") continue;
  const block = blocks[seed];
  assert.ok(!unique.has(block));
  unique.add(block);
  let a = 0,
    z = 0;
  const push = (j) => {
    if (grid[j] === id && !seen[j]) {
      assert.equal(blocks[j], block);
      queue[z++] = j;
      seen[j] = 1;
    }
  };
  push(seed);
  while (a < z) {
    let j = queue[a++];
    push(j % m.w ? j - 1 : j + m.w - 1);
    push((j + 1) % m.w ? j + 1 : j - m.w + 1);
    push(j + m.w);
    push(j - m.w);
  }
}
const members = new Set();
for (const file of fs
  .readdirSync(path.join(root, "history/states"))
  .filter((t) => t.endsWith(".txt"))) {
  const s = fs
    .readFileSync(path.join(root, "history/states", file), "utf8")
    .replace(/#.*/g, "");
  const id = Number(s.match(/\bid\s*=\s*(\d+)/)[1]);
  const pp = s
    .match(/\bprovinces\s*=\s*\{([^}]*)}/)[1]
    .trim()
    .split(/\s+/)
    .map(Number);
  for (const p of pp) {
    assert.equal(m.state[p], id);
    members.add(p);
  }
}
for (const [id, count] of counts.entries())
  if (count) assert.ok(members.has(id));
console.log("逐像素与州清单复核通过", m.version, {
  pixels: grid.length,
  land,
  water,
  seam,
  parts: unique.size,
  split: islandIds.size,
  smallest: Math.min(...counts.filter(Boolean)),
});
for (const p of [
  704, 445, 424, 9551, 4619, 7167, 12467, 7014, 10062, 3838, 6583, 1091, 1018,
  4967, 13384,
]) {
  console.log(
    p,
    m.state[p],
    m.states[m.state[p]].name,
    ...m.starts.map((s) => s.owners[p] + "/" + s.controls[p]),
    counts[p],
  );
}
console.log(
  "开局日期",
  m.starts.map((v) => v.date),
  "归属变更",
  m.starts[0].owners.filter((t, i) => t !== m.starts[1].owners[i]).length,
  "控制与归属不同",
  m.starts.map((s) => s.owners.filter((v, i) => v !== s.controls[i]).length),
);
console.log("扩展输入", m.config.dlc.join("、"));
const f = fs.readFileSync("src-tauri/resources/hoi4/serif.ttf");
const face = new hb.Face(new hb.Blob(f)),
  font = new hb.Font(face);
const sample = "大明 · Beiping 1936 𪀋龘한яΩ";
for (const c of sample) assert.ok(font.nominalGlyph(c.codePointAt(0)));
const buf = new hb.Buffer();
buf.addText(sample);
buf.guessSegmentProperties();
hb.shape(font, buf);
for (const g of buf.getGlyphInfosAndPositions()) assert.ok(g.codepoint > 0);
console.log("混排字形通过", sample, face.upem);
if (face.collectUnicodes)
  console.log("实际码位数", face.collectUnicodes().length);
