import { profile } from "./profile.mjs";
import { desktop } from "./desktop.mjs";
import fs from "node:fs";
import assert from "node:assert/strict";
import { PNG } from "pngjs";
// 在独立 Edge 测试上下文载入生产构建，宿主文件选择器和 IPC 改用内存替身。
// 此集成测试的地理坐标专用于 1.20.2.1 的本机缓存。
const { app, requests, page } = await desktop();
const snap = async (name) => {
  await page.waitForTimeout(320);
  await page.screenshot({ path: ".local/" + name + ".png" });
};
const btn = (name) => page.getByRole("button", { name, exact: true }).first();
const click = async (name) => btn(name).click();
const ready = async () => {
  await page.waitForTimeout(110);
  await page
    .getByText("正在排版…")
    .waitFor({ state: "hidden", timeout: 12000 });
};
const load = async (i) => {
  await click("底图");
  await page.locator("button.template").nth(i).click();
  await ready();
};
const save = async () => {
  await click("保存项目");
  await page.waitForTimeout(220);
};
const pos = async (x, y) => {
  const {
    x: L,
    y: T,
    width,
    height,
  } = await page.locator(".world").boundingBox();
  const s = Math.min(width / 5632, height / 2048);
  return [L + width / 2 + (x - 2816) * s, T + height / 2 + (y - 1024) * s];
};
const near = async (x, y) => {
  const v = await page.evaluate(() => window.saved.view);
  const {
    x: L,
    y: T,
    width,
    height,
  } = await page.locator(".world").boundingBox();
  const s = Math.min(width / 5632, height / 2048) * v.zoom;
  return [L + width / 2 + (x - v.x) * s, T + height / 2 + (y - v.y) * s];
};
const draw = async (x, y, X, Y) => {
  await page.mouse.move(...(await pos(x, y)));
  await page.mouse.down();
  await page.mouse.move(...(await pos(X, Y)), { steps: 1 });
  await page.mouse.up();
};
try {
  await page.goto("https://test.local/");
  const tile = "钢铁雄心 IV，打开地图编辑器";
  await btn(tile).waitFor();
  assert.equal(await page.locator("canvas").count(), 0);
  assert.ok(!requests.includes("world.bin"));
  assert.ok(
    await page.evaluate(() =>
      [...document.fonts].some(
        (f) => f.family === "EdwardSerif" && f.status === "loaded",
      ),
    ),
  );
  await snap("home");
  const font = await page.evaluate(() => {
    const ctx = document.createElement("canvas").getContext("2d");
    ctx.font = "100px EdwardSerif";
    return ["大明 · Beiping 1936", "大明", "Beiping", "1936"].map(
      (t) => ctx.measureText(t).width,
    );
  });
  console.log("内置字体字宽", font);
  assert.ok(Math.abs(font[1] - 200) < 1);
  await click("关于");
  await snap("about");
  await click("完成");
  await btn(tile).focus();
  await page.keyboard.press("Enter");
  await page.locator(".world").waitFor();
  await ready();
  await click("返回主页");
  await btn(tile).waitFor();
  assert.equal(await page.locator("canvas").count(), 0);
  const t = Date.now();
  await click(tile);
  await page.locator(".world").waitFor();
  await ready();
  assert.equal(requests.filter((a) => a === "world.bin").length, 1);
  console.log("主页及键盘进入通过，再进入至排版完成", Date.now() - t);
  console.log(
    "渲染器",
    await page.evaluate(() => {
      const g = document.querySelector(".world").getContext("webgl2");
      return g.getParameter(
        g.getExtension("WEBGL_debug_renderer_info").UNMASKED_RENDERER_WEBGL,
      );
    }),
  );
  await snap("blank");
  if (process.env.QUICK) {
    await app.close();
    process.exit(0);
  }
  assert.deepEqual(await page.locator(".units button").allTextContents(), [
    "像素",
    "省份",
    "州",
  ]);
  assert.equal(await btn("省份").getAttribute("aria-pressed"), "true");
  await click("像素");
  // 快速定位马尔代夫同一省份内相互分离的小岛。
  await page.mouse.move(...(await pos(3944.5, 1288.5)));
  for (let i = 0; i < 15; i++) {
    await page.mouse.wheel(0, -130);
    await page.waitForTimeout(30);
  }
  await page.waitForTimeout(240);
  await save();
  const here = await near(3944.5, 1288.5);
  await page.mouse.click(...here);
  await click("返回主页");
  await page.getByText("保存当前修改？").waitFor();
  await click("取消");
  await save();
  const isl = await page.evaluate(() => window.saved.pixels);
  console.log("岛屿单像素", JSON.stringify(isl));
  assert.equal(isl.length, 1);
  await page.mouse.move(...here);
  await page.mouse.down({ button: "middle" });
  await page.mouse.move(740, 400);
  await page.mouse.up({ button: "middle" });
  await page.waitForTimeout(4500);
  await snap("islands");
  await save();
  const target = await near(3944.5, 1288.5);
  await click("省份");
  await page.mouse.click(...target);
  await save();
  assert.equal((await page.evaluate(() => window.saved.edits)).length, 17);
  await click("撤销");
  await save();
  assert.deepEqual(await page.evaluate(() => window.saved.pixels), isl);
  await click("适应全图");
  await load(0);
  await click("底图");
  await snap("templates");
  await page.locator("button.template").nth(1).click();
  await ready();
  await snap("1936");
  await load(2);
  await snap("1939");
  await page.setViewportSize({ width: 1920, height: 1080 });
  await page.waitForTimeout(360);
  await profile(page, click);
  await ready();
  await click("显示设置");
  await page.getByLabel("减少透明效果").check();
  await page.keyboard.press("Escape");
  await click("底图");
  await snap("matte");
  await page.keyboard.press("Escape");
  await page.setViewportSize({ width: 960, height: 650 });
  await click("调色板");
  await snap("palette");
  await page.keyboard.press("Escape");
  await click("底图");
  await snap("narrow");
  await page.keyboard.press("Escape");
  await page.setViewportSize({ width: 1480, height: 900 });
  await click("显示设置");
  await page.getByLabel("减少透明效果").uncheck();
  await page.keyboard.press("Escape");
  await load(0);
  await page.mouse.click(...(await pos(3100, 510)));
  await page.mouse.move(...(await pos(3100, 510)));
  for (let i = 0; i < 13; i++) {
    await page.mouse.wheel(0, -128);
    await page.waitForTimeout(34);
  }
  await snap("point");
  await click("适应全图");
  await click("州");
  await click("拖动填色");
  await draw(2900, 505, 3760, 525);
  await page.mouse.move(...(await pos(3320, 515)));
  for (let i = 0; i < 6; i++) {
    await page.mouse.wheel(0, -125);
    await page.waitForTimeout(34);
  }
  await snap("stroke");
  await click("适应全图");
  await click("撤销");
  await click("重做");
  await click("橡皮擦");
  await page.mouse.click(...(await pos(3100, 510)));
  await click("撤销");
  await click("调色板");
  await page.getByLabel("十六进制").fill("#407B7E");
  await click("应用颜色");
  await click("拖动填色");
  for (let y = 300; y < 670; y += 46) await draw(2840, y, 3740, y + 10);
  await click("领地与文字");
  await page
    .getByPlaceholder("输入国家或地区名称")
    .fill("大明 · Beiping 1936 𪀋");
  await page.keyboard.press("Enter");
  await ready();
  await snap("label-panel");
  await click("收起面板");
  await page.mouse.move(520, 139);
  await snap("before");
  for (let y = 280; y < 810; y += 35) await draw(3200, y, 4520, y);
  await page.mouse.move(520, 139);
  await ready();
  await snap("after");
  await save();
  await load(0);
  await click("项目菜单");
  await click("打开项目");
  await ready();
  await snap("reload");
  await click("导出图像");
  await page.getByLabel("透明背景（海洋与湖泊）").check();
  await snap("export");
  const st = Date.now();
  await click("选择位置并导出");
  await page.locator("dialog").waitFor({ state: "hidden", timeout: 50000 });
  const png = PNG.sync.read(fs.readFileSync(".local/test.png"));
  console.log("透明导出", Date.now() - st, png.width, png.height);
  assert.equal(png.width, 3840);
  assert.equal(png.height, 1396);
  let clear = 0,
    ink = 0;
  for (let i = 0; i < png.data.length; i += 4) {
    if (!png.data[i + 3]) clear++;
    else ink++;
  }
  assert.ok(clear > 1e6 && ink > 1e6);
  console.log("透明与非透明像素", clear, ink);
  await page.waitForTimeout(300);
  fs.copyFileSync(".local/test.png", ".local/transparent.png");
  await page.setViewportSize({ width: 1536, height: 1019 });
  await page.waitForTimeout(200);
  await click("导出图像");
  await click("当前视图");
  await page.getByLabel("透明背景（海洋与湖泊）").uncheck();
  await click("选择位置并导出");
  await page.locator("dialog").waitFor({ state: "hidden", timeout: 50000 });
  const full = PNG.sync.read(fs.readFileSync(".local/test.png"));
  console.log("当前视图", full.width, full.height);
  assert.equal(full.height, 2160);
  assert.equal(full.width, 3840);
  fs.copyFileSync(".local/test.png", ".local/4K.png");
  await page.setViewportSize({ width: 1480, height: 900 });
  await page.evaluate(() => {
    const gl = document.querySelector(".world").getContext("webgl2"),
      ext = gl.getExtension("WEBGL_lose_context");
    ext.loseContext();
    setTimeout(() => ext.restoreContext(), 350);
  });
  await page.waitForTimeout(1000);
  await snap("restored");
  await load(0);
  await click("像素");
  await page.mouse.move(...(await pos(4040, 100)));
  for (let i = 0; i < 18; i++) {
    await page.mouse.wheel(0, -140);
    await page.waitForTimeout(35);
  }
  await page.waitForTimeout(280);
  await save();
  const anchor = await near(4040.5, 100.5);
  await page.mouse.click(...anchor);
  await save();
  const pix = await page.evaluate(() => window.saved.pixels);
  console.log("像素保存", JSON.stringify(pix));
  assert.equal(pix.length, 1);
  assert.equal(pix[0][1] - pix[0][0], 1);
  await click("拖动填色");
  await page.mouse.move(...(await near(4034.5, 104.5)));
  await page.mouse.down();
  await page.mouse.move(...(await near(4047.5, 102.5)), { steps: 1 });
  await page.mouse.up();
  await page.waitForTimeout(4600);
  await snap("pixel");
  await click("撤销");
  await save();
  assert.deepEqual(await page.evaluate(() => window.saved.pixels), pix);
  await click("重做");
  await click("省份");
  await page.mouse.click(...anchor);
  await save();
  assert.equal((await page.evaluate(() => window.saved.pixels)).length, 0);
  await click("撤销");
  await save();
  assert.ok((await page.evaluate(() => window.saved.pixels)).length > 0);
  await page.setViewportSize({ width: 1536, height: 1019 });
  await page.waitForTimeout(350);
  await click("导出图像");
  await click("当前视图");
  await click("选择位置并导出");
  await page.locator("dialog").waitFor({ state: "hidden", timeout: 50000 });
  const cells = PNG.sync.read(fs.readFileSync(".local/test.png"));
  const [x, y] = await near(4040.5, 100.5);
  const box = await page.locator(".world").boundingBox();
  const i =
    (Math.floor(((y - box.y) * cells.height) / box.height) * cells.width +
      Math.floor(((x - box.x) * cells.width) / box.width)) *
    4;
  assert.equal(cells.data.toString("hex", i, i + 3), "b85f48");
  console.log("像素导出颜色核对通过");
  await click("领地与文字");
  await page.getByPlaceholder("输入国家或地区名称").fill("缺字🦁");
  await page.keyboard.press("Enter");
  await ready();
  await click("导出图像");
  await click("选择位置并导出");
  await page.getByText(/内置字体缺少以下字符/).waitFor();
  console.log("缺字阻止导出");
  await click("返回");
  await page.waitForFunction(() => sessionStorage.getItem("auto"));
  const backup = await page.evaluate(() =>
    JSON.parse(sessionStorage.getItem("auto")),
  );
  const tRestart = Date.now();
  await page.reload();
  await btn("恢复项目").waitFor();
  assert.equal(await page.locator("canvas").count(), 0);
  await ready();
  console.log("重新启动至主页恢复入口", Date.now() - tRestart);
  await click("恢复项目");
  await page.locator(".world").waitFor();
  await ready();
  await save();
  assert.deepEqual(await page.evaluate(() => window.saved), backup);
  console.log("自动保存恢复通过");
  console.log("流程结束");
} catch (e) {
  console.log(e);
  console.log((await page.locator("body").innerText()).slice(-650));
  await snap("failure");
  process.exitCode = 1;
} finally {
  await app.close();
}
