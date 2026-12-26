import { chromium } from "playwright-core";
import fs from "node:fs";
import assert from "node:assert/strict";
// 仅加载本地构建产物，在离线上下文中模拟选择器与文件命令。
export async function desktop(png = ".local/test.png", reference = "") {
  const pack = "src-tauri/resources/hoi4/";
  const requests = [];
  fs.mkdirSync(".local", { recursive: true });
  const app = await chromium.launch({
    executablePath:
      "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe",
    headless: true,
    args: [
      "--enable-webgl",
      "--disable-background-timer-throttling",
      "--disable-backgrounding-occluded-windows",
      "--ignore-gpu-blocklist",
    ],
  });
  async function create(width = 1480, height = 900, deviceScaleFactor = 1) {
    const ctx = await app.newContext({
      viewport: { width, height },
      deviceScaleFactor,
      locale: "zh-CN",
      acceptDownloads: false,
      offline: true,
    });
    const page = await ctx.newPage();
    page.on("console", (m) => console.log(m.text().slice(0, 320)));
    page.on("pageerror", (e) => console.log("页面错误", e));
    page.setDefaultTimeout(7000);
    await ctx.route("**/*", async (route) => {
      const q = new URL(route.request().url()).pathname;
      assert.equal(new URL(route.request().url()).origin, "https://test.local");
      if (q.startsWith("/pack/")) {
        const name = q.slice(6);
        if (name === "vic3.bin") {
          const i = Number(
            new URL(route.request().url()).searchParams.get("piece"),
          );
          if (!i) requests.push(name);
          const start = i * 10000000;
          const bytes = fs
            .readFileSync(
              /reference0(50|60)$/.test(reference)
                ? reference + "/world.bin"
                : pack + "../vic3/world.bin",
            )
            .subarray(start, start + 10000000);
          return route.fulfill({
            body: bytes,
            contentType: "application/octet-stream",
          });
        }
        assert.ok(
          [
            "atlas.png",
            "world.bin",
            "serif.ttf",
            "vic3.bin",
            "victoria.png",
            "vic3-native.json",
            "hoi4-native.json",
          ].includes(name),
        );
        requests.push(name);
        return route.fulfill({
          path:
            reference && name === "world.bin"
              ? reference + "/world.bin"
              : name === "hoi4-native.json"
                ? pack + "native.json"
                : name === "vic3.bin" ||
                    name === "victoria.png" ||
                    name === "vic3-native.json"
                  ? pack +
                    "../vic3/" +
                    (name === "vic3.bin"
                      ? "world.bin"
                      : name === "vic3-native.json"
                        ? "native.json"
                        : name)
                  : pack + name,
          contentType: "application/octet-stream",
        });
      }
      if (q === "/test/png") {
        fs.writeFileSync(png, route.request().postDataBuffer());
        return route.fulfill({ body: "ok" });
      }
      const file =
        (reference ? reference + "/dist" : "dist") +
        (q === "/" ? "/index.html" : q);
      if (q.includes("..") || !fs.existsSync(file))
        return route.fulfill({ status: 404 });
      return route.fulfill({
        path: file,
        contentType: file.endsWith(".wasm") ? "application/wasm" : undefined,
      });
    });
    await page.addInitScript(() => {
      window.__TAURI_EVENT_PLUGIN_INTERNALS__ = {
        unregisterListener: () => {},
      };
      const prefs = {
        recent: [],
        language: localStorage.getItem("language") || "zh-CN",
        matte: false,
        dark: localStorage.getItem("dark") === "true",
      };
      let doc = null,
        auto = JSON.parse(sessionStorage.getItem("auto") || "null");
      window.__TAURI_INTERNALS__ = {
        metadata: { currentWindow: { label: "main" } },
        transformCallback: () => 1,
        invoke: async (cmd, args) => {
          switch (cmd) {
            case "set_dark":
              prefs.dark = args.value;
              localStorage.setItem("dark", String(prefs.dark));
              return;
            case "set_language":
              localStorage.setItem("language", (prefs.language = args.value));
              return;
            case "settings":
              return { prefs, recovery: !!auto };
            case "bundled":
              if (args.name === "vic3.bin") {
                const parts = [];
                for (let i = 0; i < 32; i++) {
                  const b = await (
                    await fetch("/pack/vic3.bin?piece=" + i)
                  ).arrayBuffer();
                  parts.push(b);
                  if (b.byteLength < 10000000) break;
                }
                return new Blob(parts).arrayBuffer();
              }
              return (await fetch("/pack/" + args.name)).arrayBuffer();
            case "export_native":
              window.native = args;
              return "测试地图数据";
            case "destination":
              return args.image ? "测试图像.png" : "测试项目.ems";
            case "save_project":
              if (args.path) window.saved = doc = JSON.parse(args.data);
              else {
                auto = JSON.parse(args.data);
                sessionStorage.setItem("auto", args.data);
              }
              return;
            case "open_project":
              return args.recent === -2
                ? { doc: auto, path: null }
                : {
                    doc: window.inject || doc,
                    path: window.injectName || "测试项目.ems",
                  };
            case "clear_recovery":
              auto = null;
              sessionStorage.removeItem("auto");
              return;
            case "write_image":
              await fetch("/test/png", { method: "POST", body: args });
              return;
            default:
              return 1;
          }
        },
      };
    });

    return { ctx, page };
  }
  return { app, pack, requests, create, ...(await create()) };
}
