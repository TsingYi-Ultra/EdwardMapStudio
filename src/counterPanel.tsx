import { tr } from "./i18n";
import { useLayoutEffect, useRef, useState } from "react";
import {
  X,
  Trash2,
  Layers,
  Plus,
  Check,
  MousePointer2,
  Pencil,
  ArrowDownToLine,
  Palette,
  RotateCcw,
  ArrowUpToLine,
} from "lucide-react";
import { Action } from "./ui";
import {
  branches,
  specialties,
  type Specialty,
  describe,
  echelons,
  insignia,
  validColor,
  validSize,
  minSize,
  maxSize,
  standardStyle,
  type UnitValues,
  type Branch,
  type Echelon,
} from "./counterData";
import {
  face,
  marks,
  specialtyMarks,
  specialtyHeight,
  pieceHeight,
  pieceWidth,
  counterHeight,
  counterInk,
  detail,
  rankPaths,
} from "./counterFace";
import type { Engine } from "./engine";

export function PieceIcon() {
  return (
    <svg
      width="20"
      height="20"
      viewBox="0 0 24 24"
      aria-hidden="true"
      stroke="currentColor"
      fill="none"
      strokeWidth="1.7"
      strokeLinejoin="round"
    >
      <rect x="2" y="9" width="20" height="12" />
      <path d="M2 9L22 21 M22 9L2 21 M8 1.5L16 7 M16 1.5L8 7" />
    </svg>
  );
}
function Sample({ v }: { v: UnitValues }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useLayoutEffect(() => {
    const canvas = ref.current!,
      draw = () => {
        const tail = v.specialty ? specialtyHeight : 0;
        const ratio = pieceHeight / (pieceHeight + tail);
        const w = pieceWidth + 8,
          h = pieceHeight + 8;
        canvas.style.width = w + "px";
        canvas.style.height = h + "px";
        canvas.width = Math.round(w * devicePixelRatio);
        canvas.height = Math.round(h * devicePixelRatio);
        const ctx = canvas.getContext("2d")!;
        ctx.setTransform(
          devicePixelRatio,
          0,
          0,
          devicePixelRatio,
          canvas.width / 2,
          canvas.height / 2,
        );
        ctx.scale(ratio, ratio);
        ctx.translate(0, -tail / 2);
        face(ctx, v);
      };
    draw();
    window.addEventListener("resize", draw);
    return () => window.removeEventListener("resize", draw);
  }, [v]);
  return (
    <canvas
      ref={ref}
      role="img"
      aria-label={tr("兵棋预览，{0}", describe(v))}
    />
  );
}

const paperColors = [
  ["象牙白", standardStyle.color],
  ["珊瑚红", "#d76852"],
  ["沙黄", "#f0c874"],
  ["松绿", "#57967a"],
  ["天蓝", "#9bc8e9"],
  ["深蓝", "#27466b"],
] as const;

