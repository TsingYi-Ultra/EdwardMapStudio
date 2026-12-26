import { decodeMap } from "../src/modules/hoi4.ts";
import { exampleCountry } from "./country.ts";
import { Model, frame } from "../src/model.ts";
const out = ".local/refinement";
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
  const exportPng = async (name, width) => {
    await ready();
    await click("导出图像");
    await click("当前视图");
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
  const tile = "钢铁雄心 IV，打开地图编辑器";
  console.log("独立禁网生产前端", p.url());
  await btn(tile).waitFor();
  assert.equal(await p.locator("canvas").count(), 0);
  console.log(
    "主页",
    await p.evaluate(() => [
      innerWidth,
      innerHeight,
      devicePixelRatio,
      document.visibilityState,
      document.querySelector(".atlas img").naturalWidth,
    ]),
  );
  assert.ok(
    await p
      .locator(".atlas img")
      .evaluateAll(
        (imgs) =>
          imgs.length === 2 &&
          imgs.every((img) => img.complete && img.naturalWidth >= 1500),
      ),
  );
  await snap("home-desktop");
  const hd = await create(940, 640, 2);
  await hd.page.goto("https://test.local/");
  await hd.page.locator(".atlas img").last().waitFor();
  assert.deepEqual(
    await hd.page.evaluate(() => [innerWidth, innerHeight, devicePixelRatio]),
    [940, 640, 2],
  );
  const shot = PNG.sync.read(
    await hd.page.screenshot({ path: out + "/home-2x.png" }),
  );
  assert.equal(shot.width, 1880);
  await hd.page.getByRole("button", { name: tile, exact: true }).click();
  await hd.page.locator(".world").waitFor({ timeout: 35000 });
  await hd.page.getByRole("button", { name: "像素", exact: true }).click();
  const bounds = await hd.page.locator(".world").boundingBox();
  const scale = Math.min(bounds.width / 5632, bounds.height / 2048);
  await hd.page.mouse.click(
    bounds.x + bounds.width / 2 + (4040.5 - 2816) * scale,
    bounds.y + bounds.height / 2 + (100.5 - 1024) * scale,
  );
  await hd.page.getByRole("button", { name: "保存项目", exact: true }).click();
  await hd.page.waitForFunction(() => !!window.saved);
  assert.deepEqual(await hd.page.evaluate(() => window.saved.pixels), [
    [567240, 567241, 1],
  ]);
  await hd.ctx.close();
  console.log("200% 主页、地图像素命中通过");
  await click(tile);
  await ready();
  console.log("已打开编辑器");
  const w = decodeMap(fs.readFileSync(pack + "world.bin").buffer);
  const r = await canvas.boundingBox();
  console.log("画布", r);
  const pos = (doc, x, y) => {
    const f = frame(w, doc.view, r.width, r.height);
    return [r.x + (x - f.left) * f.scale, r.y + (y - f.top) * f.scale];
  };
  const point = (doc, x, y) => p.mouse.click(...pos(doc, x, y));
  const drag = async (a, b) => {
    await p.mouse.move(...a);
    await p.mouse.down();
    await p.mouse.move(...b, { steps: 4 });
    await p.mouse.up();
  };
  assert.deepEqual(await p.locator(".units button").allTextContents(), [
    "像素",
    "省份",
    "州",
  ]);
  const legacy = new Model(w).document("full");
  delete legacy.arrows;
  delete legacy.view.annotations;
  delete legacy.view.cityMode;
  delete legacy.view.cityLanguage;
  legacy.version = 2;
  legacy.unit = "小区块";
  Object.assign(legacy.view, { x: 3944, y: 1288, zoom: 128 });
  await open(legacy);
  assert.equal(await btn("省份").getAttribute("aria-pressed"), "true");
  await click("像素");
  await point(legacy, 3944.5, 1288.5);
  const one = await save();
  assert.deepEqual(one.pixels, [[1288 * w.w + 3944, 1288 * w.w + 3945, 1]]);
  await click("省份");
  await point(one, 3944.5, 1288.5);
  const province = await save();
  assert.equal(province.edits.length, 17);
  assert.deepEqual(province.pixels, []);
  await click("撤销");
  assert.deepEqual((await save()).pixels, one.pixels);
  await click("重做");
  assert.deepEqual((await save()).edits, province.edits);
  await click("州");
  await click("橡皮擦");
  await point(one, 3944.5, 1288.5);
  assert.deepEqual((await save()).edits, []);
  await click("单点填色");
  await point(one, 3944.5, 1288.5);
  const state = await save();
  const expected = new Model(w);
  expected.paintAt(1288 * w.w + 3944, "州", 1);
  assert.deepEqual(state.edits, expected.document("full").edits);
  console.log(
    "旧偏好、像素、同省断岛、州、橡皮与撤销重做通过",
    one.pixels,
    province.edits.length,
    state.edits.length,
  );
  const { m, ids, areas } = exampleCountry(w);
  const country = m.document("full");
  await open(country);
  await snap("three-labels");
  const ink = async () =>
    await p.locator("canvas.type").evaluate((c) => c.toDataURL().split(",")[1]);
  const viewLabels = PNG.sync.read(Buffer.from(await ink(), "base64"));
  const exportedLabels = await exportPng("three-labels-export", r.width);
  let white = 0,
    match = 0;
  const positions = [0, 0, 0];
  for (let i = 0; i < viewLabels.width * viewLabels.height; i++) {
    if (viewLabels.data[4 * i + 3] !== 255 || viewLabels.data[i * 4] < 250)
      continue;
    white++;
    // 屏幕使用 GPU，离屏文字由软件栅格化。容许抗锯齿边缘偏差一个输出像素。
    if (
      [-1481, -1480, -1479, -1, 0, 1, 1479, 1480, 1481].some(
        (k) => exportedLabels.data[4 * (i + k)] >= 210,
      )
    )
      match++;
    const x = i % viewLabels.width,
      y = Math.floor(i / viewLabels.width);
    positions[x < 610 ? 2 : y < 405 ? 1 : 0]++;
  }
  console.log("标签像素", areas, positions, white, match);
  assert.ok(positions.every((n) => n > 15) && match / white > 0.97);
  for (const b of ids[2]) m.paint(b, "省份", 0);
  m.commit();
  await open(m.document("full"));
  await snap("two-labels");
  const reduced = PNG.sync.read(Buffer.from(await ink(), "base64"));
  let kept = 0;
  for (let i = 0; i < viewLabels.width * viewLabels.height; i++) {
    if (i % viewLabels.width < 610) {
      assert.equal(reduced.data[4 * i + 3], 0);
      continue;
    }
    if (viewLabels.data[4 * i + 3] > 200) kept++;
    assert.equal(reduced.data[4 * i + 3], viewLabels.data[4 * i + 3]);
  }
  assert.ok(kept > 100);
  await open(country);
  await click("进攻线");
  console.log("开始进攻线验证");
  const xy = (x, y) => [r.x + x, r.y + y];
  await p.mouse.click(...xy(240, 245));
  await p.mouse.move(...xy(550, 380));
  await p.keyboard.press("Escape");
  assert.equal((await save()).arrows.length, 0);
  await drag(xy(370, 420), xy(621, 514));
  const arrow = await save();
  assert.equal(arrow.arrows.length, 1);
  assert.deepEqual(arrow.edits, country.edits);
  await click("撤销");
  assert.equal((await save()).arrows.length, 0);
  await click("重做");
  assert.deepEqual((await save()).arrows, arrow.arrows);
  await drag(xy(495, 467), xy(490, 484));
  const moved = await save();
  assert.notDeepEqual(moved.arrows, arrow.arrows);
  assert.equal(moved.arrows.length, 1);
  await drag(xy(616, 531), xy(787, 569));
  const changed = await save();
  assert.deepEqual(changed.arrows[0].points[0], moved.arrows[0].points[0]);
  assert.notDeepEqual(changed.arrows[0].points[1], moved.arrows[0].points[1]);
  await click("反向");
  assert.deepEqual(
    (await save()).arrows[0].points,
    [...changed.arrows[0].points].reverse(),
  );
  await click("反向");
  await click("增加控制点");
  assert.equal((await save()).arrows[0].points.length, 3);
  await click("撤销");
  await p.mouse.click(...xy(787, 569));
  await click("新建进攻线");
  await click("曲线");
  for (const a of [
    [1130, 460],
    [1020, 336],
    [930, 315],
    [870, 435],
  ])
    await p.mouse.click(...xy(...a));
  await p.keyboard.press("Enter");
  await btn("反向").waitFor();
  await p.getByLabel("线宽").fill("9");
  await p.getByLabel("线宽").press("Enter");
  await p.getByLabel("进攻线颜色").evaluate((el) => {
    el.value = "#9b392e";
    el.dispatchEvent(new Event("change", { bubbles: true }));
  });
  const both = await save();
  assert.equal(both.arrows[1].width, 9);
  assert.equal(both.arrows[1].color, "#9b392e");
  assert.equal(both.arrows[1].points.length, 4);
  await click("删除进攻线");
  assert.equal((await save()).arrows.length, 1);
  await click("撤销");
  assert.deepEqual((await save()).arrows, both.arrows);
  await click("重做");
  assert.equal((await save()).arrows.length, 1);
  await click("撤销");
  assert.deepEqual(await save(), both);
  await open();
  const reopened = await save();
  assert.deepEqual(reopened, both);
  fs.writeFileSync(out + "/example.ems", JSON.stringify(reopened));
  await open();
  await click("进攻线");
  await snap("arrows");
  const withArrow = PNG.sync.read(Buffer.from(await ink(), "base64"));
  const image = await exportPng("arrows-export", r.width);
  let count = 0,
    wrong = 0;
  for (let i = 0; i < withArrow.width * withArrow.height; i++) {
    const code = withArrow.data.readUInt32BE(4 * i);
    if (code !== 0x9b392eff && code !== 0xbd432eff) continue;
    count++;
    if (
      ![-1481, -1480, -1479, -1, 0, 1, 1479, 1480, 1481].some(
        (k) => image.data.readUInt32BE(4 * (i + k)) === code,
      )
    )
      wrong++;
  }
  console.log("箭头编辑器和导出对照", count, wrong);
  assert.ok(count > 3000 && wrong / count < 0.02);
  await click("显示设置");
  await p.getByLabel("显示进攻线").uncheck();
  await p.keyboard.press("Escape");
  const hidden = await exportPng("arrows-hidden", r.width);
  assert.deepEqual(Buffer.compare(hidden.data, exportedLabels.data), 0);
  await click("进攻线");
  await p.mouse.click(...xy(740, 270));
  await p.mouse.click(...xy(880, 200));
  await p.keyboard.press("Delete");
  assert.deepEqual((await save()).arrows, both.arrows);
  for (const width of [940, 1040, 1200, 1221, 1280, 1321, 1366, 1440, 1920]) {
    await p.setViewportSize({ width, height: 750 });
    const overflow = await p
      .locator("nav")
      .evaluate((n) => n.scrollWidth - n.clientWidth);
    console.log("工具栏溢出", width, overflow);
    assert.equal(overflow, 0);
  }
  await p.setViewportSize({ width: 1480, height: 900 });
  const seam = new Model(w).document("full");
  Object.assign(seam.view, { x: 0, y: 1669, zoom: 8 });
  await open(seam);
  await click("进攻线");
  await drag(xy(520, 401), xy(920, 384));
  const cross = await save();
  assert.ok(
    cross.arrows[0].points[0].x > 5400 && cross.arrows[0].points[1].x < 150,
  );
  const world = await exportPng("seam-arrow", 2960);
  assert.ok(
    world.data.toString(
      "hex",
      4 * (1440 + 785 * world.width),
      4 * (1440 + 785 * world.width) + 3,
    ) === "bd432e",
  );
  console.log("接缝、双倍导出、标注开关与宽度检查通过");
  console.log("界面验证完成");
} catch (e) {
  console.error(e);
  console.log((await p.locator("body").innerText()).slice(-500));
  await p.screenshot({ path: out + "/failure.png" });
  process.exitCode = 1;
} finally {
  await app.close();
}
