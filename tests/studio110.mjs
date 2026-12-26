import { desktop } from "./desktop.mjs";
import fs from "node:fs";
import assert from "node:assert/strict";
import { setTimeout as wait } from "node:timers/promises";

const out = "evidence/1.1.5/";
fs.mkdirSync(out, { recursive: true });
const { page: p, app } = await desktop(".local/new-units.png");
const errors = [];
p.on("pageerror", (err) => errors.push(err.message));
const shot = async (name) => {
  await wait(300);
  await p.screenshot({ path: out + name + ".png" });
};
const click = (name) =>
  p.getByRole("button", { name, exact: true }).first().click();
const choose = (name) => p.getByRole("radio", { name, exact: true }).click();
const save = async () => {
  await p.evaluate(() => (window.saved = null));
  await click("保存项目");
  await p.waitForFunction(() => !!window.saved);
  return p.evaluate(() => window.saved);
};
const sky = p.getByRole("switch", { name: "深色主题" });
const current = (mode) =>
  p.waitForFunction(
    (theme) => document.documentElement.dataset.theme === theme,
    mode,
  );
const ready = async () => {
  await p.locator(".world").waitFor({ timeout: 35000 });
  await wait(550);
  await p.getByText("正在排版…").waitFor({ state: "hidden", timeout: 35000 });
  await p.locator(".toast").waitFor({ state: "hidden", timeout: 8000 });
};
const load = async (d) => {
  await p.evaluate((doc) => {
    window.inject = doc;
    window.injectName = "莱茵河 · 联合部署.ems";
  }, d);
  const old = await p.$(".world");
  if (old) await click("项目菜单");
  await click("打开项目");
  if (old) await p.waitForFunction((el) => !el.isConnected, old);
  await ready();
};
try {
  await p.goto("https://test.local/");
  await sky.waitFor();
  await current("light");
  const sw = await sky.boundingBox(),
    lang = await p.locator(".language").boundingBox();
  assert.ok(sw.x + sw.width < lang.x);
  await shot("day");
  await sky.click();
  await current("dark");
  await p.waitForFunction(() =>
    document
      .getAnimations()
      .some((a) => a.effect?.pseudoElement === "::view-transition-new(root)"),
  );
  await p.evaluate(() => {
    const wave = document
      .getAnimations()
      .find((a) => a.effect?.pseudoElement === "::view-transition-new(root)");
    if (wave) {
      wave.pause();
      wave.currentTime = 390;
    }
  });
  await p.screenshot({ path: out + "twilight.png" });
  await p.evaluate(() =>
    document
      .getAnimations()
      .forEach((a) => a.playState === "paused" && a.play()),
  );
  await wait(900);
  await p.mouse.move(50, 65);
  await shot("night");
  await sky.press("Space");
  await current("light");
  await wait(100);
  await sky.evaluate((b) => b.click());
  await current("dark");
  await p.waitForFunction(() => localStorage.getItem("dark") === "true");
  await p.reload();
  await sky.waitFor();
  assert.equal(await sky.getAttribute("aria-checked"), "true");
  await current("dark");
  await p.emulateMedia({ reducedMotion: "reduce" });
  await sky.click();
  await current("light");
  await sky.click();
  await current("dark");
  assert.equal(
    await p.evaluate(
      () =>
        document
          .getAnimations()
          .filter(
            (a) => a.effect?.pseudoElement === "::view-transition-new(root)",
          ).length,
    ),
    0,
  );
  console.log(
    "Day, night, keyboard, reverse, persistence, reduced motion verified",
  );
  const doc = JSON.parse(fs.readFileSync(out + "deployment.ems", "utf8"));
  const zoom = 16,
    s = (1480 * zoom) / 5632;
  doc.version = 9;
  doc.view = { ...doc.view, zoom, cityMode: "仅大城市", labels: false };
  const at = (x, y) => ({
    x: doc.view.x + (x - 740) / s,
    y: doc.view.y + (y - 490) / s,
  });
  doc.counters = [
    [484, 463, "步兵", "旅", "海军陆战", true],
    [590, 548, "摩托化步兵", "营", "海军陆战"],
    [481, 620, "炮兵", "团", "海军陆战"],
    [750, 684, "机械化步兵", "团", "山地"],
    [871, 386, "装甲兵", "师", undefined, true],
    [941, 525, "自行火炮", "营"],
    [742, 304, "步兵", "旅", "空降"],
    [829, 494, "摩托化步兵", "旅", "空降"],
  ].map(([x, y, branch, echelon, specialty, hq], i) => ({
    ...at(x, y),
    id: i + 1,
    branch,
    echelon,
    specialty,
    hq,
    size: hq ? 115 : 90,
    color: i < 3 ? "#a676cc" : i < 6 ? "#f4ca59" : "#a6def3",
  }));
  doc.symbols = [
    {
      id: 1,
      ...at(681, 475),
      angle: 0,
      color: "#973821",
      shape: "交战",
      size: 27,
    },
    {
      id: 2,
      ...at(625, 369),
      angle: 0,
      color: "#176050",
      shape: "防御",
      size: 26,
    },
    {
      id: 3,
      ...at(1006, 342),
      angle: 0,
      color: "#805221",
      shape: "集结",
      size: 25,
    },
  ];
  const example = JSON.parse(JSON.stringify(doc));
  await load(example);
  await shot("combined");
  const opened = await save();
  assert.deepEqual(opened.counters, example.counters);
  assert.equal(opened.version, 9);
  fs.writeFileSync(out + "combined.ems", JSON.stringify(opened));
  await p.locator(".toast").waitFor({ state: "hidden", timeout: 8000 });
  await click("兵棋");
  await choose("机械化步兵");
  await choose("旅");
  await choose("海军陆战");
  await p.getByRole("checkbox", { name: "指挥部 HQ" }).check();
  await p.locator("#unitSize").fill("1");
  await click("深蓝底色");
  await p.mouse.move(350, 320);
  await shot("new-tools");
  assert.equal(
    await p.locator("input[type=range]").first().getAttribute("min"),
    "1",
  );
  await click("开始放置");
  await p.mouse.click(380, 365);
  const tiny = await save(),
    last = tiny.counters.at(-1);
  assert.deepEqual(
    [last.branch, last.echelon, last.specialty, last.hq, last.size],
    ["机械化步兵", "旅", "海军陆战", true, 1],
  );
  await load(tiny);
  await p.mouse.dblclick(380, 365);
  const form = p.locator(".pieceForm");
  await form.waitFor({ timeout: 2200 });
  assert.equal(await p.locator("#unitSize").inputValue(), "1");
  assert.ok(await p.getByRole("checkbox", { name: "指挥部 HQ" }).isChecked());
  assert.equal(
    await p
      .getByRole("radio", { name: "海军陆战" })
      .getAttribute("aria-checked"),
    "true",
  );
  await choose("自行火炮");
  await choose("常规");
  await p.getByRole("checkbox", { name: "指挥部 HQ" }).uncheck();
  await p.locator("#unitSize").fill("300");
  await click("保存修改");
  const plain = (await save()).counters.at(-1);
  assert.equal(plain.hq, undefined);
  assert.equal(plain.specialty, undefined);
  assert.equal(plain.size, 300);
  await click("撤销");
  assert.deepEqual((await save()).counters.at(-1), last);
  await click("重做");
  assert.deepEqual((await save()).counters.at(-1), plain);
  assert.deepEqual(errors, []);
  console.log(
    "Six branches, all specialties, HQ, 1% to 300%, save, reload, undo and redo verified",
  );
} catch (e) {
  await shot("studio-failure");
  throw e;
} finally {
  await app.close();
}
