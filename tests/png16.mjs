// 独立解码安装版 PNG。使用 pngjs 校验每个块的 CRC，并在 1:1 像素中检查接缝。
import { PNG } from "pngjs";
import fs from "node:fs";
import path from "node:path";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
const base = process.argv[2] || ".local/packaged07";
const proof = "evidence/0.7.0/";
fs.mkdirSync(proof, { recursive: true });
const log = [],
  report = (s) => {
    log.push(s);
    console.log(s);
  };
const file = (name) => path.join(base, "campaign-" + name);
const open = (name, width, height) => {
  const buf = fs.readFileSync(file(name + ".png"));
  const p = PNG.sync.read(buf, { checkCRC: true });
  assert.equal(p.width, width);
  assert.equal(p.height, height);
  assert.equal(p.data.length, width * height * 4);
  report(
    name +
      "　" +
      width +
      " × " +
      height +
      "，" +
      buf.length +
      " 字节，SHA-256 " +
      createHash("sha256").update(buf).digest("hex"),
  );
  return p;
};
const rgb = (p, x, y) => p.data.readUInt32BE((y * p.width + x) * 4) >>> 8;
function crop(p, name, x, y, width, height) {
  const img = new PNG({ width, height });
  PNG.bitblt(p, img, x, y, width, height, 0, 0);
  fs.writeFileSync(proof + name + ".png", PNG.sync.write(img));
}
function counts(p, colors) {
  const values = new Map(colors.map((t) => [t, 0]));
  for (let i = 0; i < p.data.length; i += 4) {
    const n = p.data.readUInt32BE(i) >>> 8;
    if (values.has(n)) values.set(n, values.get(n) + 1);
  }
  return [...values.values()];
}
const html = (c) => "#" + c.toString(16).padStart(6, "0");
const symbols = [0x893121, 0x11564c, 0x73501b],
  lines = [0xa53f23, 0x213955, 0x155c57];
for (const [name, width, height] of [
  ["hearts-world", 15360, 5585],
  ["victoria-world", 15360, 6780],
  ["hearts-4k", 3840, 2160],
  ["transparent", 1920, 1080],
]) {
  const p = open(name, width, height);
  const hist = counts(p, symbols);
  report("图标纯色像素（交战、防御、集结）　" + hist.join("、"));
  if (name === "transparent") {
    assert.ok(p.data.some((c, i) => i % 4 === 3 && !c));
    assert.ok(p.data.some((c, i) => i % 4 === 3 && c === 255));
    assert.deepEqual(hist, [0, 0, 0]);
  } else if (name === "hearts-4k") assert.ok(hist.every((x) => x > 100));
  global.gc?.();
}
const small = open("canada-4k", 3840, 2160),
  big = open("canada", 15360, 8640);
const groups = [
  0xf19398, 0xed757c, 0xef868c, 0xf2a0a5, 0xed7b81, 0x425ec1, 0xe6454e,
];
const fields = [...symbols, ...lines, ...groups];
const a = counts(small, fields),
  b = counts(big, fields);
report("加拿大原色区、战斗图标及线条　4K / 16K 纯色像素数");
fields.forEach((col, i) => {
  report(html(col) + "　" + a[i] + " / " + b[i]);
  assert.ok(a[i] > 40 && b[i] > 640);
});
const scene = JSON.parse(fs.readFileSync(file("canada.ems")));
const factor = 15360 / ((745 * 16) / 9);
const xy = (x, y) => [
  Math.round(
    7680 + (((x - scene.view.x) * scene.view.zoom * 1480) / 8192) * factor,
  ),
  Math.round(
    4320 + (((y - scene.view.y) * scene.view.zoom * 1480) / 8192) * factor,
  ),
];
for (const [mx, my, v] of [
  [2278, 927, 0xed757c],
  [2293, 927, 0xef868c],
  [2160, 1024, 0x425ec1],
]) {
  const [x, y] = xy(mx, my);
  report(
    "地图 (" +
      mx +
      "," +
      my +
      ")，16K (" +
      x +
      "," +
      y +
      ")　" +
      html(rgb(big, x, y)),
  );
  assert.equal(rgb(big, x, y), v);
  assert.equal(rgb(small, x >> 2, y >> 2), v);
}
for (const [i, s] of scene.symbols.entries()) {
  const [x, y] = xy(s.x, s.y);
  let intersection = 0,
    union = 0,
    seen = 0;
  const r = Math.ceil(s.size * factor * 0.75);
  for (let u = x - r; u <= x + r; u++)
    for (let v = y - r; v <= y + r; v++) {
      const hi = rgb(big, u, v) === symbols[i],
        lo = rgb(small, u >> 2, v >> 2) === symbols[i];
      if (hi) seen++;
      if (hi && lo) intersection++;
      if (hi || lo) union++;
    }
  report(
    s.shape +
      "中心 (" +
      x +
      "," +
      y +
      ")，同色区域重叠率 " +
      ((100 * intersection) / union).toFixed(2) +
      "%",
  );
  assert.equal(seen, b[i]);
  assert.ok(intersection / union > 0.78);
}
crop(big, "detail", 7400, 3936, 1536, 1200);
crop(small, "detail-4k", 1850, 984, 384, 300);
crop(small, "city-4k", 2165, 1240, 300, 210);
crop(big, "boundary", 6140, 4170, 1280, 850);
crop(big, "shore", 10400, 3270, 1440, 930);
crop(big, "city", 8660, 4960, 1200, 840);
crop(big, "defense", 4410, 2910, 1280, 820);
crop(big, "flag", 12200, 6640, 920, 830);

