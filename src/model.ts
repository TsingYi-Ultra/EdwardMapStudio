import { locale, tr, type Locale, locales } from "./i18n";
import {
  validCounter,
  requiresV9,
  readCounter,
  type LegacyCounter,
  sameValues,
  type Counter,
  type CounterEdit,
} from "./counterData";
import { validateCustom } from "./modules/customCountries";
import { politicalGroups } from "./modules/politics";
export type Point = { x: number; y: number };
type Camera = Point & { zoom: number };
export const cityModes = ["关闭", "仅大城市", "所有城市"] as const;
export const cityLanguages = ["中文", "繁体中文（台湾）", "英文"] as const;
type CityMode = (typeof cityModes)[number];
export type CityLanguage = (typeof cityLanguages)[number];
export type CityName = { zh: string; en: string; tw?: string };
export type City = Point &
  CityName & {
    id: string;
    province: number;
    points: number;
    major: boolean;
    anchor: "urban" | "interior" | "pair" | "locator";
    historical?: Record<number, CityName>;
  };
// 字形三元组按内置字体每字身 2000 个单位存储。
type CityRun = { width: number; height: number; glyphs: number[] };
export type CityAtlas = {
  cities: City[];
  runs: Record<string, CityRun>;
  outlines: Record<number, string>;
};
export type View = Camera & {
  cityMode: CityMode;
  cityLanguage: CityLanguage;
  provinces: boolean;
  states: boolean;
  labels: boolean;
  annotations: boolean;
  defenses?: boolean;
  canadaTint?: boolean;
  symbols?: boolean;
  counters?: boolean;
  ocean: string;
  land: string;
};
type Start = { date: number[]; owners: string[]; controls: string[] };
export type World = {
  key: string;
  version: string;
  w: number;
  h: number;
  wrap: boolean;
  kind: number[];
  state: number[];
  states: Record<number, { name: string; impassable: boolean; link: number }>;
  reservedTags?: string[];
  countries: Record<
    string,
    {
      name: string;
      en?: string;
      tw?: string;
      color: string;
      capital?: number;
      category?: string;
      cultures?: string[];
    }
  >;
  starts: Start[];
  config: { dlc: string[]; mods: string[]; last: string };
  notes: string[];
  adjacent: number;
  shore: number;
  pack?: {
    format: number;
    cityCount?: number;
    id: string;
    mapping: string;
    source: string;
    legacy: string[];
    steamBuild: string;
    scenarios: string[];
    curves: number;
    locked: number;
    edges: number;
  };
  vic?: {
    ids: string[];
    keys: Record<number, string>;
    strategic: Record<string, string[]>;
    canada?: Record<string, number>;
    subjects: Record<
      string,
      { overlord: string; type: string; sharesColor: boolean }
    >;
    decentralized: string[];
  };
  cityAtlas?: CityAtlas;
  curves?: Uint32Array;
  neighbors?: [number, number][];
  names?: Record<number, string>;
  special?: string[][];
  grid: Uint16Array;
  fragments?: [number, [number, number][]][];
  blocks?: Uint16Array;
  origin?: number[];
};
export type Unit = "像素" | "省份" | "州";
export const units: Unit[] = ["像素", "省份", "州"];
export type Tool =
  | "单点填色"
  | "拖动填色"
  | "橡皮擦"
  | "吸管"
  | "添加文字"
  | "定位锚点"
  | "进攻线"
  | "防守线"
  | "战斗图标"
  | "兵棋";
export const badges = ["交战", "防御", "集结"] as const;
export type Badge = Point & {
  id: number;
  shape: (typeof badges)[number];
  size: number;
  angle: number;
  color: string;
};
type BadgeEdit = { index: number; old?: Badge; next?: Badge };
export type AttackLine = {
  kind?: "attack" | "defense";
  angular?: boolean;
  id: number;
  points: Point[];
  color: string;
  width: number;
};
type ArrowEdit = { index: number; old?: AttackLine; next?: AttackLine };
export type Label = {
  text: string;
  short: string;
  ink: string;
  halo: boolean;
  size: number;
  min: number;
  max: number;
  spacing: number;
  curve: number;
  dx: number;
  dy: number;
  anchor: Point | null;
  component: number;
  secondary: boolean;
  align: "居中" | "靠左" | "靠右";
  show: boolean;
};
export type Group = {
  id: number;
  name: string;
  tag: string;
  nativeTag?: string;
  customTag?: string;
  profile?: import("./modules/countryProfile").Profile;
  color: string;
  label: Label;
};
export const baseLabel = (text = ""): Label => ({
  text,
  short: "",
  ink: "",
  halo: true,
  size: 0,
  min: 0.12,
  max: 130,
  spacing: 0.11,
  curve: 12,
  dx: 0,
  dy: 0,
  anchor: null,
  component: 0,
  secondary: true,
  align: "居中",
  show: true,
});
export const colors = [
  "#B85F48",
  "#386D72",
  "#D4A354",
  "#687FA3",
  "#888459",
  "#A35D70",
  "#B48261",
  "#608269",
  "#A88EB0",
  "#49627A",
  "#D88771",
  "#7C746A",
];
export const clamp = (x: number, min: number, max: number) =>
  Math.min(max, Math.max(min, x));
