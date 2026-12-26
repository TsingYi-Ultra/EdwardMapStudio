import { decodeVictoria } from "../src/modules/vic3.ts";
import { CityLayer } from "../src/cities.ts";
import { frame, Model, projectPoint } from "../src/model.ts";
import { profile } from "./profile.mjs";
import { walkVisible } from "../src/contour.ts";
const out = ".local/vic3";
fs.mkdirSync(out, { recursive: true });
const png = out + "/test.png";
import { setTimeout as sleep } from "node:timers/promises";
import { desktop } from "./desktop.mjs";
import fs from "node:fs";
import assert from "node:assert/strict";
import { PNG } from "pngjs";
const { app, create, pack, page: p } = await desktop(png);
try {
  await p.goto("https://test.local/");
  const btn = (name) => p.getByRole("button", { name, exact: true }).first();
  const click = (name) => btn(name).click();
  const canvas = p.locator(".world");
  const snap = async (name) => {
    await p.mouse.move(16, 31);
    await sleep(220);
    await p.locator(".toast").waitFor({ state: "hidden", timeout: 7000 });
    await p.screenshot({ path: out + "/" + name + ".png", timeout: 6500 });
  };
  const ready = async () => {
    await canvas.waitFor({ timeout: 35000 });
    await sleep(200);
    await p.getByText("正在排版…").waitFor({ state: "hidden", timeout: 15000 });
    await sleep(180);
  };
  const open = async (doc) => {
    const old = await canvas.elementHandle();
    await p.evaluate((d) => {
      window.inject = d;
      window.injectName = "维三地图.ems";
    }, doc);
    await click("项目菜单");
    await click("打开项目");
    await p.waitForFunction((el) => !el.isConnected, old);
    await ready();
  };
  const save = async () => {
    await p.evaluate(() => {
      window.saved = null;
    });
    await click("保存项目");
    await p.waitForFunction(() => !!window.saved);
    return p.evaluate(() => window.saved);
  };
  const exportPng = async (name, width, whole = false) => {
    await ready();
    await click("导出图像");
    await click(whole ? "完整世界" : "当前视图");
    const box = p.getByLabel("宽度（像素）");
    await box.fill(String(width));
    await box.press("Enter");
    await click("选择位置并导出");
    await p.locator("dialog").waitFor({ state: "hidden", timeout: 25000 });
    fs.copyFileSync(png, out + "/" + name + ".png");
    const image = PNG.sync.read(fs.readFileSync(png));
    assert.equal(image.width, width);
    return image;
  };
  const tile = "维多利亚 3，打开地图编辑器";

  await btn(tile).waitFor();
  await snap("home");
  assert.equal(await canvas.count(), 0);
  await click(tile);
  await ready();
  const w = decodeVictoria(fs.readFileSync(pack + "../vic3/world.bin").buffer);
  const atlas = new CityLayer(w);
  const r = await canvas.boundingBox();
  const settings = async (...choices) => {
    await click("显示设置");
    for (const name of choices) {
      await click(name);
      assert.equal(
        await p
          .locator('.viewmenu button[aria-label="' + name + '"]')
          .getAttribute("aria-pressed"),
        "true",
      );
    }
    await click("显示设置");
    await sleep(140);
  };

  const load = async (i) => {
    await click("底图");
    await p.locator("button.template").nth(i).click();
    await ready();
  };
  const panTo = async (doc, x, y, zoom) => {
    let d = structuredClone(doc);
    Object.assign(d.view, { x, y, zoom });
    await open(d);
    return frame(w, d.view, r.width, r.height);
  };
  const native = async () => {
    await click("项目菜单");
    await click("导出地图数据");
  };
  const coord = (f, x, y) => [
    r.x + (x - f.left) * f.scale,
    r.y + (y - f.top) * f.scale,
  ];
  const historical = new Model(w, 1).document("full");
  const blank = new Model(w).document("full");
  await snap("blank-cities");
  await settings("关闭");
  await snap("blank");
  await save();
  await load(1);
  await settings("关闭");
  await snap("1836");
  const world = await save();
  assert.equal(world.module, "vic3");
  assert.equal(world.groups.length, 449);
  await settings("所有城市");
  await snap("world");
  await save();
  const img = await exportPng("world-4k", 3840, true);
  assert.equal(img.height, 1695);
  await settings("仅大城市");
  await save();
  const twin = await exportPng("major-4k", 3840, true);
  assert.deepEqual(img.data, twin.data);
  console.log("维三 3840 宽世界导出所有城市与仅大城市像素相同");
  const africa = w.cityAtlas.cities.find((c) => c.en === "Kinshasa");
  const regional = structuredClone(historical);
  regional.view.cityMode = "所有城市";
  await panTo(regional, africa.x, africa.y, 14);
  await snap("africa");
  const denver = w.cityAtlas.cities.find((c) => c.en === "Denver");
  await panTo(regional, denver.x, denver.y, 18);
  await snap("america");
  await panTo(regional, 4248, 854, 17);
  await snap("region-zh");
  await settings("英文");
  await snap("region-en");
  await save();
  await panTo(world, 4266, 866, 42);
  await click("州");
  const f = frame(w, { x: 4266, y: 866, zoom: 42 }, r.width, r.height);
  const pid = w.vic.ids.indexOf("xD080A0");
  const cells = [];
  for (let i = 0; i < w.grid.length; i++) if (w.grid[i] === pid) cells.push(i);
  const at = cells[Math.floor(cells.length / 2)],
    point = coord(f, (at % w.w) + 0.5, Math.floor(at / w.w) + 0.5);
  await p.mouse.move(...point);
  await sleep(200);
  const info = await p.locator("footer").innerText();
  console.log(info);
  assert.match(info, /混合归属/);
  assert.match(info, /xD080A0/);
  await p.screenshot({ path: out + "/split.png" });
  await click("像素");
  await p.mouse.click(...point);
  const pix = await save();
  assert.deepEqual(pix.pixels, [[at, at + 1, pix.active]]);
  assert.equal(pix.edits.length, 0);
  await snap("pixel");
  await click("省份");
  await p.mouse.click(...point);
  const province = await save();
  assert.deepEqual(province.edits, [[pid, province.active]]);
  assert.equal(province.pixels.length, 0);
  await snap("province");
  await click("撤销");
  assert.deepEqual((await save()).pixels, pix.pixels);
  await click("重做");
  await click("州");
  await p.mouse.click(...point);
  const all = await save();
  assert.equal(all.edits.length, 6);
  await snap("state");
  await click("撤销");
  await save();
  await native();
  await p.waitForFunction(() => !!window.native);
  assert.equal(await p.evaluate(() => window.native.game), "vic3");
  console.log("单击像素、省份、州，分治归属、撤销、重做及原生数据菜单通过");
  const simple = structuredClone(blank);
  simple.view.cityMode = "关闭";
  const geo = await panTo(simple, 4266, 865, 10);
  await click("拖动填色");
  const a = [197, 468],
    b = [1293, 468];
  const hits = new Set();
  walkVisible(
    w,
    projectPoint(geo, a[0], a[1] - r.y),
    projectPoint(geo, b[0], b[1] - r.y),
    (i) => {
      if (w.kind[w.grid[i]] === 1) hits.add(w.grid[i]);
    },
  );
  await p.mouse.move(...a);
  await p.mouse.down();
  await p.mouse.move(...b, { steps: 1 });
  await p.mouse.up();
  await ready();
  const painted = await save();
  assert.deepEqual(new Set(painted.edits.map((x) => x[0])), hits);
  assert.ok(hits.size > 20);
  await snap("stroke");
  const widths = new Map();
  for (let i = 0; i < 10960; i++) {
    const q = projectPoint(geo, a[0] + i / 10, a[1] - r.y);
    const j = w.grid[Math.floor(q.y) * w.w + Math.floor(q.x)];
    if (hits.has(j)) widths.set(j, (widths.get(j) ?? 0) + 0.1);
  }
  const thin = [...widths].sort((a, b) => a[1] - b[1])[0];
  console.log(
    "一次高速笔画命中省份",
    hits.size,
    "最窄交段",
    w.vic.ids[thin[0]],
    thin[1].toFixed(1),
  );
  await click("撤销");
  assert.equal((await save()).edits.length, 0);
  await click("重做");
  await save();
  await native();
  await p.locator("dialog").waitFor();
  assert.match(await p.locator("dialog").innerText(), /国家代码/);
  await click("返回");
  await click("添加文字");
  await p.mouse.click(720, 468);
  const text = p.getByLabel("文字内容", { exact: true });
  await text.fill("莱茵联邦");
  await text.press("Enter");
  await p.getByLabel("国家代码").selectOption("FRA");
  await click("收起面板");
  const labeled = await save();
  assert.equal(labeled.groups[0].label.text, "莱茵联邦");
  assert.equal(labeled.groups[0].nativeTag, "FRA");
  await p.evaluate(() => (window.native = null));
  await native();
  await p.waitForFunction(() => !!window.native);
  console.log("自定义名称、未映射阻止及绑定 FRA 后导出通过");
  await panTo(world, 4127, 832, 7.3);
  await click("进攻线");
  await p.mouse.click(309, 490);
  await p.mouse.click(652, 564);
  await click("防守线");
  await click("曲线");
  for (const pt of [
    [938, 333],
    [848, 459],
    [885, 566],
    [816, 707],
  ])
    await p.mouse.click(...pt);
  await p.keyboard.press("Enter");
  await click("增加控制点");
  await click("改为折线");
  await click("改为曲线");
  const drag = async (x, y, u, v) => {
    await p.mouse.move(x, y);
    await p.mouse.down();
    await p.mouse.move(u, v, { steps: 5 });
    await p.mouse.up();
  };
  await drag(938, 333, 961, 325);
  await click("删除防守线");
  await click("撤销");
  await click("重做");
  await click("撤销");
  await ready();
  const doc = await save();
  assert.equal(doc.arrows.length, 2);
  assert.equal(doc.arrows[1].points.length, 5);
  assert.equal(doc.arrows[1].kind, "defense");
  assert.equal(doc.edits.length, 0);
  await click("显示设置");
  await p.getByLabel("显示防守线").uncheck();
  await click("显示设置");
  await snap("attack-only");
  const hidden = await save();
  assert.equal(hidden.view.defenses, false);
  await click("显示设置");
  await p.getByLabel("显示防守线").check();
  await click("显示设置");
  await save();
  await open(doc);
  await snap("lines");
  await click("防守线");
  await p.mouse.click(961, 325);
  await snap("handles");
  await p.keyboard.press("Escape");
  await click("单点填色");
  await p.setViewportSize({ width: 1600, height: 1055 });
  await ready();
  const lines = await exportPng("lines-4k", 3840);
  assert.equal(lines.height, 2160);
  await p.setViewportSize({ width: 1480, height: 900 });
  await ready();
  for (const line of doc.arrows) {
    let n = 0;
    for (let k = 0; k < lines.data.length; k += 4)
      if (
        lines.data.readUInt32BE(k) >>> 8 ===
        parseInt(line.color.slice(1), 16)
      )
        n++;
    assert.ok(n > 900);
    console.log(line.kind, "纯色像素", n);
  }
  await save();
  await panTo(simple, 0, 1650, 8);
  await click("防守线");
  await click("折线");
  for (const pt of [
    [216, 480],
    [740, 480],
    [1264, 480],
  ])
    await p.mouse.click(...pt);
  await p.keyboard.press("Enter");
  await click("单点填色");
  const seam = await save();
  assert.ok(seam.arrows[0].angular);
  assert.ok(
    seam.arrows[0].points[0].x > 7500 && seam.arrows[0].points.at(-1).x < 700,
  );
  const stripe = await exportPng("seam-defense", 2960);
  const pieces = [];
  let ink = false;
  let length = 0;
  for (let x = 0; x < stripe.width; x++) {
    const same =
      stripe.data.readUInt32BE(4 * (724 * stripe.width + x)) >>> 8 === 0xb56570;
    if (ink !== same) {
      if (length) pieces.push([ink, length]);
      length = 0;
      ink = same;
    }
    length++;
  }
  const gaps = pieces
      .slice(1)
      .filter((t) => !t[0])
      .map((t) => t[1]),
    bars = pieces.filter((t) => t[0]).map((t) => t[1]);
  console.log(
    "防守线跨世界接缝和分片",
    bars.length,
    "实段",
    Math.min(...bars),
    Math.max(...bars),
    "间隔",
    Math.min(...gaps),
    Math.max(...gaps),
  );
  assert.ok(
    bars.length > 35 &&
      Math.max(...bars) - Math.min(...bars) <= 2 &&
      Math.min(...gaps) > 10 &&
      Math.max(...gaps) - Math.min(...gaps) <= 2,
  );
  await panTo(simple, 7160, 2770, 4);
  await snap("coast");
  await panTo(simple, 4101, 811, 46);
  await snap("coast-detail");
  await panTo(historical, 4096, 1808, 1);
  if (!process.env.QUICK) {
    await p.setViewportSize({ width: 1920, height: 1080 });
    await sleep(700);
    await profile(p, click);
    await ready();
  }
  await save();
  await click("返回主页");
  await btn(tile).waitFor();
  await click("钢铁雄心 IV，打开地图编辑器");
  await ready();
  await open(doc);
  assert.equal((await save()).module, "vic3");
  console.log("从钢四跨模块打开维三项目通过");
} catch (err) {
  console.log((await p.locator("body").innerText()).slice(-270));
  await p.screenshot({ path: out + "/failure.png" });
  throw err;
} finally {
  await app.close();
}
