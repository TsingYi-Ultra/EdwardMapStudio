import fs from "node:fs";
import { sourceFiles, stageFiles } from "./source.mjs";
import path from "node:path";
import { createHash } from "node:crypto";
import assert from "node:assert/strict";
import { zipSync, unzipSync } from "fflate";
import { PNG } from "pngjs";
const version = JSON.parse(fs.readFileSync("package.json")).version;
const base = "Edward Map Studio_" + version;
const dir = "release/" + version + "/",
  evidence = "evidence/" + version + "/";
const exe = base + "_x64-setup.exe",
  zip = "源码/" + base + "-source.zip";
for (const name of ["示例", "样图", "验收", "源码"])
  fs.mkdirSync(dir + name, { recursive: true });
fs.mkdirSync(evidence, { recursive: true });
const read = (p) => fs.readFileSync(p);
function copy(p, q) {
  if (!fs.existsSync(q) || !read(p).equals(read(q))) fs.copyFileSync(p, q);
}
copy("src-tauri/target/release/bundle/nsis/" + exe, dir + exe);
const gallery = "地图对照-" + version + ".html";
const extra = [exe, zip, gallery];
const hash = (bytes) => createHash("sha256").update(bytes).digest("hex");
const guide = read("README.md");
assert.ok(guide.toString().includes("Edward Map Studio " + version));
assert.doesNotMatch(
  guide.toString(),
  /<\/?(?:table|thead|tbody|th|td|tr)\b|^\s*\||\]\(docs\//im,
);
const record = (from, to) => {
  const folder =
    to.endsWith(".ems") || to.endsWith("-资料.json")
      ? "示例/"
      : to.endsWith(".png")
        ? "样图/"
        : "验收/";
  copy(from, dir + folder + to);
  extra.push(folder + to);
};
record(
  "src-tauri/resources/hoi4/manifest.json",
  "内置资源-" + version + ".json",
);
record(
  "src-tauri/resources/vic3/manifest.json",
  "维三资源-" + version + ".json",
);
const shots = {};
const items = {};
const take = (file) => {
  if (!(file in shots)) {
    const raw = read(evidence + file);
    const png = file.endsWith(".png");
    if (png) assert.ok(PNG.sync.read(raw).height > 0);
    else assert.equal(raw.readUInt16BE(), 0xffd8);
    shots[file] =
      "data:image/" +
      (png ? "png" : "jpeg") +
      ";base64," +
      raw.toString("base64");
  }
  return file;
};
const add = (group, name, desc, a, b, left, right) =>
  (items[group] ??= []).push([
    name,
    desc,
    take(a),
    b ? take(b) : null,
    left,
    right,
  ]);
const home = ".local/packaged120/";
const log = read(home + "report.txt").toString();
assert.ok(log.endsWith("验证通过"));
const decodedReport = read(evidence + "解码核对.txt").toString();
assert.ok(decodedReport.includes("纵缝穿过装甲旅图框"));
const layout = read(evidence + "显示缩放.txt").toString();
assert.equal(layout.match(/验证通过/g)?.length, 3);
for (const z of ["campaign-a.zip", "campaign-b.zip", "hoi4.zip"]) {
  const previous = ".local/packaged085/" + z;
  if (fs.existsSync(previous))
    assert.ok(read(previous).equals(read(home + z)), z);
}
for (const [file, name] of [
  ["canada", "维三兵棋-16K"],
  ["canada-4k", "维三兵棋-4K"],
  ["hearts", "钢四兵棋-16K"],
  ["hearts-4k", "钢四兵棋-4K"],
  ["victoria-world", "维三全图-16K"],
  ["hearts-world", "钢四全图-16K"],
]) {
  const path = home + "campaign-" + file + ".png";
  assert.ok(decodedReport.includes(hash(read(path))));
  record(path, name + "-" + version + ".png");
}
for (const [file, name] of [
  [home + "campaign-pieces-canada.ems", "维三兵棋"],
  [home + "campaign-pieces-hearts.ems", "钢四兵棋"],
  [evidence + "starter.ems", "放置练习"],
  [evidence + "example.ems", "三种兵棋"],
]) {
  const project = JSON.parse(read(file));
  assert.equal(project.version, name === "放置练习" ? 5 : 8);
  assert.deepEqual(
    (project.counters || []).map((c) => [c.branch, c.echelon]),
    name === "放置练习"
      ? []
      : [
          ["装甲兵", "旅"],
          ["步兵", "师"],
          ["炮兵", "团"],
        ],
  );
  record(file, name + "-" + version + ".ems");
}
for (const [file, name] of [
  ["editor", "兵棋编辑器"],
  ["deployment-6", "部署远景"],
  ["deployment-12", "部署中景"],
  ["deployment-24", "部署近景"],
  ["deployment-edit", "自定义兵棋"],
  ["about", "关于"],
  ["pieces", "三种兵棋"],
  ["home-125", "主页选择"],
  ["active-100", "底图选择"],
  ["canada-装甲兵", "16K原尺寸局部"],
  ["hearts-步兵-4k", "4K原尺寸局部"],
])
  record(evidence + file + ".png", name + "-" + version + ".png");
