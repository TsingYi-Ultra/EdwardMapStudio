import { desktop } from "./desktop.mjs";
import assert from "node:assert/strict";
import { setTimeout as sleep } from "node:timers/promises";
import fs from "node:fs";
const dir = "evidence/1.2.0/";
fs.mkdirSync(dir, { recursive: true });
const { create, app } = await desktop();
try {
  for (const scale of [1, 1.25, 1.5]) {
    const { ctx, page: p } = await create(
      Math.round(1480 / scale),
      Math.round(960 / scale),
      scale,
    );
    const n = Math.round(scale * 100);
    const button = (name) =>
      p.getByRole("button", { name, exact: true }).first();
    const click = (name) => button(name).click();
    const save = async (name) => {
      await sleep(290);
      await p.screenshot({ path: dir + name + "-" + n + ".png" });
    };
    const ready = async () => {
      await p.locator(".world").waitFor({ timeout: 45000 });
      await sleep(750);
      await p
        .getByText("正在排版…")
        .waitFor({ state: "hidden", timeout: 30000 });
      await sleep(400);
    };
    const report = () =>
      p.evaluate(() => {
        const all = [...document.querySelectorAll("*")]
          .filter(
            (el) =>
              getComputedStyle(el).backdropFilter !== "none" &&
              getComputedStyle(el).opacity !== "0",
          )
          .map((e) => e.className);
        const nav = document.querySelector("nav"),
          form = document.querySelector(".pieceForm");
        return {
          ratio: devicePixelRatio,
          glass: all,
          over: nav && nav.scrollWidth - nav.clientWidth,
          tall: form && form.scrollHeight - form.clientHeight,
        };
      });
    await p.goto("https://test.local/");
    await button("钢铁雄心 IV，打开地图编辑器").focus();
    await save("home");
    assert.deepEqual((await report()).glass, ["homeLens"]);
    await p.keyboard.press("Enter");
    await ready();
    await click("底图");
    await save("blank");
    assert.equal((await report()).glass.length, 1);
    await p.locator(".template").nth(1).click();
    await ready();
    await click("底图");
    await save("active");
    await click("底图");
    await click("兵棋");
    await p.getByRole("radio", { name: "装甲兵" }).click();
    await p.getByRole("radio", { name: "旅", exact: true }).click();
    await save("panel");
    let data = await report();
    console.log(n, data);
    assert.deepEqual(data.glass, ["pieceLens", "pieceLens", "pieceLens"]);
    assert.equal(data.over, 0);
    assert.equal(data.tall, 0);
    await click("取消");
    await click("显示设置");
    await p.getByText("减少透明效果", { exact: true }).click();
    await click("显示设置");
    await click("兵棋");
    await p.getByRole("radio", { name: "炮兵" }).click();
    await p.getByRole("radio", { name: "团", exact: true }).click();
    await click("深蓝底色");
    await p.locator("#unitSize").fill("65");
    await save("matte");
    assert.deepEqual((await report()).glass, []);
    await click("取消");
    await click("底图");
    assert.deepEqual((await report()).glass, []);
    await click("底图");
    await click("导出图像");
    await click("16K");
    await save("export");
    assert.deepEqual((await report()).glass, []);
    await click("取消");
    if (n === 100) {
      await click("战斗图标");
      for (const width of [
        940, 965, 1010, 1041, 1100, 1140, 1141, 1170, 1220, 1300, 1301, 1330,
        1400, 1420, 1440, 1460, 1461, 1480, 1511, 1560, 1561, 1650, 1920,
      ]) {
        await p.setViewportSize({ width, height: 740 });
        const over = await p
          .locator("nav")
          .evaluate((n) => n.scrollWidth - n.clientWidth);
        if (over) console.log("溢出", width, over);
        assert.equal(over, 0, "工具栏 " + width);
      }
    }
    if (n === 150) {
      await click("更多绘图工具");
      await save("compact");
      await click("橡皮擦");
      await p.emulateMedia({ reducedMotion: "reduce" });
      assert.equal(await p.locator(".world").count(), 1);
    }
    await ctx.close();
  }
} finally {
  await app.close();
}
