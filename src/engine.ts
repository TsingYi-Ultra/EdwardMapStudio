import { tr, locale } from "./i18n";
import { CounterTool } from "./counterTool";
import { drawCounters, pieces } from "./counterFace";
import { describe } from "./counterData";
import {
  canPick,
  cell,
  clamp,
  frame,
  Model,
  mod,
  projectPoint,
  type Point,
  type Tool,
  type View,
  type Frame,
  type Unit,
} from "./model";
import { visibleCell, walkVisible } from "./contour";
import { MapGL } from "./render";
import { lettering, visible, type Ink } from "./lettering";
import { cityName, CityLayer, drawCities, type CityPlan } from "./cities";
import { ArrowTool } from "./arrowTool";
import { drawArrows } from "./arrows";
import type { Layout } from "./geometry";
import { framing, scaled } from "./framing";
import type { Job } from "./export";
import { drawSymbols, SymbolTool } from "./symbols";
type Events = {
  update: () => void;
  inspect: () => void;
  notice: (s: string) => void;
  progress: (n: number) => void;
  hover: (s: string, z: string) => void;
};
type Drag = {
  id: number;
  mode: "pan" | "draw" | "click" | "arrow" | "symbol" | "counter";
  first: Point;
  last: Point;
  start: number;
  far: boolean;
  rects: DOMRect[];
};
import { visibleLines } from "./arrows";
export class Engine {
  get annotating() {
    return this.tool === "进攻线" || this.tool === "防守线";
  }
  tool: Tool = "单点填色";
  arrows: ArrowTool;
  symbols: SymbolTool;
  counters: CounterTool;
  get placing() {
    return this.tool === "兵棋";
  }
  get inspectCounters() {
    return (
      this.placing || (this.tool === "单点填色" && !!this.m.counters.length)
    );
  }
  get stamping() {
    return this.tool === "战斗图标";
  }
  space = false;
  hover = 0;
  selected = 0;
  drag?: Drag;
  get unit() {
    return this.m.unit;
  }
  set unit(unit: Unit) {
    this.m.unit = unit;
  }
  gpu: MapGL;
  worker: Worker;
  ctx: CanvasRenderingContext2D;
  obs: ResizeObserver;
  stop = new AbortController();
  preview = false;
  dirty = true;
  redraw = 0;
  lost = false;
  labels = new Map<number, Layout>();
  cities: CityLayer;
  cityPlan: CityPlan = { width: 0, height: 0, marks: [] };
  private cityKey = "";
  private labelKey = "";
  private countries: Ink[] = [];
  paths = new Map<number, Path2D>();
  rev = 0;
  ready = -1;
  started = false;
  letterTimer = 0;
  previous = new Set<string>();
  layoutMs = 0;
  lastExport = "";
  output?: {
    cancelled?: boolean;
    resolve: (b: ArrayBuffer) => void;
    reject: (e: Error) => void;
  };
  constructor(
    public canvas: HTMLCanvasElement,
    public text: HTMLCanvasElement,
    public m: Model,
    font: ArrayBuffer,
    public events: Events,
  ) {
    this.cities = new CityLayer(m.w);
    this.counters = new CounterTool(m, (controls) => {
      this.invalidate();
      if (controls) this.events.update();
    });
    this.symbols = new SymbolTool(m, (controls) => {
      this.invalidate();
      if (controls) this.events.update();
    });
    this.arrows = new ArrowTool(m, (controls) => {
      this.invalidate();
      if (controls) this.events.update();
    });
    this.gpu = new MapGL(canvas, m.w);
    this.ctx = text.getContext("2d")!;
    this.worker = new Worker(new URL("./worker.ts", import.meta.url), {
      type: "module",
    });
    this.worker.onmessage = ({ data: d }) => {
      if (d.type === "ready") {
        this.started = true;
        this.worker.postMessage({ type: "init", world: m.w, font });
        this.reflow(true);
        return;
      }
      if (d.type === "stats") {
        this.lastExport = d.s;
        return;
      }
      if (d.type === "progress") {
        events.progress(d.n);
        return;
      }
      if (d.type === "image") {
        if (this.output?.cancelled) this.output.reject(Error("已取消导出 PNG"));
        else this.output?.resolve(d.b);
        this.output = undefined;
        return;
      }
      if (d.type === "error") {
        this.fail(d.msg);
        return;
      }
      for (const [i, p] of d.shapes) this.paths.set(i, new Path2D(p));
      if (d.rev !== this.rev) return;
      for (const x of d.updates) this.labels.set(x.id, x);
      for (const i of this.labels.keys())
        if (!m.groups.has(i)) this.labels.delete(i);
      this.ready = d.rev;
      this.layoutMs = d.ms;
      this.invalidate();
      events.update();
    };
    this.worker.onerror = () =>
      this.fail("排版线程未能启动，请检查 WebView2 和字体");
    const opt = { signal: this.stop.signal };
    this.obs = new ResizeObserver(() => this.resize());
    this.obs.observe(canvas);
    this.resize();
    canvas.addEventListener(
      "webglcontextlost",
      (e) => {
        e.preventDefault();
        this.cancel();
        this.lost = true;
        events.notice("显卡连接已中断，地图已保留，正在等待恢复");
      },
      opt,
    );
    canvas.addEventListener(
      "webglcontextrestored",
      () => {
        this.gpu = new MapGL(canvas, m.w);
        this.lost = false;
        this.invalidate(true);
        events.notice("画布与调色板已恢复");
      },
      opt,
    );
    canvas.addEventListener(
      "dblclick",
      (ev) => {
        if (!this.preview && this.placing)
          this.counters.double(this.f, this.pos(ev));
        if (!this.preview && this.annotating && this.arrows.curved)
          this.arrows.finish();
      },
      opt,
    );
    canvas.addEventListener("pointerdown", this.down, opt);
    canvas.addEventListener("pointermove", this.move, opt);
    canvas.addEventListener("pointerup", this.up, opt);
    canvas.addEventListener(
      "lostpointercapture",
      () => {
        if (this.drag) this.cancel();
      },
      opt,
    );
    canvas.addEventListener("pointercancel", () => this.cancel(), opt);
    canvas.addEventListener(
      "pointerleave",
      () => {
        if (!this.drag) {
          this.hover = 0;
          if (this.stamping) this.symbols.hover();
          if (this.inspectCounters) this.counters.hover(this.f);
          this.invalidate();
        }
      },
      opt,
    );
    canvas.addEventListener(
      "wheel",
      (e) => {
        e.preventDefault();
        if (!this.drag)
          this.zoom(
            Math.exp(-clamp(e.deltaY, -200, 200) * 0.0018),
            this.pos(e),
          );
      },
      { ...opt, passive: false },
    );
    canvas.addEventListener("contextmenu", (e) => e.preventDefault(), opt);
    window.addEventListener(
      "blur",
      () => {
        this.space = false;
        this.cancel();
      },
      opt,
    );
    window.addEventListener(
      "keyup",
      (e) => {
        if (e.code === "Space") {
          this.space = false;
          this.cursor();
          this.invalidate();
        }
      },
      opt,
    );
    window.addEventListener("resize", () => this.resize(), opt);
    this.cursor();
  }
  fail(s: string) {
    if (this.output) {
      this.output.reject(Error(s));
      this.output = undefined;
    } else this.events.notice(s);
  }
  destroy() {
    cancelAnimationFrame(this.redraw);
    clearTimeout(this.letterTimer);
    this.stop.abort();
    this.obs.disconnect();
    this.worker.terminate();
    this.gpu.destroy();
    this.gpu.gl.getExtension("WEBGL_lose_context")?.loseContext();
  }
  get f() {
    return frame(
      this.m.w,
      this.m.view,
      this.canvas.clientWidth,
      this.canvas.clientHeight,
    );
  }
  get px() {
    return this.canvas.width / Math.max(1, this.canvas.clientWidth);
  }
  resize() {
    const { canvas: c, text: t } = this;
    const width = Math.max(1, Math.round(c.clientWidth * devicePixelRatio)),
      height = Math.max(1, Math.round(c.clientHeight * devicePixelRatio));
    if (c.width !== width || c.height !== height) {
      c.width = t.width = width;
      c.height = t.height = height;
    }
    if (this.counters.editing) this.events.update();
    this.invalidate();
  }
  invalidate(colors = false) {
    this.dirty ||= colors;
    if (!this.redraw)
      this.redraw = requestAnimationFrame(() => {
        this.redraw = 0;
        this.draw();
      });
  }
  draw() {
    if (this.lost || !this.canvas.clientWidth) return;
    const { m, gpu, px, canvas } = this,
      { w, view: v } = m;
    if (this.dirty) {
      gpu.sync(m.fill, m.displayed.values(), v, m.pixels, m.changedPixels);
      this.dirty = false;
    }
    const f = {
      ...this.f,
      width: canvas.width,
      height: canvas.height,
      scale: this.f.scale * px,
    };
    const annotating = this.annotating || this.stamping || this.placing;
    const mode = this.unit === "州" ? 1 : this.unit === "省份" ? 2 : 3;
    const outline = (key: number) => {
      const block = m.block(key - 1),
        pid = m.province(block);
      return mode === 3 ? key : mode === 1 ? w.state[pid] : pid;
    };
    gpu.draw(
      f,
      v,
      px,
      annotating ? 0 : outline(this.hover),
      annotating ? 0 : outline(this.selected),
      this.preview || annotating ? 0 : mode,
    );
    this.paintOverlay(this.f, f, px);
    this.showStatus();
  }
  private paintOverlay(logical: Frame, f: Frame, px: number) {
    const { m, ctx, canvas } = this,
      { w, view: v } = m;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    const key = [
      logical.left,
      logical.top,
      logical.scale,
      logical.width,
      logical.height,
      logical.wrap,
      v.labels,
      !w.vic && v.cityMode !== "关闭",
      this.ready,
      m.groups.size,
    ].join("/");
    if (this.labelKey !== key) {
      this.labelKey = key;
      this.countries = v.labels
        ? visible(
            [...this.labels.values()],
            m.displayed,
            logical,
            w.w,
            w.wrap,
            1,
            this.previous,
            !w.vic && v.cityMode !== "关闭",
          )
        : [];
      if (v.labels)
        this.previous = new Set(this.countries.map((a) => a.p.key!));
    }
    if (v.labels) lettering(ctx, this.paths, this.countries, f, w.w);
    const cTool = this.counters,
      unitsActive = this.placing && !this.preview;
    const counters =
      v.counters !== false
        ? [...pieces(unitsActive ? cTool.items : m.counters, w, logical)]
        : [];
    const cityKey = [
      key,
      v.zoom,
      v.cityMode,
      v.cityLanguage,
      m.revision,
      v.annotations,
      v.defenses,
      m.arrowRevision,
      m.symbolRevision,
      m.counterRevision,
      v.counters,
      v.symbols,
    ].join("/");
    if (this.cityKey !== cityKey) {
      this.cityKey = cityKey;
      this.cityPlan = this.cities.plan(
        logical,
        v,
        m.preset,
        this.countries,
        m.arrows,
        1,
        m.symbols,
        // 缓存只按已落子的外框避让，避免编辑过程中缩放后取消，却残留草稿留白。
        cTool.transient && v.counters !== false
          ? [...pieces(m.counters, w, logical)]
          : counters,
        m.groups,
        m.fill,
      );
    }
    drawCities(ctx, w.cityAtlas, this.paths, this.cityPlan, px);
    const editing = this.annotating && !this.preview;
    drawArrows(
      ctx,
      visibleLines(editing ? this.arrows.lines : m.arrows, v),
      w,
      f,
      px,
      editing ? this.arrows.selected : -1,
    );
    const badge = this.stamping && !this.preview;
    if (v.symbols !== false)
      drawSymbols(
        ctx,
        w,
        logical,
        badge ? this.symbols.items : m.symbols,
        px,
        0,
        0,
        badge ? this.symbols.selected : 0,
        badge && !this.space && !this.drag
          ? this.symbols.ghost(logical)
          : undefined,
      );
    if (v.counters !== false) {
      const ghost =
        unitsActive && !this.drag && !this.space
          ? cTool.ghost(logical)
          : undefined;
      if (ghost) counters.push(...pieces([ghost], w, logical));
      if (counters.length)
        drawCounters(
          ctx,
          counters,
          px,
          0,
          0,
          unitsActive ? cTool.selected : 0,
          !this.preview && this.inspectCounters ? cTool.hoverId : 0,
        );
    }
  }
  citySettings(change: Partial<Pick<View, "cityMode" | "cityLanguage">>) {
    const { m, canvas, px } = this;
    if (change.cityMode === undefined && change.cityLanguage === undefined)
      return;
    if (
      (change.cityMode ?? m.view.cityMode) === m.view.cityMode &&
      (change.cityLanguage ?? m.view.cityLanguage) === m.view.cityLanguage
    )
      return;
    Object.assign(m.view, change);
    m.dirty = true;
    m.revision++;
    // 城市只影响透明标注层，保留地形缓冲、领地版式与拾取数据。
    if (canvas.clientWidth && !this.lost) {
      const logical = this.f;
      this.paintOverlay(
        logical,
        {
          ...logical,
          width: canvas.width,
          height: canvas.height,
          scale: logical.scale * px,
        },
        px,
      );
      this.showStatus();
    }
    this.events.update();
  }
  private showStatus() {
    const { m } = this,
      { w, view: v } = m,
      annotating = this.annotating || this.stamping || this.placing;
    const idx = this.hover - 1,
      b = m.block(idx),
      p = m.province(b),
      s = w.state[p],
      owner = m.groups.get(m.fill[p]),
      name =
        (owner?.profile?.capital === p && owner?.profile?.city) ||
        (this.cities.byProvince
          .get(p)
          ?.map((c) => cityName(c, m.preset, v.cityLanguage))
          .join("、") ??
          w.names?.[p]),
      g = m.groups.get(m.groupAt(idx)),
      start = m.start;
    const detail =
      this.unit === "像素" && !annotating
        ? tr("像素 {0}，{1}", idx % w.w, Math.floor(idx / w.w))
        : "";
    const status = !p
      ? tr("滚轮缩放 · 按住空格拖动平移")
      : m.eligible(p)
        ? [
            tr("{0}（州 {1}）", w.states[s].name, s),
            (name ? name + " · " : "") +
              tr("省份") +
              " " +
              (w.vic?.ids[p] ?? p),
            detail,
            g
              ? g.name +
                (g.customTag || (w.vic && g.tag)
                  ? "（" + (g.customTag || g.tag) + "）"
                  : "")
              : tr("未着色"),
            this.unit === "州" && m.mixed(b) ? tr("混合归属") : "",
            start && start.controls[p] !== start.owners[p]
              ? tr("原属 {0} · 控制 {1}", start.owners[p], start.controls[p])
              : "",
          ]
            .filter(Boolean)
            .join("　·　")
        : w.kind[p] === 3
          ? tr("湖泊")
          : tr("海域");
    const unit =
      this.inspectCounters && v.counters !== false && this.counters.hoverId
        ? m.counters.find((c) => c.id === this.counters.hoverId)
        : undefined;
    this.events.hover(
      unit ? describe(unit) : status,
      Math.round(v.zoom * 100).toLocaleString(locale()) + "%",
    );
  }
  reflow(all = false) {
    clearTimeout(this.letterTimer);
    this.letterTimer = 0;
    if (!this.started) return;
    // 工作线程按顺序重排差集，并返回包含前序改动的完整布局快照。
    const changed =
      all || this.ready < 0
        ? undefined
        : [...this.m.changedGroups].filter(Boolean);
    this.m.changedGroups.clear();
    this.worker.postMessage({
      type: "layout",
      rev: ++this.rev,
      groups: [...this.m.displayed.values()],
      fill: this.m.fill,
      pixels: this.m.pixels,
      changed,
    });
  }
  refresh() {
    this.reflow();
    this.invalidate(true);
    this.events.update();
  }
  changed() {
    this.m.dirty = true;
    this.m.revision++;
    this.invalidate(true);
    this.events.update();
  }
  fit() {
    Object.assign(this.m.view, {
      x: this.m.w.w / 2,
      y: this.m.w.h / 2,
      zoom: 1,
    });
    if (this.counters.editing) this.events.update();
    if (this.inspectCounters) this.counters.hover(this.f);
    this.invalidate();
  }
  center(x: number, y: number) {
    const v = this.m.view,
      w = this.m.w,
      f = this.f;
    const dx = w.w / (2 * v.zoom),
      dy = w.h / (2 * v.zoom);
    v.x = f.wrap && v.zoom > 1 ? mod(x, w.w) : clamp(x, dx, w.w - dx);
    v.y = clamp(y, dy, w.h - dy);
    this.invalidate();
  }
  zoom(factor: number, c?: Point) {
    const { view: v } = this.m,
      f = this.f;
    const p = c ?? { x: f.width / 2, y: f.height / 2 },
      a = projectPoint(f, p.x, p.y);
    v.zoom = clamp(v.zoom * factor, 1, 256);
    this.center(
      a.x + (f.width / 2 - p.x) / this.f.scale,
      a.y + (f.height / 2 - p.y) / this.f.scale,
    );
    this.hover = c ? this.pid(c) : 0;
    if (this.counters.editing) this.events.update();
    if (this.inspectCounters) this.counters.hover(this.f, c);
  }
  cursor() {
    this.canvas.style.cursor =
      this.drag?.mode === "pan"
        ? "grabbing"
        : this.space
          ? "grab"
          : (this.placing || (this.inspectCounters && this.counters.hoverId)) &&
              !this.counters.pending
            ? this.drag?.mode === "counter"
              ? "grabbing"
              : this.counters.hoverId
                ? "grab"
                : "default"
            : this.tool === "添加文字"
              ? "text"
              : "crosshair";
  }
  pos(e: { clientX: number; clientY: number }) {
    const box = this.canvas.getBoundingClientRect();
    return { x: e.clientX - box.left, y: e.clientY - box.top };
  }
  pid(p: Point) {
    const f = this.f,
      a = projectPoint(f, p.x, p.y);
    return canPick(f, this.m.w, a) ? 1 + visibleCell(this.m.w, a.x, a.y) : 0;
  }
  down = (e: PointerEvent) => {
    if (
      this.preview ||
      this.drag ||
      this.lost ||
      this.output ||
      ![0, 1].includes(e.button)
    )
      return;
    const c = this.canvas,
      p = this.pos(e),
      start = this.pid(p),
      box = c.getBoundingClientRect();
    const rects = [...document.querySelectorAll(".float")].map((el) => {
      const r = el.getBoundingClientRect();
      return new DOMRect(r.x - box.x, r.y - box.y, r.width, r.height);
    });
    if (
      !this.space &&
      e.button === 0 &&
      this.tool === "单点填色" &&
      this.counters.hits(this.f, p).length
    ) {
      this.tool = "兵棋";
      this.selected = 0;
    }
    this.drag = {
      id: e.pointerId,
      mode:
        e.button === 1 || this.space
          ? "pan"
          : this.placing
            ? this.counters.editing
              ? "pan"
              : "counter"
            : this.stamping
              ? "symbol"
              : this.annotating
                ? "arrow"
                : this.tool === "拖动填色" || this.tool === "橡皮擦"
                  ? "draw"
                  : "click",
      first: p,
      last: p,
      start,
      far: false,
      rects,
    };
    c.focus({ preventScroll: true });
    c.setPointerCapture(e.pointerId);
    this.cursor();
    if (this.drag.mode === "counter") this.counters.down(this.f, p, e.altKey);
    if (this.drag.mode === "pan") this.counters.hover(this.f);
    if (this.drag.mode === "symbol") this.symbols.down(this.f, p);
    if (this.stamping && this.drag.mode === "pan") this.symbols.hover();
    if (this.drag.mode === "arrow") this.arrows.down(this.f, p);
    if (this.drag.mode === "draw") this.sample(p);
  };
  sample(p: Point) {
    const d = this.drag!,
      m = this.m,
      f = this.f;
    if (Math.hypot(p.x - d.first.x, p.y - d.first.y) > 4) d.far = true;
    if (d.mode === "pan") {
      this.center(
        f.left + f.width / f.scale / 2 + (d.last.x - p.x) / f.scale,
        f.top + f.height / f.scale / 2 + (d.last.y - p.y) / f.scale,
      );
    } else if (d.mode === "counter") {
      this.counters.move(f, p, d.far);
    } else if (d.mode === "symbol") {
      this.symbols.move(f, p, d.far);
    } else if (d.mode === "arrow") {
      this.arrows.move(f, p, d.far);
    } else if (d.mode === "draw") {
      const before = m.pending.size,
        a = projectPoint(f, d.last.x, d.last.y),
        b = projectPoint(f, p.x, p.y);
      const dx = p.x - d.last.x,
        dy = p.y - d.last.y;
      walkVisible(m.w, a, b, (index, t) => {
        const u = d.last.x + dx * t,
          v = d.last.y + dy * t;
        if (
          u < 0 ||
          v < 0 ||
          u >= f.width ||
          v >= f.height ||
          d.rects.some(
            (r) => u >= r.left && u <= r.right && v >= r.top && v <= r.bottom,
          )
        )
          return;
        if (
          index >= 0 &&
          canPick(f, m.w, {
            x: a.x + t * (b.x - a.x),
            y: a.y + t * (b.y - a.y),
          })
        )
          m.paintAt(index, this.unit, this.tool === "橡皮擦" ? 0 : m.active);
      });
      if (m.pending.size !== before) {
        this.invalidate(true);
        if (!this.letterTimer)
          this.letterTimer = window.setTimeout(() => this.reflow(), 160);
      }
    }
    d.last = p;
  }
  move = (e: PointerEvent) => {
    if (this.drag && this.drag.id !== e.pointerId) return;
    if (this.drag) {
      if (!(e.buttons & 5)) {
        this.cancel();
        return;
      }
      const points = e.getCoalescedEvents?.() || [];
      for (const sample of points) this.sample(this.pos(sample));
      this.sample(this.pos(e));
    }
    if (!this.preview && !this.drag && this.inspectCounters) {
      this.counters.hover(this.f, this.pos(e));
      this.cursor();
    }
    if (!this.preview && !this.drag && this.stamping)
      this.symbols.hover(this.pos(e));
    if (!this.preview && !this.drag && this.annotating)
      this.arrows.move(this.f, this.pos(e));
    const id = this.pid(this.pos(e));
    if (id !== this.hover) {
      this.hover = id;
      this.invalidate();
    }
  };
  up = (e: PointerEvent) => {
    const d = this.drag;
    if (!d || d.id !== e.pointerId) return;
    const p = this.pos(e),
      id = this.pid(p);
    this.sample(p);
    this.drag = undefined;
    this.cursor();
    if (this.canvas.hasPointerCapture(e.pointerId))
      this.canvas.releasePointerCapture(e.pointerId);
    if (d.mode === "pan") return;
    if (d.mode === "counter") {
      this.counters.up(
        this.f,
        p,
        d.far,
        document.elementFromPoint(e.clientX, e.clientY) === this.canvas,
      );
      this.cursor();
      return;
    }
    if (d.mode === "symbol") {
      this.symbols.up(
        this.f,
        p,
        d.far,
        document.elementFromPoint(e.clientX, e.clientY) === this.canvas,
      );
      return;
    }
    if (d.mode === "arrow") {
      this.arrows.up(this.f, p, d.far);
      return;
    }
    if (d.mode === "click") {
      if (
        d.far ||
        d.start !== id ||
        document.elementFromPoint(e.clientX, e.clientY) !== this.canvas
      )
        return;
    }
    this.finish(id, d.mode === "click", projectPoint(this.f, p.x, p.y));
  };
  // 键盘从当前指针或视口中心进入，停在对应原始像素的中心，沿用相同的选择和涂画逻辑。
  navigate(key: string) {
    if (this.drag || this.output || this.lost || this.preview) return;
    const { w } = this.m,
      f = this.f;
    const idx =
      (this.hover ||
        this.selected ||
        this.pid({ x: f.width / 2, y: f.height / 2 })) - 1;
    if (idx < 0) return;
    if (key === "Enter") {
      if (this.stamping || this.placing) return;
      if (this.annotating) this.arrows.finish();
      else this.finish(idx + 1, true);
      return;
    }
    const x =
        (idx % w.w) + (key === "ArrowLeft" ? -1 : key === "ArrowRight" ? 1 : 0),
      y =
        Math.floor(idx / w.w) +
        (key === "ArrowUp" ? -1 : key === "ArrowDown" ? 1 : 0);
    const target = cell(w, x, y);
    if (target < 0) return;
    this.hover = target + 1;
    const col = (target % w.w) + 0.5,
      row = y + 0.5;
    const adjusted = f.wrap ? mod(col - f.left, w.w) : col - f.left;
    if (
      adjusted * f.scale >= f.width ||
      adjusted < 0 ||
      row < f.top ||
      (row - f.top) * f.scale >= f.height
    )
      this.center(col, row);
    this.invalidate();
  }
  private finish(id: number, click: boolean, anchor?: Point) {
    const m = this.m;
    if (click) {
      if (!m.eligible(m.block(id - 1))) {
        this.selected = 0;
        this.invalidate();
        return;
      }
      this.selected = id;
      if (this.tool === "吸管" || this.tool === "添加文字") {
        const g = m.groupAt(id - 1);
        if (!g) {
          this.events.notice("请先给这块领地填色");
          return;
        }
        m.active = g;
        if (this.tool === "添加文字") this.events.inspect();
        else this.tool = "单点填色";
        this.events.update();
        this.invalidate();
        this.cursor();
        return;
      }
      if (this.tool === "定位锚点") {
        if (m.groupAt(id - 1) !== m.active) {
          this.events.notice("请在当前领地内部选择锚点");
          return;
        }
        const a = anchor ?? {
          x: ((id - 1) % m.w.w) + 0.5,
          y: Math.floor((id - 1) / m.w.w) + 0.5,
        };
        a.x = mod(a.x, m.w.w);
        if (cell(m.w, a.x, a.y) !== id - 1) {
          a.x = ((id - 1) % m.w.w) + 0.5;
          a.y = Math.floor((id - 1) / m.w.w) + 0.5;
        }
        m.replace({
          ...m.group,
          label: { ...m.group.label, anchor: a, dx: 0, dy: 0 },
        });
        this.tool = "添加文字";
        this.events.inspect();
        this.refresh();
        return;
      }
      m.paintAt(id - 1, this.unit, this.tool === "橡皮擦" ? 0 : m.active);
    }
    if (m.commit()) {
      this.selected = m.eligible(m.block(id - 1)) ? id : 0;
      this.refresh();
    } else this.invalidate();
  }
  cancel() {
    const d = this.drag;
    this.drag = undefined;
    this.cursor();
    if (!d) return;
    if (this.canvas.hasPointerCapture(d.id))
      this.canvas.releasePointerCapture(d.id);

    if (d.mode === "counter") {
      this.counters.abort();
      return;
    }
    if (d.mode === "symbol") {
      this.symbols.reset();
      return;
    }
    if (d.mode === "arrow") {
      this.arrows.cancel();
      return;
    }
    if (d.mode === "draw") {
      this.m.cancel();
      this.refresh();
    }
  }
  exportFrame(whole: boolean, edge: number, wide = false) {
    return scaled(framing(this.m.w, this.f, whole, wide), edge);
  }
  cancelExport() {
    if (!this.output) return;
    this.output.cancelled = true;
    this.worker.postMessage({ type: "cancel" });
  }
  export(job: Job) {
    if (this.ready !== this.rev || this.output)
      throw Error("地图仍在排版，请稍候");
    const missing = [
      ...new Set([...this.labels.values()].flatMap((l) => l.missing)),
    ];
    if (job.view.labels && missing.length)
      throw Error(
        tr("内置字体缺少以下字符，请修改名称后导出") +
          "　" +
          missing.join("、"),
      );
    return new Promise<ArrayBuffer>((resolve, reject) => {
      this.output = { resolve, reject };
      const logical =
        job.logical ?? framing(this.m.w, this.f, !!job.whole, !!job.wide);
      this.worker.postMessage({
        type: "export",
        language: locale(),
        rev: this.rev,
        job: {
          ...job,
          logical,
          preset: this.m.preset,
          arrows: this.m.arrows,
          symbols: this.m.symbols,
          counters: this.m.counters,
          previous: this.previous,
        },
      });
    });
  }
}