const example = JSON.parse(read(evidence + "deployment.ems"));
assert.equal(example.version, 8);
assert.equal(example.counters.length, 16);
assert.deepEqual(
  new Set(example.counters.map((c) => c.echelon)),
  new Set(["营", "团", "旅", "师"]),
);
assert.ok(
  example.counters.every(
    (c) => c.size >= 1 && c.size <= 300 && /^#[0-9a-f]{6}$/.test(c.color),
  ),
);
record(evidence + "deployment.ems", "莱茵河推演-" + version + ".ems");
record(evidence + "比例像素.txt", "兵棋缩放-" + version + ".txt");
record(evidence + "解码核对.txt", "PNG核对-" + version + ".txt");
record(evidence + "显示缩放.txt", "显示缩放-" + version + ".txt");
record(home + "report.txt", "安装版验收-" + version + ".txt");
const mixed = JSON.parse(read(evidence + "combined.ems"));
assert.equal(mixed.version, 9);
assert.equal(new Set(mixed.counters.map((c) => c.branch)).size, 6);
assert.equal(
  new Set(mixed.counters.map((c) => c.specialty).filter(Boolean)).size,
  3,
);
assert.ok(mixed.counters.some((c) => c.hq));
assert.equal(new Set(mixed.symbols.map((s) => s.shape)).size, 3);
const zoomReport = read(evidence + "战斗图标核对.txt").toString();
assert.ok(zoomReport.includes(hash(read(evidence + "联合部署-4K.png"))));
assert.ok(log.includes("1%、9%、300% 兵棋"));
record(evidence + "combined.ems", "联合部署-" + version + ".ems");
record(evidence + "联合部署-4K.png", "联合部署-4K-" + version + ".png");
record(evidence + "new-tools.png", "兵种与特殊标记-" + version + ".png");
record(evidence + "night.png", "深色主题-" + version + ".png");
record(evidence + "战斗图标核对.txt", "战斗图标核对-" + version + ".txt");
const checks = [
  "整州和维三 ZIP 与历史版本逐字节比对。钢四分省开局见单独的重载与实机记录。",
];
const split = read(home + "hoi4-split.zip");
const splitFiles = unzipSync(split);
assert.equal(Object.keys(splitFiles).length, 3);
assert.ok(splitFiles["map/buildings.txt"]);
assert.match(
  new TextDecoder().decode(splitFiles["history/states/1082-EMS-42-FRA.txt"]),
  /provinces = \{ 9575 \}/,
);
checks.push("1939 特里尔单省 ZIP　" + hash(split));
record(evidence + "自创国家核对.txt", "自创国家核对-" + version + ".txt");
record(evidence + "单省转交.ems", "特里尔单省转交-" + version + ".ems");
for (const [id, title] of [
  ["hoi4", "钢四"],
  ["vic3", "维三"],
]) {
  const project = JSON.parse(read(evidence + id + "-custom.ems"));
  const g = project.groups.find((g) => g.customTag === "QZX");
  assert.equal(project.version, 10);
  assert.ok(g?.profile?.flag && g.profile.leader && g.profile.capital);
  record(evidence + id + "-custom.ems", title + "自创国家-" + version + ".ems");
  const { flag, portrait, ...profile } = g.profile;
  if (id === "vic3") profile.capital = "xD080A0";
  fs.writeFileSync(
    evidence + id + "-profile.json",
    JSON.stringify(profile, null, 2) + "\n",
  );
  record(
    evidence + id + "-profile.json",
    title + "自创国家-" + version + "-资料.json",
  );
  add(
    version,
    title + " · 创建国家",
    "指定代码、国名与首都，上传旗帜，并为开局设置领导人。",
    id + "-country.png",
    id + "-ruler.png",
    "首都与开局",
    "领导人",
  );
  add(
    version,
    title + " · 新国家与游戏 ZIP",
    "预览列出新国家、首都州与领导人。换包或还原前，请删除清单中标记为新增的文件。",
    id + "-city.png",
    id + "-archive.png",
    "新首都",
    "ZIP 预览",
  );
}
for (const z of [
  "campaign-a.zip",
  "campaign-b.zip",
  "campaign-lux.zip",
  "hoi4.zip",
]) {
  const previous = ".local/packaged105/" + z;
  const now = read(home + z);
  if (fs.existsSync(previous)) {
    assert.ok(read(previous).equals(now), z);
    checks.push(z + "　与 1.0.5 安装版输出逐字节一致　" + hash(now));
  } else checks.push(z + "　SHA-256　" + hash(now));
}
fs.writeFileSync(evidence + "游戏 ZIP 对照.txt", checks.join("\n") + "\n");
record(evidence + "游戏 ZIP 对照.txt", "游戏 ZIP 对照-" + version + ".txt");
add(
  "1.2.0",
  "钢四单省转交",
  "将莱茵兰的特里尔交给法国。预览中可以核对新增州编号与需要备份的文件。",
  "transfer.png",
  "transfer-preview.png",
  "归属",
  "ZIP 预览",
);
add(
  "1.2.0",
  "台湾城市译名",
  "在显示设置中单独切换城市名。悉尼在台湾用名下显示为雪梨。",
  "sydney-zh.png",
  "sydney-tw.png",
  "简体中文",
  "繁體中文（台灣）",
);
add(
  "1.2.0",
  "自动国名",
  "100% 显示中大型国家的国名。放大后，原国名移出屏幕时会在可见国土内重新排版。",
  "names-world.png",
  "names-detail.png",
  "全图",
  "局部",
);
add(
  "新版兵棋",
  "兵种与特殊标记",
  "按 U 打开兵棋面板。这里选中的是带海军陆战标记的机械化步兵旅指挥部。大小可直接输入 1% 至 300%。",
  "new-tools.png",
);
add(
  "新版兵棋",
  "联合部署",
  "打开「联合部署」示例，观察摩托化步兵的车轮、机械化步兵的椭圆和交叉线、自行火炮的椭圆和圆点。指挥部左下角标有 HQ。",
  "combined.png",
);
add(
  "新版兵棋",
  "联合部署 · 4K",
  "点击「原始像素」可检查框下的锚、山峰和空降曲线，以及框上方的编制。浅色和深色界面导出的这张图片逐字节一致。",
  "联合部署-4K.png",
);
add(
  "新版兵棋",
  "小窗口 · English (US)",
  "在 940 × 640 的窗口中选择海军陆战标记和指挥部，底部仍保留棋面预览与放置按钮。",
  "languages/compact-hero-en-US.png",
);
add(
  "日夜主题",
  "浅色与深色",
  "拖动分界线比较两种主题。主页右上角的日月开关位于语言选择左侧，点击后偏好保存在本机。",
  "day.png",
  "night.png",
  "浅色",
  "深色",
);
add(
  "日夜主题",
  "切换过程",
  "圆形过渡从日月开关向外展开。启用系统的减少动画设置时直接切换。",
  "twilight.png",
);
record(evidence + "国境线核对.txt", "国境线核对-" + version + ".txt");
for (const [file, title] of [
  ["canada", "维三 · 加拿大"],
  ["hearts", "钢四 · 西欧"],
  ["victoria-world", "维三 · 世界视图"],
  ["hearts-world", "钢四 · 世界视图"],
]) {
  const before = "old-campaign-" + file + ".png",
    after = "border-" + file + ".png",
    compare = fs.existsSync(evidence + before);
  add(
    "16K 国境线",
    title,
    compare
      ? "同一位置的原尺寸裁片。拖动分界线，比较国境线两侧的颜色和转角。"
      : "16K 导出原尺寸裁片，可检查国境线两侧的颜色和转角。",
    compare ? before : after,
    compare ? after : null,
    "0.8.5",
    version,
  );
}
for (const [file, title, desc] of [
  [
    "country-en",
    "English names",
    "1936 年开局。新地图使用英文国名，切换界面语言时保留已写入的名称。",
  ],
  [
    "country-tw",
    "繁體中文國名",
    "1939 年開局。載入新地圖時，領地名稱與地圖文字會採用所選語言。",
  ],
  ["home-en", "English (US)", "从主页右上角选择语言。"],
  ["view-en", "显示设置", "界面语言与工程内的城市名称语言可分别设置。"],
  ["piece-en", "兵棋编辑器", "英文界面中的兵种、编制规模、底色与棋面预览。"],
  [
    "menu-tw",
    "繁體中文（台灣）",
    "编辑时点左上角项目名切换语言，当前工程保持打开。",
  ],
  ["guide-tw", "ZIP 使用指南", "根据当前底图查看备份、解压和恢复方法。"],
  ["about-tw", "免責聲明", "说明工具性质、第三方权利与备份要求。"],
])
  add("界面语言", title, desc, "languages/" + file + ".png");

