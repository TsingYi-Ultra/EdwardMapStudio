import fs from "node:fs";
import { desktop } from "./desktop.mjs";
import assert from "node:assert/strict";
import { setTimeout as sleep } from "node:timers/promises";
const dir = "evidence/0.7.0/",
  file = ".local/annotated07.png";
fs.mkdirSync(dir, { recursive: true });
const { app, page: p } = await desktop(file);
try {
  await p.goto("https://test.local/");
  const click = (name) =>
    p.getByRole("button", { name, exact: true }).first().click();
  const key = (k) => p.keyboard.press(k),
    move = (x, y) => p.mouse.move(x, y),
    tap = (x, y) => p.mouse.click(x, y);
  const canvas = p.locator(".world");
  const ready = async () => {
    await canvas.waitFor({ timeout: 35000 });
    await sleep(650);
    await p.getByText("正在排版…").waitFor({ state: "hidden", timeout: 30000 });
    await sleep(450);
  };
  const load = async (d) => {
    await p.evaluate((d) => {
      window.inject = d;
      window.injectName = "圣劳伦斯河 · 战局.ems";
    }, d);
    const old = await canvas.elementHandle();
    await click("项目菜单");
    await click("打开项目");
    await p.waitForFunction((el) => !el.isConnected, old);
    await ready();
  };
  const save = async () => {
    await p.evaluate(() => (window.saved = null));
    await key("Control+s");
    await p.waitForFunction(() => !!window.saved);
    return await p.evaluate(() => window.saved);
  };
  const screenshot = async (name) => {
    await p.locator(".toast").waitFor({ state: "hidden", timeout: 8000 });
    await sleep(300);
    await p.screenshot({ path: dir + name + ".png" });
  };
  await click("维多利亚 3，打开地图编辑器");
  await ready();
  const doc = JSON.parse(fs.readFileSync(".local/before07.ems"));
  Object.assign(doc.view, {
    x: 2360,
    y: 920,
    zoom: 7,
    states: false,
    provinces: false,
    labels: true,
    cityMode: "所有城市",
  });
  const points = [
    [
      [2266, 850],
      [2330, 868],
      [2373, 916],
    ],
    [
      [2432, 1086],
      [2416, 1014],
      [2402, 965],
    ],
    [
      [2090, 817],
      [2184, 856],
      [2236, 917],
    ],
  ];
  doc.arrows = points.map((line, i) => ({
    points: line.map(([x, y]) => ({ x, y })),
    id: i + 1,
    kind: i === 2 ? "defense" : "attack",
    width: i === 2 ? 6 : 8,
    color: ["#a53f23", "#213955", "#155c57"][i],
  }));
  await load(doc);
  await click("战斗图标");
  await move(762, 532);
  await screenshot("ghost");
  await key("Escape");
  assert.equal(await p.locator(".badgePanel").count(), 0);
  await key("s");
  await tap(760, 530);
  const change = async (name, value) => {
    let field = p.getByLabel(name, { exact: true });
    await field.fill(String(value));
    await field.press("Enter");
  };
  const color = async (hex) => {
    await p.locator(".badgePanel [type=color]").evaluate((el, hex) => {
      el.value = hex;
      el.dispatchEvent(new Event("change", { bubbles: true }));
    }, hex);
    await sleep(100);
  };
  await change("大小", 38);
  await change("角度", 17.5);
  await color("#893121");
  const drag = async (x, y, u, v) => {
    await move(x, y);
    await p.mouse.down();
    await p.mouse.move(u, v, { steps: 8 });
    await p.mouse.up();
    await sleep(100);
  };
  await drag(760, 530, 784, 516);
  await key("Control+z");
  await key("Control+y");
  await click("新建图标");
  await click("防御");
  await tap(517, 410);
  await change("角度", 0);
  await change("大小", 35);
  await color("#11564c");
  await click("新建图标");
  await click("集结");
  await tap(1170, 729);
  await change("角度", 347);
  await change("大小", 36);
  await color("#73501b");
  await tap(1170, 729);
  await key("Delete");
  await key("Control+z");
  await key("Control+y");
  await key("Control+z");
  await tap(784, 516);
  await move(10, 20);
  await screenshot("symbol-controls");
  const full = await save();
  console.log(full.symbols);
  assert.equal(full.version, 5);
  assert.equal(full.symbols.length, 3);
  assert.deepEqual(
    full.symbols.map((a) => [a.shape, a.color, a.angle, a.size]),
    [
      ["交战", "#893121", 17.5, 38],
      ["防御", "#11564c", 0, 35],
      ["集结", "#73501b", 347, 36],
    ],
  );
  assert.deepEqual(full.arrows, doc.arrows);
  assert.deepEqual(full.edits, doc.edits);
  assert.ok(Math.abs(full.symbols[0].x - 2395) < 1.1);
  await p.keyboard.down("Space");
  await drag(784, 516, 907, 585);
  await p.keyboard.up("Space");
  await p.mouse.wheel(0, -230);
  await sleep(360);
  const pan = await save();
  assert.notEqual(full.view.x, pan.view.x);
  assert.notEqual(full.view.zoom, pan.view.zoom);
  assert.deepEqual(pan.symbols, full.symbols);
  await load(full);
  await move(23, 36);
  await screenshot("symbols");
  assert.deepEqual((await save()).symbols, full.symbols);
  await click("导出图像");
  await click("当前视图 16∶9");
  await click("16K");
  await p.getByText("15,360 × 8,640 像素").waitFor();
  await screenshot("export16k");
  await p.getByLabel("宽度（像素）").fill("15500");
  assert.equal(
    await p.getByRole("button", { name: "选择位置并导出" }).isDisabled(),
    true,
  );
  await click("16K");
  await click("选择位置并导出");
  await p.getByText(/正在导出 PNG/).waitFor();
  await sleep(570);
  await click("取消导出");
  await p.getByText("已取消导出 PNG").waitFor({ timeout: 25000 });
  await click("导出图像");
  await click("4K");
  await click("选择位置并导出");
  await p.locator("dialog").waitFor({ state: "hidden", timeout: 60000 });
  assert.equal(fs.readFileSync(file).readUInt32BE(16), 3840);
  console.log(
    "旧项目、三类图标、移动、删除、平移缩放、撤销重做、重开、超限提示、取消和 4K 通过。",
  );
} finally {
  await app.close();
}
