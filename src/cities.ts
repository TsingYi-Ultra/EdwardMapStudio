import type { PiecePosition } from "./counterFace";
import { instances } from "./symbols";
import type {
  Badge,
  AttackLine,
  Point,
  City,
  CityAtlas,
  CityLanguage,
  Group,
  Frame,
  View,
  World,
} from "./model";
import { arrowGeometry, visibleLines } from "./arrows";
import type { Ink } from "./lettering";

export const detailZoom = 5;
export type Box = [number, number, number, number];
type Mark = {
  id: string;
  province: number;
  major: boolean;
  x: number;
  y: number;
  radius: number;
  label?: { text: string; box: Box; size: number };
};
export type CityPlan = { width: number; height: number; marks: Mark[] };
type Surface = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;

export function cityName(c: City, preset: number, language: CityLanguage) {
  const n = c.historical?.[preset] ?? c;
  if (language === "繁体中文（台湾）") return n.tw ?? n.zh;
  return language === "英文" ? n.en : n.zh;
}

export function overlaps(a: Box, b: Box) {
  return a[0] < b[2] && a[2] > b[0] && a[1] < b[3] && a[3] > b[1];
}
function expand([l, t, r, b]: Box, n: number): Box {
  return [l - n, t - n, r + n, b + n];
}