export const mod = (x: number, n: number) => ((x % n) + n) % n;
// 原始省份编号保持不变，派生分块保留旧项目中同一编号下各座岛屿的独立归属。
export function indexBlocks(w: World) {
  if (w.blocks) return;
  w.origin = w.kind.map((_, i) => i);
  w.blocks = w.fragments?.length ? w.grid.slice() : w.grid;
  for (const [pid, runs] of w.fragments || []) {
    const id = w.origin.length;
    w.origin.push(pid);
    for (const [start, end] of runs) w.blocks.fill(id, start, end);
  }
}
export function cell(w: World, x: number, y: number) {
  return y < 0 || y >= w.h || (!w.wrap && (x < 0 || x >= w.w))
    ? -1
    : Math.floor(y) * w.w + mod(Math.floor(x), w.w);
}
export function pick(w: World, x: number, y: number) {
  if (y < 0 || y >= w.h || (!w.wrap && (x < 0 || x >= w.w))) return 0;
  return w.grid[Math.floor(y) * w.w + mod(Math.floor(x), w.w)];
}
// 半开栅格。恰过顶点时同时迈过两条边，途中不触碰斜角两侧的格子。
export function walk(
  a: Point,
  b: Point,
  visit: (x: number, y: number) => void,
) {
  let x = Math.floor(a.x),
    y = Math.floor(a.y);
  const endX = Math.floor(b.x),
    endY = Math.floor(b.y),
    dx = b.x - a.x,
    dy = b.y - a.y,
    sx = Math.sign(dx),
    sy = Math.sign(dy);
  visit(x, y);
  while (x !== endX || y !== endY) {
    const tx = x === endX ? Infinity : (x + (sx > 0 ? 1 : 0) - a.x) / dx;
    const ty = y === endY ? Infinity : (y + (sy > 0 ? 1 : 0) - a.y) / dy;
    if (tx <= ty + 1e-11) x += sx;
    if (ty <= tx + 1e-11) y += sy;
    visit(x, y);
  }
}
export type Frame = {
  left: number;
  top: number;
  scale: number;
  width: number;
  height: number;
  wrap: boolean;
};
export function frame(
  w: World,
  v: Camera,
  width: number,
  height: number,
): Frame {
  const scale = Math.min(width / w.w, height / w.h) * v.zoom;
  const wrap = w.wrap && width / scale <= w.w + 1e-6;
  // 沿用适应全图时的上下留白，第一次放大也须保持指针下的像素不动。
  const bx = w.w / (2 * v.zoom),
    by = w.h / (2 * v.zoom);
  const left =
    (wrap && v.zoom > 1 ? v.x : clamp(v.x, bx, w.w - bx)) - width / (2 * scale);
  const top = clamp(v.y, by, w.h - by) - height / (2 * scale);
  return { left, top, width, height, scale, wrap };
}
export const projectPoint = (f: Frame, x: number, y: number) => ({
  x: x / f.scale + f.left,
  y: y / f.scale + f.top,
});
export const canPick = (f: Frame, w: World, p: Point) =>
  p.y >= 0 && p.y < w.h && (f.wrap || (p.x >= 0 && p.x < w.w));
