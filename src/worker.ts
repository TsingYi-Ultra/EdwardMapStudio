import { setLocale } from "./i18n";
import { layout, Topology, type Layout } from "./geometry";
import { Typesetter } from "./shape";
import { exportMap } from "./export";
import type { Group, World } from "./model";
let topology: Topology,
  font: Typesetter,
  world: World,
  fill: Uint16Array,
  groups: Map<number, Group>;
const placed = new Map<number, Layout>(),
  paths = new Map<number, Path2D>();
let last = -1,
  cancelled = false;
self.onmessage = async ({ data: d }) => {
  if (d.type === "cancel") {
    cancelled = true;
    return;
  }
  try {
    if (d.type === "init") {
      world = d.world;
      font = new Typesetter(d.font);
      topology = new Topology({ ...world, grid: world.blocks || world.grid });
      return;
    }
    if (d.type === "export") {
      setLocale(d.language);
      if (last !== d.rev) throw Error("地图已更改，请等待排版完成再导出");
      cancelled = false;
      const b = await exportMap(
        world,
        groups,
        fill,
        topology.pixels,
        paths,
        [...placed.values()],
        d.job,
        (n) => self.postMessage({ type: "progress", n }),
        () => cancelled,
        (s) => self.postMessage({ type: "stats", s }),
      );
      self.postMessage({ type: "image", b }, { transfer: [b] });
      return;
    }
    const started = performance.now();
    groups = new Map(d.groups.map((g: Group) => [g.id, g]));
    fill = d.fill;
    topology.pixels = d.pixels;

    if (!d.changed) placed.clear();
    for (const id of d.changed || groups.keys()) {
      const g = groups.get(id);
      if (!g) {
        placed.delete(id);
        continue;
      }
      const item = layout(topology, fill, g, font, placed.get(id));
      placed.set(id, item);
    }
    const shapes: [number, string][] = [];
    for (const [id, path] of font.paths)
      if (!paths.has(id)) {
        paths.set(id, new Path2D(path));
        shapes.push([id, path]);
      }
    last = d.rev;
    self.postMessage({
      type: "layout",
      rev: last,
      updates: [...placed.values()],
      shapes,
      ms: performance.now() - started,
    });
  } catch (e) {
    if (!cancelled) console.error(e);
    self.postMessage({
      type: "error",
      msg:
        d.type === "export" && e instanceof Error
          ? cancelled
            ? "已取消导出 PNG"
            : /[\u4e00-\u9fff]/.test(e.message)
              ? e.message
              : "无法按所选尺寸生成 PNG，请检查内存和显卡可用空间后重试"
          : "文字排版失败，请重新打开编辑器",
    });
  }
};
// 等待 HarfBuzz 的异步模块完成初始化后，主线程才发送首次排版。
self.postMessage({ type: "ready" });