add(
  "同步缩放",
  "1200% · 局部部署",
  "同一份虚构推演作品中放置了 16 枚兵棋。可在菜单中切换到远景或近景，观察棋子与国界的相对大小。",
  "deployment-12.png",
);
add(
  "同步缩放",
  "600% · 远景",
  "每枚棋子的宽高均为中景的一半。继续缩小会逐步隐藏细节，悬停可读兵种和编制。",
  "deployment-6.png",
);
add(
  "同步缩放",
  "2400% · 近景",
  "每枚棋子的宽高均为中景的两倍。框上方的营、团、旅、师标记使用矢量路径绘制。",
  "deployment-24.png",
);
add(
  "同步缩放",
  "自定义外观",
  "双击已放置的装甲兵，把大小改成 88%，试用珊瑚红底色。地图同步预览，点取消会还原。",
  "deployment-edit.png",
);
add(
  "同步缩放",
  "关于",
  "主页与编辑器使用同一份版本、用途和免责声明。",
  "about.png",
);
add(
  "放置兵棋",
  "第一步　编辑装甲兵",
  "打开「放置练习」，点「兵棋」并选「装甲兵」，在「编制规模」中选「旅」，棋框上方会出现 X。选择深蓝底色并将大小调至 90%。",
  "editor.png",
);
add(
  "放置兵棋",
  "第二步　移动预览",
  "点击「开始放置」，将预览移到两个箭头之间。单击放置，按 Esc 可取消。",
  "ghost.png",
);
add(
  "放置兵棋",
  "第三步　确认位置",
  "选中边框在棋面外。直接拖动可移动，双击可修改。",
  "first.png",
);
add(
  "放置兵棋",
  "三种兵棋同屏",
  "收起编辑面板后，步兵位于虚线防线上，装甲兵在两箭头之间，炮兵在海面。右侧海上的旗帜是独立战斗图标。",
  "pieces.png",
);
add(
  "放置兵棋",
  "输入校验",
  "大小需要填写 1 至 300 之间的整数，取消会恢复原来的棋子。",
  "error.png",
);
add(
  "放置兵棋",
  "显示与隐藏",
  "可单独隐藏兵棋、战斗图标和两种线条。",
  "display.png",
);
for (const [file, name] of [
  ["hearts", "钢四"],
  ["canada", "维三"],
]) {
  add(
    "存档重开",
    name + " · 三种兵棋",
    "安装版保存的示例中，三枚兵棋均与原有战斗图标重叠。请切换到「战斗图标」操作下层标注。",
    "restored-" + file + ".png",
  );
}
for (const [file, name] of [
  ["canada", "维三"],
  ["hearts", "钢四"],
])
  for (const [branch, values] of [
    ["装甲兵", "旅 X"],
    ["步兵", "师 XX"],
    ["炮兵", "团 III"],
  ])
    for (const suffix of ["", "-4k"]) {
      const spec = suffix ? "4K" : "16K";
      const seam =
        file === "canada" && branch === "装甲兵" && !suffix
          ? "分块交点在棋面中部，纵向接缝穿过装甲旅图框。"
          : "";
      add(
        "导出局部",
        name + " · " + branch + " · " + spec,
        spec +
          " 输出的原始像素，编制标记为 " +
          values +
          "。" +
          seam +
          "点击「原始像素」查看 1∶1 细节。",
        file + "-" + branch + suffix + ".png",
      );
    }
