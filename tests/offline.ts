import { insignia, type Echelon } from "../src/counterData";
// 仅便携版显式验证模式动态载入。写入位置由 Rust 固定在新建的本轮子目录。
import { invoke } from "@tauri-apps/api/core";
import type { Engine } from "../src/engine";
import { hitSymbol, markerSize } from "../src/symbols";
import { pieces } from "../src/counterFace";
import {
  Model,
  pick,
  type Badge,
  type Project,
  type Point,
} from "../src/model";
import { exampleCountry } from "./country";

let e: Engine;
export function attach(engine: Engine) {
  e = engine;
}
const logs: string[] = [];
const note = async (s: string, done = false) => {
  logs.push(s);
  await invoke("verification_report", { status: logs.join("\n"), done });
};
const wait = async (fn: () => unknown, what: string, timeout = 25000) => {
  const start = performance.now();
  while (!fn()) {
    if (performance.now() - start > timeout)
      throw Error(
        "等待超时 " + what + " " + document.body.innerText.slice(-130),
      );
    await new Promise((ok) => setTimeout(ok, 45));
  }
};
function check(v: unknown, s: string) {
  if (!v) throw Error(s);
}
function click(label: string) {
  const b = document.querySelector<HTMLButtonElement>(
    'button[aria-label="' + label + '"]',
  );
  if (!b || b.disabled) throw Error("按钮不可用 " + label);
  b.click();
}
const ready = async () => {
  await wait(() => e?.started && e.ready === e.rev, "排版");
  e.draw();
};
const save = async (doc: Project) => {
  const path = await invoke<string>("destination", { image: false });
  await invoke("save_project", { path, data: JSON.stringify(doc) });
};
async function reopen() {
  const old = e;
  click("项目菜单");
  await wait(
    () => document.querySelector('[aria-label="打开项目"]'),
    "项目菜单",
  );
  click("打开项目");
  await wait(() => old !== e, "重开");
  await ready();
}
async function cityChoice(label: string) {
  click("显示设置");
  const target = () =>
    document.querySelector('.viewmenu button[aria-label="' + label + '"]');
  await wait(target, "城市设置");
  const rev = e.rev;
  (target() as HTMLButtonElement).click();
  await wait(
    () => target()?.getAttribute("aria-pressed") === "true",
    "应用城市设置",
  );
  check(rev === e.rev, "选择城市触发了领地重排");
  click("显示设置");
  await wait(() => !target(), "关闭显示设置");
}
async function cityChecks() {
  const { w, view: v } = e.m;
  check(
    w.cityAtlas?.cities.length === 1679 &&
      v.cityMode === "仅大城市" &&
      v.cityLanguage === "中文",
    "新项目默认显示",
  );
  const marks = () => e.cityPlan.marks;
  const dot = (id: number) => marks().find((m) => m.province === id);
  const hasMinor = () => marks().some((m) => !m.major);
  const rendered = (id: number) => {
    const m = dot(id)!;
    check(!!m, "未找到标记 " + id);
    const pix = e.ctx.getImageData(
      Math.floor(m.x * e.px),
      Math.floor(m.y * e.px),
      1,
      1,
    ).data;
    return pix[3] > 200;
  };
  const exportView = async (whole = false, width = 2960) =>
    await e.export({
      frame: e.exportFrame(whole, width),
      view: v,
      whole,
      transparent: false,
    });
  const world = marks().map((m) => m.id);
  check(world.length === 224 && !hasMinor(), "大城市世界视图");
  Object.assign(v, { x: 4611, y: 817, zoom: 11.5 });
  e.draw();
  check(!hasMinor() && !dot(7014) && rendered(9843), "仅大城市区域");
  await cityChoice("所有城市");
  check(rendered(7014) && dot(7014)?.label?.text === "上海", "上海中文");
  const sydney = w.cityAtlas!.cities.find((c) => c.province === 12406)!;
  await cityChoice("繁体中文（台湾）");
  Object.assign(v, { x: sydney.x, y: sydney.y, zoom: 18 });
  e.draw();
  check(dot(12406)?.label?.text === "雪梨", "台湾城市译名");
  await cityChoice("中文");
  Object.assign(v, { x: 4611, y: 817, zoom: 11.5 });
  e.draw();
  const count = marks().filter((m) => !m.major).length;
  const points = marks()
    .map((m) => m.id)
    .join();
  await cityChoice("英文");
  check(
    dot(7014)?.label?.text === "Shanghai" &&
      marks()
        .map((m) => m.id)
        .join() === points,
    "英文和等级",
  );
  const before = dot(7014)!.x;
  e.center(v.x + 10, v.y);
  e.draw();
  check(
    rendered(7014) && Math.abs(before - dot(7014)!.x - 10 * e.f.scale) < 0.001,
    "平移",
  );
  const regional = await exportView();
  const bitmap = await createImageBitmap(
    new Blob([regional], { type: "image/png" }),
  );
  const p = dot(7014)!,
    ratio = bitmap.width / e.f.width;
  const probe = new OffscreenCanvas(1, 1).getContext("2d")!;
  probe.drawImage(
    bitmap,
    Math.floor(p.x * ratio),
    Math.floor(p.y * ratio),
    1,
    1,
    0,
    0,
    1,
    1,
  );
  check(probe.getImageData(0, 0, 1, 1).data[0] < 110, "分片导出上海");
  bitmap.close();
  e.fit();
  e.draw();
  check(
    !hasMinor() &&
      marks()
        .map((m) => m.id)
        .join() === world.join() &&
      !dot(7014),
    "缩回世界",
  );
  const all = new Uint8Array(await exportView(true, 1920));
  await cityChoice("仅大城市");
  const major = new Uint8Array(await exportView(true, 1920));
  check(
    all.length === major.length && all.every((v, i) => v === major[i]),
    "完整世界 PNG 模式不一致",
  );
  await cityChoice("所有城市");
  e.zoom(11.5);
  e.center(4611, 817);
  e.draw();
  check(
    rendered(7014) &&
      dot(7014)?.label?.text === "Shanghai" &&
      marks()
        .map((m) => m.id)
        .join() === points,
    "重新放大",
  );
  Object.assign(v, { x: 3939.5, y: 1341.5, zoom: 87 });
  e.draw();
  check(rendered(4967) && dot(4967)?.label?.text === "Malé", "马累");
  const x = Math.floor(dot(4967)!.x * e.px),
    y = Math.floor(dot(4967)!.y * e.px);
  await cityChoice("关闭");
  check(
    !marks().length && e.ctx.getImageData(x, y, 1, 1).data[3] === 0,
    "关闭后有残留",
  );
  await note(
    "世界两种模式均有 224 个大城市，区域小城市 0 → " +
      count +
      " → 缩回后 0 → 再放大 " +
      count +
      "。上海双语、雪梨台湾译名、平移、马累、关闭清屏通过",
  );
  await note(
    "区域 2960 像素分片 PNG 回读上海点色通过，1920 像素完整世界两种开启模式 PNG 逐字节相同",
  );
  // 验证模式直接调用导出引擎，与编辑器的导出对话框一样在完成后复位进度。
  e.events.progress(-1);
  for (const preset of [1, 2]) {
    const m = new Model(w, preset);
    Object.assign(m.view, { x: 4622.5, y: 723.5, zoom: 16, labels: false });
    await save(m.document("full"));
    e.m.dirty = false;
    await reopen();
    check(
      rendered(9843) &&
        dot(9843)?.label?.text === (preset === 1 ? "北平" : "北京"),
      "历史名称 " + preset,
    );
  }
  await note("1936 年北平、1939 年北京，两个模板均按开局显示");
  const history = new Model(w, 1);
  await save(history.document("full"));
  e.m.dirty = false;
  await reopen();
  for (const [id, zh, en] of [
    [6521, "柏林", "Berlin"],
    [3938, "马德里", "Madrid"],
    [3544, "华沙", "Warsaw"],
  ] as const) {
    const city = w.cityAtlas!.cities.find((c) => c.province === id)!;
    for (const zoom of [1, 8, 1, 8]) {
      Object.assign(e.m.view, {
        x: city.x,
        y: city.y,
        zoom,
        cityLanguage: zoom === 1 ? "中文" : "英文",
      });
      e.draw();
      check(
        dot(id) && (zoom === 1 ? !dot(id)?.label : dot(id)?.label?.text === en),
        zh + " 缩放避让 " + zoom + " " + dot(id)?.label?.text,
      );
      e.m.view.cityLanguage = "中文";
      e.draw();
      if (zoom === 8) check(dot(id)?.label?.text === zh, zh + " 放大后未出现");
    }
  }
  await note(
    "1936 开启国名，柏林、马德里、华沙往返两轮。远处保留圆点，放大后中英文均能显示。",
  );
  const france = [...e.m.groups.values()].find((g) => g.tag === "FRA")!;
  e.m.paint(e.m.parts.get(w.state.indexOf(42))![0], "州", france.id);
  e.m.commit();
  e.refresh();
  await ready();
  click("项目菜单");
  await wait(
    () => document.querySelector('[aria-label="导出州历史 ZIP"]'),
    "钢四导出入口",
  );
  click("导出州历史 ZIP");
  await wait(
    () =>
      document.querySelector(
        'button[aria-label="选择位置并保存 ZIP"]:enabled',
      ) || document.querySelector("dialog .warning"),
    "钢四预览",
  );
  check(
    !document.querySelector("dialog .warning"),
    "钢四预览 " + document.querySelector("dialog")?.textContent,
  );
  click("选择位置并保存 ZIP");
  await wait(
    () =>
      !document.querySelector("dialog") ||
      document.querySelector("dialog .warning"),
    "钢四写入",
  );
  check(
    !document.querySelector("dialog .warning"),
    "钢四写入 " + document.querySelector("dialog")?.textContent,
  );
  e.m.dirty = false;
  await note("钢四 1936 整州 42 转给法国，导出 ZIP 与说明。");
  const split = new Model(w, 2, "所有权");
  const owner = [...split.groups.values()].find((g) => g.tag === "FRA")!;
  split.paint(split.parts.get(9575)![0], "省份", owner.id);
  split.commit();
  const { previewArchive, saveArchive, exportNative } =
    await import("../src/native");
  const zip = await previewArchive(split);
  check(
    zip.files.includes("history/states/1082-EMS-42-FRA.txt") &&
      zip.files.includes("map/buildings.txt"),
    "拆分州缺少文件",
  );
  check(await saveArchive(zip), "分省 ZIP 未保存");
  check(await exportNative(split), "分省脚本未保存");
  await note(
    "钢四 1939 特里尔单省转给法国，保留州 42 和新增州 1082，ZIP、建筑坐标和地图数据均已写入。",
  );
}
async function run() {
  await wait(() => document.querySelector(".atlas img"), "主页");
  const img = document.querySelector<HTMLImageElement>(".atlas img")!;
  await img.decode();
  check(
    img.naturalWidth >= 1500 &&
      document.querySelectorAll(".atlas img").length === 2 &&
      Array.from(
        document.querySelectorAll<HTMLImageElement>(".atlas img"),
      ).every((i) => i.naturalWidth >= 1500) &&
      !document.querySelector("canvas"),
    "主页预载",
  );
  await note(
    "主页独立插图 " +
      img.naturalWidth +
      " × " +
      img.naturalHeight +
      "，未创建地图画布",
  );
  click("钢铁雄心 IV，打开地图编辑器");
  await ready();
  const w = e.m.w;
  check(
    [...document.querySelectorAll(".units button")]
      .map((b) => b.textContent)
      .join() === "像素,省份,州",
    "精度顺序",
  );
  await cityChecks();
  const old = new Model(w).document("full");
  Reflect.deleteProperty(old.view, "cityMode");
  Reflect.deleteProperty(old.view, "cityLanguage");
  old.version = 2;
  old.unit = "小区块";
  delete old.arrows;
  Object.assign(old.view, { x: 3944, y: 1288, zoom: 160 });
  await save(old);
  await reopen();
  check(
    e.unit === "省份" &&
      e.m.view.cityMode === "关闭" &&
      !e.cityPlan.marks.length,
    "旧偏好迁移",
  );
  const pos = 1288 * w.w + 3944;
  const paint = (label: string) => {
    click(label);
    e.hover = pos + 1;
    e.navigate("Enter");
  };
  paint("像素");
  check(e.m.pixels.size === 1 && e.m.groupAt(pos) === 1, "像素");
  paint("省份");
  check(
    e.m.document("full").edits.length === 17 && !e.m.pixels.size,
    "同省断岛",
  );
  e.m.history(false);
  e.refresh();
  check(e.m.pixels.size === 1, "像素还原");
  e.m.history(true);
  e.refresh();
  check(e.m.pixels.size === 0, "整省重做");
  click("橡皮擦");
  paint("州");
  check(!e.m.document("full").edits.length, "擦除");
  click("单点填色");
  paint("州");
  check(
    e.m.document("full").edits.length ===
      e.m.members.get(w.state[w.grid[pos]])!.length,
    "整州",
  );
  await ready();
  await note("旧项目迁移、三档填色、17 片同省陆地、擦除、撤销和重做通过");
  const sample = exampleCountry(w);
  await save(sample.m.document("full"));
  e.m.dirty = false;
  await reopen();
  check(
    e.labels.get(1)?.placements.length === 3 && e.previous.size === 3,
    "三处名称 " + e.previous.size,
  );
  const main = e.labels.get(1)!.placements[0];
  for (const b of sample.ids[2]) e.m.paint(b, "省份", 0);
  e.m.commit();
  e.refresh();
  await ready();
  check(
    e.previous.size === 2 && main.x === e.labels.get(1)!.placements[0].x,
    "缩小领土",
  );
  e.m.history(false);
  e.refresh();
  await ready();
  check(e.previous.size === 3, "恢复海外领地");
  await note(
    "海峡联邦各片栅格数 " + sample.areas.join("、") + "，可见名称 3 → 2 → 3",
  );
  const snapshot = e.m.fill.slice();
  await cityChoice("所有城市");
  await cityChoice("英文");
  const count = e.cityPlan.marks.length;
  check(
    count > 40 &&
      e.cityPlan.marks.some((m) => m.label?.text === "Paris") &&
      e.previous.size === 3,
    "西欧密集区",
  );
  await note("西欧 " + count + " 个城市点与三处领地文字并存");
  click("进攻线");
  await wait(() => document.querySelector(".arrowPanel"), "进攻线");
  const tool = e.arrows,
    f = e.f;
  const pt = (x: number, y: number) => ({ x: x * f.width, y: y * f.height });
  const mark = (p: Point) => {
    tool.down(f, p);
    tool.up(f, p, false);
  };
  mark(pt(0.24, 0.55));
  mark(pt(0.53, 0.76));
  tool.mode(true);
  mark(pt(0.59, 0.58));
  mark(pt(0.68, 0.4));
  mark(pt(0.81, 0.63));
  tool.finish();
  tool.reverse();
  tool.style({ color: "#9f3036", width: 8 });
  const a = e.m.arrows[1];
  tool.remove();
  e.m.history(false);
  e.refresh();
  check(e.m.arrows[1] === a, "箭头删除撤销");
  e.m.history(true);
  e.refresh();
  check(e.m.arrows.length === 1, "箭头重做");
  e.m.history(false);
  e.refresh();
  check(
    e.m.fill.every((x, i) => snapshot[i] === x),
    "绘制改变归属",
  );
  await ready();
  click("防守线");
  await wait(() => tool.defense, "切换防守线");
  tool.mode(true);
  mark(pt(0.19, 0.4));
  mark(pt(0.29, 0.36));
  mark(pt(0.37, 0.42));
  tool.finish();
  check(
    e.m.arrows.length === 3 && e.m.arrows.at(-1)?.kind === "defense",
    "钢四防守线",
  );
  await ready();
  const doc = e.m.document("full");
  click("保存项目");
  await wait(() => !e.m.dirty, "保存");
  await reopen();
  check(
    e.m.view.cityMode === "所有城市" &&
      e.m.view.cityLanguage === "英文" &&
      e.cityPlan.marks.length === count,
    "城市偏好重开",
  );
  await note("城市模式、英文名称偏好及城市数量保存重开一致");
  const values = (p: Project) =>
    JSON.stringify(
      p.arrows?.map((a) => [
        a.id,
        a.color,
        a.width,
        a.points.map((v) => [v.x, v.y]),
      ]),
    );
  const opened = values(e.m.document("full"));
  check(opened === values(doc), "箭头重开 " + opened + " / " + values(doc));
  const render = async () => {
    const frame = e.exportFrame(false, 1480);
    return await e.export({
      frame,
      view: e.m.view,
      transparent: false,
    });
  };
  const image = await render();
  await invoke("destination", { image: true });
  await invoke("write_image", image);
  check(image.byteLength > 5000, "标注导出");
  await note(
    "直线、曲线、反向、样式、删除、撤销重做、保存及重开通过，PNG 字节数 " +
      image.byteLength,
  );
  for (const [x, y, zoom] of [
    [4890, 1735, 3.65],
    [4760, 920, 23],
    [4586, 1034, 191],
    [3241, 686, 76],
  ]) {
    Object.assign(e.m.view, { x, y, zoom });
    e.draw();
    check(
      e.gpu.gl.getError() === 0 && (await render()).byteLength > 5000,
      "边界渲染 " + x,
    );
  }
  check(Model.open(w, doc).arrows.length === 3, "保存格式");
  await note("澳洲大陆、长海岸、狭窄海岸及海陆交汇，编辑器与 PNG 均成功渲染");
}
async function victoriaChecks() {
  e.events.progress(-1);
  await new Promise((ok) => setTimeout(ok, 120));
  const previous = e;
  click("返回主页");
  await wait(
    () => document.querySelectorAll(".moduleCard").length === 2,
    "两模块主页",
  );
  click("维多利亚 3，打开地图编辑器");
  await wait(() => e !== previous, "维三资源");
  await ready();
  const { w } = e.m;
  await note("维三内置地图已载入 " + w.pack?.id);
  const vic = w.vic!;
  check(
    w.w === 8192 &&
      w.h === 3616 &&
      !!vic &&
      e.m.preset === 0 &&
      e.m.fill.every((x) => !x),
    "维三空白图",
  );
  const marks = () => e.cityPlan.marks;
  check(
    marks().length === 86 && marks().every((m) => m.major),
    "世界大城市数量 " + marks().length,
  );
  await cityChoice("所有城市");
  check(marks().length === 86, "全图隐藏小城市");
  for (const [name, english] of [
    ["丹佛", "Denver"],
    ["布鲁塞尔", "Brussels"],
    ["金沙萨", "Kinshasa"],
    ["上海", "Shanghai"],
  ]) {
    const city = w.cityAtlas!.cities.find((c) => c.en === english)!;
    check(
      city && city.zh === name && city.major === (name === "上海"),
      "城市等级 " + name,
    );
    Object.assign(e.m.view, { x: city.x, y: city.y, zoom: 33 });
    e.draw();
    const visible = () => marks().find((m) => m.id === city.id)?.label?.text;
    check(visible() === name, "区域中文 " + name + " " + visible());
    await cityChoice("英文");
    e.draw();
    check(visible() === english, "区域英文 " + english);
    await cityChoice("中文");
    e.fit();
    e.draw();
    check(
      marks().every((m) => m.major),
      "缩回隐藏",
    );
  }
  await note(
    "维三原图 8192 × 3616，世界大城市 86 个。丹佛、金沙萨和布鲁塞尔为小城市，上海仍为大城市。放大、双语和缩回检查通过",
  );
  const before = e;
  click("底图");
  await wait(
    () => document.querySelectorAll(".template").length === 2,
    "维三底图",
  );
  document.querySelectorAll<HTMLButtonElement>(".template")[1].click();
  await wait(() => document.querySelector("dialog"), "开局切换保护");
  Array.from(document.querySelectorAll("dialog button"))
    .find((b) => b.textContent === "放弃修改")!
    .dispatchEvent(new MouseEvent("click", { bubbles: true }));
  await wait(() => e !== before, "1836 年开局");
  await ready();
  const m = e.m,
    p = vic.ids.indexOf("xD080A0"),
    q = vic.ids.indexOf("x707505");
  const ix = w.grid.indexOf(p),
    other = w.grid.indexOf(q);
  check(
    m.preset === 1 &&
      m.mixed(p) &&
      m.groups.get(m.fill[p])?.tag === "PRU" &&
      m.groups.get(m.fill[q])?.tag === "BAV",
    "莱茵兰分治",
  );
  const paint = (unit: string) => {
    click(unit);
    e.hover = ix + 1;
    e.navigate("Enter");
  };
  const old = m.fill.slice();
  paint("像素");
  check(m.pixels.size === 1 && m.fill[p] === old[p], "维三像素");
  paint("省份");
  check(
    !m.pixels.size && m.fill[p] === m.active && m.fill[q] === old[q],
    "维三省份",
  );
  paint("州");
  check(
    m.members.get(63)?.every((b) => m.fill[b] === m.active) &&
      m.groupAt(other) === m.active,
    "维三地理州",
  );
  const action = async (name: string) => {
    await wait(
      () => document.querySelector('button[aria-label="' + name + '"]:enabled'),
      "等待按钮 " + name,
    );
    click(name);
  };
  await action("撤销");
  check(m.fill[q] === old[q], "分治恢复");
  await action("重做");
  check(m.fill[q] === m.active, "州重做");
  await action("撤销");
  await ready();
  await note(
    "1836 年莱茵兰，普鲁士和巴伐利亚逐省分治，像素、整省、整州、撤销和重做通过",
  );
  await cityChoice("所有城市");
  await cityChoice("英文");
  await note("维三区域编辑与城市层就绪");
  Object.assign(m.view, { x: 4265, y: 866, zoom: 24 });
  e.draw();
  const filled = m.fill.slice();
  const f = e.f,
    tool = e.arrows;
  const mark = (x: number, y: number) => {
    const p = { x: x * f.width, y: y * f.height };
    tool.down(f, p);
    tool.up(f, p, false);
  };
  click("进攻线");
  mark(0.25, 0.43);
  mark(0.51, 0.57);
  click("防守线");
  await wait(() => tool.defense, "防守线");
  tool.mode(true);
  mark(0.58, 0.34);
  mark(0.53, 0.52);
  mark(0.6, 0.68);
  tool.finish();
  tool.addPoint();
  tool.bend(true);
  tool.bend(false);
  tool.style({ width: 9, color: "#b56570" });
  const line = tool.line!;
  tool.remove();
  m.history(false);
  check(m.arrows[1] === line, "撤销删除防守线");
  m.history(true);
  check(m.arrows.length === 1, "重做删除");
  m.history(false);
  e.refresh();
  await ready();
  check(
    m.fill.every((v, i) => v === filled[i]),
    "标注不改所有权",
  );
  click("保存项目");
  await wait(() => !m.dirty, "维三保存");
  await wait(() => document.body.innerText.includes("已保存"), "写入完成");
  await reopen();
  check(
    e.m.w === w &&
      e.m.arrows[1]?.kind === "defense" &&
      e.m.arrows[1].points.length === 4 &&
      e.m.fill[p] === m.active &&
      e.m.fill[q] === old[q] &&
      e.m.view.cityLanguage === "英文",
    "维三重开",
  );
  const image = await e.export({
    frame: e.exportFrame(false, 3840),
    view: e.m.view,
    transparent: false,
  });
  await invoke("destination", { image: true, victoria: true });
  await invoke("write_image", image);
  e.events.progress(-1);
  await note(
    "维三两种线条共存、增点、折线、曲线、删除、撤销重做和项目重开通过，区域 PNG 宽 3840 字节数 " +
      image.byteLength,
  );
  click("项目菜单");
  await wait(
    () => document.querySelector('[aria-label="导出地图数据"]'),
    "数据菜单",
  );
  click("导出地图数据");
  await wait(
    () =>
      document.body.innerText.includes("地图数据已导出") ||
      document.querySelector("dialog"),
    "写入原生数据",
  );
  check(
    !document.querySelector("dialog"),
    "导出失败 " + document.querySelector("dialog")?.textContent,
  );
  await note("1836 原生导出逐省核对、Rust 脚本解析及独立目录写入通过");
  const model = e.m;
  for (const sample of ["a", "b", "lux"]) {
    const tag = (code: string) =>
      [...model.groups.values()].find((g) => g.tag === code)!;
    model.arrows = [];
    model.arrowRevision++;
    model.view.cityLanguage = "中文";
    model.view.cityMode = "仅大城市";
    Object.assign(model.view, {
      x: 4215,
      y: 858,
      zoom: 29,
      labels: true,
      provinces: false,
      states: false,
    });
    for (const original of new Model(w, 1).groups.values()) {
      const current = model.groups.get(original.id)!;
      if (current.color !== original.color || current.name !== original.name)
        model.replace(original);
    }
    for (const [key] of model.document("full").edits)
      model.paint(key, "省份", model.initial[key]);
    model.commit();
    click("省份");
    const assign = (code: string, to: string) => {
      model.active = tag(to).id;
      e.hover = w.grid.indexOf(vic.ids.indexOf(code)) + 1;
      e.navigate("Enter");
      check(
        model.fill[vic.ids.indexOf(code)] === tag(to).id,
        "示例省份着色 " + code,
      );
    };
    if (sample === "a") {
      assign("xE0A0C0", "BEL");
      assign("xD080A0", "FRA");
      assign("x904020", "FRA");
      model.replace({
        ...tag("BEL"),
        name: "低地联邦",
        color: "#199764",
        label: { ...tag("BEL").label, text: "低地联邦" },
      });
      model.replace({ ...tag("NET"), color: "#963cb0" });
    } else if (sample === "lux") {
      assign("xD001A0", "FRA");
    } else {
      model.replace(new Model(w, 1).groups.get(tag("BEL").id)!);
      assign("x11C021", "PRU");
      assign("x707505", "PRU");
    }
    e.hover = 0;
    e.selected = 0;
    e.refresh();
    await ready();
    const doc = model.document("full");
    check(
      doc.edits.length === (sample === "a" ? 3 : sample === "b" ? 2 : 1),
      "新战局样本省份数 " + doc.edits.length,
    );
    const path = await invoke<string>("destination", { image: false, sample });
    await invoke("save_project", { path, data: JSON.stringify(doc) });
    const pic = await e.export({
      frame: e.exportFrame(false, 2048),
      view: model.view,
      transparent: false,
    });
    await invoke("destination", { image: true, sample });
    await invoke("write_image", pic);
    e.events.progress(-1);
    await action("项目菜单");
    await action("导出原版可用地图 ZIP");
    await wait(
      () =>
        document.querySelector(
          'button[aria-label="选择位置并保存 ZIP"]:enabled',
        ) || document.querySelector("dialog .warning"),
      "原版回读",
    );
    check(
      !document.querySelector("dialog .warning"),
      "原版 ZIP 预览 " + document.querySelector("dialog")?.textContent,
    );
    if (sample === "lux")
      check(
        document
          .querySelector(".archiveRows")
          ?.textContent?.includes("卢森堡 (LUX)"),
        "预览须标明退出开局的国家",
      );
    await note(
      "战局 " +
        sample.toUpperCase() +
        "　" +
        document.querySelector(".archivePanel p")?.textContent,
    );
    click("选择位置并保存 ZIP");
    await wait(
      () =>
        !document.querySelector("dialog") ||
        document.querySelector("dialog .warning"),
      "写入 ZIP",
    );
    check(
      !document.querySelector("dialog .warning"),
      "写入失败 " + document.querySelector("dialog")?.textContent,
    );
  }
  await note(
    "三个战局项目经过原版 ZIP 预览、保存及 PNG 导出。卢森堡全部领土已转给法国。",
  );
}

