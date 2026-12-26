import fs from "node:fs";
import assert from "node:assert/strict";
import { PNG } from "pngjs";
import { desktop } from "./desktop.mjs";
const example = JSON.parse(
  fs.readFileSync(
    process.argv[3] || "release/历史版本/0.3.0/海峡联邦-0.3.0.ems",
    "utf8",
  ),
);
assert.equal(example.version, 3);
const out = ".local/cities/";
fs.mkdirSync(out, { recursive: true });
async function run(previous) {
  const name =
      (previous ? "legacy" : "legacy050-from") +
      (example.view.cityMode ? "040" : "030"),
    png = out + name + "-export.png";
  const { app, page: p } = await desktop(
    png,
    previous ? process.argv[2] || ".local/reference030" : "",
  );
  try {
    const click = (name) =>
      p.getByRole("button", { name, exact: true }).first().click();
    await p.goto("https://test.local/");
    await click("钢铁雄心 IV，打开地图编辑器");
    const canvas = p.locator(".world");
    await canvas.waitFor();
    await p.evaluate((d) => (window.inject = d), example);
    const old = await canvas.elementHandle();
    await click("项目菜单");
    await click("打开项目");
    await p.waitForFunction((el) => !el.isConnected, old);
    await p.waitForTimeout(400);
    await p.getByText("正在排版…").waitFor({ state: "hidden", timeout: 18000 });
    await p.mouse.move(2, 30);
    await p.waitForTimeout(320);
    const image = await canvas.screenshot({ path: out + name + ".png" });
    await click("保存项目");
    await p.waitForFunction(() => !!window.saved);
    const d = await p.evaluate(() => window.saved);
    assert.deepEqual(d.arrows, example.arrows);
    assert.deepEqual(d.edits, example.edits);
    assert.deepEqual(
      d.view,
      previous
        ? example.view
        : { cityMode: "关闭", cityLanguage: "中文", ...example.view },
    );
    await click("导出图像");
    await click("当前视图");
    const width = p.getByLabel("宽度（像素）");
    await width.fill("2960");
    await width.press("Enter");
    await click("选择位置并导出");
    await p.locator("dialog").waitFor({ state: "hidden", timeout: 30000 });
    if (!previous) {
      await p.setViewportSize({ width: 940, height: 640 });
      await click("显示设置");
      const menu = p.locator(".viewmenu");
      assert.equal(
        await menu.locator('[aria-label="关闭"]').getAttribute("aria-pressed"),
        example.view.cityMode && example.view.cityMode !== "关闭"
          ? "false"
          : "true",
      );
      await click("所有城市");
      await click("英文");
      const r = await menu.boundingBox();
      assert.ok(r.x >= 0 && r.x + r.width <= 940 && r.y + r.height <= 640);
      console.log("最小窗口通过", r);
    }
    return [PNG.sync.read(image), PNG.sync.read(fs.readFileSync(png))];
  } finally {
    await app.close();
  }
}
const prior = await run(true),
  now = await run(false);
for (const [i, a] of prior.entries()) {
  const b = now[i];
  assert.equal(a.width, b.width);
  assert.equal(a.height, b.height);
  let delta = 0;
  for (let j = 0; j < a.data.length; j += 4)
    if (a.data.readUInt32BE(j) !== b.data.readUInt32BE(j)) delta++;
  console.log(
    i ? "旧作导出" : "旧作画布",
    a.width,
    a.height,
    "差异像素",
    delta,
  );
  // 屏幕合成时通道会有一次 8 位取整。PNG 在同一离屏后端绘制，要求逐像素相同。
  let peak = 0;
  for (let j = 0; j < a.data.length; j++)
    peak = Math.max(peak, Math.abs(a.data[j] - b.data[j]));
  console.log("最大单通道差值", peak);
  if (i === 1) assert.equal(delta, 0);
  else assert.ok(peak <= 1 && delta < 10);
}
