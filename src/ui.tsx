import { dateName, tr } from "./i18n";
import { decentralized, relations } from "./modules/politics";
import { CountryEditor, Thumbnail } from "./countryEditor";
import { moduleOf } from "./modules/catalog";
import { useEffect, useRef, useState, type ReactNode } from "react";
import {
  Check,
  ChevronDown,
  ChevronRight,
  Plus,
  RotateCcw,
  LocateFixed,
  Search,
  X,
  PaintBucket,
  Brush,
  Eraser,
  Pipette,
  Type,
  MapPinned,
  SlidersHorizontal,
  MoveUpRight,
  Spline,
  Trash2,
  ArrowLeftRight,
  Swords,
} from "lucide-react";
import {
  baseLabel,
  clamp,
  colors,
  hex,
  type Group,
  type Label,
  type Model,
  type Tool,
} from "./model";
import { rgb } from "./model";
import type { Engine } from "./engine";

export const tools: [Tool, typeof Brush, string][] = [
  ["单点填色", PaintBucket, "P"],
  ["拖动填色", Brush, "B"],
  ["橡皮擦", Eraser, "E"],
  ["吸管", Pipette, "I"],
  ["添加文字", Type, "T"],
  ["进攻线", MoveUpRight, "A"],
  ["防守线", Spline, "D"],
  ["战斗图标", Swords, "S"],
];
export function Action({
  children,
  label,
  go,
  selected,
  disabled = false,
  style = "",
  shortcut = "",
}: {
  children: ReactNode;
  label: string;
  go: () => void;
  selected?: boolean;
  disabled?: boolean;
  style?: string;
  shortcut?: string;
}) {
  return (
    <button
      type="button"
      className={style}
      onClick={go}
      title={tr(label) + (shortcut ? "　" + tr(shortcut) : "")}
      aria-label={tr(label)}
      aria-pressed={selected}
      disabled={disabled}
    >
      {children}
    </button>
  );
}
export function Toggle({
  label,
  on,
  set,
}: {
  label: string;
  on: boolean;
  set: (x: boolean) => void;
}) {
  return (
    <label className="toggle">
      <input
        type="checkbox"
        checked={on}
        onChange={(e) => set(e.target.checked)}
      />
      <span>{tr(label)}</span>
    </label>
  );
}
export function Dialog({
  title,
  close,
  children,
}: {
  title: string;
  close?: () => void;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const el = ref.current!;
    el.showModal();
    return () => el.close();
  }, []);
  return (
    <dialog
      ref={ref}
      className={title === "导出 PNG" ? "pngDialog" : undefined}
      aria-label={tr(title)}
      onCancel={(e) => {
        e.preventDefault();
        close?.();
      }}
    >
      <div className="row between">
        <h2>{tr(title)}</h2>
        {close && (
          <Action label="关闭" go={close}>
            <X />
          </Action>
        )}
      </div>
      {children}
    </dialog>
  );
}
export function About({ close }: { close: () => void }) {
  return (
    <Dialog title="Edward Map Studio" close={close}>
      <p className="versionLine">{tr("版本 1.2.0")}</p>
      <p>{tr("用于绘制政治地图和手动兵棋推演的离线桌面工具。")}</p>
      <section className="disclaimer">
        <h3>{tr("免责声明")}</h3>
        <p>
          {tr(
            "本工具是独立制作的非官方软件，与相关游戏开发商和发行商无隶属关系，未获其赞助或认可。",
          )}
        </p>
        <p>
          {tr(
            "游戏名称、商标、地图数据、字体及其他素材的权利归各自权利人所有。请仅使用有权使用的资料。分享作品或分发文件前，请确认已取得所需许可。",
          )}
        </p>
        <p>
          {tr(
            "请在替换游戏文件前备份原件。版本差异或模组冲突可能导致游戏无法正常运行。",
          )}
        </p>
      </section>
      <div className="row end">
        <button className="primary" onClick={close}>
          {tr("完成")}
        </button>
      </div>
    </Dialog>
  );
}
export function Swatch({ v }: { v: string }) {
  return <i className="swatch" style={{ background: v }} />;
}
function fromHex(s: string) {
  const [r, g, b] = rgb(s).map((x) => x / 255),
    v = Math.max(r, g, b),
    c = v - Math.min(r, g, b);
  return [
    c === 0
      ? 0
      : (((v === r
          ? (g - b) / c
          : v === g
            ? 2 + (b - r) / c
            : 4 + (r - g) / c) +
          6) %
          6) *
        60,
    v ? c / v : 0,
    v,
  ];
}
function toHex(a: number[]) {
  return (
    "#" +
    a
      .map((x) => Math.round(x).toString(16).padStart(2, "0"))
      .join("")
      .toUpperCase()
  );
}
function hsv(h: number, s: number, v: number) {
  return toHex(
    [5, 3, 1].map((i) => {
      const n = (h / 60 + i) % 6;
      return 255 * (v - v * s * Math.max(0, Math.min(n, 4 - n, 1)));
    }),
  );
}
export function Palette({
  m,
  commit,
  choose,
  inspect,
}: {
  m: Model;
  commit: (s: string, add: boolean) => void;
  choose: (id: number) => void;
  inspect: () => void;
}) {
  const [input, setInput] = useState(m.group.color),
    [tone, setTone] = useState(fromHex(m.group.color)),
    [search, setSearch] = useState("");
  const [h, s, v] = tone,
    c = hsv(h, s, v);
  function setColor(s: string) {
    setInput(s);
    if (hex(s)) setTone(fromHex(s));
  }
  function move(next: number[]) {
    setTone(next);
    setInput(hsv(next[0], next[1], next[2]));
  }
  function pointer(e: React.PointerEvent) {
    const b = e.currentTarget.getBoundingClientRect();
    move([
      h,
      clamp((e.clientX - b.x) / b.width, 0, 1),
      1 - clamp((e.clientY - b.y) / b.height, 0, 1),
    ]);
  }
  return (
    <div className="popover palette float">
      <div className="between row">
        <h3>{tr("领地颜色")}</h3>
        <button onClick={inspect} className="link">
          {tr("编辑领地")} <ChevronRight />
        </button>
      </div>
      <div
        className="spectrum"
        style={{ backgroundColor: "hsl(" + h + " 100% 50%)" }}
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture(e.pointerId);
          pointer(e);
        }}
        onPointerMove={(e) => {
          if (e.currentTarget.hasPointerCapture(e.pointerId)) pointer(e);
        }}
      >
        <i
          style={{
            left: s * 100 + "%",
            top: (1 - v) * 100 + "%",
            background: c,
          }}
        />
      </div>
      <input
        type="range"
        className="rainbow"
        min="0"
        max="360"
        aria-label={tr("色相")}
        value={Math.round(h)}
        onChange={(e) => move([+e.target.value, s, v])}
      />
      <div className="row fields">
        <Swatch v={c} />
        <label>
          {tr("十六进制")}
          <input
            value={input}
            maxLength={7}
            onChange={(e) => setColor(e.target.value)}
            onBlur={() => {
              if (!input.startsWith("#")) setColor("#" + input);
            }}
            aria-invalid={!hex(input)}
          />
        </label>
        {rgb(c).map((x, i) => (
          <label key={i}>
            {tr("红绿蓝")[i]}
            <input
              type="number"
              min={0}
              max={255}
              value={x}
              onChange={(e) => {
                const a = rgb(c);
                a[i] = clamp(+e.target.value, 0, 255);
                setColor(toHex(a));
              }}
            />
          </label>
        ))}
      </div>
      <div className="row pair">
        <button
          className="outline"
          disabled={!hex(input)}
          onClick={() => commit(c, true)}
        >
          <Plus />
          {tr("新建领地")}
        </button>
        <button
          className="primary"
          disabled={!hex(input)}
          onClick={() => commit(c, false)}
        >
          {tr("应用颜色")}
        </button>
      </div>
      <small>{m.recent.length ? tr("最近使用") : tr("推荐颜色")}</small>
      <div className="chips">
        {[...new Set([...m.recent, ...colors])].slice(0, 10).map((color) => (
          <Action
            key={color}
            label={tr("选取 {0}", color)}
            go={() => setColor(color)}
          >
            <Swatch v={color} />
          </Action>
        ))}
      </div>
      <div className="row between">
        <h3>{tr("项目调色板")}</h3>
        <small>{tr("{0} 个领地", m.groups.size)}</small>
      </div>
      {m.groups.size > 8 && (
        <label className="search">
          <Search />
          <input
            placeholder={tr("搜索名称或国家代码")}
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </label>
      )}
      <div className="list">
        {[...m.groups.values()]
          .filter((g) =>
            (
              g.name +
              (g.tag || g.customTag || g.nativeTag || "") +
              g.label.text
            )
              .toUpperCase()
              .includes(search.toUpperCase()),
          )
          .map((g) => (
            <button
              key={g.id}
              aria-pressed={m.active === g.id}
              onClick={() => choose(g.id)}
            >
              <Swatch v={m.displayed.get(g.id)!.color} />
              <span>{g.name}</span>
              <small>{g.tag || g.customTag || g.nativeTag}</small>
              {m.active === g.id && <Check />}
            </button>
          ))}
      </div>
    </div>
  );
}
function TextField({
  title,
  value,
  update,
  placeholder,
}: {
  title: string;
  value: string;
  update: (v: string) => void;
  placeholder?: string;
}) {
  const [s, set] = useState(value);
  useEffect(() => set(value), [value]);
  return (
    <label>
      {tr(title)}
      <input
        type="text"
        maxLength={120}
        value={s}
        placeholder={placeholder && tr(placeholder)}
        onChange={(e) => set(e.target.value)}
        onBlur={() => {
          if (s !== value) update(s);
        }}
        onKeyDown={(e) => {
          if (e.nativeEvent.isComposing) return;
          if (e.key === "Enter") e.currentTarget.blur();
          if (e.key === "Escape") {
            set(value);
            e.stopPropagation();
          }
        }}
      />
    </label>
  );
}
export function NumberField({
  title,
  value,
  update,
  min,
  max,
  step = 1,
}: {
  title: string;
  value: number;
  update: (x: number) => void;
  min: number;
  max: number;
  step?: number;
}) {
  const [s, set] = useState(String(value));
  useEffect(() => set(String(value)), [value]);
  return (
    <label>
      {tr(title)}
      <input
        type="number"
        value={s}
        min={min}
        max={max}
        step={step}
        onChange={(e) => set(e.target.value)}
        onBlur={() => {
          let v = clamp(s === "" ? value : +s, min, max);
          v = step === 1 ? Math.round(v) : Math.round(v * 100) / 100;
          set(String(v));
          if (v !== value) update(v);
        }}
        onKeyDown={(e) => {
          if (e.key === "Enter") e.currentTarget.blur();
        }}
      />
    </label>
  );
}