async function verifyPieces(land: Point, sea: Point, guard: Point) {
  const m = e.m,
    w = m.w,
    t = e.counters,
    vic = !!w.vic;
  const title = vic ? "维三" : "钢四";
  const fixed = () =>
    JSON.stringify([
      m.arrows,
      m.symbols,
      m.document("full").edits,
      [...m.groups.values()],
    ]);
  const snapshot = fixed(),
    ownership = m.fill.slice();
  const tick = () => new Promise<void>((ok) => setTimeout(ok, 40));
  const form = () => document.querySelector<HTMLFormElement>(".pieceForm");
  const action = (text: string) => {
    const b = Array.from(form()!.querySelectorAll("button")).find(
      (b) => b.textContent === text,
    );
    check(b && !b.disabled, "表单操作 " + text);
    b!.click();
  };
  const fill = async (s: string, level: Echelon) => {
    await wait(form, "编辑兵棋");
    action(s);
    action(level);
    const label = s + " · " + level + " " + insignia[level];
    await wait(
      () => form()?.querySelector(".pieceSample strong")?.textContent === label,
      "编制选择 " + label,
    );
    check(
      form()!.querySelector("canvas")?.getAttribute("aria-label") ===
        "兵棋预览，" + label,
      "兵种及编制预览",
    );
  };
  const style = async (size: number, color: string) => {
    const set = Object.getOwnPropertyDescriptor(
      HTMLInputElement.prototype,
      "value",
    )!.set!;
    for (const [selector, text] of [
      ["#unitSize", String(size)],
      ["#unitTint", color],
    ]) {
      const el = form()!.querySelector<HTMLInputElement>(selector)!;
      set.call(el, text);
      el.dispatchEvent(new Event("input", { bubbles: true }));
    }
    await tick();
    check(
      form()!.querySelector<HTMLInputElement>("input[type=color]")!.value ===
        color &&
        form()!.querySelector<HTMLInputElement>("input[type=range]")!.value ===
          String(size),
      "大小滑杆和底色同步",
    );
  };
  const screen = (a: Point) => ({
    x: (a.x - e.f.left) * e.f.scale,
    y: (a.y - e.f.top) * e.f.scale,
  });
  const tap = (p: Point) => {
    const a = screen(p);
    t.down(e.f, a);
    t.up(e.f, a, false, true);
  };
  const add = async (s: string, n: Echelon, p: Point) => {
    const count = m.counters.length,
      depth = m.undo.length;
    click("兵棋");
    await fill(s, n);
    const size = s === "装甲兵" ? 100 : s === "步兵" ? 118 : 95;
    const color =
      s === "装甲兵" ? "#27466b" : s === "步兵" ? "#f0c874" : "#b2ead8";
    await style(size, color);
    action("开始放置");
    await tick();
    t.hover(e.f, screen(p));
    e.draw();
    check(
      !!t.ghost(e.f) &&
        m.counters.length === count &&
        m.undo.length === depth &&
        !form(),
      "确认按钮不能落子",
    );
    tap(p);
    await tick();
    check(
      !t.pending &&
        m.counters.length === count + 1 &&
        m.undo.length === depth + 1 &&
        t.item?.branch === s &&
        t.item?.echelon === n &&
        t.item?.color === color &&
        t.item?.size === size,
      "单次落子",
    );
  };
  const list = (arr = m.counters) =>
    JSON.stringify(
      arr.map((c) => [c.id, c.branch, c.echelon, c.size, c.color, c.x, c.y]),
    );
  check(!m.counters.length, "旧作图标");
  await add("装甲兵", "旅", land);
  check(t.item?.echelon === "旅", "旅标记 X");
  const first = list();
  click("撤销");
  await tick();
  check(!m.counters.length, "撤销创建");
  click("重做");
  await tick();
  check(list() === first, "重做创建");
  const length = m.undo.length;
  click("兵棋");
  await fill("炮兵", "营");
  action("取消");
  await tick();
  check(m.undo.length === length && list() === first, "取消草稿");
  await add("步兵", "师", guard);
  await add("炮兵", "团", sea);
  const initial = list();
  t.double(e.f, screen(land));
  await fill("炮兵", "团");
  await style(38, "#6a1025");
  check(
    t.items[0].size === 38 &&
      t.items[0].color === "#6a1025" &&
      list() === initial,
    "未保存外观预览",
  );
  action("取消");
  await tick();
  check(list() === initial, "取消修改");
  click("编辑兵棋");
  await fill("炮兵", "营");
  await style(45, "#19485b");
  action("保存修改");
  await tick();
  const changed = list();
  check(
    changed !== initial &&
      m.counters[0].echelon === "营" &&
      m.counters[0].size === 45 &&
      m.counters[0].color === "#19485b" &&
      Math.abs(m.counters[0].x - land.x) < 0.001,
    "编辑固定锚点",
  );
  const undo = async () => {
      click("撤销");
      await tick();
    },
    redo = async () => {
      click("重做");
      await tick();
    };
  await undo();
  check(list() === initial, "撤销修改");
  await redo();
  check(list() === changed, "重做修改");
  await undo();
  const a = screen(land),
    b = { x: a.x + 53, y: a.y - 28 };
  t.down(e.f, a);
  t.move(e.f, b, true);
  t.abort();
  check(list() === initial, "取消移动");
  t.down(e.f, a);
  t.move(e.f, b, true);
  t.up(e.f, b, true, true);
  const moved = list();
  check(moved !== initial, "移动");
  await undo();
  check(list() === initial, "撤销单次拖动");
  await redo();
  check(list() === moved, "重做移动");
  click("删除兵棋");
  await tick();
  check(m.counters.length === 2, "删除");
  await undo();
  check(list() === moved, "撤销删除");
  await redo();
  check(m.counters.length === 2, "重做删除");
  await undo();
  await undo();
  check(list() === initial, "顺序复原");
  const edge = vic ? { x: 2285, y: 927 } : { x: 0, y: 0 };
  if (!vic) {
    const home = m.start!.owners;
    outer: for (let y = 552; y < 650; y++)
      for (let x = 2860; x < 3000; x++) {
        const u = home[pick(w, x - 1, y)],
          v = home[pick(w, x, y)];
        if (u && v && u !== v && Math.abs(x - land.x) > 40) {
          edge.x = x;
          edge.y = y + 0.5;
          break outer;
        }
      }
  }
  check(
    edge.x > 0 &&
      m.start!.owners[pick(w, edge.x - 1, edge.y)] !==
        m.start!.owners[pick(w, edge.x, edge.y)],
    "分界线见证点",
  );
  await add("步兵", "营", edge);
  await undo();
  await add("装甲兵", "师", land);
  check(t.overlapping, "兵棋重叠");
  t.cycle();
  check(t.item?.id === m.counters[0].id, "切换下层兵棋");
  await undo();
  const view = { ...m.view };
  const heights: number[] = [];
  for (const zoom of [1, 2, 4, 8, 16, 32, 4]) {
    Object.assign(m.view, { zoom, x: land.x, y: land.y });
    e.draw();
    const u = [...pieces(m.counters, w, e.f)].find((a) => a.c.id === 1)!;
    check(
      Math.abs(u.h - (zoom * e.f.width) / 320) < 1e-6,
      "真实棋高应与地图同倍率变化",
    );
    for (const symbol of m.symbols) {
      check(
        Math.abs(markerSize(symbol.size, w, e.f) - (u.h * symbol.size) / 32) <
          1e-6,
        "图标随地图同步缩放",
      );
    }
    heights.push(u.h);
    check(
      t.hits(e.f, screen(land))[0]?.id === 1 &&
        !t.hits(e.f, { x: u.x + u.w / 2 + 7, y: u.y }).some((c) => c.id === 1),
      "缩放命中和外框",
    );
  }
  await note(
    title +
      "　装甲旅 X 100% 深蓝、步兵师 XX 118% 沙黄、炮兵团 III 95% 浅绿，编辑切换至炮兵营 II。未保存预览、改色、改大小与重做通过。地图倍率 1、2、4、8、16、32、4，对应标准高度 " +
      heights.join("、") +
      "。",
  );
  Object.assign(m.view, { zoom: 13, x: land.x - 13, y: land.y + 7 });
  e.draw();
  check(t.hits(e.f, screen(land))[0]?.branch === "装甲兵", "缩放后位置");
  Object.assign(m.view, view);
  e.draw();
  check(
    fixed() === snapshot &&
      m.fill.every((x, i) => x === ownership[i]) &&
      list() === initial,
    "不得改动其他标注、调色板和所有权",
  );
  await wait(() => document.body.innerText.includes("已自动保存"), "自动保存");
  const autosave = await invoke<{ doc: Project }>("open_project", {
    recent: -2,
  });
  check(
    list(Model.open(w, autosave.doc).counters) === initial,
    "自动保存副本重开",
  );
  click("保存项目");
  await wait(() => !m.dirty, "保存兵棋");
  await reopen();
  check(
    list(e.m.counters) === initial &&
      e.m.counters.length === 3 &&
      e.m.nextCounter === 4,
    "兵棋重开",
  );
  await note(
    title +
      "　装甲旅 X、步兵师 XX、炮兵团 III。边界 (" +
      edge.x +
      ", " +
      edge.y +
      ")、陆海、防线、战斗标记重叠、草稿取消、四种操作撤销重做、平移缩放、自动恢复与保存重开通过。",
  );
}

