import { desktop } from "./desktop.mjs";
import fs from "node:fs";
import assert from "node:assert/strict";
import { PNG } from "pngjs";
import { setTimeout as wait } from "node:timers/promises";
import { createHash } from "node:crypto";

const out = "evidence/1.2.0/",
  file = ".local/markers110.png";
const d = JSON.parse(fs.readFileSync(out + "combined.ems"));
const { page: p, app } = await desktop(file);
const click = (name) =>
  p.getByRole("button", { name, exact: true }).first().click();
async function load(doc) {
  const prior = await p.$(".world");
  await p.evaluate((doc) => {
    window.inject = doc;
    window.injectName = "莱茵河 · 联合部署.ems";
  }, doc);
  if (prior) await click("项目菜单");
  await click("打开项目");
  if (prior) await p.waitForFunction((el) => !el.isConnected, prior);
  await p.locator(".world").waitFor({ timeout: 30000 });
  await wait(630);
  await p.getByText("正在排版…").waitFor({ state: "hidden", timeout: 30000 });
}
async function render() {
  await click("导出图像");
  await click("当前视图");
  await click("4K");
  await click("选择位置并导出");
  await p.locator("dialog").waitFor({ state: "hidden", timeout: 60000 });
  const raw = fs.readFileSync(file);
  assert.equal(raw.readUInt32BE(16), 3840);
  return raw;
}
function dimensions(png, b) {
  const value = parseInt(b.color.slice(1), 16);
  let l = png.width,
    t = png.height,
    r = 0,
    bottom = 0,
    count = 0;
  const x0 = Math.round(
    png.width / 2 + ((b.x - d.view.x) * png.width * d.view.zoom) / 5632,
  );
  const y0 = Math.round(
    png.height / 2 + ((b.y - d.view.y) * png.width * d.view.zoom) / 5632,
  );
  const bound = Math.ceil((png.width * d.view.zoom * b.size) / 10240);
  for (let y = y0 - bound; y <= y0 + bound; y++)
    for (let x = x0 - bound; x <= x0 + bound; x++) {
      if (x < 0 || x >= png.width || y < 0 || y >= png.height) continue;
      if (png.data.readUInt32BE(4 * (y * png.width + x)) >>> 8 !== value)
        continue;
      l = Math.min(l, x);
      r = Math.max(r, x);
      t = Math.min(t, y);
      bottom = Math.max(bottom, y);
      count++;
    }
  assert.ok(count > 60, b.shape + " rendered");
  return [r - l + 1, bottom - t + 1];
}
try {
  await p.goto("https://test.local/");
  await p.locator(".skySwitch").waitFor();
  await load(d);
  const day = await render();
  fs.writeFileSync(out + "联合部署-4K.png", day);
  await p.reload();
  await p.emulateMedia({ reducedMotion: "reduce" });
  await p.locator(".skySwitch").click();
  await p.waitForFunction(
    () => document.documentElement.dataset.theme === "dark",
  );
  await load(d);
  const night = await render();
  assert.ok(day.equals(night), "Dark and light export pixels must match");
  const readings = [
    [
      "界面主题不改变 PNG，日间与夜间文件完全一致",
      createHash("sha256").update(day).digest("hex"),
    ].join("　"),
  ];
  const full = PNG.sync.read(day);
  const a = d.symbols.map((b) => dimensions(full, b));
  d.view.zoom /= 2;
  await load(d);
  const small = PNG.sync.read(await render());
  d.symbols.forEach((b, i) => {
    const half = dimensions(small, b);
    assert.ok(
      a[i].every((side, k) => Math.abs(side - 2 * half[k]) <= 3),
      b.shape + " " + a[i] + " / " + half,
    );
    readings.push(
      b.shape +
        "　800% 为 " +
        half.join(" × ") +
        " 像素，1600% 为 " +
        a[i].join(" × ") +
        " 像素",
    );
  });
  fs.writeFileSync(out + "战斗图标核对.txt", readings.join("\n") + "\n");
  console.log(readings.join("\n"));
} finally {
  await app.close();
}
