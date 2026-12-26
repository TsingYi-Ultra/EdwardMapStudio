import {
  canPick,
  clamp,
  mod,
  projectPoint,
  type AttackLine,
  type Frame,
  type Model,
  type Point,
} from "./model";
import { hitArrow, moved, unwrapPath } from "./arrows";

export class ArrowTool {
  curved = false;
  defense = false;
  angular = false;
  private styles = [
    { color: "#bd432e", width: 6, curved: false },
    { color: "#b56570", width: 8, curved: false },
  ];
  setDefense(defense: boolean) {
    if (this.defense === defense) return;
    this.styles[+this.defense] = {
      color: this.color,
      width: this.width,
      curved: this.curved,
    };
    this.defense = defense;
    Object.assign(this, this.styles[+defense]);
    this.cancel();
  }
  private get kind() {
    return this.defense
      ? { kind: "defense" as const, angular: this.angular }
      : { kind: "attack" as const };
  }
  bend(angular: boolean) {
    this.angular = angular;
    if (this.line?.kind === "defense")
      this.m.editArrow(this.line.id, { ...this.line, angular });
    this.redraw(true);
  }
  color = "#bd432e";
  width = 6;
  selected = 0;
  draft: Point[] = [];
  preview?: Point;
  private gesture?: {
    start: Point;
    edit?: { line: AttackLine; node: number };
    first: boolean;
  };
  private temp?: AttackLine;
  constructor(
    private m: Model,
    private redraw: (controls: boolean) => void,
  ) {}
  get line() {
    return this.m.arrows.find((a) => a.id === this.selected);
  }
  get drawing() {
    return this.draft.length > 0;
  }
  get lines() {
    if (this.temp)
      return this.m.arrows.map((a) =>
        a.id === this.selected ? this.temp! : a,
      );
    if (!this.drawing) return this.m.arrows;
    const points = this.preview ? [...this.draft, this.preview] : this.draft;
    return [
      ...this.m.arrows,
      { ...this.kind, id: 0, color: this.color, width: this.width, points },
    ];
  }
  cancel() {
    this.selected = 0;
    this.preview = this.gesture = this.temp = undefined;
    this.draft = [];
    this.redraw(true);
  }
  mode(curved: boolean) {
    this.cancel();
    this.curved = curved;
    this.redraw(true);
  }
  style(change: Partial<Pick<AttackLine, "width" | "color">>) {
    const line = this.line;
    Object.assign(this, change);
    if (line) this.m.editArrow(line.id, { ...line, ...change });
    this.redraw(true);
  }
  addPoint() {
    const line = this.line;
    if (!line) return;
    const path = unwrapPath(line.points, this.m.w);
    let index = 1,
      longest = 0;
    for (let i = 1; i < path.length; i++) {
      const len = Math.hypot(
        path[i].x - path[i - 1].x,
        path[i].y - path[i - 1].y,
      );
      if (len > longest) {
        index = i;
        longest = len;
      }
    }
    if (longest < 1e-4) return;
    const a = path[index - 1],
      b = path[index],
      points = [...line.points];
    points.splice(index, 0, {
      x: mod((a.x + b.x) * 0.5, this.m.w.w),
      y: (a.y + b.y) * 0.5,
    });
    this.m.editArrow(line.id, { ...line, points });
    this.redraw(true);
  }
  reverse() {
    const a = this.line;
    if (a) this.m.editArrow(a.id, { ...a, points: [...a.points].reverse() });
    this.redraw(true);
  }
  remove() {
    if (this.line) this.m.editArrow(this.selected);
    this.cancel();
  }
  private point(f: Frame, p: Point) {
    const { w } = this.m,
      a = projectPoint(f, p.x, p.y);
    return {
      x: w.wrap ? mod(a.x, w.w) : clamp(a.x, 0, w.w - 1e-6),
      y: clamp(a.y, 0, w.h - 1e-6),
    };
  }
  down(f: Frame, p: Point) {
    const start = projectPoint(f, p.x, p.y),
      { w } = this.m;
    if (!canPick(f, w, start)) return;
    const first = !this.drawing;
    const edit = first
      ? hitArrow(
          this.m.arrows.filter((a) => (a.kind === "defense") === this.defense),
          w,
          f,
          p,
          this.selected,
        )
      : undefined;
    this.gesture = { start, edit, first };
    if (edit) {
      const { id, color, width } = edit.line;
      this.selected = id;
      this.color = color;
      this.width = width;
      this.angular = !!edit.line.angular;
    } else if (first) {
      this.selected = 0;
      this.draft = [this.point(f, p)];
    }
    this.preview = undefined;
    this.redraw(true);
  }
  move(f: Frame, p: Point, far = false) {
    const g = this.gesture;
    if (g?.edit && far) {
      const pos = projectPoint(f, p.x, p.y),
        { line, node } = g.edit;
      this.temp = {
        ...line,
        points: moved(
          line.points,
          node,
          { x: pos.x - g.start.x, y: pos.y - g.start.y },
          this.m.w,
        ),
      };
    } else if (this.drawing) this.preview = this.point(f, p);
    else return;
    this.redraw(false);
  }
  up(f: Frame, p: Point, far: boolean) {
    const g = this.gesture;
    if (!g) return;
    this.gesture = this.preview = undefined;
    if (g.edit) {
      if (this.temp && this.valid(this.temp.points))
        this.m.editArrow(this.selected, this.temp);
      this.temp = undefined;
    } else if (!g.first || far) {
      const points = [...this.draft, this.point(f, p)];
      const [a, b] = unwrapPath(points.slice(-2), this.m.w);
      if (Math.hypot(b.x - a.x, b.y - a.y) * f.scale >= 3) this.draft = points;
      if (!this.curved) this.finish();
    }
    this.redraw(true);
  }
  private valid(points: Point[]) {
    const path = unwrapPath(points, this.m.w);
    return (
      path.length >= 2 &&
      path.every(
        (p, i) =>
          !i || Math.hypot(p.x - path[i - 1].x, p.y - path[i - 1].y) > 1e-6,
      )
    );
  }
  finish() {
    if (this.gesture || !this.valid(this.draft)) return;
    const id = this.m.nextArrow;
    this.m.editArrow(id, {
      id,
      ...this.kind,
      points: this.draft,
      color: this.color,
      width: this.width,
    });
    this.selected = id;
    this.draft = [];
    this.preview = undefined;
    this.redraw(true);
  }
}
