// 仅启动本次安装到独立目录的便携副本。应用用进程号独占新目录，不读取用户浏览器和个人项目。
import fs from "node:fs";
import path from "node:path";
import { spawn } from "node:child_process";
import assert from "node:assert/strict";
import { setTimeout as sleep } from "node:timers/promises";
import { PNG } from "pngjs";
import { unzipSync } from "fflate";
const root = path.resolve(process.argv[2] || ".local/test120");
const file = (name) => path.join(root, name);
assert.equal(fs.readFileSync(file("portable.ini"), "utf8"), "1.2.0");
const out = ".local/packaged120";
fs.mkdirSync(out, { recursive: true });
const child = spawn(file("edward-map-studio.exe"), ["--verify-offline"], {
  cwd: root,
  windowsHide: true,
  // 仅此验证子进程的 WebView2 使用不可达代理。保留 Tauri 的本机协议。
  env: {
    ...process.env,
    WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS:
      '--disable-background-networking --disable-component-update --proxy-server=http://127.0.0.1:9 --proxy-bypass-list=tauri.localhost;ipc.localhost;localhost --host-resolver-rules="MAP * ~NOTFOUND, EXCLUDE tauri.localhost, EXCLUDE ipc.localhost, EXCLUDE localhost"',
  },
  stdio: "ignore",
});
const dir = file("verification-" + child.pid);
console.log("独立便携验证", dir);
try {
  for (let i = 0; child.exitCode === null && i < 1440; i++) await sleep(500);
  const log = fs.readFileSync(path.join(dir, "report.txt"), "utf8");
  console.log(log);
  assert.equal(child.exitCode, 0);
  assert.ok(log.endsWith("验证通过"));
  const doc = JSON.parse(fs.readFileSync(path.join(dir, "result.ems"), "utf8"));
  assert.equal(doc.version, 4);
  assert.equal(doc.arrows.length, 3);
  assert.equal(doc.view.cityMode, "所有城市");
  assert.equal(doc.view.cityLanguage, "英文");
  const pic = PNG.sync.read(fs.readFileSync(path.join(dir, "result.png")));
  assert.equal(pic.width, 1480);
  for (const a of doc.arrows) {
    let count = 0;
    const rgb = parseInt(a.color.slice(1), 16);
    for (let i = 0; i < pic.data.length; i += 4)
      if (pic.data.readUInt32BE(i) >>> 8 === rgb) count++;
    assert.ok(count > 500, "已导出标注 " + a.id);
    console.log(
      a.color,
      a.kind === "defense" ? "防守线纯色像素" : "进攻线纯色像素",
      count,
    );
  }
  const v = JSON.parse(fs.readFileSync(path.join(dir, "victoria.ems"), "utf8"));
  assert.equal(v.module, "vic3");
  assert.equal(v.arrows[1].kind, "defense");
  assert.equal(v.edits.length, 1);
  const native = path.join(
    dir,
    fs.readdirSync(dir).find((n) => n.startsWith("Edward-vic3-27028128-")),
  );
  const msg = JSON.parse(
    fs.readFileSync(path.join(native, "manifest.json"), "utf8"),
  );
  assert.deepEqual(msg.changed, [63]);
  const csv = fs.readFileSync(path.join(native, "provinces.csv"), "utf8");
  assert.ok(csv.includes("xD080A0,63,STATE_RHINELAND,CHI"));
  assert.ok(csv.includes("x707505,63,STATE_RHINELAND,BAV"));
  const png = PNG.sync.read(fs.readFileSync(path.join(dir, "victoria.png")));
  assert.equal(png.width, 3840);
  for (const mark of v.arrows) {
    let n = 0;
    for (let i = 0; i < png.data.length; i += 4)
      if (png.data.readUInt32BE(i) >>> 8 === parseInt(mark.color.slice(1), 16))
        n++;
    assert.ok(n > 500);
    console.log("维三标注导出", mark.kind, n);
  }
  fs.copyFileSync(
    path.join(native, "manifest.json"),
    out + "/native-manifest.json",
  );
  const hearts = unzipSync(fs.readFileSync(path.join(dir, "hoi4.zip")));
  assert.equal(Object.keys(hearts).length, 1);
  assert.match(Object.keys(hearts)[0], /^history\/states\/42-.*\.txt$/);
  assert.match(
    new TextDecoder().decode(Object.values(hearts)[0]),
    /1936\.1\.1 = \{ owner = FRA \}/,
  );
  const split = unzipSync(fs.readFileSync(path.join(dir, "hoi4-split.zip")));
  const region = "history/states/1082-EMS-42-FRA.txt";
  const mod = path.join(
    dir,
    fs.readdirSync(dir).find((n) => n.startsWith("Edward-hoi4-27391996-")),
  );
  assert.equal(Object.keys(split).length, 3);
  for (const [name, bytes] of Object.entries(split))
    assert.ok(fs.readFileSync(path.join(mod, name)).equals(bytes));
  assert.match(
    new TextDecoder().decode(split[region]),
    /1939\.8\.14 = \{ owner = FRA \}/,
  );
  assert.match(
    new TextDecoder().decode(split[region]),
    /provinces = \{ 9575 \}/,
  );
  const retired = unzipSync(
    fs.readFileSync(path.join(dir, "campaign-lux.zip")),
  );
  assert.match(
    fs.readFileSync(path.join(dir, "campaign-lux.zip.说明.txt"), "utf8"),
    /卢森堡 \(LUX\)/,
  );
  const readHistory = (name) =>
    new TextDecoder().decode(retired["game/common/history/" + name]);
  assert.doesNotMatch(
    readHistory("states/00_states.txt"),
    /country\s*=\s*c:LUX\b/,
  );
  assert.doesNotMatch(
    readHistory("diplomacy/00_subject_relationships.txt"),
    /c:LUX\b/,
  );
  assert.doesNotMatch(
    readHistory("pops/00_west_europe.txt"),
    /region_state:LUX\b/,
  );
  assert.ok(!fs.existsSync(path.join(dir, "campaign-cancelled.png")));
  for (const id of ["canada", "hearts"]) {
    const proj = JSON.parse(
      fs.readFileSync(path.join(dir, "campaign-" + id + ".ems")),
    );
    assert.equal(proj.version, 5);
    const next = JSON.parse(
      fs.readFileSync(path.join(dir, "campaign-pieces-" + id + ".ems")),
    );
    assert.equal(next.version, 8);
    const extended = JSON.parse(
      fs.readFileSync(path.join(dir, "campaign-extended-" + id + ".ems")),
    );
    assert.equal(extended.version, 9);
    assert.deepEqual(
      extended.counters.map((c) => [c.branch, c.specialty, c.size, !!c.hq]),
      [
        ["摩托化步兵", "海军陆战", 1, true],
        ["机械化步兵", "山地", 9, false],
        ["自行火炮", "空降", 300, false],
      ],
    );
    assert.deepEqual(
      next.counters.map((c) => [c.size, c.color]),
      [
        [100, "#27466b"],
        [118, "#f0c874"],
        [95, "#b2ead8"],
      ],
    );
    assert.deepEqual(
      next.counters.map((c) => [c.branch, c.echelon]),
      [
        ["装甲兵", "旅"],
        ["步兵", "师"],
        ["炮兵", "团"],
      ],
    );
    for (const key of ["edits", "groups", "arrows", "symbols", "pixels"])
      assert.deepEqual(proj[key], next[key]);
    assert.deepEqual(
      proj.symbols.map((s) => s.shape),
      ["交战", "防御", "集结"],
    );
  }
  for (const name of [
    ...[
      "canada.ems",
      "hearts.ems",
      "canada.png",
      "canada-4k.png",
      "canada-shift.png",
      "hearts-4k.png",
      "hearts.png",
      "pieces-hearts.ems",
      "pieces-canada.ems",
      "extended-hearts.ems",
      "extended-canada.ems",
      "hearts-world.png",
      "victoria-world.png",
      "transparent.png",
    ].map((n) => "campaign-" + n),
    "hoi4.zip",
    "hoi4.zip.说明.txt",
    "hoi4-split.zip",
    "hoi4-split.zip.说明.txt",
    "report.txt",
    ...["a", "b", "lux"].flatMap((tag) =>
      ["png", "ems", "zip", "zip.说明.txt"].map(
        (ext) => "campaign-" + tag + "." + ext,
      ),
    ),
    "result.png",
    "result.ems",
    "victoria.png",
    "victoria.ems",
  ])
    fs.copyFileSync(path.join(dir, name), out + "/" + name);
} finally {
  if (child.exitCode === null) child.kill();
}