// 使用安装版的画布、工具、排版线程、保存和打开入口。只改本轮隔离目录。
async function tactical() {
  e.events.progress(-1);
  const w = e.m.w,
    vic = !!w.vic;
  const previous = (
    await invoke<{ doc: Project }>("open_project", { recent: -1 })
  ).doc;
  const store = async (d: Project, sample?: string) => {
    const path = await invoke<string>("destination", {
      image: false,
      victoria: vic,
      sample,
    });
    await invoke("save_project", { path, data: JSON.stringify(d) });
  };
  const point = (x: number, y: number) => ({ x, y });
  const [start, land, sea, guard] = vic
    ? [point(2376, 951), point(2395, 940), point(2700, 1109), point(2184, 856)]
    : [point(2982, 590), point(3000, 574), point(2600, 570), point(2780, 723)];
  const seed = new Model(w, 1);
  Object.assign(
    seed.view,
    vic ? { x: 2360, y: 920, zoom: 7 } : { x: 2860, y: 655, zoom: 4 },
    { states: false, provinces: false, labels: true, cityMode: "所有城市" },
  );
  const lines = vic
    ? [
        [point(2266, 850), point(2330, 868), point(2373, 916)],
        [point(2432, 1086), point(2416, 1014), point(2402, 965)],
        [point(2090, 817), guard, point(2236, 917)],
      ]
    : [
        [point(2860, 622), point(2920, 626), point(2981, 591)],
        [point(3160, 498), point(3100, 510), point(3023, 559)],
        [point(2662, 680), guard, point(2870, 696)],
      ];
  seed.arrows = lines.map((points, i) => ({
    points,
    id: i + 1,
    kind: i === 2 ? "defense" : "attack",
    width: i === 2 ? 6 : 8,
    color: ["#a53f23", "#213955", "#155c57"][i],
  }));
  await store(seed.document("full"));
  e.m.dirty = false;
  await reopen();
  const m = e.m,
    v = m.view,
    tool = e.symbols,
    owned = m.fill.slice();
  check(
    m.preset === 1 && m.arrows.length === 3 && m.symbols.length === 0,
    "载入开局与线条",
  );
  const before = JSON.stringify(m.arrows);
  const palette = () => {
    const colors = [...e.m.displayed.values()]
      .filter((x) =>
        ["ONT", "QUE", "HBC", "NBS", "NVS", "USA", "GBR"].includes(x.tag),
      )
      .map((x) => x.tag + x.color);
    if (vic)
      check(
        colors.length === 7 &&
          colors.includes("ONT#ed757c") &&
          colors.includes("QUE#ef868c") &&
          colors.includes("USA#425ec1"),
        "加拿大颜色",
      );
    return colors.join("、");
  };
  const color = palette();
  click("战斗图标");
  await wait(() => e.stamping, "图标工具");
  const screen = (p: Point) => ({
    x: (p.x - e.f.left) * e.f.scale,
    y: (p.y - e.f.top) * e.f.scale,
  });
  const place = (name: Badge["shape"], p: Point) => {
    tool.choose(name);
    const a = screen(p);
    tool.hover(a);
    check(!!tool.ghost(e.f), "光标预览 " + name);
    tool.down(e.f, a);
    tool.up(e.f, a, false, true);
    check(
      tool.item?.shape === name &&
        Math.hypot(tool.item.x - p.x, tool.item.y - p.y) < 1e-6,
      "精确放置 " + name,
    );
  };
  const terrain = (p: Point) => w.kind[pick(w, p.x, p.y)];
  check(terrain(land) === 1 && terrain(sea) === 2, "陆地和海洋");
  place("交战", start);
  tool.style({ size: 38, angle: 17.5, color: "#893121" });
  tool.down(e.f, screen(start));
  tool.move(e.f, screen(land), true);
  tool.up(e.f, screen(land), true, true);
  const match = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y) < 1e-5;
  check(match(m.symbols[0], land), "移动");
  m.history(false);
  check(match(m.symbols[0], start), "撤销移动");
  m.history(true);
  check(match(m.symbols[0], land), "重做移动");
  place("防御", guard);
  tool.style({ angle: 0, size: 35, color: "#11564c" });
  place("集结", sea);
  tool.style({ size: 36, angle: 347, color: "#73501b" });
  tool.remove();
  check(m.symbols.length === 2, "删除");
  m.history(false);
  check(match(m.symbols[2], sea), "撤销删除");
  m.history(true);
  check(m.symbols.length === 2, "重做删除");
  m.history(false);
  // Rust 回读 JSON 时对象键按字典序排列，只比较各属性的值与数组绘制顺序。
  const values = (badges: Badge[]) =>
    JSON.stringify(
      badges.map((b) => [b.id, b.shape, b.x, b.y, b.size, b.angle, b.color]),
    );
  const saved = values(m.symbols);
  const camera = { ...v };
  Object.assign(v, { x: land.x - 10, y: land.y + 18, zoom: 12 });
  e.draw();
  check(
    hitSymbol(m.symbols, w, e.f, screen(land))?.id === m.symbols[0].id,
    "平移缩放后点选",
  );
  Object.assign(v, camera);
  e.draw();
  check(
    owned.every((x, i) => x === m.fill[i]) &&
      JSON.stringify(m.arrows) === before,
    "图标影响归属或线条",
  );
  const sample = vic ? "canada" : "hearts";
  await store(m.document("full"), sample);
  click("保存项目");
  await wait(() => !m.dirty, "保存战斗图标");
  await reopen();
  check(
    e.m !== m && values(e.m.symbols) === saved && palette() === color,
    "图标、颜色或叠放顺序重开 " + values(e.m.symbols) + " 应为 " + saved,
  );
  check(
    e.m.symbols[0].angle === 17.5 &&
      e.m.symbols[0].size === 38 &&
      e.m.symbols[0].color === "#893121",
    "图标样式",
  );
  await note(
    (vic ? "维三 1836 " + color : "钢四 1936") +
      "。陆地 " +
      land.x +
      "、" +
      land.y +
      "，海洋 " +
      sea.x +
      "、" +
      sea.y +
      "，防守线重叠、样式、移动、删除、撤销重做、平移缩放、保存重开通过。",
  );
  await verifyPieces(land, sea, guard);
  await store(e.m.document("full"), "pieces-" + sample);
  const mixed = Model.open(w, e.m.document("full"));
  for (const [i, branch] of (
    ["摩托化步兵", "机械化步兵", "自行火炮"] as const
  ).entries()) {
    const unit = mixed.counters[i];
    mixed.editCounter(unit.id, {
      ...unit,
      branch,
      hq: i === 0,
      specialty: (["海军陆战", "山地", "空降"] as const)[i],
      size: [1, 9, 300][i],
    });
  }
  const updated = mixed.document("full");
  check(
    updated.version === 9 &&
      Model.open(w, updated).counters[1].branch === "机械化步兵",
    "新兵种存档",
  );
  await store(updated, "extended-" + sample);
  await note(
    "1%、9%、300% 兵棋，新兵种、特殊标记、指挥部与战斗图标同步缩放通过。",
  );
  const render = async (
    name: string,
    width: number,
    whole = false,
    tileSize?: [number, number],
    transparent = false,
  ) => {
    const t = performance.now(),
      f = e.exportFrame(whole, width, !whole);
    const pic = await e.export({
      frame: f,
      whole,
      wide: !whole,
      view: transparent
        ? { ...e.m.view, symbols: false, counters: false }
        : e.m.view,
      transparent,
      tileSize,
    });
    await invoke("destination", { image: true, sample: name });
    await invoke("write_image", pic);
    e.events.progress(-1);
    await note(
      "出图 " +
        name +
        "　" +
        f.width +
        "×" +
        f.height +
        "，" +
        pic.byteLength +
        " 字节，" +
        ((performance.now() - t) / 1000).toFixed(1) +
        " 秒。" +
        e.lastExport,
    );
    return e.lastExport.split("城市 ")[1];
  };
  if (vic) {
    await invoke("destination", { image: true, sample: "cancelled" });
    const promise = e.export({
      frame: e.exportFrame(false, 15360, true),
      wide: true,
      view: e.m.view,
      transparent: false,
    });
    setTimeout(() => e.cancelExport(), 250);
    let cancelled = false;
    try {
      await invoke("write_image", await promise);
    } catch (err) {
      cancelled = String(err).includes("已取消导出 PNG");
    }
    check(cancelled, "取消导出");
    e.events.progress(-1);
    await note("16K 生成中取消成功。");
    await render("transparent", 1920, false, undefined, true);
  }
  const count = await render(sample + "-4k", 3840);
  if (vic) {
    const button = (text: string) =>
      Array.from(
        document.querySelectorAll<HTMLButtonElement>("dialog button"),
      ).find((b) => b.textContent?.trim() === text && !b.disabled);
    await new Promise((ok) => setTimeout(ok, 100));
    click("导出图像");
    await wait(() => button("当前视图 16∶9"), "16∶9 取景");
    button("当前视图 16∶9")!.click();
    await wait(() => button("16K"), "16K 预设");
    button("16K")!.click();
    await wait(
      () =>
        document
          .querySelector(".pngDim")
          ?.textContent?.includes("15,360 × 8,640"),
      "确认 PNG 尺寸",
    );
    const t = performance.now();
    e.lastExport = "";
    button("选择位置并导出")!.click();
    await wait(() => document.querySelector("dialog progress"), "导出进度");
    await wait(
      () =>
        !document.querySelector("dialog") ||
        document.querySelector("dialog .warning"),
      "16K PNG 导出",
      240000,
    );
    check(
      !document.querySelector("dialog"),
      "导出图像 " + document.querySelector("dialog")?.textContent,
    );
    check(e.lastExport.split("城市 ")[1] === count, "分辨率改变标注数量");
    await note(
      "使用导出窗口选择当前视图 16∶9 和 16K，生成 15360×8640，用时 " +
        ((performance.now() - t) / 1000).toFixed(1) +
        " 秒。" +
        e.lastExport,
    );
    check(
      (await render("canada-shift", 15360, false, [1781, 477])) === count,
      "分块改变标注数量",
    );
  }
  if (!vic) await render("hearts", 15360);
  await render(vic ? "victoria-world" : "hearts-world", 15360, true);
  await store(previous);
  e.m.dirty = false;
}

