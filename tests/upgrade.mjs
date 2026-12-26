// 用 0.6.0 项目实际走旧作打开路径，核对屏幕色和显示开关。
import fs from "node:fs";
import { desktop } from "./desktop.mjs";
import { PNG } from "pngjs";
import assert from "node:assert/strict";
import { setTimeout as sleep } from "node:timers/promises";
const { app, page: p } = await desktop();
try {
  await p.goto("https://test.local/");
  const click = (name) =>
    p.getByRole("button", { name, exact: true }).first().click();
  const canvas = p.locator(".world");
  async function ready() {
    await canvas.waitFor({ timeout: 35000 });
    await sleep(730);
    await p.getByText("正在排版…").waitFor({ state: "hidden", timeout: 30000 });
    await sleep(400);
  }
  async function load(d) {
    const old = await canvas.elementHandle();
    await p.evaluate((d) => {
      window.inject = d;
      window.injectName = "旧版测试.ems";
    }, d);
    await click("项目菜单");
    await click("打开项目");
    await p.waitForFunction((el) => !el.isConnected, old);
    await ready();
  }
  async function save() {
    await p.evaluate(() => (window.saved = null));
    await click("保存项目");
    await p.waitForFunction(() => !!window.saved);
    return await p.evaluate(() => window.saved);
  }
  const old = JSON.parse(fs.readFileSync(".local/before07.ems"));
  assert.equal(old.version, 4);
  const tag = (d, t) => d.groups.find((g) => g.tag === t);
  Object.assign(old.view, {
    x: 2360,
    y: 920,
    zoom: 7,
    states: false,
    provinces: false,
    labels: true,
  });
  tag(old, "QUE").color = "#0a5d61";
  tag(old, "HBC").label.text = "旧作名称";
  await click("维多利亚 3，打开地图编辑器");
  await ready();
  await load(old);
  const check = async (ont) => {
    await sleep(300);
    const q = PNG.sync.read(await p.screenshot());
    const colors = [636, 655].map(
      (x) => q.data.readUInt32BE((499 * q.width + x) * 4) >>> 8,
    );
    console.log(
      "上、下加拿大",
      colors.map((c) => c.toString(16)),
    );
    assert.deepEqual(colors, [ont, 0x0a5d61]);
  };
  await check(0xed757c);
  await click("显示设置");
  const layer = p.getByLabel("加拿大开局色");
  await layer.uncheck();
  await check(0x88485b);
  await click("显示设置");
  const stored = await save();
  assert.equal(stored.view.canadaTint, false);
  assert.equal(tag(stored, "HBC").label.text, "旧作名称");
  await load(stored);
  await check(0x88485b);
  await click("显示设置");
  await layer.check();
  await check(0xed757c);
  await click("显示设置");
  await save();
  for (const file of ["victoria", "result"]) {
    const d = JSON.parse(fs.readFileSync(".local/packaged06/" + file + ".ems"));
    await load(d);
    const fresh = await save();
    assert.deepEqual(fresh.arrows, d.arrows);
    assert.deepEqual(fresh.edits, d.edits);
    assert.equal(fresh.module, d.module);
    assert.equal(fresh.view.cityMode, d.view.cityMode);
    console.log(d.module, "旧版作品编辑与标注通过");
  }
} finally {
  await app.close();
}
