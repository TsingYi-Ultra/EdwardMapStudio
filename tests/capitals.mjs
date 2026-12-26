import { desktop } from "./desktop.mjs";
import fs from "node:fs";
import assert from "node:assert/strict";
import { setTimeout as sleep } from "node:timers/promises";
import { decodeMap } from "../src/modules/hoi4.ts";
import { Model } from "../src/model.ts";
const out = "evidence/0.7.0/capitals";
fs.mkdirSync(out, { recursive: true });
const stats = {};
const views = [
  ["world", 2816, 1024, 1, "中文"],
  ["europe", 2960, 574, 5.5, "中文"],
  ["local", 3010, 480, 10, "中文"],
  ["english", 2960, 574, 5.5, "英文"],
];
for (const version of ["before", "after"]) {
  const ref = version === "before" ? ".local/reference06a" : "";
  const w = decodeMap(
    fs.readFileSync((ref || "src-tauri/resources/hoi4") + "/world.bin").buffer,
  );
  const { app, page: p } = await desktop(undefined, ref);
  try {
    await p.addInitScript(() => {
      const proto = CanvasRenderingContext2D.prototype,
        fill = Object.getOwnPropertyDescriptor(proto, "fillStyle"),
        clear = proto.clearRect;
      proto.clearRect = function (...args) {
        if (this.canvas.width > 1000 && this.canvas.height > 400)
          window.counts = { major: 0, minor: 0, names: 0 };
        return clear.apply(this, args);
      };
      Object.defineProperty(proto, "fillStyle", {
        ...fill,
        set(v) {
          if (window.counts) {
            if (v === "#8e3928") window.counts.major++;
            if (v === "#433933") window.counts.minor++;
            if (v === "#332b26" || v === "#403934") window.counts.names++;
          }
          return fill.set.call(this, v);
        },
      });
    });
    await p.goto("https://test.local/");
    const click = (name) =>
      p.getByRole("button", { name, exact: true }).first().click();
    const canvas = p.locator(".world");
    async function ready() {
      await canvas.waitFor({ timeout: 35000 });
      await sleep(220);
      await p
        .getByText("正在排版…")
        .waitFor({ state: "hidden", timeout: 30000 });
      await sleep(230);
    }
    await click("钢铁雄心 IV，打开地图编辑器");
    await ready();
    for (const [name, x, y, zoom, cityLanguage] of views) {
      const doc = new Model(w, 1).document("full");
      Object.assign(doc.view, {
        x,
        y,
        zoom,
        cityMode: "仅大城市",
        cityLanguage,
        labels: true,
      });
      await p.evaluate((d) => {
        window.inject = d;
        window.injectName = "钢四 1936.ems";
      }, doc);
      const old = await canvas.elementHandle();
      await click("项目菜单");
      await click("打开项目");
      await p.waitForFunction((el) => !el.isConnected, old);
      await ready();
      await p.mouse.move(30, 28);
      await p.locator(".toast").waitFor({ state: "hidden", timeout: 7000 });
      await sleep(160);
      const c = await p.evaluate(() => window.counts);
      console.log(version, name, c);
      stats[version + "-" + name] = c;
      await p.screenshot({
        path: out + "/" + version + "-" + name + ".png",
        timeout: 9000,
      });
    }
  } finally {
    await app.close();
  }
}
fs.writeFileSync(out + "/counts.json", JSON.stringify(stats, null, 2));
assert.ok(stats["after-world"].names > 0 && stats["after-world"].names < 120);
assert.equal(stats["after-world"].major, 224);
