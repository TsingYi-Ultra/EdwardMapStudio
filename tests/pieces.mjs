import { desktop } from "./desktop.mjs";
import fs from "node:fs";
import assert from "node:assert/strict";
import { setTimeout as wait } from "node:timers/promises";
const proof = "evidence/1.2.0/";
fs.mkdirSync(proof, { recursive: true });
const { page: p, app } = await desktop(".local/pieces100.png");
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
    window.injectName = "圣劳伦斯河 · 战局.ems";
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
const values = async (branch, echelon) => {
  await selected(branch);
  await selected(echelon);
  await wait(110);
  const symbol = { 营: "II", 团: "III", 旅: "X", 师: "XX" }[echelon];
  assert.equal(
    await p.locator(".pieceSample strong").textContent(),
    branch + " · " + echelon + " " + symbol,
  );
  assert.equal(await p.getByRole("radio").count(), 14);
  assert.equal(await p.getByRole("spinbutton").count(), 0);
};
const one = async (branch, echelon, x, y) => {
  await click("兵棋");
  await values(branch, echelon);
  if (branch === "步兵") await click("沙黄底色");
  if (branch === "炮兵") {
    await click("松绿底色");
    await p.locator("#unitSize").fill("100");
  }
  await click("开始放置");
  await p.mouse.click(x, y);
};
const drag = async (x, y, a, b, cancel = false) => {
  await p.mouse.move(x, y);
  await p.mouse.down();
  await p.mouse.move(a, b, { steps: 10 });
  if (cancel) await key("Escape");
  await p.mouse.up();
};
try {
  await p.goto("https://test.local/");
  await btn("维多利亚 3，打开地图编辑器").focus();
  await shot("home");
  await key("Enter");
  await ready();
  const doc = JSON.parse(
    fs.readFileSync(
      fs.existsSync(".local/packaged07/campaign-canada.ems")
        ? ".local/packaged07/campaign-canada.ems"
        : ".local/packaged120/campaign-canada.ems",
    ),
  );
  doc.symbols[0].x = 2160;
  doc.symbols[0].y = 1020;
  doc.view.cityMode = "仅大城市";
  await load(doc);
  fs.writeFileSync(proof + "starter.ems", JSON.stringify(doc));
  await click("兵棋");
  await values("装甲兵", "旅");
  await click("深蓝底色");
  await p.locator("#unitSize").fill("90");
  await shot("editor");
  await click("开始放置");
  await p.mouse.move(784, 516);
  await shot("ghost");
  assert.ok(await btn("撤销").isDisabled());
  await p.mouse.click(784, 516);
  await p.mouse.move(10, 24);
  await shot("first");
  const first = await save();
  assert.equal(first.counters.length, 1);
  assert.equal(first.version, 8);
  assert.equal(first.counters[0].size, 90);
  assert.equal(first.counters[0].color, "#27466b");
  const order = (c) => [c.branch, c.echelon];
  assert.deepEqual(order(first.counters[0]), ["装甲兵", "旅"]);
  await one("步兵", "师", 512, 410);
  await one("炮兵", "团", 1060, 742);
  await key("Escape");
  await p.mouse.move(4, 4);
  await p.locator(".toast").waitFor({ state: "hidden", timeout: 6800 });
  await shot("pieces");
  const full = await save();
  assert.equal(full.counters.length, 3);
  fs.writeFileSync(proof + "example.ems", JSON.stringify(full));
  assert.deepEqual(full.arrows, doc.arrows);
  assert.deepEqual(full.edits, doc.edits);
  assert.deepEqual(full.symbols, doc.symbols);
  await load(full);
  await click("显示设置");
  await shot("display");
  await click("显示设置");
  await click("底图");
  await shot("presets");
  await click("底图");
  await p.mouse.dblclick(784, 516);
  await p.getByText("保存修改").waitFor();
  assert.equal(
    await p
      .getByRole("radio", { name: "旅", exact: true })
      .getAttribute("aria-checked"),
    "true",
  );
  await selected("炮兵");
  for (const bad of ["", "-1", "1.4", "1000", "3e2", "三"]) {
    await p.locator("#unitSize").fill(bad);
    assert.ok(await btn("保存修改").isDisabled());
    assert.match(await p.getByRole("alert").innerText(), /大小/);
  }
  await shot("error");
  await key("Escape");
  assert.ok(await btn("撤销").isDisabled());
  await click("编辑兵棋");
  await values("步兵", "营");
  await click("保存修改");
  const edited = await save();
  assert.equal(edited.counters[0].x, first.counters[0].x);
  await key("Control+z");
  assert.deepEqual((await save()).counters, full.counters);
  await key("Control+y");
  assert.deepEqual((await save()).counters, edited.counters);
  await drag(784, 516, 833, 558, true);
  assert.deepEqual((await save()).counters, edited.counters);
  await drag(784, 516, 833, 558);
  const moved = await save();
  assert.notEqual(moved.counters[0].x, edited.counters[0].x);
  await key("Control+z");
  assert.deepEqual((await save()).counters, edited.counters);
  await key("Control+y");
  await click("删除兵棋");
  assert.equal((await save()).counters.length, 2);
  await key("Control+z");
  assert.deepEqual((await save()).counters, moved.counters);
  await click("兵棋");
  await click("取消");
  assert.deepEqual((await save()).counters, moved.counters);
  await click("兵棋");
  await selected("步兵");
  await key("Tab");
  for (const name of ["营", "团", "旅", "师", "营"]) {
    const radio = p.getByRole("radio", { name, exact: true });
    assert.equal(await radio.getAttribute("aria-checked"), "true");
    assert.ok(await radio.evaluate((e) => document.activeElement === e));
    await key("ArrowRight");
  }
  await click("开始放置");
  await key("Escape");
  assert.deepEqual((await save()).counters, moved.counters);
  await one("装甲兵", "师", 833, 558);
  await click("切换重叠兵棋");
  await drag(833, 558, 755, 529);
  const buried = await save();
  assert.notEqual(buried.counters[0].x, moved.counters[0].x);
  assert.equal(buried.counters.length, 4);
  await p.keyboard.down("Space");
  await drag(755, 529, 856, 599);
  await p.keyboard.up("Space");
  await p.mouse.wheel(0, -175);
  await wait(380);
  const pan = await save();
  assert.deepEqual(pan.counters, buried.counters);
  assert.notEqual(pan.view.zoom, buried.view.zoom);
  assert.notEqual(pan.view.x, buried.view.x);
  if (fs.existsSync(proof + "exception.png"))
    fs.unlinkSync(proof + "exception.png");
  console.log(
    "通过兵种、四种编制、键盘选择、悬停、取消、双击、编辑、删除、撤销、重做、切换重叠、平移缩放和字段校验",
  );
} catch (e) {
  await shot("exception");
  throw e;
} finally {
  await app.close();
}
