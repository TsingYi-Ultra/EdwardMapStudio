import { desktop } from "./desktop.mjs";
import fs from "node:fs";
import assert from "node:assert/strict";
import { setTimeout as wait } from "node:timers/promises";
const proof = "evidence/1.1.5/";
fs.mkdirSync(proof, { recursive: true });
const { page: p, app } = await desktop(".local/appearance100.png");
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
    window.injectName = "莱茵河 · 推演.ems";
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

// 通过正式界面和画布像素验证真实显示尺寸，避免用渲染函数验证其自身。
const log = [];
async function openProject(doc) {
  await p.evaluate((d) => {
    window.inject = d;
    window.injectName = "莱茵河 · 推演.ems";
  }, doc);
  await click("打开项目");
  await ready();
}
const file = ".local/packaged08/campaign-pieces-hearts.ems";
const base = JSON.parse(
  fs.readFileSync(
    fs.existsSync(file)
      ? file
      : ".local/packaged115/campaign-pieces-hearts.ems",
  ),
);
const { view } = base;
async function extent() {
  await wait(100);
  return await p.locator("canvas.type").evaluate((el) => {
    const w = el.width,
      h = el.height,
      ctx = el.getContext("2d"),
      image = ctx.getImageData(0, 0, w, h).data;
    let left = w,
      right = -1,
      top = h,
      bottom = -1;
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        if (image[(y * w + x) * 4 + 3] > 100) {
          left = Math.min(left, x);
          right = Math.max(right, x);
          top = Math.min(top, y);
          bottom = Math.max(bottom, y);
        }
      }
    return [
      right - left + 1,
      bottom - top + 1,
      (left + right + 1 - w) / 2,
      (top + bottom + 1 - h) / 2,
    ];
  });
}
async function about(label) {
  const dialog = p.getByRole("dialog");
  await dialog.waitFor();
  const content = await dialog.innerText();
  assert.match(content, /1\.1\.5/);
  assert.match(content, /免责声明[\s\S]*权利人/);
  assert.doesNotMatch(content, /内置|钢铁|维多利亚|CJK|快捷键/);
  await shot(label);
  await click("完成");
  return content;
}
const amount = p.locator("#unitSize"),
  tint = p.locator("#unitTint");