// 在 4K 单个像素覆盖的 4×4 内检查原生细节，不将预览放大作为 16K 结果。
let strokes = 0,
  total = 0,
  delta = 0;
for (let sy = 1240; sy < 1450; sy++)
  for (let sx = 2165; sx < 2465; sx++) {
    let l = 255,
      h = 0,
      sum = 0;
    for (let y = sy * 4; y < sy * 4 + 4; y++)
      for (let x = sx * 4; x < sx * 4 + 4; x++) {
        const c = big.data[(y * big.width + x) * 4 + 1];
        sum += c;
        l = Math.min(l, c);
        h = Math.max(h, c);
      }
    if (h - l >= 120) strokes++;
    delta += Math.abs(sum / 16 - small.data[(sy * small.width + sx) * 4 + 1]);
    total++;
  }
report(
  "蒙特利尔及周边 " +
    total +
    " 个 4K 像素，16K 对应小格内明暗跨度至少 120 的有 " +
    strokes +
    " 个，缩回同尺度平均绿通道差 " +
    (delta / total).toFixed(3),
);
assert.ok(strokes > 50 && delta / total < 10);
const ref = open("canada-shift", 15360, 8640);
const probes = [
  ["文字", 0x403934, 10100, 5600],
  ["盾牌", 0x11564c, 5100, 3380],
  ["交战", 0x893121, 8192, 4608],
  ["进攻线", 0xa53f23, 7420, 3590],
  ["防守线", 0x155c57, 4530, 3072],
  ["海岸", -1, 10500, 3800],
];
let samples = 0,
  mismatch = 0,
  diff = 0,
  peak = 0,
  large = 0;
function compare(x, y) {
  const i = (y * 15360 + x) * 4;
  let d = 0;
  for (let k = i; k < i + 4; k++)
    d = Math.max(d, Math.abs(big.data[k] - ref.data[k]));
  samples++;
  if (d) {
    diff += d;
    mismatch++;
    if (d > peak) peak = d;
    if (d > 32) large++;
  }
}
function probe(x, y, vertical, secondary = false) {
  const col = rgb(big, x, y);
  for (const mark of probes) {
    if ((mark[0] === "盾牌") !== secondary) continue;
    const [, c, cx, cy] = mark;
    const dist = (cx - x) ** 2 + (cy - y) ** 2;
    if (dist >= (mark.dist ?? Infinity)) continue;
    if (c === -1) {
      if (!groups.slice(0, 5).includes(col) || dist > 4000000) continue;
      if (
        ![-25, 25].some(
          (t) =>
            rgb(big, vertical ? x : x + t, vertical ? y + t : y) === 0xbed2d6,
        )
      )
        continue;
    } else if (col !== c) continue;
    mark.dist = dist;
    mark.where = [x, y];
    mark.vertical = vertical;
  }
}
for (let x = 2048; x < 15360; x += 2048)
  for (let y = 0; y < 8640; y++) {
    for (let k = x - 4; k < x + 4; k++) compare(k, y);
    if (y > 32 && y < 8608) probe(x, y, true);
  }
for (let y = 512; y < 8640; y += 512)
  for (let x = 0; x < 15360; x++) {
    for (let k = y - 4; k < y + 4; k++) compare(x, k);
    if (x > 32 && x < 15328) probe(x, y, false);
  }
report(
  "7 条纵线、16 条横线两侧各 4 像素，含交点重复取样 " +
    samples +
    "，有差异 " +
    mismatch +
    "，大于 32 的 " +
    large +
    "，最大 " +
    peak +
    "，平均最大通道差 " +
    (diff / samples).toFixed(5),
);
for (let x = 4700; x <= 5500; x++) probe(x, 477 * 7, false, true);
for (const mark of probes) {
  assert.ok(mark.where, mark[0] + " 跨片位置");
  const [x, y] = mark.where,
    axis = mark.vertical ? "纵向" : "横向";
  crop(big, "probe-" + mark[0], x - 350, y - 230, 700, 460);
  let sum = 0,
    max = 0;
  for (let j = y - 230; j < y + 230; j++)
    for (let i = x - 350; i < x + 350; i++) {
      const k = (j * 15360 + i) * 4;
      let d = 0;
      for (let h = k; h < k + 4; h++)
        d = Math.max(d, Math.abs(big.data[h] - ref.data[h]));
      sum += d;
      max = Math.max(max, d);
    }
  report(
    mark[0] +
      (mark[0] === "盾牌" ? " 对照分块 " : " ") +
      axis +
      " (" +
      x +
      "," +
      y +
      ")，700 × 460 区域平均差 " +
      (sum / (700 * 460)).toFixed(5) +
      "，最大差 " +
      max,
  );
  assert.ok(sum / (700 * 460) < 1);
}
assert.ok(diff / samples < 0.6 && large / samples < 0.002);
fs.writeFileSync(proof + "解码核对.txt", log.join("\n") + "\n");
