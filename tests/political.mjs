import { desktop } from "./desktop.mjs";
import fs from "node:fs";
import assert from "node:assert/strict";
import { setTimeout as sleep } from "node:timers/promises";
import { decodeVictoria } from "../src/modules/vic3.ts";
import { Model } from "../src/model.ts";
const out = "evidence/0.7.0/maps";
fs.mkdirSync(out, { recursive: true });
const stats = {};
const views = [
  ["world", 4096, 1808, 1],
  ["europe", 4360, 840, 4],
  ["rhine", 4230, 860, 20],
  ["africa", 4710, 2180, 7],
  ["india", 5920, 1440, 6],
  ["east", 6420, 1280, 4],
  ["russia", 4760, 674, 5],
  ["detail", 4225, 860, 25, "所有城市"],
];
for (const version of ["before", "after"]) {
  const ref = version === "before" ? ".local/reference050" : "";
  const w = decodeVictoria(
    fs.readFileSync((ref || "src-tauri/resources/vic3") + "/world.bin").buffer,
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
    await click("维多利亚 3，打开地图编辑器");
    await ready();
    for (const [name, x, y, zoom, cityMode = "仅大城市"] of views) {
      const doc = new Model(w, 1).document("full");
      Object.assign(doc.view, {
        x,
        y,
        zoom,
        cityMode,
        labels: true,
        provinces: false,
        states: false,
      });
      await p.evaluate((d) => {
        window.inject = d;
        window.injectName = "维三开局.ems";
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
assert.equal(stats["before-world"].major, 577);
assert.equal(stats["after-world"].major, 86);
assert.ok(stats["before-world"].names > stats["after-world"].names);
assert.ok(stats["after-detail"].minor > 0);