function CountryBinding({
  m,
  g,
  edit,
}: {
  m: Model;
  g: Group;
  edit: (g: Group) => void;
}) {
  const [editing, setEditing] = useState(false);
  const close = () => setEditing(false);
  const title = g.customTag ? "编辑自创国家" : "自创国家";
  return (
    <>
      {editing && (
        <Dialog title={title} close={close}>
          <CountryEditor m={m} g={g} edit={edit} close={close} />
        </Dialog>
      )}
      <label className="row between">
        {tr("国家代码")}
        <select
          aria-label={tr("国家代码")}
          style={{ maxWidth: "62%" }}
          value={g.customTag ?? g.nativeTag ?? ""}
          onChange={(ev) =>
            edit({
              ...g,
              customTag: undefined,
              profile: undefined,
              nativeTag: ev.target.value || undefined,
            })
          }
        >
          <option value="">{tr("未映射")}</option>
          {g.customTag && (
            <option value={g.customTag}>
              {g.customTag}　{g.name}
            </option>
          )}
          {Object.keys(m.w.countries)
            .filter((tag) => /^[A-Z0-9]{3}$/.test(tag))
            .sort()
            .map((tag) => (
              <option key={tag} value={tag}>
                {tag}　{m.defaultCountryName(tag)}
              </option>
            ))}
        </select>
      </label>
      <button
        aria-label={tr(title)}
        className="outline countryLaunch"
        onClick={() => setEditing(true)}
      >
        {g.profile?.flag ? (
          <Thumbnail kind="flag" data={g.profile.flag} />
        ) : g.customTag ? (
          <Type />
        ) : (
          <Plus />
        )}
        {tr(title)}
      </button>
      {g.customTag && (
        <small>
          {tr(
            "请为新国家填色至少一个完整省份。导出 ZIP 时会写入国名和领地颜色。",
          )}
        </small>
      )}
    </>
  );
}

