import { Shortcuts, MapDetails } from "./help";
import { dateName, locale, tr } from "./i18n";
import { LanguagePicker } from "./i18n/LanguagePicker";
import { maxEdge } from "./framing";
import { useEffect, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { ZipGuide, ZipPreview, zipTarget } from "./zipGuide";
import type { Preview } from "./modules/vicArchive";
import { exportNative, previewArchive, saveArchive } from "./native";
import { moduleOf, projectModule } from "./modules/catalog";
import { base, info, explanation, type Scene, type Opened } from "./session";
import { getCurrentWindow } from "@tauri-apps/api/window";
import {
  House,
  ChevronDown,
  FolderOpen,
  Save,
  FilePlus2,
  Undo2,
  Redo2,
  ImageDown,
  Layers,
  Maximize,
  Minimize,
  Plus,
  Minus,
  Settings2,
  Scan,
  Info,
  PanelRight,
  TriangleAlert,
  Map as MapIcon,
  History,
  FilePenLine,
  Database,
  FileArchive,
  BookOpen,
  Ellipsis,
  Keyboard,
} from "lucide-react";
import { detailZoom } from "./cities";
import {
  Model,
  cityModes,
  cityLanguages,
  units,
  type Group,
  type Tool,
} from "./model";
import {
  Action,
  About,
  Toggle,
  Dialog,
  Inspector,
  Palette,
  TemplateMenu,
  Swatch,
  tools,
  ArrowPanel,
} from "./ui";
import { Engine } from "./engine";
import { CounterPanel, PieceIcon } from "./counterPanel";
import { LensFilter } from "./lens";
import { SymbolPanel } from "./symbolPanel";
import mark from "./mark.svg";

type Panel = "更多" | "文件" | "底图" | "颜色" | "显示" | null;
type Modal =
  | "指南"
  | "原版"
  | "导出"
  | "关于"
  | "快捷键"
  | "数据"
  | "替换"
  | "错误"
  | null;
type Props = {
  scene: Scene;
  home: () => void;
  replace: (m: Model, path: string | null) => void;
};
export function Editor({ scene, home, replace }: Props) {
  const { m, bytes, prefs } = scene,
    w = m.w;
  const map = useRef<HTMLCanvasElement>(null),
    text = useRef<HTMLCanvasElement>(null),
    status = useRef<HTMLSpanElement>(null),
    zoom = useRef<HTMLSpanElement>(null),
    timer = useRef(0);
  const [e, setEngine] = useState<Engine>(),
    [panel, setPanel] = useState<Panel>(null),
    [modal, show] = useState<Modal>(null);
  const language = locale();
  useEffect(() => {
    if (e?.started) e.draw();
  }, [e, language]);
  const [editing, inspect] = useState(false),
    [preview, full] = useState(false),
    [message, note] = useState(""),
    [err, setErr] = useState(""),
    [path, setPath] = useState(scene.path);
  const [matte, setMatte] = useState(prefs.matte),
    [recent, setRecent] = useState(prefs.recent),
    [basis, setBasis] = useState(m.basis);
  const [whole, setWhole] = useState(true),
    [wide, setWide] = useState(false),
    [edge, setEdge] = useState("3840"),
    [cancelling, setCancelling] = useState(false),
    [transparent, setTransparent] = useState(false),
    [progress, progressTo] = useState(-1),
    [auto, setAuto] = useState(-1);
  const [exporting, setExporting] = useState(false);
  const [fatal, setFatal] = useState("");
  const [, tick] = useState(0),
    update = () => tick((n) => n + 1);
  const next = useRef<() => void>(() => {}),
    autoTask = useRef(Promise.resolve()),
    saving = useRef(false);
  const notice = (s: string) => {
    note(s);
    clearTimeout(timer.current);
    timer.current = window.setTimeout(() => note(""), 4800);
  };
  const report = (v: unknown) => {
    setErr(explanation(v));
    show("错误");
  };
  const close = () => {
    if (progress < 0) {
      show(null);
      setPanel(null);
    }
  };
  const toggle = (name: Panel) => setPanel((p) => (p === name ? null : name));
  useEffect(() => {
    let eng: Engine | undefined;
    try {
      eng = new Engine(map.current!, text.current!, m, bytes, {
        update,
        inspect: () => inspect(true),
        notice,
        progress: progressTo,
        hover: (s, z) => {
          if (status.current) status.current.textContent = s;
          if (zoom.current) zoom.current.textContent = z;
        },
      });
      setEngine(eng);
      if (scene.verification) {
        const engine = eng;
        void import("../tests/offline").then((t) => t.attach(engine));
      }
      if (
        /swiftshader|llvmpipe|basic render/i.test(
          String(
            eng.gpu.gl.getParameter(
              eng.gpu.gl.getExtension("WEBGL_debug_renderer_info")
                ?.UNMASKED_RENDERER_WEBGL || eng.gpu.gl.RENDERER,
            ),
          ),
        )
      )
        setMatte(true);
    } catch (ex) {
      setFatal(explanation(ex));
    }
    return () => {
      eng?.destroy();
      clearTimeout(timer.current);
    };
  }, []);
  useEffect(() => {
    if (!m.dirty) return;
    const id = window.setTimeout(() => {
      if (!m.dirty || saving.current || m.pending.size) return;
      const rev = m.revision,
        data = JSON.stringify(m.document("full"));
      autoTask.current = autoTask.current
        .then(() => invoke<void>("save_project", { path: null, data }))
        .then(() => setAuto(rev))
        .catch(() => notice("自动保存失败，请另存项目"));
    }, 1200);
    return () => clearTimeout(id);
  }, [m.revision, m.dirty]);
  async function discard() {
    await autoTask.current;
    await invoke("clear_recovery");
  }
  async function save(as = false) {
    if (saving.current || m.pending.size) return false;
    saving.current = true;
    setPanel(null);
    try {
      const dest =
        as || !path
          ? await invoke<string | null>("destination", {
              image: false,
              victoria: !!w.vic,
            })
          : path;
      if (!dest) return false;
      const rev = m.revision;
      await invoke("save_project", {
        path: dest,
        data: JSON.stringify(m.document("full")),
      });
      setPath(dest);
      setRecent((await info()).prefs.recent);
      if (rev === m.revision) {
        m.dirty = false;
        await discard();
        setAuto(-1);
      }
      update();
      notice(tr("项目已保存") + "　" + base(dest));
      return !m.dirty;
    } catch (v) {
      report(v);
      return false;
    } finally {
      saving.current = false;
    }
  }
  function confirm(go: () => void) {
    if (saving.current || progress >= 0) return;
    setPanel(null);
    e?.cancel();
    if (!m.dirty) {
      go();
      return;
    }
    next.current = go;
    show("替换");
  }
  function launch(i: number) {
    confirm(() => {
      replace(new Model(w, i, basis), null);
    });
  }
  async function open(recentIndex: number) {
    try {
      const o = await invoke<Opened | null>("open_project", {
        recent: recentIndex,
      });
      if (!o) return;
      const module = projectModule(o.doc);
      const model = Model.open(
        module === moduleOf(w) ? w : await module.open(),
        o.doc,
      );
      if (o.restored) model.dirty = true;
      replace(model, o.restored ? null : o.path);
    } catch (ex) {
      report(ex);
    }
  }
  const target = zipTarget(m);
  const [prepared, setPrepared] = useState<Preview>();
  async function prepareZip() {
    if (exporting) return;
    setPanel(null);
    setExporting(true);
    setPrepared(undefined);
    show("原版");
    try {
      setPrepared(await previewArchive(m));
    } catch (err) {
      report(err);
    } finally {
      setExporting(false);
    }
  }
  async function writeZip() {
    if (!prepared || exporting) return;
    setExporting(true);
    try {
      if (prepared.revision !== m.revision)
        throw Error("项目已更改，请重新预览。");
      const path = await saveArchive(prepared);
      if (path) {
        show(null);
        setPrepared(undefined);
        notice(tr("原版地图 ZIP 已导出") + "　" + path);
      }
    } catch (err) {
      report(err);
    } finally {
      setExporting(false);
    }
  }
  async function native() {
    if (exporting) return;
    setPanel(null);
    setExporting(true);
    try {
      const dest = await exportNative(m);
      if (dest)
        notice(
          tr("地图数据已导出") +
            "　" +
            dest.replace(/^\\\\\?\\(?=[A-Za-z]:)/, ""),
        );
    } catch (err) {
      report(err);
    } finally {
      setExporting(false);
    }
  }
  function history(redo = false) {
    if (e && !e.drag) {
      const change = (redo ? m.redo : m.undo).at(-1);
      const arrow = change?.arrow;
      e.symbols.reset();
      e.arrows.cancel();
      m.history(redo);
      if (e.placing && change?.counter)
        e.counters.reset(
          (redo ? change.counter.next : change.counter.old)?.id ?? 0,
        );
      if (arrow || change?.symbol || change?.counter) {
        if (change?.symbol && e.stamping)
          e.symbols.selected =
            (redo ? change.symbol.next : change.symbol.old)?.id ?? 0;
        e.invalidate();
        update();
      } else e.refresh();
    }
  }
  function edit(g: Group) {
    m.replace(g);
    e?.refresh();
  }
  function tool(t: Tool) {
    if (!e) return;
    e.cancel();
    e.arrows.cancel();
    e.symbols.reset();
    e.counters.reset();
    if (t === "兵棋") {
      inspect(false);
      e.counters.open();
    }
    if (t === "战斗图标") {
      inspect(false);
      if (m.view.symbols === false) {
        m.view.symbols = true;
        e.changed();
      }
    }
    if (t === "进攻线" || t === "防守线") {
      e.arrows.setDefense(t === "防守线");
      const layer = t === "防守线" ? "defenses" : "annotations";
      inspect(false);
      if (m.view[layer] === false) {
        m.view[layer] = true;
        e.changed();
      }
    }
    e.tool = t;
    e.cursor();
    setPanel(null);
    update();
  }
  function clean(value: boolean) {
    if (e) {
      e.preview = value;
      e.cancel();
      e.selected = e.hover = 0;
      e.invalidate();
    }
    full(value);
    setPanel(null);
  }
  const closeWindow = () =>
    confirm(() => getCurrentWindow().destroy().catch(report));
  const handlers = useRef({ closeWindow });
  handlers.current = { closeWindow };
  useEffect(() => {
    const future = getCurrentWindow().onCloseRequested((evt) => {
      evt.preventDefault();
      handlers.current.closeWindow();
    });
    return () => {
      void future.then((f) => f());
    };
  }, []);
  useEffect(() => {
    const key = (event: KeyboardEvent) => {
      if (
        !e ||
        event.isComposing ||
        event.keyCode === 229 ||
        document.querySelector("dialog[open] .countrySheet") ||
        modal ||
        progress >= 0
      )
        return;
      const el = event.target as HTMLElement;
      if (e.placing && !preview && event.key === "Escape" && !panel) {
        event.preventDefault();
        if (e.drag) e.cancel();
        else if (e.counters.editing?.id) e.counters.cancelForm();
        else tool("单点填色");
        return;
      }
      if (e.placing && e.counters.editing && el.closest(".pieceForm")) return;
      if (
        el.matches("input,textarea,select,[contenteditable]") &&
        !(
          event.key === "Escape" &&
          el.matches("input[type=checkbox],.arrowPanel input")
        )
      )
        return;
      const ctrl = event.ctrlKey || event.metaKey,
        k = event.key.toLowerCase();
      if (k === "escape") {
        if (e.drag) e.cancel();
        else if (preview) clean(false);
        else if (panel) setPanel(null);
        else if (e.stamping) tool("单点填色");
        else if (e.annotating && (e.arrows.drawing || e.arrows.line))
          e.arrows.cancel();
        else if (e.tool === "定位锚点") tool("添加文字");
        else if (editing) inspect(false);
        else {
          e.selected = 0;
          e.invalidate();
        }
        return;
      }
      if (ctrl && ["s", "o", "z", "y", "n"].includes(k)) {
        event.preventDefault();
        if (k === "s") void save(event.shiftKey);
        if (k === "o") confirm(() => open(-1));
        if (k === "z" || k === "y") history(k === "y" || event.shiftKey);
        if (k === "n") launch(0);
        return;
      }
      if (ctrl || event.altKey || e.drag) return;
      if (!preview && e.placing && k === "delete") {
        if (!e.counters.editing && !e.counters.pending) e.counters.remove();
        return;
      }
      if (
        !preview &&
        e.placing &&
        k === "enter" &&
        el === e.canvas &&
        e.counters.item &&
        !e.counters.editing
      ) {
        e.counters.open(e.counters.item);
        return;
      }
      if (!preview && e.stamping && k === "delete") {
        event.preventDefault();
        e.symbols.remove();
        return;
      }
      if (!preview && e.annotating) {
        if (k === "delete" && e.arrows.line) {
          event.preventDefault();
          e.arrows.remove();
          return;
        }
        if (k === "enter" && e.arrows.drawing && el.tagName !== "BUTTON") {
          event.preventDefault();
          e.arrows.finish();
          return;
        }
      }
      if (
        !preview &&
        el === e.canvas &&
        ["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", "Enter"].includes(
          event.key,
        )
      ) {
        event.preventDefault();
        e.navigate(event.key);
        return;
      }
      if (event.code === "Space") {
        // 让有键盘焦点的按钮仍可用空格激活，同时为按住空格后移入画布的拖动预留平移。
        if (el.tagName !== "BUTTON" || e.hover) event.preventDefault();
        e.space = true;
        e.cursor();
        e.invalidate();
        return;
      }
      if (k === "f") {
        event.preventDefault();
        clean(!preview);
      }
      if (k === "0") e.fit();
      if (k === "g" && !preview) {
        e.unit = units[(units.indexOf(e.unit) + 1) % units.length];
        e.invalidate();
        update();
      }
      if (!preview && k === "u") {
        tool("兵棋");
        return;
      }
      if (!preview)
        for (const [name, , letter] of tools)
          if (k === letter.toLowerCase()) tool(name);
    };
    const outside = (ev: PointerEvent) => {
      if (panel && !(ev.target as Element).closest(".popup-host"))
        setPanel(null);
    };
    window.addEventListener("keydown", key);
    window.addEventListener("pointerdown", outside, true);
    return () => {
      window.removeEventListener("keydown", key);
      window.removeEventListener("pointerdown", outside, true);
    };
  });
  async function png() {
    if (!e || !f || !validEdge) return;
    try {
      const missing = [
        ...new Set([...e.labels.values()].flatMap((l) => l.missing)),
      ];
      if (m.view.labels && missing.length)
        throw Error(
          tr("内置字体缺少以下字符，请修改文字") + "　" + missing.join("、"),
        );
      const dest = await invoke<string | null>("destination", {
        image: true,
        victoria: !!w.vic,
      });
      if (!dest) return;
      setCancelling(false);
      progressTo(0);
      const b = await e.export({
        frame: f,
        whole,
        wide,
        view: m.view,
        transparent,
      });
      await invoke("write_image", b);
      progressTo(-1);
      show(null);
      notice(tr("图像已导出") + "　" + dest);
    } catch (ex) {
      progressTo(-1);
      if (ex instanceof Error && ex.message === "已取消导出 PNG") {
        show(null);
        notice(ex.message);
        return;
      }
      report(ex);
    }
  }
  const nEdge = Number(edge);
  const validEdge = Number.isInteger(nEdge) && nEdge >= 256 && nEdge <= maxEdge;
  const f = e?.exportFrame(whole, validEdge ? nEdge : 3840, wide);
  const portrait = !!f && f.height > f.width;
  const previewHint = () => {
    clean(!preview);
    if (!preview) notice("按 Esc 退出预览");
  };
  if (fatal)
    return (
      <div className="center">
        <TriangleAlert />
        {tr(fatal)}
        <button onClick={home}>{tr("返回主页")}</button>
      </div>
    );
  return (
    <div
      className={
        "studio" + (matte ? " matte" : "") + (preview ? " preview" : "")
      }
    >
      <LensFilter />
      {!preview && (
        <>
          <header>
            <Action
              label="返回主页"
              go={() => {
                e?.cancel();
                confirm(home);
              }}
            >
              <House />
              {tr("返回主页")}
            </Action>
            <i className="divider" />
            <button
              className="brand"
              title={tr("关于 Edward Map Studio")}
              onClick={() => show("关于")}
            >
              <img src={mark} alt="" />
              Edward Map Studio
            </button>
            <i className="divider" />
            <div className="popup-host">
              <button
                className="document"
                aria-label={tr("项目菜单")}
                onClick={() => toggle("文件")}
              >
                <span>{base(path)}</span>
                <ChevronDown />
              </button>
              {panel === "文件" && (
                <div className="popover filemenu float">
                  <button aria-label={tr("新建项目")} onClick={() => launch(0)}>
                    <FilePlus2 />
                    {tr("新建项目")}
                    <small>Ctrl + N</small>
                  </button>
                  <button
                    aria-label={tr("打开项目")}
                    onClick={() => confirm(() => open(-1))}
                  >
                    <FolderOpen />
                    {tr("打开项目")}
                    <small>Ctrl + O</small>
                  </button>
                  <button aria-label={tr("另存为")} onClick={() => save(true)}>
                    <FilePenLine />
                    {tr("另存为")}
                    <small>Ctrl + Shift + S</small>
                  </button>
                  <button
                    aria-label={target.action}
                    onClick={prepareZip}
                    disabled={exporting}
                  >
                    <FileArchive />
                    {target.action}
                  </button>
                  <button
                    aria-label={tr("ZIP 使用指南")}
                    onClick={() => {
                      setPanel(null);
                      show("指南");
                    }}
                  >
                    <BookOpen />
                    {tr("ZIP 使用指南")}
                  </button>
                  <button
                    aria-label={tr("导出地图数据")}
                    disabled={exporting}
                    onClick={native}
                    title={tr("仅写入游戏可表示的领地归属。空白区域沿用原版。")}
                  >
                    <Database />
                    {tr("导出地图数据")}
                  </button>
                  <LanguagePicker />
                  {recent.length > 0 && (
                    <>
                      <div className="line" />
                      <small className="row">
                        <History />
                        {tr("最近项目")}
                      </small>
                      {recent.map((r, i) => (
                        <button
                          key={r}
                          title={r}
                          onClick={() => confirm(() => open(i))}
                        >
                          <span>{base(r)}</span>
                        </button>
                      ))}
                    </>
                  )}
                  <div className="line" />
                  <button
                    onClick={() => {
                      setPanel(null);
                      show("数据");
                    }}
                  >
                    <Database />
                    {tr("内置数据与字体")}
                  </button>
                  <button
                    onClick={() => {
                      setPanel(null);
                      show("关于");
                    }}
                  >
                    <Info />
                    {tr("关于")}
                  </button>
                  <button
                    onClick={() => {
                      setPanel(null);
                      show("快捷键");
                    }}
                  >
                    <Keyboard />
                    {tr("操作与快捷键")}
                  </button>
                </div>
              )}
            </div>
            <small>
              {m.dirty
                ? auto === m.revision
                  ? tr("已自动保存")
                  : tr("有未保存的更改")
                : path
                  ? tr("已保存")
                  : ""}
            </small>
            <div className="grow" />
            <Action label="全画布预览" go={previewHint} shortcut="F">
              <Maximize />
              {tr("预览")}
            </Action>
            <Action label="保存项目" go={() => save()} shortcut="Ctrl + S">
              <Save />
              {tr("保存")}
            </Action>
            <Action label="导出图像" style="primary" go={() => show("导出")}>
              <ImageDown />
              {tr("导出 PNG")}
            </Action>
          </header>
          <nav aria-label={tr("绘图工具")}>
            <div className="popup-host">
              <Action
                label="底图"
                go={() => toggle("底图")}
                selected={panel === "底图"}
              >
                <Layers />
                {tr("底图")}
                <ChevronDown />
              </Action>
              {panel === "底图" && (
                <TemplateMenu
                  m={m}
                  load={launch}
                  basis={basis}
                  setBasis={setBasis}
                />
              )}
            </div>
            <div className="seg units">
              {units.map((u) => (
                <Action
                  key={u}
                  label={u}
                  shortcut={
                    {
                      像素: "每次修改一个原图像素，放大可见网格",
                      省份: "包括同一编号的全部岛屿",
                      州: "同时修改这个州的所有陆地",
                    }[u]
                  }
                  selected={e?.unit === u}
                  go={() => {
                    if (e) {
                      e.cancel();
                      e.unit = u;
                      e.invalidate();
                      update();
                    }
                  }}
                >
                  {tr(u)}
                </Action>
              ))}
            </div>
            <i className="divider" />
            <div className="popup-host">
              <Action
                label="调色板"
                selected={panel === "颜色"}
                style="activeColor"
                go={() => toggle("颜色")}
              >
                <Swatch v={m.displayed.get(m.active)!.color} />
                <span>{m.group.name}</span>
                <ChevronDown />
              </Action>
              {panel === "颜色" && (
                <Palette
                  m={m}
                  key={m.active}
                  inspect={() => {
                    inspect(true);
                    setPanel(null);
                  }}
                  choose={(i) => {
                    m.active = i;
                    tool("单点填色");
                  }}
                  commit={(c, add) => {
                    if (add) {
                      m.add(c);
                      inspect(true);
                    } else m.replace({ ...m.group, color: c });
                    e?.refresh();
                    tool("单点填色");
                  }}
                />
              )}
            </div>
            <div
              className="tools paintTools row"
              role="group"
              aria-label={tr("涂色与文字")}
            >
              {tools.slice(0, 5).map(([name, Icon, k], i) => (
                <Action
                  key={name}
                  label={name}
                  style={i > 1 ? "optionalTool" : ""}
                  selected={e?.tool === name}
                  shortcut={k}
                  go={() => tool(name)}
                >
                  <Icon />
                  <span>{tr(name)}</span>
                </Action>
              ))}
              <div className="popup-host moreTools">
                <Action
                  label="更多绘图工具"
                  selected={
                    panel === "更多" ||
                    tools.slice(2, 5).some(([n]) => n === e?.tool)
                  }
                  go={() => toggle("更多")}
                >
                  <Ellipsis />
                </Action>
                {panel === "更多" && (
                  <div className="popover float extraTools">
                    {tools.slice(2, 5).map(([name, Icon, k]) => (
                      <Action
                        key={name}
                        label={name}
                        selected={e?.tool === name}
                        shortcut={k}
                        go={() => tool(name)}
                      >
                        <Icon />
                        {tr(name)}
                        <small>{k}</small>
                      </Action>
                    ))}
                  </div>
                )}
              </div>
            </div>
            <i className="divider" />
            <div
              className="tools mapTools row"
              role="group"
              aria-label={tr("线条与标注")}
            >
              {tools.slice(5).map(([name, Icon, k]) => (
                <Action
                  key={name}
                  label={name}
                  selected={e?.tool === name}
                  shortcut={k}
                  go={() => tool(name)}
                >
                  <Icon />
                  <span>{tr(name)}</span>
                </Action>
              ))}
              <Action
                label="兵棋"
                style="counterTool"
                selected={e?.placing}
                shortcut="U　编辑并放置兵棋"
                go={() => tool("兵棋")}
              >
                <PieceIcon />
                <span>{tr("兵棋")}</span>
              </Action>
            </div>
            <i className="divider" />
            <Action
              label="撤销"
              disabled={!m.undo.length}
              go={() => history()}
              shortcut="Ctrl + Z"
            >
              <Undo2 />
            </Action>
            <Action
              label="重做"
              disabled={!m.redo.length}
              go={() => history(true)}
              shortcut="Ctrl + Y"
            >
              <Redo2 />
            </Action>
            <div className="grow" />
            <div className="popup-host">
              <Action
                label="显示设置"
                selected={panel === "显示"}
                go={() => toggle("显示")}
              >
                <Settings2 />
              </Action>
              {panel === "显示" && (
                <div className="popover viewmenu float">
                  <h3>{tr("显示设置")}</h3>
                  {w.cityAtlas && (
                    <>
                      <div className="row between">
                        <span>{tr("城市标注")}</span>
                        <small>
                          {tr("{0}% 起可见小城市", detailZoom * 100)}
                        </small>
                      </div>
                      <div
                        className="seg cityModes"
                        role="group"
                        aria-label={tr("城市标注")}
                      >
                        {cityModes.map((cityMode) => {
                          const label =
                            cityMode === "关闭" && language === "en-US"
                              ? tr("不显示")
                              : tr(cityMode);
                          return (
                            <Action
                              key={cityMode}
                              label={label}
                              selected={m.view.cityMode === cityMode}
                              go={() => e?.citySettings({ cityMode })}
                            >
                              {label}
                            </Action>
                          );
                        })}
                      </div>
                      <div className="cityLanguages">
                        <span>{tr("城市名称语言")}</span>
                        <div
                          className="seg"
                          role="group"
                          aria-label={tr("城市名称语言")}
                        >
                          {cityLanguages.map((cityLanguage) => (
                            <Action
                              key={cityLanguage}
                              label={cityLanguage}
                              selected={m.view.cityLanguage === cityLanguage}
                              go={() => e?.citySettings({ cityLanguage })}
                            >
                              {tr(cityLanguage)}
                            </Action>
                          ))}
                        </div>
                      </div>
                      <div className="line" />
                    </>
                  )}
                  <div
                    className="layerGrid"
                    role="group"
                    aria-label={tr("地图图层")}
                  >
                    {(
                      [
                        "provinces",
                        "states",
                        "labels",
                        "annotations",
                        "defenses",
                        "symbols",
                        "counters",
                      ] as const
                    ).map((k, i) => (
                      <Toggle
                        key={k}
                        label={
                          [
                            "省界",
                            "州界",
                            "领地文字",
                            "显示进攻线",
                            "显示防守线",
                            "显示战斗图标",
                            "显示兵棋",
                          ][i]
                        }
                        on={m.view[k] !== false}
                        set={(v) => {
                          if (
                            !v &&
                            e &&
                            ((k === "annotations" && e.tool === "进攻线") ||
                              (k === "defenses" && e.tool === "防守线") ||
                              (k === "symbols" && e.stamping) ||
                              (k === "counters" && e.placing))
                          ) {
                            e.cancel();
                            e.arrows.cancel();
                            e.symbols.reset();
                            e.counters.reset();
                            e.tool = "单点填色";
                            e.cursor();
                          }
                          m.view[k] = v;
                          e?.changed();
                        }}
                      />
                    ))}
                  </div>
                  <div className="line" />
                  {w.vic?.canada && m.preset === 1 && (
                    <Toggle
                      label="加拿大开局色"
                      on={m.view.canadaTint !== false}
                      set={(v) => {
                        m.view.canadaTint = v;
                        e?.changed();
                        e?.reflow();
                      }}
                    />
                  )}
                  {(["ocean", "land"] as const).map((k, i) => (
                    <label className="row between" key={k}>
                      {i ? tr("空白陆地") : tr("海洋背景")}
                      <input
                        type="color"
                        value={m.view[k]}
                        onChange={(ev) => {
                          m.view[k] = ev.target.value;
                          e?.changed();
                        }}
                      />
                    </label>
                  ))}
                  <Toggle
                    label="减少透明效果"
                    on={matte}
                    set={(value) => {
                      setMatte(value);
                      prefs.matte = value;
                      void invoke("matte", { value }).catch(report);
                    }}
                  />
                </div>
              )}
            </div>
            <Action
              label="领地与文字"
              selected={editing}
              go={() => inspect(!editing)}
            >
              <PanelRight />
            </Action>
          </nav>
        </>
      )}
      <div className="surface">
        <section className="stage">
          <canvas
            ref={map}
            tabIndex={0}
            aria-label={tr("政治地图画布")}
            className="world"
          />
          <canvas ref={text} className="type" aria-hidden="true" />
          {!preview && e?.annotating && <ArrowPanel engine={e} />}
          {!preview && e?.stamping && <SymbolPanel engine={e} />}
          {!preview && e?.placing && (
            <CounterPanel engine={e} exit={() => tool("单点填色")} />
          )}
          {preview ? (
            <button className="exitPreview float" onClick={() => clean(false)}>
              <Minimize />
              {tr("退出预览")}
            </button>
          ) : (
            <div className="zoom float">
              <Action label="缩小" go={() => e?.zoom(0.8)}>
                <Minus />
              </Action>
              <span ref={zoom}>100%</span>
              <Action label="放大" go={() => e?.zoom(1.25)}>
                <Plus />
              </Action>
              <i className="divider" />
              <Action label="适应全图" go={() => e?.fit()} shortcut="0">
                <Scan />
              </Action>
            </div>
          )}
          {message && (
            <div className="toast" role="status">
              {tr(message)}
            </div>
          )}
        </section>
        {editing && e && !preview && (
          <Inspector
            key={m.active}
            engine={e}
            close={() => inspect(false)}
            choose={() => setPanel("颜色")}
            edit={edit}
          />
        )}
      </div>
      {!preview && (
        <footer>
          <MapIcon />
          <span>
            {m.start
              ? dateName(m.start.date) + " · " + tr(m.basis)
              : tr(moduleOf(w).pack.presets[0])}
          </span>
          <i className="divider" />
          <span ref={status} />
          <div className="grow" />
          {e && e.rev !== e.ready && <small>{tr("正在排版…")}</small>}
          <button
            onClick={() => show("数据")}
            title={tr("查看地图版本与内容配置")}
          >
            <Info />
            {tr(moduleOf(w).title)}　{tr("·　内置地图")}
          </button>
        </footer>
      )}
      {modal === "替换" && (
        <Dialog title="保存当前修改？" close={close}>
          <p>
            {tr(
              "继续前可以将当前地图保存为项目。选择「放弃修改」会丢弃尚未保存的内容。",
            )}
          </p>
          <div className="row end">
            <button onClick={close}>{tr("取消")}</button>
            <button
              onClick={() =>
                discard()
                  .then(() => {
                    close();
                    next.current();
                  })
                  .catch(report)
              }
            >
              {tr("放弃修改")}
            </button>
            <button
              className="primary"
              onClick={async () => {
                if (await save()) {
                  close();
                  next.current();
                }
              }}
            >
              {tr("保存并继续")}
            </button>
          </div>
        </Dialog>
      )}
      {modal === "错误" && (
        <Dialog title="操作未完成" close={close}>
          <p className="warning">{tr(err)}</p>
          <div className="row end">
            <button className="primary" onClick={close}>
              {tr("返回")}
            </button>
          </div>
        </Dialog>
      )}
      {modal === "关于" && <About close={close} />}
      {modal === "快捷键" && <Shortcuts close={close} />}
      {modal === "数据" && <MapDetails model={m} close={close} />}
      {modal === "指南" && (
        <Dialog title="ZIP 使用指南" close={close}>
          <ZipGuide model={m} />
          <div className="row end">
            <button onClick={close}>{tr("返回编辑")}</button>
            <button className="primary" onClick={prepareZip}>
              {tr("预览导出")}
            </button>
          </div>
        </Dialog>
      )}
      {modal === "原版" && (
        <ZipPreview
          target={target}
          prepared={prepared}
          exporting={exporting}
          close={close}
          guide={() => show("指南")}
          save={writeZip}
        />
      )}
      {modal === "导出" && (
        <Dialog title="导出 PNG" close={progress < 0 ? close : undefined}>
          <fieldset disabled={progress >= 0}>
            <div className="seg wide">
              {["完整世界", "当前视图", "当前视图 16∶9"].map((v, i) => (
                <Action
                  key={v}
                  label={v}
                  selected={i === (whole ? 0 : wide ? 2 : 1)}
                  go={() => {
                    setWhole(i === 0);
                    setWide(i === 2);
                  }}
                >
                  {tr(v)}
                </Action>
              ))}
            </div>
            <div className="row pair">
              <label>
                {portrait ? tr("高度（像素）") : tr("宽度（像素）")}
                <input
                  type="number"
                  value={edge}
                  min={256}
                  max={maxEdge}
                  aria-invalid={!validEdge}
                  onChange={(ev) => setEdge(ev.target.value)}
                />
              </label>
              <label>
                {portrait ? tr("宽度（按比例）") : tr("高度（按比例）")}
                <input
                  readOnly
                  value={validEdge && f ? (portrait ? f.width : f.height) : ""}
                />
              </label>
            </div>
            <div className="row pngSizes">
              {[
                ...new Set([
                  1920,
                  3840,
                  w.w,
                  Math.min(maxEdge, w.w * 2),
                  maxEdge,
                ]),
              ].map((n) => (
                <button
                  key={n}
                  className={nEdge === n ? "primary" : "outline"}
                  onClick={() => setEdge(String(n))}
                  title={tr("长边 {0} 像素", n.toLocaleString(language))}
                >
                  {n === 3840
                    ? "4K"
                    : n === maxEdge
                      ? "16K"
                      : n.toLocaleString(language)}
                </button>
              ))}
            </div>
            {validEdge && f ? (
              <div className="pngDim">
                <strong>
                  {f.width.toLocaleString(language)} ×{" "}
                  {f.height.toLocaleString(language)} {tr("像素单位")}
                </strong>
                <small>
                  {wide
                    ? tr("以当前视图中心裁切，保留原比例")
                    : tr("按原比例输出，长边最多 15,360 像素")}
                </small>
              </div>
            ) : (
              <small role="alert">
                {tr("请输入 256 至 15,360 之间的整数，图片将按原尺寸生成。")}
              </small>
            )}
            <Toggle
              label="透明背景（海洋与湖泊）"
              on={transparent}
              set={setTransparent}
            />
            <small>
              {m.view.cityMode === "关闭"
                ? tr("城市标注已关闭。")
                : tr("城市标注将使用{0}，", tr(m.view.cityLanguage)) +
                  (whole ||
                  m.view.zoom < detailZoom ||
                  m.view.cityMode === "仅大城市"
                    ? tr("仅显示大城市。")
                    : tr("同时显示大城市和小城市。"))}
              {tr(
                "沿用当前边界、领地文字、进攻线、防守线、战斗图标和兵棋设置，隐藏选区和控制点。",
              )}
            </small>
          </fieldset>
          {progress >= 0 ? (
            <>
              <progress value={progress} max="100" />
              <div className="row">
                <span role="status">
                  {progress === 100
                    ? tr("正在保存 PNG")
                    : cancelling
                      ? tr("正在取消导出")
                      : tr("正在导出 PNG")}
                  　{progress}%
                </span>
                <button
                  style={{ marginLeft: "auto" }}
                  disabled={progress === 100 || cancelling}
                  className="outline"
                  onClick={() => {
                    setCancelling(true);
                    e?.cancelExport();
                  }}
                >
                  {tr("取消导出")}
                </button>
              </div>
            </>
          ) : (
            <div className="row end">
              <button onClick={close}>{tr("取消")}</button>
              <button
                className="primary"
                disabled={!validEdge || !e || e.rev !== e.ready}
                onClick={png}
              >
                <ImageDown />
                {tr("选择位置并导出")}
              </button>
            </div>
          )}
        </Dialog>
      )}
    </div>
  );
}