try {
  await p.goto("https://test.local/");
  await click("关于");
  const info = await about("about");
  const one = {
    ...base,
    version: 8,
    symbols: [],
    arrows: [],
    view: {
      ...view,
      labels: false,
      cityMode: "关闭",
      x: 2816,
      y: 1024,
      zoom: 1,
    },
    counters: [
      {
        id: 1,
        branch: "装甲兵",
        echelon: "旅",
        x: 2816,
        y: 1024,
        size: 100,
        color: "#fed7ae",
      },
    ],
  };
  await openProject(one);
  await p.locator(".brand").click();
  assert.equal(await about("about-editor"), info);
  await click("项目菜单");
  await click("操作与快捷键");
  await p.locator(".shortcuts").waitFor();
  await key("Escape");
  await p.mouse.move(30, 30);
  const center = [740, 490.5];
  for (let i = 0; i <= 16; i++) {
    if (i) await click("放大");
    const [w, h, x, y] = await extent(),
      z = 1.25 ** i;
    const desired = (1480 * z) / 320;
    assert.ok(
      Math.abs(
        h - (desired < 13 ? (desired * 40) / 58 : (desired * 60.8) / 58),
      ) <
        2 + desired * 0.02 &&
        Math.abs(w - (desired * 62) / 58) < 2 &&
        Math.abs(x) <= 1 &&
        Math.abs(
          y - (desired < 13 ? (desired * 9) / 58 : (-desired * 1.4) / 58),
        ) <
          1.5 + desired * 0.01,
      "比例或中心异常 " + [z, w, h, x, y],
    );
    log.push(
      "地图 " +
        (z * 100).toFixed(1) +
        "%，标准高度 " +
        desired.toFixed(2) +
        "，含编制标记与描边实测 " +
        w +
        " × " +
        h +
        "，中心差 " +
        x +
        "、" +
        y,
    );
  }
  for (let i = 0; i < 16; i++) await click("缩小");
  const initial = await extent();
  assert.ok(initial[1] <= 6);
  await p.mouse.move(...center);
  await p.getByText(/装甲兵 · 旅 X/).waitFor();
  await p.mouse.dblclick(...center);
  await btn("保存修改").waitFor();
  const slider = p.locator(".pieceSize input[type=range]");
  for (const [k, s] of [
    ["Home", "1"],
    ["End", "300"],
    ["ArrowLeft", "299"],
  ]) {
    await slider.press(k);
    assert.equal(await amount.inputValue(), s);
  }
  await click("还原标准大小");
  assert.equal(await amount.inputValue(), "100");
  for (const bad of ["", "-1", "0", "15.5", "301", "1e2", "A"]) {
    await amount.fill(bad);
    assert.ok(await btn("保存修改").isDisabled());
  }
  await amount.fill("65");
  for (const bad of ["", "fff", "qqq888", "#ffffff0", "blue", "abc xyz"]) {
    await tint.fill(bad);
    assert.ok(await btn("保存修改").isDisabled());
  }
  await tint.fill("3D145A");
  await btn("取消").click();
  assert.deepEqual((await save()).counters, one.counters);
  await click("编辑兵棋");
  await amount.fill("65");
  await tint.fill("3D145A");
  await click("保存修改");
  const edit = await save();
  assert.deepEqual(edit.counters, [
    { ...one.counters[0], size: 65, color: "#3d145a" },
  ]);
  await key("Control+z");
  assert.deepEqual((await save()).counters, one.counters);
  await key("Control+y");
  assert.deepEqual((await save()).counters, edit.counters);
  await click("兵棋");
  assert.equal(await amount.inputValue(), "65");
  assert.equal(await tint.inputValue(), "#3d145a");
  await click("取消");
  const shown = {
    ...base,
    version: 8,
    symbols: [],
    arrows: [],
    view: { ...view, x: 2930, y: 569, zoom: 12, cityMode: "仅大城市" },
    counters: [],
  };
  // 用相同坐标制作三个视距的实景示例，每一组都能在界面中独立选中和移动。
  const placements = [
    [559, 382, 0, 58],
    [565, 425, 2, 68],
    [606, 467, 0, 62],
    [660, 467, 2, 74],
    [673, 511, 0, 59],
    [622, 533, 1, 55],
    [542, 503, 1, 55],
    [579, 559, 0, 62],
    [696, 338, 0, 62],
    [712, 391, 2, 73],
    [747, 289, 1, 56],
    [766, 393, 0, 58],
    [771, 481, 0, 60],
    [832, 484, 2, 74],
    [848, 386, 1, 58],
    [887, 448, 0, 60],
  ];
  const unitScale = (1480 * 12) / 5632;
  shown.counters = placements.map(([x, y, b, size], i) => ({
    id: i + 1,
    branch: ["步兵", "炮兵", "装甲兵"][b],
    echelon: ["营", "旅", "团", "师"][i % 4],
    size,
    color: (i < 8
      ? ["#b7dff0", "#d6edf6", "#153d6c"]
      : ["#f7d690", "#fae9c6", "#893e29"])[b],
    x: 2930 + (x - 740) / unitScale,
    y: 569 + (y - 490.5) / unitScale,
  }));
  shown.view.x = 2916;
  shown.view.y = 552;
  for (const zoom of [6, 24, 12]) {
    shown.view.zoom = zoom;
    await load(shown);
    await p.mouse.move(35, 19);
    await p.locator(".toast").waitFor({ state: "hidden", timeout: 6800 });
    await shot("deployment-" + zoom);
    const doc = await save();
    assert.deepEqual(doc.counters, shown.counters);
    if (zoom === 12)
      fs.writeFileSync(proof + "deployment.ems", JSON.stringify(doc));
  }
  for (const i of [0, 1, 10, 12]) {
    const c = shown.counters[i],
      x = 740 + (c.x - shown.view.x) * unitScale,
      y = 490.5 + (c.y - shown.view.y) * unitScale;
    await p.mouse.dblclick(x, y);
    await btn("保存修改").waitFor();
    assert.equal(await amount.inputValue(), String(c.size));
    assert.equal(await tint.inputValue(), c.color);
    if (i === 1) {
      await amount.fill("88");
      await click("珊瑚红底色");
      await shot("deployment-edit");
    }
    await click("取消");
  }
  assert.deepEqual((await save()).counters, shown.counters);
  log.push(
    "16 枚兵棋的密集部署，三个倍率下坐标、大小、底色不变。四处独立双击与取消均通过。",
  );
  fs.writeFileSync(proof + "比例像素.txt", log.join("\n") + "\n");
  console.log(log[0], log[8], log[16], "大小、底色、取消、历史及关于通过");
} catch (error) {
  await shot("appearance-failure");
  throw error;
} finally {
  await app.close();
}
