import fs from "node:fs";
import assert from "node:assert/strict";
import { setTimeout as wait } from "node:timers/promises";
import { desktop } from "./desktop.mjs";
import { decodeMap } from "../src/modules/hoi4";
import { Model } from "../src/model";

const dir = "evidence/1.2.0/";
fs.mkdirSync(dir, { recursive: true });
const w = decodeMap(
  fs.readFileSync("src-tauri/resources/hoi4/world.bin").buffer,
);
const m = new Model(w, 1, "所有权");
const { page: p, app } = await desktop();
const click = (name) =>
  p.getByRole("button", { name, exact: true }).first().click();
const capture = async (name) => {
  await p.mouse.move(130, 18);
  await wait(280);
  await p.screenshot({ path: dir + name + ".png" });
};
async function open(x, y, zoom, name) {
  Object.assign(m.view, { x, y, zoom });
  const doc = m.document("full");
  const old = await p.$(".world");
  await p.evaluate((doc) => {
    window.inject = doc;
    window.injectName = "地图练习.ems";
  }, doc);
  if (old) await click("项目菜单");
  await click("打开项目");
  if (old) await p.waitForFunction((el) => !el.isConnected, old);
  await p.locator(".world").waitFor({ timeout: 30000 });
  await wait(860);
  await p.getByText("正在排版…").waitFor({ state: "hidden", timeout: 30000 });
  await p.locator(".toast").waitFor({ state: "hidden", timeout: 8000 });
  await capture(name);
}
try {
  await p.goto("https://test.local/");
  await open(w.w / 2, w.h / 2, 1, "names-world");
  await open(3940, 370, 22, "names-detail");
  const { x, y } = w.cityAtlas.cities.find((c) => c.province === 12406);
  await open(x + 19, y, 14, "sydney-zh");
  await click("显示设置");
  await click("繁体中文（台湾）");
  const ui = p.locator(".cityLanguages");
  assert.equal(
    await ui.locator('[aria-pressed="true"]').innerText(),
    "繁体中文（台湾）",
  );
  assert.ok(await ui.evaluate((e) => e.scrollWidth <= e.clientWidth + 1));
  await capture("sydney-settings");
  await click("显示设置");
  await capture("sydney-tw");
  await click("保存项目");
  await p.waitForFunction(() => !!window.saved);
  assert.equal(
    await p.evaluate(() => window.saved.view.cityLanguage),
    "繁体中文（台湾）",
  );
  const city = w.cityAtlas.cities.find((c) => c.province === 9575);
  m.paint(
    m.parts.get(9575)[0],
    "省份",
    [...m.groups.values()].find((g) => g.tag === "FRA").id,
  );
  m.commit();
  m.view.cityMode = "所有城市";
  await open(city.x, city.y, 24, "transfer");
  fs.writeFileSync(dir + "单省转交.ems", JSON.stringify(m.document("full")));
  await click("项目菜单");
  await click("导出州历史 ZIP");
  await p
    .locator('button[aria-label="选择位置并保存 ZIP"]:enabled')
    .waitFor({ timeout: 30000 });
  await p.locator(".archivePanel summary").click();
  const summary = await p.locator(".archivePanel").innerText();
  assert.match(summary, /转交 1 个省份，新增 1 个州/);
  assert.match(summary, /1082-EMS-42-FRA\.txt/);
  assert.match(summary, /map\/buildings\.txt/);
  await capture("transfer-preview");
  console.log("台湾城市名称、全图和局部国名、单省转交 ZIP 预览通过");
} finally {
  await app.close();
}