for (const n of [100, 125, 150]) {
  add(
    "选择控件",
    n + "% · 主页",
    "用键盘聚焦游戏卡片，插画保持原样。",
    "home-" + n + ".png",
  );
  add(
    "选择控件",
    n + "% · 底图",
    "拖动分界对照空白地图与钢四 1936 年开局的底图菜单。",
    "blank-" + n + ".png",
    "active-" + n + ".png",
    "空白地图",
    "1936 年",
  );
  add(
    "选择控件",
    n + "% · 兵种",
    "装甲兵选项带有局部高光。打开「减少透明效果」后的炮兵团选项为实色。",
    "panel-" + n + ".png",
    "matte-" + n + ".png",
    "局部折射",
    "减少透明效果",
  );
  add(
    "选择控件",
    n + "% · 导出",
    "导出窗口列明取景范围和实际像素尺寸。",
    "export-" + n + ".png",
  );
}
add(
  "选择控件",
  "150% · 更多绘图工具",
  "窄窗口将较少用的绘图工具收进菜单，保留编制选择与兵棋按钮。",
  "compact-150.png",
);
for (const [key, name, desc] of [
  ["menu", "项目菜单", "在顶部项目菜单中打开 ZIP 使用指南。"],
  [
    "guide",
    "使用指南",
    "作品与 PNG 保留兵棋和战斗标注，游戏 ZIP 只包含支持的游戏数据。",
  ],
  [
    "preview",
    "导出预览",
    "确认游戏版本和要替换的文件，在游戏目录之外保存 ZIP。",
  ],
  [
    "retired",
    "转交最后一省",
    "卢森堡的全部省份交给法国。预览列出退出开局的国家，说明文件列出需要备份的原件。",
  ],
  ["compact", "窄窗口", "缩小窗口后仍可阅读步骤并核对输出。"],
])
  add("游戏文件", name, desc, "export/" + key + ".png");
