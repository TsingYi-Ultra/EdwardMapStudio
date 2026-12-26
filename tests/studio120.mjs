import assert from "node:assert/strict";
import fs from "node:fs";
import { PNG } from "pngjs";
import { desktop } from "./desktop.mjs";
import { Model } from "../src/model";
import { decodeVictoria } from "../src/modules/vic3";
import { decodeMap } from "../src/modules/hoi4";
const out = "evidence/1.2.0/";
fs.mkdirSync(out, { recursive: true });
const { app, create, page } = await desktop();
const errors = [];
const png = new PNG({ width: 192, height: 128 });
for (let y = 0; y < png.height; y++)
  for (let x = 0; x < png.width; x++) {
    const color =
      y < 40
        ? [27, 80, 99, 255]
        : y < 83
          ? [251, 233, 198, 255]
          : [167, 67, 48, 255];
    png.data.set(
      (x - 64) ** 2 + (y - 63) ** 2 < 225 ? [201, 147, 73, 255] : color,
      4 * (png.width * y + x),
    );
  }
const upload = {
  name: "flag.png",
  mimeType: "image/png",
  buffer: PNG.sync.write(png),
};
async function check(vic, p) {
  const id = vic ? "vic3" : "hoi4";
  p.on("pageerror", (e) => errors.push(e));
  const w = (vic ? decodeVictoria : decodeMap)(
    fs.readFileSync("src-tauri/resources/" + id + "/world.bin").buffer,
  );
  const m = new Model(w, 1, "所有权");
  const province = vic ? w.vic.ids.indexOf("xD080A0") : 9575;
  const c = w.cityAtlas.cities.find((c) => c.province === province);
  const i = w.grid.indexOf(province);
  m.add("#427784");
  m.paint(m.parts.get(province)[0], "省份", m.active);
  m.commit();
  Object.assign(m.view, {
    zoom: 18,
    x: c?.x ?? i % w.w,
    y: c?.y ?? Math.floor(i / w.w),
    cityMode: "所有城市",
  });
  const click = (name) =>
    p.getByRole("button", { name, exact: true }).first().click();
  const input = (name) => p.getByLabel(name, { exact: true }).first();
  const shot = async (name) => {
    await p.mouse.move(165, 20);
    await p.waitForTimeout(260);
    await p.screenshot({ path: out + id + "-" + name + ".png" });
  };
  await p.goto("https://test.local/");
  await p.evaluate((doc) => {
    window.inject = doc;
    window.injectName = "莱茵地图.ems";
    const original = window.__TAURI_INTERNALS__.invoke;
    window.__TAURI_INTERNALS__.invoke = async (cmd, args) => {
      if (cmd === "archive_destination") {
        window.receipt = args.receipt;
        return "自创国家.zip";
      }
      if (cmd === "write_archive") {
        window.zipSize = args.length ?? args.byteLength;
        return;
      }
      return original(cmd, args);
    };
  }, m.document("full"));
  await click("打开项目");
  await p.locator(".world").waitFor({ timeout: 30000 });
  await p.locator(".toast").waitFor({ state: "hidden", timeout: 10000 });
  if (!(await p.locator(".inspector").isVisible())) await click("领地与文字");
  await click("自创国家");
  await input("中文国名").fill("莱茵自由邦");
  await input("新代码").fill("fra");
  assert.match(
    await p.locator(".countrySheet .warning").innerText(),
    /使用或保留/,
  );
  assert.equal(
    await p.getByRole("button", { name: "创建国家" }).isEnabled(),
    false,
  );
  await input("新代码").fill("qzx");
  await input("上传国旗").setInputFiles(upload);
  await p.locator(".mediaPick img.flag").waitFor();
  await click("导入资料");
  const file = (buffer) =>
    input("国家资料文件").setInputFiles({
      name: "country.json",
      mimeType: "application/json",
      buffer: Buffer.from(buffer),
    });
  await file('{"focus_tree":"invalid"}');
  await p.locator(".countrySheet .warning").waitFor();
  await file(
    JSON.stringify({
      capital: vic ? "xD080A0" : 9575,
      city: "新莱茵城",
      leader: "林清川",
      female: true,
      ...(vic
        ? { tier: "kingdom", birthYear: 1798, technology: 3 }
        : { ideology: "democratic", stability: 72, support: 51 }),
    }),
  );
  await p.locator(".countrySheet [role=status]").waitFor();
  await click("首都与开局");
  assert.equal(await input("首都城市").inputValue(), String(province));
  assert.ok(
    await p
      .locator(".countrySheet")
      .evaluate((el) => el.scrollWidth <= el.clientWidth + 1),
  );
  await shot("country");
  await click("领导人");
  assert.equal(await input("领导人姓名").inputValue(), "林清川");
  await input("人物简介").fill("参与新国家的建设。");
  await shot("ruler");
  await click("创建国家");
  await click("撤销");
  assert.ok(
    await p.getByRole("button", { name: "自创国家", exact: true }).isVisible(),
  );
  await click("重做");
  await click("编辑自创国家");
  await p.locator(".mediaPick img.flag").waitFor();
  assert.equal(await input("新代码").inputValue(), "QZX");
  await click("取消");
  await click("保存项目");
  await p.waitForFunction(() => window.saved?.version === 10);
  const d = await p.evaluate(() => window.saved);
  Model.open(w, d);
  fs.writeFileSync(out + id + "-custom.ems", JSON.stringify(d));
  assert.equal(d.groups.at(-1).profile.leader, "林清川");
  await click("收起面板");
  await shot("city");
  await click("项目菜单");
  await click(vic ? "导出原版可用地图 ZIP" : "导出州历史 ZIP");
  await p
    .locator('button[aria-label="选择位置并保存 ZIP"]:enabled')
    .waitFor({ timeout: 30000 });
  assert.match(
    await p.locator(".archivePanel").innerText(),
    /莱茵自由邦（QZX）/,
  );
  await shot("archive");
  await click("选择位置并保存 ZIP");
  await p.waitForFunction(() => window.zipSize > 1000);
  assert.match(await p.evaluate(() => window.receipt), /ems_countries/);
  console.log(
    id,
    "国家资料、国旗、首都、领导人、撤销重做、工程重读与 ZIP 通过",
  );
}
try {
  await check(false, page);
  await check(true, (await create(1280, 800)).page);
  assert.deepEqual(errors, []);
} finally {
  await app.close();
}
