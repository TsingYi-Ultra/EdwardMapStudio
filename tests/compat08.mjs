import { desktop } from "./desktop.mjs";
import fs from "node:fs";
import assert from "node:assert/strict";
import { setTimeout as wait } from "node:timers/promises";
const proof = "evidence/1.1.5/";
fs.mkdirSync(proof, { recursive: true });
const { page: p, app } = await desktop(".local/legacy08.png");
const btn = (name) => p.getByRole("button", { name, exact: true }).first(),
  click = (name) => btn(name).click();
const shot = async (n) => {
  await wait(250);
  await p.screenshot({ path: proof + n + ".png" });
};
const selected = (n) => p.getByRole("radio", { name: n, exact: true }).click();
const key = (k) => p.keyboard.press(k);
const save = async () => {
  await p.evaluate(() => (window.saved = null));
  await click("保存项目");
  await p.waitForFunction(() => window.saved !== null);
  return await p.evaluate(() => window.saved);
};
const load = async (d) => {
  await p.evaluate((d) => {
    window.inject = d;
    window.injectName =
      d.module === "vic3" ? "圣劳伦斯河 · 战局.ems" : "中欧 · 战局.ems";
  }, d);
  const c = p.locator(".world"),
    old = await c.elementHandle();
  await click("项目菜单");
  await click("打开项目");
  await p.waitForFunction((el) => !el.isConnected, old);
  await ready();
};
const ready = async () => {
  await p.locator(".world").waitFor({ timeout: 35000 });
  await wait(750);
  await p.getByText("正在排版…").waitFor({ state: "hidden", timeout: 35000 });
  await wait(400);
};

try {
  await p.goto("https://test.local/");
  await click("钢铁雄心 IV，打开地图编辑器");
  await ready();
  for (const module of ["hearts", "canada"]) {
    const from = (v, n) =>
      JSON.parse(
        fs.readFileSync(
          ".local/packaged0" + v + "/campaign-" + n + module + ".ems",
        ),
      );
    const prior = from(7, ""),
      legacy = from(8, "pieces-"),
      current = from(85, "pieces-");
    assert.equal(prior.version, 5);
    await load(prior);
    const again = await save();
    assert.equal(again.version, 5);
    assert.ok(!again.counters);
    for (const k of ["arrows", "symbols", "groups", "edits"])
      assert.deepEqual(again[k], prior[k]);
    await load(legacy);
    const upgraded = await save();
    assert.equal(upgraded.version, 8);
    assert.deepEqual(
      upgraded.counters,
      legacy.counters.map(({ attack, defense, movement, ...c }) => ({
        ...c,
        echelon: "营",
        legacyStats: { attack, defense, movement },
        size: 100,
        color: "#fff6df",
      })),
    );
    await load(current);
    await p.locator(".toast").waitFor({ state: "hidden" });
    await p.mouse.move(10, 10);
    await shot("restored-" + module);
    const box = await p.locator(".world").boundingBox();
    const { view, symbols } = current;
    const counters = current.counters.map(
      ({ attack, defense, movement, ...c }) => ({
        ...c,
        echelon: "营",
        legacyStats: { attack, defense, movement },
      }),
    );
    const a = symbols[0];
    const scale = (view.zoom * box.width) / (module === "hearts" ? 5632 : 8192);
    const x = box.x + box.width / 2 + (a.x - view.x) * scale,
      y = box.y + box.height / 2 + (a.y - view.y) * scale;
    await p.mouse.dblclick(x, y);
    await btn("保存修改").waitFor();
    assert.equal(
      await p
        .getByRole("radio", { name: "营", exact: true })
        .getAttribute("aria-checked"),
      "true",
    );
    await click("取消");
    await p.locator(".world").evaluate((el) =>
      el.addEventListener(
        "pointerdown",
        (ev) => {
          window.testPointer = ev.pointerId;
        },
        { once: true },
      ),
    );
    await p.mouse.move(x, y);
    await p.mouse.down();
    await p.mouse.move(x + 60, y + 123, { steps: 4 });
    await p.locator(".world").evaluate((el) => {
      if (!el.hasPointerCapture(window.testPointer))
        throw Error("没有捕获指针");
      el.releasePointerCapture(window.testPointer);
    });
    await p.mouse.move(x + 62, y + 125);
    await p.mouse.up();
    assert.deepEqual((await save()).counters, counters);
    await click("战斗图标");
    await p.mouse.move(x, y);
    await p.mouse.down();
    await p.mouse.move(x - 120, y + 138, { steps: 6 });
    await p.mouse.up();
    const moved = await save();
    assert.notEqual(moved.symbols[0].x, a.x);
    assert.deepEqual(moved.counters, counters);
    assert.deepEqual(moved.edits, current.edits);
    assert.deepEqual(moved.arrows, current.arrows);
    await click("撤销");
    assert.deepEqual((await save()).symbols, symbols);
    await click("兵棋");
    await selected("炮兵");
    await selected("师");
    await click("返回主页");
    await btn("钢铁雄心 IV，打开地图编辑器").waitFor();
    await click("钢铁雄心 IV，打开地图编辑器");
    await ready();
    console.log(
      module,
      "实际旧作、兵棋存档、捕获丢失、重叠图标独立移动、草稿返回主页通过",
    );
  }
} finally {
  await app.close();
}