function navigateChoice<T extends string>(
  ev: React.KeyboardEvent<HTMLButtonElement>,
  options: readonly T[],
  i: number,
  set: (v: T) => void,
  columns = 1,
) {
  if (ev.nativeEvent.isComposing || !/^Arrow(Left|Right|Up|Down)$/.test(ev.key))
    return;
  ev.preventDefault();
  ev.stopPropagation();
  const step =
    (/Left|Up/.test(ev.key) ? -1 : 1) * (/Up|Down/.test(ev.key) ? columns : 1);
  const next = (i + options.length + step) % options.length;
  set(options[next]);
  ev.currentTarget.parentElement!.querySelectorAll("button")[next].focus();
}
type Props = { engine: Engine; exit: () => void };
function Form({ engine: e, exit }: Props) {
  const t = e.counters,
    { id, values } = t.editing!;
  const [branch, setBranch] = useState<Branch>(values.branch);
  const [echelon, setEchelon] = useState<Echelon>(values.echelon);
  const [specialty, setSpecialty] = useState<Specialty>(
    values.specialty ?? "常规",
  );
  const [hq, setHQ] = useState(!!values.hq);
  const [amount, setAmount] = useState(String(values.size));
  const [tint, setTint] = useState(values.color);
  const options = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    options.current
      ?.querySelector<HTMLButtonElement>('[aria-checked="true"]')
      ?.focus({ preventScroll: true });
  }, [id]);
  const size = Number(amount),
    color = (tint.startsWith("#") ? tint : "#" + tint).toLowerCase();
  const sizeOK = /^[0-9]+$/.test(amount) && validSize(size),
    colorOK = validColor(color);
  const valid = sizeOK && colorOK;
  const v: UnitValues = {
    branch,
    echelon,
    specialty: specialty === "常规" ? undefined : specialty,
    hq: hq || undefined,
    size,
    color,
  };
  const branchIndex = branches.indexOf(branch);
  const height = counterHeight(e.m.w, e.f, size);
  const width = (pieceWidth * height) / pieceHeight;
  const totalHeight =
    height * (1 + (v.specialty ? specialtyHeight / pieceHeight : 0));
  const px = (n: number) =>
    String(Number(n.toFixed(n < 1 ? 2 : n < 10 ? 1 : 0)));
  useLayoutEffect(() => {
    if (id) t.preview(valid ? v : undefined);
  }, [t, id, valid, branch, echelon, specialty, hq, size, color]);
  const cancel = () => (id ? t.cancelForm() : exit());
  return (
    <form
      className="pieceForm float"
      aria-label={tr("编辑兵棋")}
      noValidate
      onSubmit={(ev) => {
        ev.preventDefault();
        if (!valid) return;
        t.confirm(v);
        e.canvas.focus({ preventScroll: true });
        e.cursor();
      }}
    >
      <div className="row between">
        <h3>
          <PieceIcon />
          {tr("编辑兵棋")}
        </h3>
        <Action label="关闭兵棋编辑器" shortcut="Esc" go={cancel}>
          <X />
        </Action>
      </div>
      <div>
        <h4 id="branchLabel">{tr("兵种")}</h4>
        <div
          className="branchPicker unitPicker"
          role="radiogroup"
          ref={options}
          aria-labelledby="branchLabel"
        >
          <i
            aria-hidden="true"
            className="pieceLens"
            style={{
              transform: `translate(${(branchIndex % 3) * 100}%, ${Math.floor(branchIndex / 3) * 100}%)`,
            }}
          />
          {branches.map((b, i) => (
            <button
              key={b}
              title={tr(b)}
              type="button"
              role="radio"
              aria-checked={b === branch}
              tabIndex={b === branch ? 0 : -1}
              onClick={() => setBranch(b)}
              onKeyDown={(ev) => navigateChoice(ev, branches, i, setBranch, 3)}
            >
              <svg
                aria-hidden="true"
                viewBox="-17 -11 34 22"
                width="26"
                height="18"
                strokeWidth="1.9"
                fill="none"
                stroke="currentColor"
              >
                <rect x="-15" y="-9" width="30" height="18" />
                {marks[b].line && <path d={marks[b].line} />}
                {marks[b].fill && (
                  <path d={marks[b].fill} fill="currentColor" stroke="none" />
                )}
              </svg>
              {tr(b)}
            </button>
          ))}
        </div>
      </div>
      <div>
        <h4 id="echelonLabel">{tr("编制规模")}</h4>
        <div
          className="branchPicker echelonPicker"
          role="radiogroup"
          aria-labelledby="echelonLabel"
        >
          <i
            aria-hidden="true"
            className="pieceLens"
            style={{
              transform: "translateX(" + echelons.indexOf(echelon) * 100 + "%)",
            }}
          />
          {echelons.map((level, i) => (
            <button
              key={level}
              type="button"
              role="radio"
              aria-label={tr(level)}
              title={tr(level) + " " + insignia[level]}
              tabIndex={level === echelon ? 0 : -1}
              aria-checked={level === echelon}
              onClick={() => setEchelon(level)}
              onKeyDown={(ev) => navigateChoice(ev, echelons, i, setEchelon)}
            >
              <svg
                aria-hidden="true"
                viewBox="-18 -31 36 19"
                width="33"
                height="16"
                stroke="currentColor"
                strokeWidth="2.6"
                fill="none"
              >
                <path d={rankPaths[level]} />
              </svg>
              {tr(level)}
            </button>
          ))}
        </div>
      </div>
      <div>
        <div className="unitModifiers">
          <h4 id="specialtyLabel">{tr("特殊标记")}</h4>
          <label>
            <input
              type="checkbox"
              checked={hq}
              onChange={(ev) => setHQ(ev.target.checked)}
            />
            {tr("指挥部 HQ")}
          </label>
        </div>
        <div
          className="branchPicker specialtyPicker"
          role="radiogroup"
          aria-labelledby="specialtyLabel"
        >
          <i
            className="pieceLens"
            aria-hidden
            style={{
              transform: `translateX(${specialties.indexOf(specialty) * 100}%)`,
            }}
          />
          {specialties.map((kind, i) => (
            <button
              key={kind}
              type="button"
              role="radio"
              aria-checked={kind === specialty}
              tabIndex={kind === specialty ? 0 : -1}
              onClick={() => setSpecialty(kind)}
              onKeyDown={(ev) =>
                navigateChoice(ev, specialties, i, setSpecialty)
              }
            >
              <svg
                width="26"
                height="16"
                viewBox="-19 29 38 26"
                aria-hidden="true"
                stroke="currentColor"
                fill="none"
                strokeWidth="3"
              >
                <path
                  d={kind === "常规" ? "M-9 42h18" : specialtyMarks[kind]}
                />
              </svg>
              {tr(kind)}
            </button>
          ))}
        </div>
      </div>
      <div className="pieceAppearance">
        <div className="pieceSize">
          <label htmlFor="unitSize">{tr("大小")}</label>
          <input
            type="range"
            min={minSize}
            max={maxSize}
            step={1}
            aria-label={tr("调整兵棋大小")}
            aria-valuetext={sizeOK ? size + "%" : tr("请填写大小")}
            value={sizeOK ? size : values.size}
            onChange={(ev) => setAmount(ev.target.value)}
          />
          <div className="percentage">
            <input
              id="unitSize"
              aria-label={tr("兵棋大小百分比")}
              inputMode="numeric"
              value={amount}
              aria-invalid={!sizeOK}
              autoComplete="off"
              onFocus={(ev) => ev.target.select()}
              onChange={(ev) => setAmount(ev.target.value)}
              onKeyDown={(ev) => {
                if (
                  ev.nativeEvent.isComposing ||
                  !sizeOK ||
                  !["ArrowUp", "ArrowDown"].includes(ev.key)
                )
                  return;
                ev.preventDefault();
                const n = size + (ev.key === "ArrowUp" ? 1 : -1);
                if (validSize(n)) setAmount(String(n));
              }}
            />
            <span>%</span>
          </div>
          <Action
            label="还原标准大小"
            shortcut="100%"
            disabled={sizeOK && size === 100}
            go={() => setAmount(String(standardStyle.size))}
          >
            <RotateCcw />
          </Action>
        </div>
        {!sizeOK && (
          <small className="statErrors" role="alert">
            {tr("大小须为 {0}% 至 {1}% 的整数", minSize, maxSize)}
          </small>
        )}
        <div className="pieceColor">
          <label htmlFor="unitTint">{tr("底色")}</label>
          <div className="paperColors">
            {paperColors.map(([name, value]) => (
              <button
                key={name}
                type="button"
                title={tr(name)}
                aria-label={tr("{0}底色", tr(name))}
                aria-pressed={color === value}
                onClick={() => setTint(value)}
                style={{ backgroundColor: value, color: counterInk(value) }}
              >
                {color === value && <Check />}
              </button>
            ))}
          </div>
          <input
            id="unitTint"
            className="tintCode"
            type="text"
            aria-label={tr("兵棋底色色值")}
            aria-invalid={!colorOK}
            spellCheck={false}
            autoComplete="off"
            value={tint}
            onFocus={(ev) => ev.target.select()}
            onChange={(ev) => setTint(ev.target.value)}
            onBlur={() => {
              if (colorOK) setTint(color);
            }}
          />
          <label className="chooseTint" title={tr("自定义底色")}>
            <Palette />
            <input
              aria-label={tr("自定义底色")}
              type="color"
              value={colorOK ? color : values.color}
              onChange={(ev) => setTint(ev.target.value)}
            />
          </label>
        </div>
        {!colorOK && (
          <small className="statErrors" role="alert">
            {tr("底色须为六位十六进制色值，如 #27466B")}
          </small>
        )}
      </div>
      <div
        className={"pieceSample" + (hq || v.specialty ? " hasModifier" : "")}
      >
        <div>
          <small title={tr("兵棋随地图缩放，悬停可查看兵种和编制规模。")}>
            {tr("棋面预览")}
            {valid && detail(height) === "色块"
              ? tr(" · 远景仅显底色")
              : valid && detail(height) === "兵种"
                ? tr(" · 远景仅显兵种")
                : ""}
          </small>
          <strong aria-live="polite">
            {valid ? describe(v) : tr("待填写")}
          </strong>
          {valid && (
            <small className="unitFootprint">
              {tr("当前约 {0} × {1} 像素", px(width), px(totalHeight))}
            </small>
          )}
        </div>
        {valid ? <Sample v={v} /> : <small>{tr("请检查填写内容")}</small>}
      </div>
      <div className="row actions">
        {!!id && (
          <Action label="删除兵棋" style="danger" go={() => t.remove()}>
            <Trash2 />
          </Action>
        )}
        <div className="grow" />
        <button type="button" className="outline" onClick={cancel}>
          {tr("取消")}
        </button>
        <button className="primary" type="submit" disabled={!valid}>
          {id ? <Check /> : <MousePointer2 />}
          {id ? tr("保存修改") : tr("开始放置")}
        </button>
      </div>
    </form>
  );
}
export function CounterPanel(props: Props) {
  const t = props.engine.counters,
    c = t.item;
  const [below, flip] = useState(false);
  if (t.editing) return <Form key={t.editing.id} {...props} />;
  if (t.pending)
    return (
      <div className="pieceTip float" role="status">
        {tr("单击地图放置{0}　·　Esc 取消", describe(t.pending))}
      </div>
    );
  return (
    <div
      role="group"
      aria-label={tr("兵棋操作")}
      className={"pieceBar float row" + (below ? " below" : "")}
    >
      {c ? (
        <>
          <strong
            aria-label={tr(
              "{0}，大小 {1}%，底色 {2}",
              describe(c),
              c.size,
              c.color,
            )}
            title={tr("底色") + " " + c.color}
          >
            <i className="pieceSwatch" style={{ background: c.color }} />
            {describe(c)}
            <small>　{c.size}%</small>
          </strong>
          <Action label="编辑兵棋" shortcut="双击棋子" go={() => t.open(c)}>
            <Pencil />
            {tr("编辑兵棋")}
          </Action>
          {t.overlapping && (
            <Action
              label="切换重叠兵棋"
              shortcut="Alt + 单击"
              go={() => t.cycle()}
            >
              <Layers />
              {tr("切换重叠")}
            </Action>
          )}
          <Action
            label="删除兵棋"
            style="danger"
            shortcut="Delete"
            go={() => t.remove()}
          >
            <Trash2 />
          </Action>
        </>
      ) : (
        <span>{tr("单击选择，拖动移动，双击编辑")}</span>
      )}
      <i className="divider" />
      <Action label="新建兵棋" go={() => t.open()}>
        <Plus />
        {tr("新建兵棋")}
      </Action>
      <Action
        label={below ? tr("面板移到上方") : tr("面板移到下方")}
        go={() => flip(!below)}
      >
        {below ? <ArrowUpToLine /> : <ArrowDownToLine />}
      </Action>
      <Action label="退出兵棋工具" shortcut="Esc" go={props.exit}>
        <X />
      </Action>
    </div>
  );
}
