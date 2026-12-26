// 在独立 Edge 进程运行两版原始生产前端。旧版模块实际生成 v1 项目，两边按同一视口打开。
import fs from "node:fs";
import { PNG } from "pngjs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import assert from "node:assert/strict";
import { chromium } from "playwright-core";
import { decodeMap } from "../src/modules/hoi4.ts";
import { visibleCell, walkVisible } from "../src/contour.ts";
import { cell, frame, projectPoint, Model } from "../src/model.ts";
import { createHash } from "node:crypto";
const old = path.resolve(process.argv[2] || ".tools/source-check");
const dir = "src-tauri/resources/hoi4/",
  dest = ".local/comparison";
fs.mkdirSync(dest, { recursive: true });
const file = (f) => fs.readFileSync(f);
const w = decodeMap(file(dir + "world.bin").buffer);
const key = w.pack.legacy[0],
  v1file = process.argv[3] || ".local/" + key + ".bin";
const legacy = await import(pathToFileURL(path.join(old, "src/model.ts")).href);
const prev = legacy.decodeMap(file(v1file).buffer);
const legacyHash = createHash("sha256")
  .update(prev.grid)
  .update(
    JSON.stringify([
      prev.kind,
      prev.state,
      prev.fragments,
      prev.wrap,
      prev.starts,
    ]),
  )
  .digest("hex");
assert.equal(legacyHash, w.pack.mapping);
assert.equal(prev.key, key);
const scenes = [
  ["continent", 4890, 1735, 3.65],
  ["junction", 3241, 686, 76],
  ["long-coast", 4760, 920, 23],
  ["coast", 4694, 881, 108],
  ["inland", 2903, 541, 99],
  ["enclave", 2843, 550, 128],
  ["narrow", 4586, 1034, 191],
  ["island", 3944, 1294, 156],
  ["seam", 0, 1669, 67],
  ["region", 3000, 555, 16],
];
const cases = scenes.map(([name, x, y, zoom]) => {
  const model = new legacy.Model(prev, 1);
  if (name === "enclave") {
    model.paint(11506, "省份", model.active);
    model.commit();
  }
  Object.assign(model.view, { x, y, zoom, labels: false });
  const project = JSON.parse(JSON.stringify(model.document("full")));
  assert.deepEqual(Model.open(w, project).fill, model.fill);
  return { name, project };
});
const testModel = new legacy.Model(prev);
testModel.paintAt(1288 * 5632 + 3944, "小区块", 1);
testModel.paintAt(100 * 5632 + 4040, "像素", 3);
testModel.commit();
testModel.replace({
  ...testModel.group,
  label: { ...testModel.group.label, text: "大明 · Beiping 1936" },
});
const saved = JSON.parse(JSON.stringify(testModel.document("full")));
fs.writeFileSync(dest + "/legacy.ems", JSON.stringify(saved));
const restored = Model.open(w, saved);
assert.deepEqual(restored.fill, testModel.fill);
assert.deepEqual(restored.pixels, testModel.pixels);
assert.equal(restored.unit, "省份");
for (const [i, g] of testModel.groups)
  assert.deepEqual(restored.groups.get(i), {
    ...g,
    label: { ...g.label, secondary: true },
  });
