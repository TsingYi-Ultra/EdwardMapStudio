import fs from "node:fs";
import assert from "node:assert/strict";
import { PNG } from "pngjs";

const proof = "evidence/1.1.5/";
const log = [];
const ink = 0x3e342eff;
fs.mkdirSync(proof, { recursive: true });

// Sample original RGBA pixels. Do not rescale the 16K exports.
function crop(root, name, x, y) {
  const data = fs.readFileSync(root + "/campaign-" + name + ".png");
  const p = PNG.sync.read(data, { checkCRC: true });
  assert.equal(p.width, 15360);
  const out = new PNG({ width: 880, height: 500 });
  PNG.bitblt(p, out, x, y, 880, 500, 0, 0);
  return out;
}
function section(p, name, i) {
  const canada = name === "canada";
  return Array.from({ length: canada ? 50 : 100 }, (_, t) => {
    const [x, y] = canada ? [509 + t, i] : [i, 260 + t];
    return p.data.readUInt32BE((y * p.width + x) * 4);
  });
}
for (const [name, x, y] of [
  ["canada", 6050, 4000],
  ["hearts", 8250, 2700],
  ["hearts-world", 8080, 1140],
  ["victoria-world", 4000, 1380],
]) {
  const now = crop(process.argv[2] || ".local/packaged115", name, x, y);
  fs.writeFileSync(proof + "border-" + name + ".png", PNG.sync.write(now));
  const path = proof + "old-campaign-" + name + ".png";
  if (fs.existsSync(".local/packaged085/campaign-" + name + ".png")) {
    const old = crop(".local/packaged085", name, x, y);
    fs.writeFileSync(path, PNG.sync.write(old));
  }
  const original = fs.existsSync(path)
    ? PNG.sync.read(fs.readFileSync(path))
    : null;
  if (name.endsWith("world")) {
    const core = new Uint32Array(
      now.data.buffer,
      now.data.byteOffset,
      now.data.length / 4,
    ).filter((n) => n === 0xff2e343e).length;
    assert.ok(core > 1000);
    log.push(name + "　世界图原大裁片中有 " + core + " 个不透明国境线芯像素。");
    continue;
  }
  const canada = name === "canada",
    start = canada ? 180 : 138,
    count = canada ? 300 : 12;
  let min = 100,
    max = 0,
    fringe = 0;
  for (let i = start; i < start + count; i++) {
    const line = section(now, name, i),
      before = original && section(original, name, i);
    assert.equal(line[0], canada ? 0xed757cff : 0x666057ff);
    assert.equal(line.at(-1), canada ? 0xef868cff : 0x3971e4ff);
    const first = line.indexOf(ink),
      last = line.lastIndexOf(ink);
    assert.ok(first > 0 && last < line.length - 1, name + " " + i);
    assert.ok(line.slice(first, last + 1).every((c) => c === ink));
    assert.ok(line.every((c) => (c & 255) === 255));
    const width = last - first + 1;
    min = Math.min(min, width);
    max = Math.max(max, width);
    const edges = line.filter(
      (c) => c !== line[0] && c !== line.at(-1) && c !== ink,
    );
    fringe = Math.max(fringe, edges.length);
    assert.ok(width >= 9 && width <= 16 && edges.length <= (canada ? 2 : 4));
    if (before) {
      assert.equal(before[0], line[0]);
      assert.equal(before.at(-1), line.at(-1));
      assert.ok(new Set(before.slice(first, last + 1)).size > 1);
    }
  }
  log.push(
    name +
      "　" +
      count +
      " 条截面，线芯宽 " +
      min +
      " 至 " +
      max +
      " 像素，RGBA 统一为 #3E342EFF。每条截面两侧合计至多 " +
      fringe +
      " 个抗锯齿过渡像素。" +
      (original ? "旧图线芯有多种颜色，修复后两侧国色未变。" : ""),
  );
  global.gc?.();
}
fs.writeFileSync(proof + "国境线核对.txt", log.join("\n") + "\n");
console.log(log.join("\n"));