export function Inspector({
  engine: e,
  close,
  choose,
  edit,
}: {
  engine: Engine;
  close: () => void;
  choose: () => void;
  edit: (g: Group) => void;
}) {
  const m = e.m,
    g = m.group,
    l = g.label,
    relation = m.w.vic?.subjects?.[g.tag],
    result = e.labels.get(g.id);
  function set(p: Partial<Label>) {
    const group = m.group;
    edit({ ...group, label: { ...group.label, ...p } });
  }
  const areas = result?.areas || [];
  const size = result?.placements[0]?.size;
  return (
    <aside className="inspector">
      <div className="row between">
        <h2>{tr("领地与文字")}</h2>
        <Action label="收起面板" go={close}>
          <X />
        </Action>
      </div>
      <button className="groupButton" onClick={choose}>
        <Swatch v={m.displayed.get(g.id)!.color} />
        <span>{g.name}</span>
        <small>{g.tag || g.customTag || g.nativeTag || g.color}</small>
        <ChevronDown />
      </button>
      {!g.customTag && (
        <TextField
          title="领地名称"
          value={g.name}
          update={(name) => edit({ ...g, name: name.trim() || g.name })}
        />
      )}
      {relation && (
        <small>
          {tr(relations[relation.type])}　{tr("·　宗主国")}{" "}
          {m.defaultCountryName(relation.overlord)}　·　
          {m.displayed.get(g.id)?.color !== g.color
            ? tr("加拿大开局色")
            : tr("本国色")}
        </small>
      )}
      {decentralized(m.w, g) && (
        <small>{tr("分权国家 · 白底与本国色内沿")}</small>
      )}
      {!g.tag && (
        <CountryBinding
          key={[g.id, g.customTag, g.nativeTag, g.name].join("/")}
          m={m}
          g={g}
          edit={edit}
        />
      )}
      <div className="line" />
      <div className="row between">
        <h3>{tr("地图文字")}</h3>
        <Toggle label="显示" on={l.show} set={(show) => set({ show })} />
      </div>
      <TextField
        title="文字内容"
        value={l.text}
        placeholder="输入国家或地区名称"
        update={(text) => set({ text })}
      />
      <TextField
        title="空间不足时使用简称"
        value={l.short}
        placeholder="可选"
        update={(short) => set({ short })}
      />
      {result?.invalid ? (
        <p className="warning">
          {tr("锚点已失效，请重新定位或恢复自动排版。")}
        </p>
      ) : result?.missing.length ? (
        <p className="warning">
          {tr("字体缺字")}　{result.missing.join("、")}
        </p>
      ) : (
        <small>
          {size
            ? tr("当前字号 {0} · {1} 个区域", size.toFixed(1), areas.length)
            : l.text
              ? tr("暂无合适位置，请检查领地与尺寸")
              : tr("输入后按回车或移开焦点即可预览")}
        </small>
      )}
      <div className="row between">
        <h3>{tr("文字样式")}</h3>
        <Toggle label="描边" on={l.halo} set={(halo) => set({ halo })} />
      </div>
      <div className="row between">
        <Toggle
          label="自动对比色"
          on={!l.ink}
          set={(auto) => set({ ink: auto ? "" : "#292723" })}
        />
        {l.ink && (
          <input
            type="color"
            aria-label={tr("文字颜色")}
            value={l.ink}
            onChange={(e) => set({ ink: e.target.value })}
          />
        )}
      </div>
      <div className="row pair">
        <NumberField
          title="字号（0 为自动）"
          value={l.size}
          min={0}
          max={l.max}
          step={0.5}
          update={(size) => set({ size })}
        />
        <NumberField
          title="字距（字宽）"
          value={l.spacing}
          min={0}
          max={2}
          step={0.01}
          update={(spacing) => set({ spacing })}
        />
      </div>
      <div className="row pair">
        <NumberField
          title="最小字号"
          value={l.min}
          min={0.01}
          max={l.max}
          step={0.1}
          update={(min) => set({ min })}
        />
        <NumberField
          title="最大字号"
          value={l.max}
          min={l.min}
          max={500}
          update={(max) => set({ max })}
        />
      </div>
      <div className="row pair">
        <label>
          {tr("对齐方式")}
          <select
            value={l.align}
            onChange={(e) => set({ align: e.target.value as Label["align"] })}
          >
            {["靠左", "居中", "靠右"].map((s) => (
              <option key={s} value={s}>
                {tr(s)}
              </option>
            ))}
          </select>
        </label>
        <NumberField
          title="最大弯曲角度"
          value={l.curve}
          min={0}
          max={28}
          update={(curve) => set({ curve })}
        />
      </div>
      <div className="line" />
      <div className="row between">
        <h3>{l.anchor ? tr("手动定位") : tr("自动排版")}</h3>
        <button
          className="link"
          onClick={() =>
            set({
              ...baseLabel(l.text),
              short: l.short,
              ink: l.ink,
              halo: l.halo,
            })
          }
        >
          <RotateCcw />
          {tr("恢复自动")}
        </button>
      </div>
      <button
        className="outline"
        onClick={() => {
          e.arrows.cancel();
          e.tool = "定位锚点";
          e.cursor();
          e.events.update();
        }}
      >
        <LocateFixed />
        {e.tool === "定位锚点" ? tr("请在领地内单击") : tr("在地图上定位锚点")}
      </button>
      <div className="row pair">
        <NumberField
          title="水平偏移"
          value={l.dx}
          min={-1024}
          max={1024}
          step={0.5}
          update={(dx) => set({ dx })}
        />
        <NumberField
          title="垂直偏移"
          value={l.dy}
          min={-1024}
          max={1024}
          step={0.5}
          update={(dy) => set({ dy })}
        />
      </div>
      <label>
        {tr("优先区域")}
        <select
          value={l.component}
          onChange={(e) => set({ component: +e.target.value, anchor: null })}
        >
          <option value={0}>{tr("自动选择本土")}</option>
          {areas.slice(0, 101).map((size, i) => (
            <option key={i} value={i + 1}>
              {tr("区域 {0} · {1} 像素", i + 1, size.toLocaleString())}
            </option>
          ))}
        </select>
      </label>
      <Toggle
        label="在各片足够大的领土上显示名称"
        on={l.secondary}
        set={(secondary) => set({ secondary })}
      />
    </aside>
  );
}
export function TemplateMenu({
  load,
  m,
  basis,
  setBasis,
}: {
  load: (i: number) => void;
  m: Model;
  basis: "控制权" | "所有权";
  setBasis: (b: "控制权" | "所有权") => void;
}) {
  return (
    <div className="popover lens templates float">
      <div className="row between">
        <h3>{tr("选择底图")}</h3>
        <MapPinned />
      </div>
      {moduleOf(m.w).pack.presets.map((name, i) => {
        const d = m.w.starts[i - 1]?.date;
        return (
          <button
            className="template"
            aria-pressed={m.preset === i}
            key={name}
            onClick={() => load(i)}
          >
            <svg className="sample" viewBox="0 0 64 42" aria-hidden="true">
              <rect width="64" height="42" fill="#bdd1d2" />
              <g stroke="#756e60" strokeWidth=".6" fill="#eee5d0">
                <path
                  d="M0 0H35L40 13 26 20 24 29 14 24 5 31 0 28Z"
                  fill={["#eee5d0", "#bf7963", "#6f8e8c"][i]}
                />
                <path
                  d="M35 0H64V20L49 18 42 25 26 20 40 13Z"
                  fill={["#eee5d0", "#e1bc78", "#c4856a"][i]}
                />
                <path
                  d="M64 20V42H35L24 29 26 20 42 25 49 18Z"
                  fill={["#eee5d0", "#879574", "#bcac79"][i]}
                />
              </g>
            </svg>
            <span>
              {tr(name)}
              <small>{i ? dateName(d) : tr("中性底色，无政治标注")}</small>
            </span>
            {m.preset === i && <Check />}
          </button>
        );
      })}
      {!m.w.vic && (
        <>
          <div className="line" />
          <label className="row between">
            <SlidersHorizontal />
            {tr("开局填色依据")}
            <select
              value={basis}
              onChange={(e) => setBasis(e.target.value as typeof basis)}
            >
              <option value="控制权">{tr("控制权")}</option>
              <option value="所有权">{tr("所有权")}</option>
            </select>
          </label>
        </>
      )}
    </div>
  );
}
export function ArrowPanel({ engine: e }: { engine: Engine }) {
  const t = e.arrows,
    line = t.line,
    title = t.defense ? "防守线" : "进攻线";
  const color = useRef<HTMLInputElement>(null);
  useEffect(() => {
    const el = color.current!;
    const apply = () => t.style({ color: el.value });
    el.addEventListener("change", apply);
    return () => el.removeEventListener("change", apply);
  }, [t, t.color]);
  return (
    <div
      className="arrowPanel popover float"
      role="group"
      aria-label={tr(title + "设置")}
    >
      <div className="row">
        <strong>{tr(title)}</strong>
        {line ? (
          <Action label={"新建" + title} go={() => t.cancel()}>
            <Plus />
            {tr("新建")}
          </Action>
        ) : (
          <div className="seg">
            {(t.defense ? ["直线", "曲线", "折线"] : ["直线", "曲线"]).map(
              (s, i) => (
                <Action
                  key={s}
                  label={s}
                  selected={(t.curved ? (t.angular ? 2 : 1) : 0) === i}
                  go={() => {
                    if (t.curved !== !!i) t.mode(!!i);
                    if (t.defense) t.bend(i === 2);
                  }}
                >
                  {tr(s)}
                </Action>
              ),
            )}
          </div>
        )}
        <i className="divider" />
        <input
          key={t.color}
          ref={color}
          type="color"
          defaultValue={t.color}
          aria-label={tr(title + "颜色")}
          title={tr(title + "颜色")}
        />
        <NumberField
          title="线宽"
          min={1}
          max={24}
          value={t.width}
          update={(width) => t.style({ width })}
        />
        {line ? (
          <>
            <Action
              label="增加控制点"
              shortcut="在最长一段中间插入"
              go={() => t.addPoint()}
            >
              {tr("加点")}
            </Action>
            {t.defense ? (
              <Action
                label={line.angular ? tr("改为曲线") : tr("改为折线")}
                go={() => t.bend(!line.angular)}
              >
                {line.angular ? tr("改为曲线") : tr("改为折线")}
              </Action>
            ) : (
              <Action label="反向" go={() => t.reverse()}>
                <ArrowLeftRight />
                {tr("反向")}
              </Action>
            )}
            <Action
              label={"删除" + title}
              shortcut="Delete"
              go={() => t.remove()}
            >
              <Trash2 />
              {tr("删除")}
            </Action>
          </>
        ) : (
          t.drawing && (
            <>
              <Action label="取消绘制" shortcut="Esc" go={() => t.cancel()}>
                {tr("取消")}
              </Action>
              {t.curved && (
                <Action
                  label={"完成" + title}
                  style="primary"
                  shortcut="Enter"
                  disabled={t.draft.length < 2}
                  go={() => t.finish()}
                >
                  {tr("完成")}
                </Action>
              )}
            </>
          )
        )}
      </div>
      <small>
        {line
          ? tr("拖动线身移动，拖动圆点调整路径。按 Esc 取消选中。")
          : t.curved
            ? tr("逐点单击添加转折，双击或按回车完成。按 Esc 取消。")
            : t.drawing
              ? tr("单击终点完成{0}，按 Esc 取消。", tr(title))
              : tr("拖动或依次单击起点和终点。单击已有{0}可编辑。", tr(title))}
      </small>
    </div>
  );
}