async function checkLayout(target: number) {
  await invoke("verification_layout");
  await new Promise((ok) => setTimeout(ok, 240));
  await wait(() => document.querySelector(".moduleCard"), "主页");
  await wait(
    () => Math.abs(devicePixelRatio - target / 100) < 0.02,
    "验证显示比例 " + target + "，读到 " + devicePixelRatio,
  );
  const cards = Array.from(
    document.querySelectorAll<HTMLButtonElement>(".moduleCard"),
  );
  check(
    cards.length === 2 &&
      Math.abs(cards[0].offsetWidth - cards[1].offsetWidth) <= 1,
    "主页等宽",
  );
  cards[0].focus();
  const rect = (el: Element) => el.getBoundingClientRect();
  const fits = (el: Element) => {
    const r = rect(el);
    return (
      r.left >= -1 &&
      r.top >= -1 &&
      r.bottom <= innerHeight + 1 &&
      r.right <= innerWidth + 1 &&
      el.scrollWidth <= el.clientWidth + 1
    );
  };
  check(cards.every(fits), "主页选项超出");
  const tick = () => new Promise((ok) => setTimeout(ok, 160));
  for (const name of ["钢铁雄心 IV", "维多利亚 3"]) {
    const old = e;
    click(name + "，打开地图编辑器");
    await wait(() => e && e !== old, "进入地图");
    await ready();
    await tick();
    const nav = document.querySelector("nav")!;
    check(fits(nav), "工具栏宽度 " + nav.scrollWidth + " / " + nav.clientWidth);
    click("兵棋");
    await wait(() => document.querySelector(".pieceForm"), "兵棋面板");
    const form = document.querySelector(".pieceForm")!,
      boxes = Array.from(
        form.querySelectorAll<HTMLButtonElement>(".echelonPicker [role=radio]"),
      );
    const radios = Array.from(
      form.querySelectorAll<HTMLButtonElement>("[role=radio]"),
    );
    radios[2].click();
    await tick();
    check(
      fits(form) && form.scrollHeight <= form.clientHeight + 1,
      "兵棋编辑面板溢出 " + form.scrollHeight + " / " + form.clientHeight,
    );
    check(
      boxes.length === 4 &&
        boxes.every(
          (el, i) =>
            fits(el) &&
            rect(el).width >= 55 &&
            rect(el).top === rect(boxes[0]).top &&
            (i === 0 || rect(el).left + 0.01 >= rect(boxes[i - 1]).right),
        ),
      "编制选项的宽度、对齐或重叠存在问题 " +
        boxes
          .map((el) =>
            [
              rect(el).left,
              rect(el).right,
              rect(el).top,
              el.scrollWidth,
              el.clientWidth,
            ].join("/"),
          )
          .join(" "),
    );
    check(
      boxes.map((el) => el.textContent).join() === "营,团,旅,师",
      "标签顺序",
    );
    for (const selector of [
      "#unitSize",
      "#unitTint",
      "input[type=range]",
      ".chooseTint",
      ".pieceSample",
    ]) {
      check(fits(form.querySelector(selector)!), "外观控件超出 " + selector);
    }
    const lens = document.querySelector(".pieceLens")!;
    await note(
      name +
        "　" +
        target +
        "%，实际像素比 " +
        devicePixelRatio +
        "，窗口 " +
        innerWidth +
        "×" +
        innerHeight +
        "，工具栏 " +
        nav.scrollWidth +
        " / " +
        nav.clientWidth +
        "，面板 " +
        form.clientWidth +
        "×" +
        form.clientHeight +
        "，编制选项宽 " +
        Math.round(rect(boxes[0]).width) +
        "，" +
        (getComputedStyle(lens).backdropFilter === "none"
          ? "实色模式"
          : "局部折射") +
        "。",
    );
    click("关闭兵棋编辑器");
    await tick();
    click("返回主页");
    await wait(() => document.querySelector(".moduleCard"), "返回主页");
  }
}
export async function verify() {
  try {
    const { layout } = await invoke<{ layout: number }>("settings");
    if (layout) {
      await checkLayout(layout);
      await note("验证通过", true);
      return;
    }
    await wait(
      () => document.querySelector(".mast .language select"),
      "语言选择",
    );
    for (const [value, label] of [
      ["en-US", "Map workspace"],
      ["zh-TW", "地圖工作區"],
      ["zh-CN", "地图工作区"],
    ]) {
      const picker = document.querySelector<HTMLSelectElement>(
        ".mast .language select",
      )!;
      picker.value = value;
      picker.dispatchEvent(new Event("change", { bubbles: true }));
      await wait(
        () => document.querySelector("h1")?.textContent === label,
        label,
      );
      const result = await invoke<{ prefs: { language: string } }>("settings");
      check(result.prefs.language === value, "语言未保存 " + value);
    }
    for (const dark of [true, false]) {
      document.querySelector<HTMLButtonElement>(".skySwitch")!.click();
      await wait(
        () =>
          document.documentElement.dataset.theme === (dark ? "dark" : "light"),
        "日夜切换",
      );
      await new Promise((resolve) => setTimeout(resolve, 140));
      const saved = await invoke<{
        prefs: { dark: boolean };
        windowDark: boolean;
      }>("settings");
      check(saved.windowDark === dark, "原生窗口未同步主题");
      check(saved.prefs.dark === dark, "主题设置未写入");
      await new Promise((resolve) => setTimeout(resolve, 930));
    }
    await note("主页三语、明暗主题、原生标题栏切换与本机设置回读通过。");
    await run();
    await tactical();
    await victoriaChecks();
    await tactical();
    await note("验证通过", true);
  } catch (error) {
    await note("验证失败 " + String(error), true);
  }
}
