import { desktop } from "./desktop.mjs";
import assert from "node:assert/strict";
import fs from "node:fs";
const root = "evidence/1.2.0/languages/";
fs.mkdirSync(root, { recursive: true });
const { page: p, app } = await desktop();
p.setDefaultTimeout(15000);
const errors = [];
p.on("pageerror", (e) => errors.push(e.message));
const click = (name) =>
  p.getByRole("button", { name, exact: true }).first().click();
const check = async (s) => {
  const body = await p.locator("body").innerText();
  console.log(s, body.replaceAll("\n", " ").slice(0, 430));
  await p.screenshot({ path: root + s + ".png" });
};
async function choose(name) {
  await p.locator(".language select").selectOption(name);
  await p.waitForFunction((l) => document.documentElement.lang === l, name);
}
try {
  await p.goto("https://test.local/");
  await choose("en-US");
  await p.reload();
  await p.getByText("Map workspace").waitFor();
  await check("home-en");
  await click("About");
  assert.match(await p.locator("dialog").innerText(), /Disclaimer/);
  await click("Done");
  await click("Hearts of Iron IV, open map editor");
  await p.locator(".world").waitFor({ timeout: 35000 });
  await p.waitForTimeout(900);
  const canvas = await p.locator(".world").elementHandle();
  await check("editor-en");
  await click("Base map");
  await check("base-en");
  await click("Base map");
  await click("Display settings");
  await check("view-en");
  await click("Display settings");
  await click("Counters");
  await p.locator(".pieceForm").waitFor();
  await check("piece-en");
  await p.setViewportSize({ width: 940, height: 640 });
  await p.getByRole("radio", { name: "Mechanized", exact: true }).click();
  await p.getByRole("radio", { name: "Marine", exact: true }).click();
  await p.getByRole("checkbox", { name: "Headquarters (HQ)" }).check();
  const place = await p
    .getByRole("button", { name: "Place counter", exact: true })
    .boundingBox();
  assert.ok(place && place.y + place.height <= 640);
  await check("compact-hero-en-US");
  await p.setViewportSize({ width: 1480, height: 900 });
  await p.keyboard.press("Escape");
  await click("Export image");
  await check("png-en");
  await click("Cancel");
  await click("Project menu");
  await check("menu-en");
  await click("Map data and fonts");
  await p.locator("dialog summary").click();
  assert.match(
    await p.locator("dialog details").innerText(),
    /State 1036 assigns control of province 1036 to JAP/,
  );
  assert.doesNotMatch(await p.locator("dialog").innerText(), /\p{Script=Han}/u);
  await click("Done");
  await click("Project menu");
  await click("ZIP guide");
  await check("guide-en");
  await click("Preview export");
  await p.getByText("Could not finish").waitFor();
  await check("error-en");
  await click("Back");
  await click("Project menu");
  await choose("zh-TW");
  await check("menu-tw");
  await click("ZIP 使用指南");
  await check("guide-tw");
  await click("返回編輯");
  await click("顯示設定");
  await check("view-tw");
  await click("顯示設定");
  await click("專案選單");
  await click("關於");
  await check("about-tw");
  await click("完成");
  await click("專案選單");
  await choose("en-US");
  await click("Project menu");
  await click("Save project");
  await p.waitForFunction(() => !!window.saved);
  const project = await p.evaluate(() => window.saved);
  assert.equal(project.view.cityLanguage, "英文");
  assert.equal(project.basis, "控制权");
  assert.ok(await canvas.evaluate((e) => e.isConnected));
  const overflow = [];
  for (const width of [
    940, 990, 1041, 1100, 1141, 1220, 1301, 1440, 1480, 1600, 1920,
  ]) {
    await p.setViewportSize({ width, height: 690 });
    const extra = await p.evaluate(() =>
      [...document.querySelectorAll("nav,header")].map(
        (n) => n.scrollWidth - n.clientWidth,
      ),
    );
    if (extra.some((x) => x > 0)) overflow.push([width, extra]);
    if (width === 940) await check("compact-en");
  }
  assert.deepEqual(overflow, []);
  await p.setViewportSize({ width: 1480, height: 940 });
  const loadStart = async (title, index) => {
    const old = await p.locator(".world").elementHandle();
    await click(title);
    await p.locator(".template").nth(index).click();
    await p.waitForFunction((el) => !el.isConnected, old);
    await p.locator(".world").waitFor({ timeout: 30000 });
    await p.locator(".toast").waitFor({ state: "hidden" });
  };
  const readGroups = async (title) => {
    await p.evaluate(() => {
      window.saved = null;
    });
    await click(title);
    await p.waitForFunction(() => !!window.saved);
    return p.evaluate(() => window.saved.groups);
  };
  await loadStart("Base map", 1);
  const english = await readGroups("Save project");
  assert.equal(english.find((g) => g.tag === "GER").label.text, "Germany");
  const countryShot = async (name) => {
    await p.mouse.move(749, 365);
    for (let i = 0; i < 6; i++) await p.mouse.wheel(0, -200);
    await p.locator(".toast").waitFor({ state: "hidden" });
    await p
      .getByText(/Placing labels…|正在排版…/)
      .waitFor({ state: "hidden", timeout: 25000 });
    await p.mouse.move(520, 35);
    await p.waitForTimeout(300);
    await check(name);
  };
  await countryShot("country-en");
  await click("Project menu");
  await choose("zh-TW");
  await click("專案選單");
  assert.deepEqual(await readGroups("儲存專案"), english);
  await loadStart("底圖", 2);
  const traditional = await readGroups("儲存專案");
  assert.equal(traditional.find((g) => g.tag === "GER").label.text, "德國");
  await countryShot("country-tw");
  assert.deepEqual(errors, []);
  console.log(
    "Locale persistence, ZIP guidance, error, export and toolbar checks passed.",
  );
} finally {
  await app.close();
}