// 碰撞检测使用逻辑像素，与设备缩放和 PNG 分片大小无关。
class Obstacles {
  cells = new Map<number, Box[]>();
  private visit(rect: Box, test: (key: number) => boolean) {
    const [l, t, r, b] = rect.map((v) => Math.floor(v / 48));
    for (let y = t; y <= b; y++)
      for (let x = l; x <= r; x++) if (test(65536 * y + x)) return true;
    return false;
  }
  add(rect: Box) {
    this.visit(rect, (k) => {
      const list = this.cells.get(k);
      if (list) list.push(rect);
      else this.cells.set(k, [rect]);
      return false;
    });
  }
  reserveArrows(w: World, f: Frame, lines: AttackLine[], px: number) {
    // 细分斜线的包围盒。先剔除屏外段，避免大倍率下长线占满碰撞网格。
    const extent: Box = [-240, -100, f.width + 240, f.height + 100];
    const add = (rect: Box) =>
      this.add([
        Math.max(extent[0], rect[0]),
        Math.max(extent[1], rect[1]),
        Math.min(extent[2], rect[2]),
        Math.min(extent[3], rect[3]),
      ]);
    const segment = (a: Point, b: Point, pad: number) => {
      const box = expand(
        [
          Math.min(a.x, b.x),
          Math.min(a.y, b.y),
          Math.max(a.x, b.x),
          Math.max(a.y, b.y),
        ],
        pad,
      );
      if (!overlaps(extent, box)) return;
      if (Math.min(Math.abs(a.x - b.x), Math.abs(a.y - b.y)) <= 4) {
        add(box);
        return;
      }
      const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
      segment(a, mid, pad);
      segment(mid, b, pad);
    };
    for (const line of lines)
      for (const { body, head, width } of arrowGeometry(line, w, f, px)) {
        if (!width) continue;
        if (head.length) {
          const x = head.map((p) => p.x),
            y = head.map((p) => p.y);
          const tip = expand(
            [Math.min(...x), Math.min(...y), Math.max(...x), Math.max(...y)],
            2 * px,
          );
          if (overlaps(extent, tip)) add(tip);
        }
        for (let j = 1; j < body.length; j++)
          segment(body[j - 1], body[j], width / 2 + 2 * px);
      }
  }
  blocked(rect: Box, own?: Box) {
    return this.visit(
      rect,
      (k) =>
        this.cells.get(k)?.some((b) => b !== own && overlaps(rect, b)) ?? false,
    );
  }
}
export function countryBox(ink: Ink, f: Frame): Box {
  const [a, b, c, d] = ink.p.box;
  return [
    (a + ink.shift - f.left) * f.scale,
    (b - f.top) * f.scale,
    (c + ink.shift - f.left) * f.scale,
    (d - f.top) * f.scale,
  ];
}
// 沿纬度带检索候选。扩大查询窗以便相邻屏外要素也能保持相同的排版优先级。
export class CityLayer {
  rows = new Map<number, City[]>();
  byProvince = new Map<number, City[]>();
  private capitals = new Map<number, Set<string>>();
  private centres(preset: number) {
    const cached = this.capitals.get(preset);
    if (cached) return cached;
    const { w } = this,
      best = new Map<string, City>();
    const start = w.starts[preset - 1] ?? w.starts[0];
    if (!w.vic && start)
      for (const city of w.cityAtlas?.cities ?? []) {
        const tag = start.owners[city.province];
        if (
          !city.major ||
          !tag ||
          w.countries[tag]?.capital !== w.state[city.province]
        )
          continue;
        if ((best.get(tag)?.points ?? -1) < city.points) best.set(tag, city);
      }
    const ids = new Set([...best.values()].map((c) => c.id));
    this.capitals.set(preset, ids);
    return ids;
  }
  constructor(public w: World) {
    for (const c of w.cityAtlas?.cities ?? []) {
      if (!this.byProvince.has(c.province)) this.byProvince.set(c.province, []);
      this.byProvince.get(c.province)!.push(c);
      const row = Math.floor(c.y / 64);
      if (!this.rows.has(row)) this.rows.set(row, []);
      this.rows.get(row)!.push(c);
    }
  }
  private pins = new Map<number, Point>();
  private capitalCities(groups?: Map<number, Group>, fill?: Uint16Array) {
    const extras = new Map<number, City>();
    if (!groups || !fill) return extras;
    for (const g of groups.values()) {
      const p = g.profile?.capital;
      if (!g.customTag || !p || fill[p] !== g.id) continue;
      const list = this.byProvince.get(p);
      const city = list?.find((c) => c.id.endsWith("-city")) ?? list?.[0];
      const name = g.profile?.city;
      if (!city && !name) continue;
      let pos = this.pins.get(p);
      if (!city && !pos) {
        // Use the middle of a real province run, even on islands or concave borders.
        const { grid, w } = this.w;
        let best = 0;
        for (let i = grid.indexOf(p); i >= 0; i = grid.indexOf(p, i)) {
          const start = i;
          do {
            i++;
          } while (i % w && grid[i] === p);
          if (i - start > best) {
            best = i - start;
            pos = { x: (start % w) + best / 2, y: Math.floor(start / w) + 0.5 };
          }
        }
        if (pos) this.pins.set(p, pos);
      }
      if (city || pos) {
        const pin: City = city ?? {
          ...pos!,
          id: "capital-" + p,
          major: true,
          province: p,
          anchor: "interior",
          points: 0,
          zh: name!,
          en: name!,
        };
        extras.set(p, {
          ...pin,
          major: true,
          ...(name && { zh: name, tw: name, en: name, historical: undefined }),
        });
      }
    }
    return extras;
  }
  plan(
    f: Frame,
    view: View,
    preset: number,
    countries: Ink[],
    arrows: AttackLine[] = [],
    arrowScale = 1,
    symbols: Badge[] = [],
    units: PiecePosition[] = [],
    groups?: Map<number, Group>,
    fill?: Uint16Array,
  ): CityPlan {
    const { w } = this,
      atlas = w.cityAtlas;
    const { width, height, scale, top, left } = f;
    const result: CityPlan = { width, height, marks: [] };
    if (!atlas || view.cityMode === "关闭") return result;
    const detail = view.cityMode === "所有城市" && view.zoom >= detailZoom;
    const regional = view.zoom >= detailZoom;
    const reserved = new Obstacles(),
      capitals = new Set(this.centres(preset));
    const extras = this.capitalCities(groups, fill);
    const added = new Map<number, City[]>();
    for (const pin of extras.values()) {
      capitals.add(pin.id);
      if (!this.byProvince.has(pin.province)) {
        const row = Math.floor(pin.y / 64);
        if (!added.has(row)) added.set(row, []);
        added.get(row)!.push(pin);
      }
    }
    for (const ink of countries) {
      const box = expand(countryBox(ink, f), w.vic ? 3 : 5);
      if (overlaps(box, [-240, -100, width + 240, height + 100]))
        reserved.add([
          Math.max(-240, box[0]),
          Math.max(-100, box[1]),
          Math.min(width + 240, box[2]),
          Math.min(height + 100, box[3]),
        ]);
    }
    reserved.reserveArrows(w, f, visibleLines(arrows, view), arrowScale);
    if (view.symbols !== false)
      for (const b of symbols)
        for (const { x, y, size } of instances(b, w, f))
          reserved.add(expand([x, y, x, y], size * 0.64 + 2));
    for (const a of units)
      reserved.add([
        a.x - a.w / 2 - 2,
        a.y - a.h / 2 - 2,
        a.x + a.w / 2 + 2,
        a.y + a.h / 2 + a.tail + 2 + 1.6 * a.scale,
      ]);
    const candidates: { city: City; mark: Mark; dot: Box }[] = [];
    const first = Math.max(0, Math.floor((top - 80 / scale) / 64));
    const last = Math.min(
      Math.floor(w.h / 64),
      Math.floor((top + (height + 80) / scale) / 64),
    );
    for (let row = first; row <= last; row++) {
      const list = this.rows.get(row) ?? [];
      for (const original of added.has(row)
        ? list.concat(added.get(row)!)
        : list) {
        const pin = extras.get(original.province);
        const city = pin?.id === original.id ? pin : original;
        if (!city.major && !detail) continue;
        const y = (city.y - top) * scale;
        if (y < -80 || y > height + 80) continue;
        const x0 = (city.x - left) * scale,
          period = w.w * scale;
        const min = f.wrap ? Math.ceil((-220 - x0) / period) : 0;
        const max = f.wrap ? Math.floor((width + 220 - x0) / period) : 0;
        for (let k = min; k <= max; k++) {
          const x = x0 + k * period;
          if (x < -220 || x > width + 220) continue;
          const radius = city.major
            ? regional
              ? 3.8
              : view.zoom >= 2
                ? 3.2
                : 2.6
            : 2.25;
          const mark = {
            x,
            y,
            id: city.id,
            province: city.province,
            major: city.major,
            radius,
          };
          // 其他圆点与地名间多留空隙，避免地名被误读为紧邻的另一座城市。
          const dot = expand(
            [x, y, x, y],
            radius + (w.vic ? (regional ? 4 : 2.5) : regional ? 6 : 7),
          );
          candidates.push({ city, mark, dot });
          reserved.add(dot);
        }
      }
    }
    candidates.sort(
      (a, b) =>
        Number(capitals.has(b.city.id)) - Number(capitals.has(a.city.id)) ||
        Number(b.city.major) - Number(a.city.major) ||
        b.city.points - a.city.points ||
        a.city.province - b.city.province ||
        (a.city.id < b.city.id ? -1 : a.city.id > b.city.id ? 1 : 0) ||
        a.mark.x - b.mark.x,
    );
    for (const { city, mark, dot } of candidates) {
      const { x, y, radius: r, major } = mark;
      const inView = x >= 0 && y >= 0 && x < width && y < height;
      if (inView) result.marks.push(mark);
      const text = cityName(city, preset, view.cityLanguage);
      const run = Object.hasOwn(atlas.runs, text)
        ? atlas.runs[text]
        : undefined;
      if (!run && !extras.has(city.province)) continue;
      const size =
        (major ? (regional ? 15.5 : view.zoom >= 2 ? 14 : 12.5) : 12.8) +
        (view.cityLanguage === "英文" ? 0.6 : 0);
      const a = run
          ? (run.width * size) / 2000
          : Array.from(text).length * size,
        b = run ? (run.height * size) / 2000 : size * 1.16,
        d = r + 4.15;
      const offsets = [
        [d, -b / 2],
        [-a - d, -b / 2],
        [-a / 2, -b - d],
        [-a / 2, d],
        [d - 1.3, -b - d + 1.3],
        [-a - d + 1.3, -b - d + 1.3],
        [d - 1.3, d - 1.3],
        [-a - d + 1.3, d - 1.3],
      ];
      for (const [dx, dy] of offsets) {
        const rect: Box = [x + dx, y + dy, x + dx + a, y + dy + b];
        if (reserved.blocked(expand(rect, 1.3), dot)) continue;
        const inside =
          rect[0] >= 2 &&
          rect[1] >= 2 &&
          rect[2] <= width - 2 &&
          rect[3] <= height - 2;
        if (inView && !inside) continue;
        const gap = w.vic
          ? view.zoom < 2
            ? 5
            : major
              ? 3
              : 2.3
          : view.zoom < 2
            ? 14
            : regional
              ? 8
              : 11;
        reserved.add(expand(rect, gap));
        if (inView) mark.label = { text, box: rect, size };
        break;
      }
    }
    return result;
  }
}

