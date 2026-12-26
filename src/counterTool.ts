import {
  canPick,
  mod,
  projectPoint,
  type Frame,
  type Point,
  type Model,
} from "./model";
import { pieces } from "./counterFace";
import {
  standardStyle,
  type Counter,
  defaultEchelon,
  type UnitValues,
  type CounterStyle,
} from "./counterData";

export class CounterTool {
  selected = 0;
  editing?: { id: number; values: UnitValues };
  pending?: UnitValues;
  private lastStyle: CounterStyle = standardStyle;
  private draft?: Counter;
  preview(v?: UnitValues) {
    const c = this.editing?.id && this.item;
    this.draft = c && v ? { ...c, ...v } : undefined;
    this.changed(false);
  }
  private remember({ size, color }: CounterStyle) {
    this.lastStyle = { size, color };
  }
  private pointer?: Point;
  private start?: Point;
  private original?: Counter;
  private moving?: Counter;
  private stack: number[] = [];
  hoverId = 0;
  constructor(
    private m: Model,
    private changed: (ui: boolean) => void,
  ) {}
  get item() {
    return this.m.counters.find((a) => a.id === this.selected);
  }
  get overlapping() {
    return this.stack.length > 1;
  }
  get transient() {
    return !!(this.moving || this.draft);
  }
  get items() {
    const live = this.moving ?? this.draft;
    return live
      ? this.m.counters.map((c) => (c.id === live.id ? live : c))
      : this.m.counters;
  }
  reset(selected = 0) {
    this.selected = selected;
    this.draft = this.editing = this.pending = undefined;
    this.start = this.moving = this.original = this.pointer = undefined;
    this.hoverId = 0;
    this.stack = [];
    this.changed(true);
  }
  open(c?: Counter) {
    this.draft = undefined;
    this.pending = undefined;
    this.pointer = undefined;
    this.selected = c?.id ?? 0;
    this.hoverId = 0;
    this.editing = {
      id: this.selected,
      values: c ?? {
        branch: "步兵",
        echelon: defaultEchelon,
        ...this.lastStyle,
      },
    };
    this.changed(true);
  }
  confirm(v: UnitValues) {
    if (!this.editing) return;
    if (this.editing.id) {
      const c = this.item;
      if (c) {
        this.m.editCounter(c.id, { ...c, ...v });
        this.remember(v);
      }
    } else this.pending = v;
    this.draft = this.editing = undefined;
    this.pointer = undefined;
    this.changed(true);
  }
  cancelForm() {
    this.draft = this.editing = this.pending = undefined;
    this.pointer = undefined;
    this.changed(true);
  }
  remove() {
    if (this.item) this.m.editCounter(this.selected);
    this.reset();
  }
  cycle() {
    if (!this.overlapping) return;
    this.selected =
      this.stack[(this.stack.indexOf(this.selected) + 1) % this.stack.length];
    this.changed(true);
  }
  hits(f: Frame, p: Point) {
    if (this.m.view.counters === false) return [];
    // 真正落在棋面内的命中优先。极小的棋子额外给少量点击余地，避免点到邻军。
    const exact: Counter[] = [],
      near: { c: Counter; distance: number }[] = [];
    for (const a of pieces(this.m.counters, this.m.w, f)) {
      const dx = Math.abs(p.x - a.x),
        dy = Math.abs(p.y - (a.y + a.tail / 2));
      if (dx <= a.w / 2 && dy <= (a.h + a.tail) / 2) exact.push(a.c);
      else if (
        dx <= Math.max(4, a.w / 2 + 1.5) &&
        dy <= Math.max(4, (a.h + a.tail) / 2 + 1.5)
      )
        near.push({ c: a.c, distance: dx * dx + dy * dy });
    }
    return exact.length
      ? exact.reverse()
      : near
          .reverse()
          .sort((a, b) => a.distance - b.distance)
          .map((a) => a.c);
  }
  double(f: Frame, p: Point) {
    if (this.pending || this.editing) return;
    const hits = this.hits(f, p),
      c = hits.find((b) => b.id === this.selected) ?? hits[0];
    if (c) this.open(c);
  }
  private at(f: Frame, p: Point) {
    const q = projectPoint(f, p.x, p.y);
    if (!canPick(f, this.m.w, q)) return;
    return { ...q, x: f.wrap ? mod(q.x, this.m.w.w) : q.x };
  }
  ghost(f: Frame) {
    if (!this.pending || !this.pointer || this.start) return;
    const q = this.at(f, this.pointer);
    if (q) return { ...this.pending, ...q, id: 0 };
  }
  hover(f: Frame, p?: Point) {
    this.pointer = p;
    const hover =
      p && !this.pending && !this.editing ? (this.hits(f, p)[0]?.id ?? 0) : 0;
    if (this.pending || hover !== this.hoverId) {
      this.hoverId = hover;
      this.changed(false);
    }
  }
  down(f: Frame, p: Point, cycle = false) {
    this.pointer = undefined;
    this.hoverId = 0;
    this.start = p;
    if (!this.pending) {
      const hits = this.hits(f, p);
      this.stack = hits.map((x) => x.id);
      const i = this.stack.indexOf(this.selected);
      this.original =
        hits[cycle && i >= 0 ? (i + 1) % hits.length : Math.max(i, 0)];
      this.selected = this.original?.id ?? 0;
    }
    this.changed(true);
  }
  move(f: Frame, p: Point, far: boolean) {
    if (!this.original || !this.start || !far) return;
    const c = this.original,
      x = c.x + (p.x - this.start.x) / f.scale,
      y = c.y + (p.y - this.start.y) / f.scale;
    this.moving = canPick(f, this.m.w, { x, y })
      ? { ...c, x: f.wrap ? mod(x, this.m.w.w) : x, y }
      : undefined;
    this.changed(false);
  }
  up(f: Frame, p: Point, far: boolean, inside: boolean) {
    if (inside && this.start) {
      const q = this.at(f, p);
      if (this.moving) {
        this.m.editCounter(this.selected, this.moving);
        this.stack = this.hits(f, p).map((a) => a.id);
      } else if (!far && this.pending && q && this.at(f, this.start)) {
        this.selected = this.m.nextCounter;
        this.m.editCounter(this.selected, {
          id: this.selected,
          ...this.pending,
          ...q,
        });
        this.remember(this.pending);
        this.m.view.counters = true;
        this.pending = undefined;
        this.stack = this.hits(f, p).map((a) => a.id);
      }
    }
    this.abort();
  }
  abort() {
    this.start = this.original = this.moving = this.pointer = undefined;
    this.changed(true);
  }
}
