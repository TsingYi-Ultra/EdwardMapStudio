// 独立解码安装版 PNG。使用 pngjs 校验每个块的 CRC，并在 1:1 像素中检查接缝。
import { PNG } from "pngjs";
import fs from "node:fs";
import path from "node:path";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
const base = process.argv[2] || ".local/packaged115";
const proof = "evidence/1.1.5/";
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

// Infer the symbol footprint from the saved world coordinates, not UI bounds.
const expected = [
  ["装甲兵", "旅"],
  ["步兵", "师"],
  ["炮兵", "团"],
];
const paper = [0x27466b, 0xf0c874, 0xb2ead8],
  letter = [0xffffff, 0x282420, 0x282420];
{
  const p = open("transparent", 1920, 1080);
  assert.ok(p.data.some((c, i) => i % 4 === 3 && !c));
  assert.ok(p.data.some((c, i) => i % 4 === 3 && c === 255));
  assert.deepEqual(
    counts(p, [0x893121, 0x11564c, 0x73501b, ...paper]),
    [0, 0, 0, 0, 0, 0],
  );
  report("透明区域与不透明陆地并存。隐藏兵棋与战斗图标后没有对应纯色。");
}
function verify(name, worldWidth, worldHeight) {
  const scene = JSON.parse(fs.readFileSync(file("pieces-" + name + ".ems")));
  assert.deepEqual(
    scene.counters.map((c) => [c.branch, c.echelon]),
    expected,
  );
  {
    const world = open(
      name === "hearts" ? "hearts-world" : "victoria-world",
      15360,
      worldHeight,
    );
    const count = counts(world, paper);
    report("全图三枚兵棋的深蓝、沙黄、浅绿底色像素　" + count.join("、"));
    for (const [i, c] of scene.counters.entries()) {
      const x = (c.x * world.width) / worldWidth,
        y = (c.y * world.width) / worldWidth;
      const height = (world.width * c.size) / 32000;
      assert.ok(count[i] > 500);
      assert.equal(
        rgb(world, Math.floor(x), Math.floor(y + (9 * height) / 58)),
        i === 0 ? paper[i] : letter[i],
      );
    }
  }
  global.gc?.();
  const small = open(name + "-4k", 3840, 2160),
    big = open(name, 15360, 8640);
  const pixelRatio = 8640 / 745,
    k = ((1480 * scene.view.zoom) / worldWidth) * pixelRatio;
  for (const [i, c] of scene.counters.entries()) {
    const ratio = (k * worldWidth * c.size) / (32000 * 58);
    const w = 62;
    const cx = 7680 + (c.x - scene.view.x) * k,
      cy = 4320 + (c.y - scene.view.y) * k;
    const x = Math.round(cx),
      y = Math.round(cy);
    const fileName = name + "-" + c.branch;
    report(
      c.branch +
        "　中心 (" +
        x +
        ", " +
        y +
        ")，大小 " +
        c.size +
        "%，底色 " +
        c.color +
        "，像素宽高 " +
        Math.round(w * ratio) +
        " × " +
        Math.round(58 * ratio) +
        "，编制 " +
        c.echelon,
    );
    const hw = 4 * Math.ceil(((w / 2 + 12) * ratio) / 4),
      hh = 4 * Math.ceil((40 * ratio) / 4);
    crop(big, fileName, x - hw, y - hh, hw * 2, hh * 2);
    crop(
      small,
      fileName + "-4k",
      Math.round(cx / 4) - hw / 4,
      Math.round(cy / 4) - hh / 4,
      hw / 2,
      hh / 2,
    );
    for (const [image, div] of [
      [big, 1],
      [small, 4],
    ]) {
      const sample = (dx, dy) =>
        rgb(
          image,
          Math.floor((cx + dx * ratio) / div),
          Math.floor((cy + dy * ratio) / div),
        );
      assert.equal(
        sample(0, 9),
        i === 0 ? paper[i] : letter[i],
        "兵种中心 " + c.branch,
      );
      assert.equal(sample(25, 9), paper[i], "自定义底色");
      const centers = [[0], [-8.5, 8.5], [-8, 0, 8]][i];
      for (const x of centers) {
        for (const offset of [-4, 0, 4]) {
          const delta = i === 2 ? 0 : (offset * 12) / 13;
          for (const dx of [-delta, delta])
            assert.equal(
              sample(x + dx, -21.5 + offset),
              0x211e1a,
              c.echelon + " 标记 " + [name, div, x, dx, offset],
            );
        }
      }
      for (const side of [-1, 1]) {
        assert.equal(sample(side * 29.7, 9), letter[i], "左右外框");
        assert.equal(sample(0, 9 + side * 18.7), letter[i], "上下外框");
      }
    }
    report("4K、16K 图框、兵种和编制标记通过　" + c.branch + " · " + c.echelon);
  }
  if (name !== "canada") return;
  const ref = open("canada-shift", 15360, 8640);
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
  for (let x = 2048; x < 15360; x += 2048)
    for (let y = 0; y < 8640; y++) {
      for (let k = x - 4; k < x + 4; k++) compare(k, y);
    }
  for (let y = 512; y < 8640; y += 512)
    for (let x = 0; x < 15360; x++) {
      for (let k = y - 4; k < y + 4; k++) compare(x, k);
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

  assert.ok(diff / samples < 0.6 && large / samples < 0.002);
  const before = [samples, diff, large];
  let crossing = 0;
  for (let y = 4260; y < 4970; y++)
    for (let x = 7800; x < 8580; x++) {
      compare(x, y);
      if (x === 8192 && rgb(big, x, y) === letter[0]) crossing++;
    }
  report(
    "装甲兵与边框范围 780 × 710 平均最大通道差 " +
      ((diff - before[1]) / (samples - before[0])).toFixed(6) +
      "，差值大于 32 的像素 " +
      (large - before[2]) +
      "。纵缝穿过装甲旅图框，在 x = 8192 有 " +
      crossing +
      " 个图框与兵种符号像素。",
  );
  assert.ok(
    crossing > 5 &&
      (diff - before[1]) / (samples - before[0]) < 0.1 &&
      large - before[2] < 30,
  );
}
for (const args of [
  ["hearts", 5632, 5585],
  ["canada", 8192, 6780],
]) {
  global.gc?.();
  verify(...args);
}
fs.writeFileSync(proof + "解码核对.txt", log.join("\n") + "\n");
