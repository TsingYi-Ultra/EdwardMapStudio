// 仅启动本次安装到独立目录的便携副本。应用用进程号独占新目录，不读取用户浏览器和个人项目。
import fs from "node:fs";
import path from "node:path";
import { spawn } from "node:child_process";
import assert from "node:assert/strict";
import { setTimeout as sleep } from "node:timers/promises";
const root = path.resolve(process.argv[2] || ".local/test115");
const file = (name) => path.join(root, name);
assert.equal(fs.readFileSync(file("portable.ini"), "utf8"), "1.1.5");
const out = "evidence/1.1.5";
fs.mkdirSync(out, { recursive: true });
const entries = [];
for (const scale of [100, 125, 150]) {
  const child = spawn(
    file("edward-map-studio.exe"),
    ["--verify-offline", "--layout" + scale],
    {
      cwd: root,
      windowsHide: true,
      // 仅此验证子进程的 WebView2 使用不可达代理。保留 Tauri 的本机协议。
      env: {
        ...process.env,
        WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS:
          '--disable-background-networking --disable-component-update --proxy-server=http://127.0.0.1:9 --proxy-bypass-list=tauri.localhost;ipc.localhost;localhost --host-resolver-rules="MAP * ~NOTFOUND, EXCLUDE tauri.localhost, EXCLUDE ipc.localhost, EXCLUDE localhost"',
      },
      stdio: "ignore",
    },
  );
  const dir = file("verification-" + child.pid);

  try {
    for (let i = 0; child.exitCode === null && i < 300; i++) await sleep(500);
    const log = fs.readFileSync(path.join(dir, "report.txt"), "utf8");
    console.log(log);
    assert.equal(child.exitCode, 0);
    assert.ok(log.endsWith("验证通过"));
    entries.push(log);
  } finally {
    if (child.exitCode === null) child.kill();
  }
}
fs.writeFileSync(out + "/显示缩放.txt", entries.join("\n\n") + "\n");