type Change = {
  arrow?: ArrowEdit;
  symbol?: BadgeEdit;
  counter?: CounterEdit;
  ids: [number, number, number][];
  groups: [number, Group | undefined, Group | undefined][];
  before: number;
  after: number;
};
export type Project = {
  format: string;
  version: number;
  module?: "hoi4" | "vic3";
  map: string;
  dataset?: string;
  mapping?: string;
  scenario?: string;
  countryLanguage?: Locale;
  variant: string;
  preset: number;
  basis: "控制权" | "所有权";
  active: number;
  view: View;
  groups: Group[];
  edits: number[][];
  pixels?: number[][];
  recent: string[];
  unit?: Unit | "小区块";
  arrows?: AttackLine[];
  symbols?: Badge[];
  counters?: (Counter | LegacyCounter)[];
};
export const hex = (s: string) => /^#[\da-f]{6}$/i.test(s);
export class Model {
  unit: Unit = "省份";
  arrows: AttackLine[] = [];
  arrowRevision = 0;
  nextArrow = 1;
  symbols: Badge[] = [];
  counters: Counter[] = [];
  nextCounter = 1;
  counterRevision = 0;
  nextSymbol = 1;
  symbolRevision = 0;
  parts = new Map<number, number[]>();
  pixels = new Map<number, number>();
  byBlock = new Map<number, Set<number>>();
  changedPixels = new Set<number>();
  groups = new Map<number, Group>();
  active = 1;
  next = 1;
  members = new Map<number, number[]>();
  fill: Uint16Array;
  initial: Uint16Array;
  recent: string[] = [];
  view: View;
  undo: Change[] = [];
  redo: Change[] = [];
  revision = 0;
  dirty = false;
  pending = new Map<number, number>();
  touched = new Set<number>();
  changedGroups = new Set<number>();
  constructor(
    public w: World,
    public preset = 0,
    public basis: Project["basis"] = w.vic ? "所有权" : "控制权",
    public readonly countryLanguage: Locale = preset ? locale() : "zh-CN",
  ) {
    indexBlocks(w);
    this.fill = new Uint16Array(w.origin!.length);
    this.view = {
      x: w.w / 2,
      y: w.h / 2,
      zoom: 1,
      provinces: true,
      states: true,
      labels: true,
      annotations: true,
      cityMode: w.cityAtlas ? "仅大城市" : "关闭",
      cityLanguage:
        locale() === "en-US"
          ? "英文"
          : locale() === "zh-TW"
            ? "繁体中文（台湾）"
            : "中文",
      ocean: "#BED2D6",
      land: "#EDE5CF",
    };
    const chosen = this.start;
    if (chosen) {
      const tags = new Set([...chosen.controls, ...chosen.owners]);
      const index = new Map<string, number>();
      for (const tag of [...tags].sort()) {
        if (!tag) continue;
        const { color } = w.countries[tag];
        const name = this.defaultCountryName(tag);
        const id = this.next++;
        this.groups.set(id, { id, tag, name, color, label: baseLabel(name) });
        index.set(tag, id);
      }
      const list = basis === "控制权" ? chosen.controls : chosen.owners;
      for (let i = 1; i < this.fill.length; i++)
        if (this.eligible(i))
          this.fill[i] = index.get(list[this.province(i)]) || 0;
      this.active = index.get("CHI") || 1;
    } else {
      for (const color of colors.slice(0, 6)) {
        const id = this.next++;
        this.groups.set(id, {
          id,
          tag: "",
          name: tr("领地 {0}", id),
          color,
          label: baseLabel(),
        });
      }
    }
    this.initial = this.fill.slice();
    for (let i = 1; i < this.fill.length; i++)
      if (this.eligible(i)) {
        const pid = this.province(i);
        if (!this.parts.has(pid)) this.parts.set(pid, []);
        this.parts.get(pid)!.push(i);
        const s = w.state[pid];
        if (!this.members.has(s)) this.members.set(s, []);
        this.members.get(s)!.push(i);
      }
  }
  get start(): Start | undefined {
    return this.w.starts[this.preset - 1];
  }
  private palette?: Map<number, Group>;
  private lastTint?: boolean;
  get displayed() {
    const tint = this.preset === 1 && this.view.canadaTint !== false;
    if (this.lastTint !== tint) {
      this.palette = undefined;
      this.lastTint = tint;
    }
    return (this.palette ??= politicalGroups(this.w, this.groups, tint));
  }
  // A project's default names are fixed when the scenario is created.
  defaultCountryName(tag: string) {
    const c = this.w.countries[tag];
    if (this.countryLanguage === "en-US") return c.en || c.name;
    if (this.countryLanguage === "zh-TW") return c.tw || c.name;
    return c.name;
  }
  get group() {
    return this.groups.get(this.active)!;
  }
  province(block: number) {
    return this.w.origin![block] || 0;
  }
  block(index: number) {
    return this.w.blocks![index] || 0;
  }
  eligible(id: number) {
    const p = this.province(id);
    return this.w.kind[p] === 1 && !!this.w.state[p];
  }
  groupAt(index: number) {
    return this.pixels.get(index) ?? this.fill[this.block(index)];
  }
  mixed(id: number) {
    return this.members
      .get(this.w.state[this.province(id)])
      ?.some((p) => this.fill[p] !== this.fill[id] || this.byBlock.has(p));
  }
  // 非负键为分块，负键为逐像素覆盖层；数值 -1 表示沿用分块。
  private value(k: number) {
    return k < 0 ? (this.pixels.get(-1 - k) ?? -1) : this.fill[k];
  }
  private assign(k: number, value: number) {
    const prior = this.value(k);
    this.changedGroups.add(prior);
    this.changedGroups.add(value);
    if (k >= 0) {
      this.fill[k] = value;
      return;
    }
    const pos = -1 - k,
      b = this.block(pos);
    this.changedGroups.add(this.fill[b]);
    this.changedPixels.add(pos);
    if (value < 0) {
      this.pixels.delete(pos);
      const set = this.byBlock.get(b);
      set?.delete(pos);
      if (!set?.size) this.byBlock.delete(b);
    } else {
      this.pixels.set(pos, value);
      if (!this.byBlock.has(b)) this.byBlock.set(b, new Set());
      this.byBlock.get(b)!.add(pos);
    }
  }
  private change(k: number, v: number) {
    const old = this.value(k);
    if (old === v) return;
    if (!this.pending.has(k)) this.pending.set(k, old);
    this.assign(k, v);
  }
  paintAt(index: number, unit: Unit, value: number) {
    const b = this.block(index);
    if (!this.eligible(b)) return;
    if (unit !== "像素") {
      this.paint(b, unit, value);
      return;
    }
    if (this.touched.has(index)) return;
    this.touched.add(index);
    this.change(-index - 1, this.fill[b] === value ? -1 : value);
  }
  paint(block: number, unit: Unit, value: number) {
    if (!this.eligible(block) || unit === "像素") return;
    const p = this.province(block),
      z = unit === "州" ? this.w.state[p] : p;
    if (this.touched.has(z)) return;
    this.touched.add(z);
    for (const b of unit === "州" ? this.members.get(z)! : this.parts.get(p)!) {
      const cells = this.byBlock.get(b);
      if (cells) for (const i of cells) this.change(-1 - i, -1);
      this.change(b, value);
    }
  }
  commit() {
    const ids: [number, number, number][] = [];
    for (const [i, old] of this.pending) ids.push([i, old, this.value(i)]);
    this.pending.clear();
    this.touched.clear();
    if (ids.length) {
      this.record({ ids, groups: [], before: this.active, after: this.active });
      this.remember(this.group.color);
    }
    return ids.length;
  }
  cancel() {
    for (const [i, c] of this.pending) this.assign(i, c);
    this.touched.clear();
    this.pending.clear();
    this.revision++;
  }
  remember(c: string) {
    this.recent = [c, ...this.recent.filter((x) => x !== c)].slice(0, 10);
  }
  replace(g: Group) {
    validateCustom(this, g);
    const old = this.groups.get(g.id);
    if (JSON.stringify(old) === JSON.stringify(g)) return;
    if (g.id > 65533) throw Error("领地数量已到上限");
    this.palette = undefined;
    this.groups.set(g.id, g);
    this.changedGroups.add(g.id);
    this.remember(g.color);
    this.record({
      ids: [],
      groups: [[g.id, old, g]],
      before: this.active,
      after: g.id,
    });
    this.active = g.id;
  }
  add(color: string) {
    const id = this.next++;
    this.replace({
      id,
      tag: "",
      name: tr("领地 {0}", id),
      color,
      label: baseLabel(),
    });
  }
  // 每次手势只在松开或完成时提交一次。保留原来的顺序，撤销重做也保持叠放关系。
  editArrow(id: number, next?: AttackLine) {
    const i = this.arrows.findIndex((a) => a.id === id);
    const old = this.arrows[i];
    if (JSON.stringify(old) === JSON.stringify(next)) return;
    const arrow = { index: i < 0 ? this.arrows.length : i, old, next };
    this.applyArrow(arrow, true);
    this.record({
      arrow,
      ids: [],
      groups: [],
      before: this.active,
      after: this.active,
    });
  }
  private applyArrow({ index, old, next }: ArrowEdit, forward: boolean) {
    const add = forward ? next : old,
      remove = forward ? old : next;
    this.arrowRevision++;
    this.arrows.splice(index, remove ? 1 : 0, ...(add ? [add] : []));
    if (add) this.nextArrow = Math.max(this.nextArrow, add.id + 1);
  }
  editSymbol(id: number, next?: Badge) {
    const i = this.symbols.findIndex((s) => s.id === id),
      old = this.symbols[i];
    if (JSON.stringify(old) === JSON.stringify(next)) return;
    const symbol = { index: i < 0 ? this.symbols.length : i, old, next };
    this.applySymbol(symbol, true);
    this.record({
      symbol,
      ids: [],
      groups: [],
      before: this.active,
      after: this.active,
    });
  }
  private applySymbol({ index, old, next }: BadgeEdit, forward: boolean) {
    const add = forward ? next : old,
      remove = forward ? old : next;
    this.symbols.splice(index, remove ? 1 : 0, ...(add ? [add] : []));
    this.symbolRevision++;
    if (add) this.nextSymbol = Math.max(this.nextSymbol, add.id + 1);
  }
  editCounter(id: number, next?: Counter) {
    const i = this.counters.findIndex((c) => c.id === id),
      old = this.counters[i];
    if (next && (!validCounter(next, this.w.w, this.w.h) || id !== next.id))
      throw Error("兵棋数据无效，未更改作品");
    if (
      (!old && !next) ||
      (old &&
        next &&
        old.x === next.x &&
        old.y === next.y &&
        sameValues(old, next))
    )
      return;
    const counter = { index: i < 0 ? this.counters.length : i, old, next };
    this.applyCounter(counter, true);
    this.record({
      counter,
      ids: [],
      groups: [],
      before: this.active,
      after: this.active,
    });
  }
  private applyCounter({ index, old, next }: CounterEdit, forward: boolean) {
    const add = forward ? next : old;
    this.counters.splice(
      index,
      (forward ? old : next) ? 1 : 0,
      ...(add ? [add] : []),
    );
    if (add) this.nextCounter = Math.max(this.nextCounter, add.id + 1);
    this.counterRevision++;
  }
  record(c: Change) {
    this.undo.push(c);
    if (this.undo.length > 160) this.undo.shift();
    this.redo = [];
    this.dirty = true;
    this.revision++;
  }
  history(forward: boolean) {
    const c = (forward ? this.redo : this.undo).pop();
    if (!c) return;
    if (c.arrow) this.applyArrow(c.arrow, forward);
    if (c.symbol) this.applySymbol(c.symbol, forward);
    if (c.counter) this.applyCounter(c.counter, forward);
    for (const [id, a, b] of c.groups) {
      const g = forward ? b : a;
      this.palette = undefined;
      if (g) this.groups.set(id, g);
      else this.groups.delete(id);
      this.changedGroups.add(id);
    }
    for (const [id, a, b] of c.ids) {
      this.assign(id, forward ? b : a);
    }
    if (!c.arrow && !c.symbol && !c.counter)
      this.active = forward ? c.after : c.before;
    (forward ? this.undo : this.redo).push(c);
    this.revision++;
    this.dirty = true;
  }
  document(variant: string): Project {
    const edits: number[][] = [];
    for (let i = 1; i < this.fill.length; i++)
      if (this.fill[i] !== this.initial[i]) edits.push([i, this.fill[i]]);
    const pixels: number[][] = [];
    for (const pos of [...this.pixels.keys()].sort((a, b) => a - b)) {
      const v = this.pixels.get(pos)!,
        last = pixels.at(-1);
      if (last && last[1] === pos && last[2] === v) last[1]++;
      else pixels.push([pos, pos + 1, v]);
    }
    const groups = [...this.groups.values()];
    const custom = groups.some((g) => g.customTag !== undefined);
    return {
      format: "Edward Map Studio",
      version: custom
        ? 10
        : this.w.pack
          ? this.counters.length
            ? this.counters.some(requiresV9)
              ? 9
              : 8
            : this.symbols.length
              ? 5
              : 4
          : 1,
      ...(custom || this.counters.length
        ? { counters: this.counters.slice() }
        : {}),
      ...(this.symbols.length ? { symbols: this.symbols.slice() } : {}),
      arrows: this.arrows.slice(),
      map: this.w.key,
      ...(this.w.pack && {
        module: this.w.vic ? ("vic3" as const) : ("hoi4" as const),
        dataset: this.w.pack.id,
        mapping: this.w.pack.mapping,
        scenario: this.w.pack.scenarios[this.preset],
      }),
      unit: this.unit,
      pixels,
      variant,
      preset: this.preset,
      ...(this.countryLanguage !== "zh-CN" && {
        countryLanguage: this.countryLanguage,
      }),
      basis: this.basis,
      active: this.active,
      view: { ...this.view },
      edits,
      groups,
      recent: this.recent,
    };
  }
  static open(w: World, d: Project) {
    const compatible =
      d.version === 1 && !w.vic
        ? w.pack
          ? w.pack.legacy.includes(d.map)
          : w.key === d.map
        : ((!w.vic && (d.version === 2 || d.version === 3)) ||
            ([4, 5, 6, 7, 8, 9, 10].includes(d.version) &&
              d.module === (w.vic ? "vic3" : "hoi4"))) &&
          w.pack &&
          w.key === d.map &&
          d.dataset === w.pack.id &&
          d.mapping === w.pack.mapping &&
          d.scenario === w.pack.scenarios[d.preset];
    if (!compatible)
      throw Error(
        "地图版本不一致。项目使用的地图编号或开局与内置数据不匹配，未转换或改写原文件。请使用创建它的版本打开。",
      );
    const bad = () => {
      throw Error("项目内容无效，请检查备份");
    };
    if (
      d.format !== "Edward Map Studio" ||
      !Number.isInteger(d.preset) ||
      d.preset < 0 ||
      d.preset > w.starts.length ||
      (!!w.vic && d.basis !== "所有权") ||
      !["所有权", "控制权"].includes(d.basis) ||
      !Array.isArray(d.edits) ||
      !Array.isArray(d.groups) ||
      (d.version >= 3 && !Array.isArray(d.arrows))
    )
      bad();
    const language = d.countryLanguage ?? "zh-CN";
    if (typeof language !== "string" || !Object.hasOwn(locales, language))
      bad();
    const m = new Model(w, d.preset, d.basis, language);
    const original = new Map(m.groups);
    m.groups.clear();
    for (const g of d.groups) {
      if (g.customTag !== undefined && d.version < 10) bad();
      validateCustom(m, g);
      const l = g.label;
      if (
        !Number.isInteger(g.id) ||
        g.id < 1 ||
        g.id > 65533 ||
        m.groups.has(g.id) ||
        (original.get(g.id)?.tag ?? "") !== g.tag ||
        (g.nativeTag !== undefined &&
          (g.tag !== "" ||
            typeof g.nativeTag !== "string" ||
            !Object.hasOwn(w.countries, g.nativeTag))) ||
        !hex(g.color) ||
        !l ||
        [g.name, g.tag, l.text, l.short].some(
          (v) => typeof v !== "string" || v.length > 512,
        ) ||
        (l.ink !== "" && !hex(l.ink)) ||
        ![
          l.size,
          l.min,
          l.max,
          l.spacing,
          l.curve,
          l.dx,
          l.dy,
          l.component,
        ].every(Number.isFinite) ||
        l.min <= 0 ||
        l.max > 500 ||
        l.max < l.min ||
        l.curve < 0 ||
        l.curve > 32 ||
        l.spacing < 0 ||
        l.spacing > 2 ||
        (l.anchor && ![l.anchor.x, l.anchor.y].every(Number.isFinite))
      )
        bad();
      // 测试版的显示偏好不再影响国家色，兼容已有工程。
      if (w.vic && Object.hasOwn(g, "independent"))
        Reflect.deleteProperty(g, "independent");
      m.groups.set(
        g.id,
        d.version < 3 && w.pack
          ? { ...g, label: { ...l, secondary: true } }
          : g,
      );
      m.next = Math.max(m.next, g.id + 1);
    }
    for (const id of original.keys()) if (!m.groups.has(id)) bad();
    const seen = new Set<number>();
    for (const [p, id] of d.edits) {
      if (
        !Number.isInteger(p) ||
        !m.eligible(p) ||
        seen.has(p) ||
        (id !== 0 && !m.groups.has(id))
      )
        bad();
      seen.add(p);
      m.fill[p] = id;
    }
    let prev = 0;
    for (const [a, b, g] of d.pixels || []) {
      if (
        !Number.isInteger(a) ||
        !Number.isInteger(b) ||
        a < prev ||
        b <= a ||
        b > w.grid.length ||
        (g !== 0 && !m.groups.has(g))
      )
        bad();
      for (let i = a; i < b; i++) {
        if (!m.eligible(m.block(i))) bad();
        m.assign(-1 - i, g);
      }
      prev = b;
    }
    if (d.unit && d.unit !== "小区块" && units.includes(d.unit))
      m.unit = d.unit;
    const arrows = new Set<number>();
    for (const line of d.arrows ?? []) {
      if (
        !line ||
        !Number.isSafeInteger(line.id) ||
        line.id < 1 ||
        line.id >= Number.MAX_SAFE_INTEGER ||
        arrows.has(line.id) ||
        (line.kind !== undefined &&
          line.kind !== "attack" &&
          line.kind !== "defense") ||
        (line.angular !== undefined &&
          (line.kind !== "defense" || typeof line.angular !== "boolean")) ||
        typeof line.color !== "string" ||
        !hex(line.color) ||
        !Number.isFinite(line.width) ||
        line.width < 1 ||
        line.width > 24 ||
        !Array.isArray(line.points) ||
        line.points.length < 2 ||
        line.points.some(
          (p) =>
            !p ||
            !Number.isFinite(p.x) ||
            !Number.isFinite(p.y) ||
            p.x < 0 ||
            p.x >= w.w ||
            p.y < 0 ||
            p.y >= w.h,
        )
      )
        bad();
      arrows.add(line.id);
      m.arrows.push(line);
      m.nextArrow = Math.max(m.nextArrow, line.id + 1);
    }
    if (
      (d.version === 5 || d.symbols !== undefined) &&
      !Array.isArray(d.symbols)
    )
      bad();
    if (
      (d.version >= 6 || d.counters !== undefined) &&
      !Array.isArray(d.counters)
    )
      bad();
    const pieces = new Set<number>();
    for (const stored of d.counters ?? []) {
      if (!stored) bad();
      const c = readCounter(stored, d.version);
      if (!validCounter(c, w.w, w.h) || pieces.has(c.id)) bad();
      pieces.add(c.id);
      m.counters.push({ ...c });
      m.nextCounter = Math.max(m.nextCounter, c.id + 1);
    }
    const seenSymbols = new Set<number>();
    for (const b of d.symbols ?? []) {
      if (
        !b ||
        !Number.isSafeInteger(b.id) ||
        b.id < 1 ||
        b.id >= Number.MAX_SAFE_INTEGER ||
        seenSymbols.has(b.id) ||
        !badges.includes(b.shape) ||
        typeof b.color !== "string" ||
        !hex(b.color) ||
        ![b.x, b.y, b.size, b.angle].every(Number.isFinite) ||
        b.x < 0 ||
        b.x >= w.w ||
        b.y < 0 ||
        b.y >= w.h ||
        b.size < 1 ||
        b.size > 128 ||
        b.angle < 0 ||
        b.angle > 360
      )
        bad();
      m.symbols.push({ ...b });
      m.nextSymbol = Math.max(m.nextSymbol, b.id + 1);
      seenSymbols.add(b.id);
    }
    const v = d.view;
    if (
      !m.groups.has(d.active) ||
      m.fill.some((x) => x !== 0 && !m.groups.has(x)) ||
      !v ||
      (v.canadaTint !== undefined && typeof v.canadaTint !== "boolean") ||
      (v.counters !== undefined && typeof v.counters !== "boolean") ||
      (v.symbols !== undefined && typeof v.symbols !== "boolean") ||
      (v.defenses !== undefined && typeof v.defenses !== "boolean") ||
      ![v.x, v.y, v.zoom].every(Number.isFinite) ||
      v.zoom < 1 ||
      v.zoom > 256 ||
      !hex(v.ocean) ||
      !hex(v.land) ||
      !Array.isArray(d.recent) ||
      !d.recent.every(hex)
    )
      bad();
    m.active = d.active;
    m.view = {
      ...v,
      annotations: v.annotations !== false,
      cityMode: cityModes.includes(v.cityMode) ? v.cityMode : "关闭",
      cityLanguage: cityLanguages.includes(v.cityLanguage)
        ? v.cityLanguage
        : "中文",
    };
    m.recent = d.recent;
    return m;
  }
}
export function rgb(hex: string) {
  return [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
}
