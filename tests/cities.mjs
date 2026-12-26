import { decodeMap } from "../src/modules/hoi4.ts";
import { CityLayer } from "../src/cities.ts";
import { Model, frame } from "../src/model.ts";
const out = ".local/cities";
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
      window.injectName = "城市示例.ems";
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
  const tile = "钢铁雄心 IV，打开地图编辑器";

  await click(tile);
  await ready();
  const w = decodeMap(fs.readFileSync(pack + "world.bin").buffer);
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
  const overlay = async (page = p) =>
    PNG.sync.read(
      Buffer.from(
        await page
          .locator(".type")
          .evaluate((c) => c.toDataURL().split(",")[1]),
        "base64",
      ),
    );
  const closePixels = (a, b) => {
    let n = 0,
      d = 0,
      ink = 0;
    for (let i = 0; i < a.data.length; i += 4) {
      const x = a.data[i + 3],
        y = b.data[i + 3];
      if (x || y) ink++;
      if (Math.abs(x - y) > 80) n++;
      d += Math.abs(x - y);
    }
    console.log("标注比较", n, d, ink);
    assert.ok(n < ink * 0.05 && d < ink * 22);
  };
  const make = (x, y, zoom, preset = 0, extras = {}) => {
    const m = new Model(w, preset);
    Object.assign(m.view, {
      x,
      y,
      zoom,
      cityMode: "所有城市",
      cityLanguage: "中文",
      provinces: false,
      states: false,
      ...extras,
    });
    return m.document("full");
  };
  const plan = (d) =>
    atlas.plan(frame(w, d.view, r.width, r.height), d.view, d.preset, []).marks;
  function dots(pic, marks, ratio = 1) {
    for (const mark of marks) {
      const x = Math.floor(mark.x * ratio),
        y = Math.floor(mark.y * ratio);
      if (y >= pic.height) continue;
      const i = (y * pic.width + x) * 4;
      assert.ok(pic.data[i + 3] > 200, mark.id + " 城市点缺失");
      assert.ok(
        mark.major ? pic.data[i] > 120 : pic.data[i] < 115,
        mark.id + " 点色异常 " + pic.data.subarray(i, i + 4),
      );
    }
  }
  function labels(pic, marks, ratio = 1) {
    for (const { label } of marks) {
      if (!label) continue;
      const [a, b, c, d] = label.box.map((v) => Math.round(v * ratio));
      let dark = 0;
      for (let y = b; y < d; y++)
        for (let x = a; x < c; x++) {
          const i = (y * pic.width + x) * 4;
          if (pic.data[i] < 160 && pic.data[i + 3] > 120) dark++;
        }
      assert.ok(dark > 3, "缺少地名 " + label.text);
    }
  }
  assert.equal((await save()).view.cityLanguage, "中文");
  const original = make(2816, 1024, 1);
  delete original.view.cityMode;
  delete original.view.cityLanguage;
  await open(original);
  assert.ok(!(await overlay()).data.some(Boolean));
  await settings("所有城市");
  const world = make(2816, 1024, 1);
  await open(await save());
  await snap("world-zh");
  const major = plan(world);
  assert.equal(major.length, 224);
  assert.ok(major.every((m) => m.major));
  const worldOverlay = await overlay();
  dots(worldOverlay, major);
  labels(worldOverlay, major);
  await settings("仅大城市");
  closePixels(worldOverlay, await overlay());
  await settings("所有城市");
  await save();
  console.log(
    "世界视野",
    r,
    major.length,
    "个大城市",
    major.filter((m) => m.label).length,
    "个名称，世界两种模式标注吻合",
  );
  const east = make(4611, 817, 11.5);
  await open(east);
  await snap("region-zh");
  const zh = plan(east);
  const zhOverlay = await overlay();
  dots(zhOverlay, zh);
  labels(zhOverlay, zh);
  assert.ok(zh.some((m) => m.label?.text === "上海"));
  await click("显示设置");
  await snap("settings");
  await click("英文");
  await click("显示设置");
  await sleep(180);
  const enOverlay = await overlay();
  const english = await save();
  assert.equal(english.view.cityLanguage, "英文");
  const en = plan(english);
  assert.deepEqual(
    zh.map((m) => m.id),
    en.map((m) => m.id),
  );
  assert.ok(en.some((m) => m.label?.text === "Shanghai"));
  dots(enOverlay, en);
  labels(enOverlay, en);
  assert.ok(!zhOverlay.data.equals(enOverlay.data));
  await open(english);
  await snap("region-en");
  closePixels(enOverlay, await overlay());
  console.log(
    "华东及周边区域",
    zh.length,
    "个点",
    zh.filter((m) => !m.major).length,
    "个小城市，地名中 / 英",
    zh.filter((m) => m.label).length,
    en.filter((m) => m.label).length,
    "，重开吻合",
  );
  fs.writeFileSync(out + "/example.ems", JSON.stringify(east));
  await settings("仅大城市", "中文");
  await snap("region-major");
  const majors = plan({
    ...east,
    view: { ...east.view, cityMode: "仅大城市" },
  });
  const majorOverlay = await overlay();
  dots(majorOverlay, majors);
  labels(majorOverlay, majors);
  const sh = zh.find((m) => m.province === 7014);
  assert.equal(
    majorOverlay.data[(Math.floor(sh.y) * r.width + Math.floor(sh.x)) * 4 + 3],
    0,
  );
  await settings("关闭");
  assert.ok(!(await overlay()).data.some(Boolean));
  await snap("region-off");
  await settings("所有城市");
  closePixels(zhOverlay, await overlay());
  await save();
  const europe = make(2898, 511, 14, 1);
  await open(europe);
  await snap("dense");
  const island = make(3939.5, 1341.5, 87);
  await open(island);
  await snap("island");
  assert.equal(
    plan(island).find((m) => m.province === 4967).label.text,
    "马累",
  );
  dots(await overlay(), plan(island));
  const pair = make(2901, 521, 64, 0, { provinces: true, states: true });
  await open(pair);
  await snap("pair");
  dots(await overlay(), plan(pair));
  assert.equal(
    plan(pair).filter((m) => m.province === 3488 && m.label).length,
    2,
  );
  const coast = make(4695, 880, 63, 0, { provinces: true, states: true });
  await open(coast);
  await snap("coast");
  dots(await overlay(), plan(coast));
  const seam = make(5, 1685, 10);
  await open(seam);
  await snap("seam");
  dots(await overlay(), plan(seam));
  assert.equal(plan(seam).find((m) => m.province === 4286).label.text, "苏瓦");
  console.log("同省双城、上海海岸、跨世界接缝苏瓦通过");
  await open(make(4611, 817, 11.5, 2));
  await snap("history");
  await open(east);
  const normal = await exportPng("region-export", r.width);
  dots(normal, zh);
  labels(normal, zh);
  const high = await exportPng("region-export-2x", r.width * 2);
  dots(high, zh, 2);
  labels(high, zh, 2);
  await settings("英文");
  const abroad = await exportPng("region-en-export", r.width * 2);
  dots(abroad, en, 2);
  labels(abroad, en, 2);
  const all = await exportPng("world-export", 3840, true);
  await settings("仅大城市");
  const big = await exportPng("world-major-export", 3840, true);
  assert.ok(all.data.equals(big.data));
  await settings("关闭");
  const off = await exportPng("off-export", r.width);
  let mismatch = 0,
    signal = 0;
  for (let i = 0; i < normal.data.length; i += 4) {
    if (zhOverlay.data[i + 3] > 0) {
      signal++;
      continue;
    }
    if (normal.data.readUInt32BE(i) === off.data.readUInt32BE(i)) continue;
    // 屏幕与离屏画布的抗锯齿覆盖值会略有不同，比较一像素邻域。
    if (
      ![-r.width, 0, r.width].some((d) =>
        [-1, 0, 1].some((x) => zhOverlay.data[i + 4 * (d + x) + 3] > 0),
      )
    )
      mismatch++;
  }
  assert.ok(
    signal > 3000 && mismatch === 0,
    "视图与分片不吻合 " + mismatch + "/" + signal,
  );
  console.log(
    "PNG 区域 1 倍、2 倍及英文 2 倍定位通过，标注像素",
    signal,
    "超出 1 像素的差异",
    mismatch,
    "。3840 宽完整世界两种模式逐像素一致",
  );
  await settings("所有城市", "中文");
  await p.mouse.move(r.x + r.width / 2, r.y + r.height / 2);
  const wheel = async (delta) => {
    await p.mouse.move(r.x + r.width / 2, r.y + r.height / 2);
    await p.mouse.wheel(0, delta);
    await sleep(140);
  };
  for (let i = 0; i < 3; i++) await wheel(200);
  const away = await save();
  assert.ok(away.view.zoom < 5);
  dots(await overlay(), plan(away));
  assert.ok(plan(away).every((m) => m.major));
  for (let i = 0; i < 3; i++) await wheel(-200);
  const back = await save();
  assert.ok(Math.abs(back.view.zoom - 11.5) < 1e-5);
  dots(await overlay(), plan(back));
  const originalSh = plan(back).find((m) => m.province === 7014);
  await p.mouse.move(r.x + r.width / 2, r.y + r.height / 2);
  await p.mouse.down({ button: "middle" });
  await p.mouse.move(r.x + r.width / 2 + 56, r.y + r.height / 2 - 38, {
    steps: 4,
  });
  await p.mouse.up({ button: "middle" });
  const pan = await save();
  const newSh = plan(pan).find((m) => m.province === 7014);
  console.log("平移实测", newSh.x - originalSh.x, newSh.y - originalSh.y);
  assert.ok(
    Math.abs(newSh.x - originalSh.x - 56) < 0.5 &&
      Math.abs(newSh.y - originalSh.y + 38) < 0.5,
  );
  dots(await overlay(), plan(pan));
  await click("省份");
  await p.mouse.click(r.x + newSh.x, r.y + newSh.y);
  await ready();
  const painted = await save();
  assert.ok(painted.edits.some(([b]) => w.origin[b] === 7014));
  await click("像素");
  await click("州");
  dots(await overlay(), plan(painted));
  console.log("滚轮往返、平移、上海点位直接涂省、切换精度通过");
  const hd = await create(1480, 900, 2);
  try {
    const q = hd.page;
    await q.goto("https://test.local/");
    await q.evaluate((d) => {
      window.inject = d;
    }, east);
    await q.getByRole("button", { name: tile, exact: true }).click();
    await q.locator(".world").waitFor();
    for (const name of ["项目菜单", "打开项目"])
      await q.getByRole("button", { name, exact: true }).click();
    await q.waitForFunction(() => document.body.innerText.includes("1,150%"));
    await sleep(600);
    const pic = await overlay(q);
    assert.equal(pic.width, 2960);
    dots(pic, zh, 2);
    labels(pic, zh, 2);
    console.log("200% 设备缩放区域标注通过");
  } finally {
    await hd.ctx.close();
  }
} finally {
  await app.close();
}
