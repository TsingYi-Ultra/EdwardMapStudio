import fs from "node:fs";
import assert from "node:assert/strict";
import { desktop } from "./desktop.mjs";
import { setTimeout as sleep } from "node:timers/promises";
const dir = "evidence/1.2.0/export/";
fs.mkdirSync(dir, { recursive: true });
const { app, page: p } = await desktop();
try {
  await p.goto("https://test.local/");
  const click = (name) =>
    p.getByRole("button", { name, exact: true }).first().click();
  const canvas = p.locator(".world");
  await click("维多利亚 3，打开地图编辑器");
  await canvas.waitFor({ timeout: 35000 });
  const old = await canvas.elementHandle();
  const doc = JSON.parse(
    fs.readFileSync(".local/packaged120/campaign-a.ems", "utf8"),
  );
  await p.evaluate((doc) => {
    window.inject = doc;
    window.injectName = "低地联邦.ems";
  }, doc);
  await click("项目菜单");
  await click("打开项目");
  await p.waitForFunction((el) => !el.isConnected, old);
  await canvas.waitFor({ timeout: 35000 });
  await sleep(600);
  await p.getByText("正在排版…").waitFor({ state: "hidden", timeout: 30000 });
  await p.locator(".toast").waitFor({ state: "hidden", timeout: 7000 });
  await click("项目菜单");
  await p.getByRole("button", { name: "ZIP 使用指南" }).waitFor();
  const shot = async (name) => {
    await p.mouse.move(104, 24);
    await sleep(250);
    await p.screenshot({ path: dir + name + ".png" });
  };
  await shot("menu");
  await click("ZIP 使用指南");
  assert.equal(await p.locator(".guide li").count(), 6);
  await shot("guide");
  await click("预览导出");
  await p
    .locator('button[aria-label="选择位置并保存 ZIP"]:enabled')
    .waitFor({ timeout: 20000 });
  assert.match(await p.locator(".archivePanel").innerText(), /5 个文件通过回读校验/);
  await shot("preview");
  await p.setViewportSize({ width: 1180, height: 680 });
  await click("ZIP 使用指南");
  await p.locator(".guide li").last().scrollIntoViewIfNeeded();
  const box = await p.getByRole("button", { name: "预览导出" }).boundingBox();
  assert.ok(box && box.y + box.height <= 680);
  await shot("compact");
  await click("返回编辑");
  const before = await canvas.elementHandle();
  const lux = JSON.parse(
    fs.readFileSync(".local/packaged120/campaign-lux.ems", "utf8"),
  );
  await p.evaluate((doc) => {
    window.inject = doc;
    window.injectName = "卢森堡归属测试.ems";
  }, lux);
  await click("项目菜单");
  await click("打开项目");
  await p.waitForFunction((el) => !el.isConnected, before);
  await canvas.waitFor({ timeout: 35000 });
  await click("项目菜单");
  await click("导出原版可用地图 ZIP");
  await p
    .locator('button[aria-label="选择位置并保存 ZIP"]:enabled')
    .waitFor({ timeout: 20000 });
  assert.match(
    await p.locator(".archivePanel > .archiveRows").innerText(),
    /卢森堡 \(LUX\)[\s\S]*LUX → FRA/,
  );
  await shot("retired");
} finally {
  await app.close();
}
