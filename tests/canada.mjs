import fs from "node:fs";
import { desktop } from "./desktop.mjs";
import assert from "node:assert/strict";
import { setTimeout as sleep } from "node:timers/promises";
const before = process.argv.includes("--before"),
  stage = before ? "before" : "after",
  dir = "evidence/0.7.0/";
fs.mkdirSync(dir, { recursive: true });
const { app, page: p } = await desktop(
  undefined,
  before ? ".local/reference060" : "",
);
try {
  await p.goto("https://test.local/");
  const click = (name) =>
    p.getByRole("button", { name, exact: true }).first().click();
  const canvas = p.locator(".world");
  const ready = async () => {
    await canvas.waitFor({ timeout: 35000 });
    await sleep(450);
    await p.getByText("正在排版…").waitFor({ state: "hidden", timeout: 30000 });
    await sleep(340);
  };
  await click("维多利亚 3，打开地图编辑器");
  await ready();
  await click("底图");
  await p.locator("button.template").nth(1).click();
  await ready();
  await p.keyboard.press("Control+s");
  await p.waitForFunction(() => window.saved?.groups.length === 449);
  const doc = await p.evaluate(() => window.saved);
  fs.writeFileSync(".local/" + stage + "07.ems", JSON.stringify(doc));
  for (const key of ["canada", "border"]) {
    Object.assign(doc.view, {
      x: key === "canada" ? 2360 : 2380,
      y: 920,
      zoom: key === "canada" ? 7 : 14,
      states: false,
      provinces: false,
      labels: true,
    });
    await p.evaluate((d) => {
      window.inject = d;
      window.injectName = "加拿大 · 1836.ems";
    }, doc);
    const old = await canvas.elementHandle();
    await click("项目菜单");
    await click("打开项目");
    await p.waitForFunction((el) => !el.isConnected, old);
    await ready();
    await p.mouse.move(38, 25);
    await p.locator(".toast").waitFor({ state: "hidden", timeout: 7000 });
    await p.screenshot({ path: dir + key + "-" + stage + ".png" });
  }
} finally {
  await app.close();
}