// 一次确定完整画幅的文字布局，分片只做裁切。城市和领地共用内置字体的字形编号及路径缓存。
export function drawCities(
  ctx: Surface,
  atlas: CityAtlas | undefined,
  paths: Map<number, Path2D>,
  plan: CityPlan,
  ratio: number,
  ox = 0,
  oy = 0,
) {
  if (!atlas || !plan.marks.length) return;
  const tile: Box = [
    ox / ratio,
    oy / ratio,
    (ox + ctx.canvas.width) / ratio,
    (oy + ctx.canvas.height) / ratio,
  ];
  ctx.save();
  ctx.lineJoin = "round";
  ctx.lineCap = "round";
  for (const { label, major } of plan.marks) {
    if (!label || !overlaps(tile, expand(label.box, 3))) continue;
    const { text, size, box } = label,
      run = Object.hasOwn(atlas.runs, text) ? atlas.runs[text] : undefined;
    const scale = size / 2000,
      mid = (box[1] + box[3]) * 0.5;
    const ink = major ? "#332b26" : "#403934";
    ctx.strokeStyle = "rgba(255,250,236,0.96)";
    ctx.fillStyle = ink;
    ctx.lineWidth = (major ? 2.65 : 2.35) / scale;
    if (!run) {
      ctx.save();
      ctx.setTransform(ratio, 0, 0, ratio, -ox, -oy);
      ctx.font = size + 'px EdwardSerif, "Microsoft YaHei UI", sans-serif';
      ctx.textBaseline = "middle";
      ctx.lineWidth = major ? 2.65 : 2.35;
      ctx.strokeText(text, box[0], mid, box[2] - box[0]);
      ctx.fillText(text, box[0], mid, box[2] - box[0]);
      ctx.restore();
      continue;
    }
    const glyphs = run.glyphs;
    for (let i = 0; i < glyphs.length; i += 3) {
      const id = glyphs[i];
      if (!paths.has(id)) paths.set(id, new Path2D(atlas.outlines[id]));
      const path = paths.get(id)!;
      ctx.setTransform(
        scale * ratio,
        0,
        0,
        -scale * ratio,
        (box[0] + glyphs[i + 1] * scale) * ratio - ox,
        (mid + glyphs[i + 2] * scale) * ratio - oy,
      );
      ctx.stroke(path);
      ctx.fill(path);
    }
  }
  ctx.setTransform(ratio, 0, 0, ratio, -ox, -oy);
  // 先画较细的点，密集区域的大城市仍有清晰的外圈。
  for (let i = plan.marks.length - 1; i >= 0; i--) {
    const { x, y, radius: r, major } = plan.marks[i];
    if (!overlaps(tile, [x - r - 2, y - r - 2, x + r + 2, y + r + 2])) continue;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, 2 * Math.PI);
    ctx.lineWidth = major ? 2.1 : 1.65;
    ctx.strokeStyle = "#fffaed";
    ctx.stroke();
    ctx.fillStyle = major ? "#8e3928" : "#433933";
    ctx.fill();
    if (major) {
      ctx.beginPath();
      ctx.arc(x, y, r * 0.46, 0, 2 * Math.PI);
      ctx.fillStyle = "#ffd4af";
      ctx.fill();
    }
  }
  ctx.restore();
}