const middle = path.resolve(process.argv[4] || ".local/reference020");
const v2 = await import(pathToFileURL(path.join(middle, "src/model.ts")).href);
const oldDoc = v2.Model.open(w, saved).document("full");
assert.equal(oldDoc.version, 2);
assert.deepEqual(
  Model.open(w, oldDoc).document("full"),
  restored.document("full"),
);
assert.throws(
  () => Model.open(w, { ...saved, map: "a".repeat(64) }),
  /版本不一致/,
);
const upgraded = restored.document("full");
assert.throws(
  () => Model.open(w, { ...upgraded, mapping: "f".repeat(64) }),
  /版本不一致/,
);
console.log("旧版地图源映射与项目往返通过", legacyHash);
const browser = await chromium.launch({
  executablePath:
    "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe",
  headless: true,
  args: ["--enable-webgl", "--ignore-gpu-blocklist"],
});
try {
  for (const ver of [1, 2, 3]) {
    const oldVersion = ver === 1;
    const ctx = await browser.newContext({
      viewport: { width: 1280, height: 875 },
      offline: true,
      deviceScaleFactor: 1,
      locale: "zh-CN",
    });
    const p = await ctx.newPage();
    p.setDefaultTimeout(9000);
    p.on("pageerror", (e) => console.log("错误", e));
    await ctx.route("**/*", (route) => {
      const u = new URL(route.request().url()),
        q = u.pathname;
      assert.equal(u.origin, "https://test.local");
      if (q === "/capture") {
        fs.writeFileSync(
          dest + "/curve-export.png",
          route.request().postDataBuffer(),
        );
        return route.fulfill({ body: "ok" });
      }
      const packed = {
        "/pack/old": v1file,
        "/pack/serif.ttf": dir + "serif.ttf",
        "/pack/world.bin":
          ver === 2
            ? process.argv[5] || ".local/reference030/world.bin"
            : dir + "world.bin",
        "/pack/atlas.png": dir + "atlas.png",
        "/pack/victoria.png": dir + "../vic3/victoria.png",
      };
      const f =
        packed[q] ||
        path.join(
          oldVersion ? old : ver === 2 ? middle : ".",
          "dist",
          q === "/" ? "index.html" : q,
        );
      return fs.existsSync(f)
        ? route.fulfill({
            path: f,
            contentType: f.endsWith(".wasm") ? "application/wasm" : undefined,
          })
        : route.fulfill({ status: 404 });
    });
    await p.addInitScript((key) => {
      const read = async (name) => (await fetch("/pack/" + name)).arrayBuffer();
      window.__TAURI_EVENT_PLUGIN_INTERNALS__ = {
        unregisterListener: () => {},
      };
      window.__TAURI_INTERNALS__ = {
        metadata: { currentWindow: { label: "main" } },
        transformCallback: () => 1,
        invoke: async (cmd, args) => {
          switch (cmd) {
            case "settings":
              return {
                prefs: { key, variant: "full", matte: false, recent: [] },
                font: true,
                recovery: false,
              };
            case "load_font":
              return read("serif.ttf");
            case "load_map":
              return read("old");
            case "bundled":
              return read(args.name);
            case "open_project":
              return { doc: window.doc, path: "对照地图.ems", restored: false };
            case "destination":
              return "对照地图.ems";
            case "write_image":
              await fetch("/capture", { method: "POST", body: args });
              return;
            case "save_project":
              if (args.path) window.saved = JSON.parse(args.data);
              return;
            default:
              return 1;
          }
        },
      };
    }, key);
    const click = (name) =>
      p.getByRole("button", { name, exact: true }).first().click();
    await p.goto("https://test.local/");
    if (!oldVersion) await click("钢铁雄心 IV，打开地图编辑器");
    const canvas = p.locator(".world");
    await canvas.waitFor();
    const capture = async (name) => {
      await p.mouse.move(24, 31);
      await p.waitForTimeout(170);
      const bb = await canvas.boundingBox();
      assert.equal(bb.width, 1280);
      assert.equal(bb.height, 720);
      await p.screenshot({
        clip: { x: bb.x + 100, y: bb.y + 48, width: 1080, height: 600 },
        path: dest + "/" + name + ".png",
      });
    };
    const open = async (doc) => {
      await p.evaluate((d) => {
        window.doc = d;
        window.saved = null;
      }, doc);
      await click("项目菜单");
      await click("打开项目");
      await p.waitForTimeout(200);
      await p.getByText("正在排版…").waitFor({ state: "hidden" });
    };
    const save = async () => {
      await p.evaluate(() => (window.saved = null));
      await click("保存项目");
      await p.waitForFunction(() => !!window.saved);
      return p.evaluate(() => window.saved);
    };
    if (ver === 3) {
      await open({ ...saved, map: "b".repeat(64) });
      await p.getByText(/地图版本不一致/).waitFor();
      await click("返回");
      await open(saved);
      const doc = await save();
      assert.deepEqual(doc, upgraded);
    }
    for (const { name, project } of cases) {
      await open(project);
      const roundTrip = await save();
      assert.deepEqual(
        roundTrip.view,
        ver === 3
          ? {
              ...project.view,
              annotations: true,
              cityMode: "关闭",
              cityLanguage: "中文",
            }
          : project.view,
      );
      assert.deepEqual(roundTrip.edits, project.edits);
      await capture(
        name + (oldVersion ? "-before" : ver === 2 ? "-020" : "-after"),
      );
    }
    if (ver === 3) {
      const m = new legacy.Model(prev);
      Object.assign(m.view, { x: 2901, y: 539, zoom: 216 });
      await open(m.document("full"));
      const f = frame(w, m.view, 1280, 720),
        rect = await canvas.boundingBox();
      let best = null;
      outer: for (let y = 100; y < 590; y += 2)
        for (let x = 200; x < 1050; x += 2) {
          const point = projectPoint(f, x, y),
            cur = visibleCell(w, point.x, point.y),
            raw = cell(w, point.x, point.y);
          const here = w.blocks[cur],
            other = w.blocks[raw];
          if (here === other || !m.eligible(here) || !m.eligible(other))
            continue;
          const same = (x, y) => {
            const pt = projectPoint(f, x, y);
            return w.blocks[visibleCell(w, pt.x, pt.y)] === here;
          };
          if (
            ![
              [-5, 0],
              [5, 0],
              [0, -5],
              [0, 5],
            ].every(([a, b]) => same(x + a, y + b))
          )
            continue;
          best = { x, y, here, other };
          break outer;
        }
      assert.ok(best);
      const { x, y, here, other } = best;
      await p.mouse.click(x + rect.x, y + rect.y);
      const a = await save();
      assert.deepEqual(a.edits, [[here, 1]]);
      await p.mouse.move(x + rect.x, y + rect.y);
      await capture("curve-selected");
      await click("导出图像");
      await click("当前视图");
      await p.getByLabel("宽度（像素）").fill("1280");
      await p.getByLabel("宽度（像素）").press("Enter");
      await click("选择位置并导出");
      await p.locator("dialog").waitFor({ state: "hidden", timeout: 30000 });
      const image = PNG.sync.read(file(dest + "/curve-export.png"));
      assert.equal(image.width, 1280);
      assert.equal(image.height, 720);
      assert.equal(
        image.data.toString("hex", 4 * (x + y * 1280), 4 * (x + y * 1280) + 3),
        "b85f48",
      );
      let examined = 0,
        changed = 0,
        missed = 0;
      for (let row = 1; row < 720; row += 2)
        for (let col = 1; col < 1280; col += 2) {
          const pt = projectPoint(f, col + 0.5, row + 0.5);
          const pick = w.blocks[visibleCell(w, pt.x, pt.y)];
          const code = image.data.toString(
            "hex",
            4 * (col + 1280 * row),
            4 * (col + 1280 * row) + 3,
          );
          if (!["b85f48", "ede5cf"].includes(code)) continue;
          if ((pick === here) !== (code === "b85f48")) missed++;
          if (pick !== w.blocks[cell(w, pt.x, pt.y)]) changed++;
          examined++;
        }
      console.log("边界导出与点选比对", { examined, changed, missed });
      assert.ok(examined > 150000 && changed > 1000);
      assert.equal(missed, 0);
      await click("撤销");
      await click("重做");
      assert.deepEqual((await save()).edits, [[here, 1]]);
      await click("撤销");
      await canvas.focus();
      await p.mouse.move(x + rect.x, y + rect.y);
      await p.keyboard.press("ArrowRight");
      await p.keyboard.press("ArrowLeft");
      await p.keyboard.press("Enter");
      assert.deepEqual((await save()).edits, [[here, 1]]);
      await click("撤销");
      await click("拖动填色");
      await p.mouse.move(x + rect.x, y + rect.y);
      await p.mouse.down();
      await p.mouse.move(x + rect.x + 2, y + rect.y + 1);
      await p.mouse.up();
      assert.deepEqual((await save()).edits, [[here, 1]]);
      await click("撤销");
      await p.mouse.move(170 + rect.x, 274 + rect.y);
      await p.mouse.down();
      await p.mouse.move(1109 + rect.x, 402 + rect.y);
      await p.mouse.up();
      const expected = new Set();
      walkVisible(
        w,
        projectPoint(f, 170, 274),
        projectPoint(f, 1109, 402),
        (i) => {
          if (m.eligible(w.blocks[i])) expected.add(w.blocks[i]);
        },
      );
      assert.deepEqual(
        (await save()).edits.map((v) => v[0]),
        [...expected].sort((a, b) => a - b),
      );
      console.log("弯角点击、短笔画、撤销重做与跨省长笔画通过", best, [
        ...expected,
      ]);
    }
    await ctx.close();
  }
} finally {
  await browser.close();
}