fs.writeFileSync(
  dir + gallery,
  read("scripts/gallery.html")
    .toString()
    .replace("__GALLERY__", () => JSON.stringify({ items, images: shots })),
);
const files = sourceFiles();
fs.writeFileSync(dir + zip, zipSync(files, { level: 8 }));
const decoded = unzipSync(read(dir + zip));
for (const f in files) assert.ok(files[f].equals(decoded[f]), f);

const portable = base + "_portable";
const portableFiles = {
  [portable + "/README.md"]: guide,
  [portable + "/LICENSE"]: read("LICENSE"),
};
for (const file of fs.readdirSync(dir + portable, {
  recursive: true,
  withFileTypes: true,
})) {
  if (file.isDirectory()) continue;
  const full = path.join(file.parentPath, file.name),
    rel = path.relative(dir, full).split(path.sep).join("/");
  assert.ok(!rel.includes("工作区") && !rel.includes("verification-"));
  if (
    !/^(?:edward-map-studio\.exe|WebView2Loader\.dll|portable\.ini|resources\/.+)$/.test(
      rel.slice(portable.length + 1),
    )
  )
    throw Error(rel);
  portableFiles[rel] = read(full);
  extra.push(rel);
}
const bundle = portable + ".zip";
assert.equal(Object.keys(portableFiles).length, 19);
fs.writeFileSync(dir + bundle, zipSync(portableFiles, { level: 5 }));
const expanded = unzipSync(read(dir + bundle));
for (const [name, data] of Object.entries(portableFiles))
  assert.ok(data.equals(expanded[name]), name);
extra.push(bundle);
const assets = {};
const sums = [];
for (const name of [exe, bundle]) {
  const file = read(dir + name);
  assets[dir + name] = file;
  sums.push(hash(file) + "  " + name);
}
assets[dir + "SHA256SUMS.txt"] = Buffer.from(sums.join("\r\n") + "\r\n");
stageFiles({ ...files, ...assets });
fs.writeFileSync(
  dir + "SHA256-" + version + ".txt",
  extra
    .sort()
    .map((name) => hash(read(dir + name)) + "  " + name)
    .join("\r\n") + "\r\n",
);
console.log(
  "发布文件",
  extra.length,
  "源码",
  Object.keys(files).length,
  "对照图片",
  Object.keys(shots).length,
  "ZIP 回读通过",
  "README.md",
);
