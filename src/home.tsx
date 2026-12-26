import { useSyncExternalStore } from "react";
import { tr, locale, setLocale, subscribe } from "./i18n";
import { ThemeToggle, applyTheme } from "./theme";
import { LanguagePicker } from "./i18n/LanguagePicker";
import { LensFilter } from "./lens";
import { lazy, Suspense, useEffect, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import {
  ArrowRight,
  Check,
  FolderOpen,
  Globe2,
  History,
  Info,
  RotateCcw,
  FileText,
  LoaderCircle,
} from "lucide-react";
import { Model, type World } from "./model";
import { available, bundled, projectModule } from "./modules/catalog";
import {
  base,
  info,
  explanation,
  type Init,
  type Scene,
  type Opened,
} from "./session";
import { About } from "./ui";
import mark from "./mark.svg";
const Editor = lazy(() => import("./app").then((m) => ({ default: m.Editor })));
const repair =
  "内置资源无法加载，请重新运行 Edward Map Studio 1.1.5 安装程序。";
async function prepare() {
  const [settings, bytes, art] = await Promise.all([
    info().then((init) => {
      applyTheme(!!init.prefs.dark);
      return init;
    }),
    bundled("serif.ttf"),
    Promise.all(available.map((m) => bundled(m.pack.art))),
  ]);
  setLocale(settings.prefs.language);
  const face = await new FontFace("EdwardSerif", bytes).load();
  document.fonts.add(face);
  await document.fonts.ready;
  document.documentElement.classList.add("loaded");
  const urls = await Promise.all(
    art.map(async (data) => {
      const url = URL.createObjectURL(new Blob([data], { type: "image/png" }));
      const img = new Image();
      img.src = url;
      await img.decode();
      return url;
    }),
  );
  return { settings, bytes, urls };
}
function Atlas({ url }: { url: string }) {
  return (
    <div className="atlas" aria-hidden="true">
      <img src={url} alt="" />
    </div>
  );
}
export function App() {
  useSyncExternalStore(subscribe, locale);
  const [chosen, chooseModule] = useState("");
  const [init, setInit] = useState<Init>(),
    [bytes, setBytes] = useState<ArrayBuffer>(),
    [urls, setUrls] = useState<string[]>([]),
    [scene, setScene] = useState<Scene>(),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [about, showAbout] = useState(false),
    [id, key] = useState(0);
  const worlds = useRef(new Map<string, World>());
  useEffect(() => {
    let art: string[] | undefined;
    prepare()
      .then((s) => {
        art = s.urls;
        setUrls(s.urls);
        setBytes(s.bytes);
        setInit(s.settings);
        if (s.settings.verification)
          void import("../tests/offline").then((t) => t.verify());
      })
      .catch(() => setError(repair));
    return () => {
      art?.forEach((x) => URL.revokeObjectURL(x));
    };
  }, []);
  const home = () => {
    setScene(undefined);
    setError("");
    void info()
      .then(setInit)
      .catch((e) => setError(explanation(e)));
  };
  async function enter(module: (typeof available)[number], recent?: number) {
    if (!init || !bytes || busy) return;
    chooseModule(recent === undefined ? module.id : "");
    setBusy(true);
    setError("");
    try {
      let doc: Opened | null = null;
      if (recent !== undefined) {
        doc = await invoke<Opened | null>("open_project", { recent });
        if (!doc) return;
        module = projectModule(doc.doc);
      }
      if (!worlds.current.has(module.id)) worlds.current.clear();
      const w = worlds.current.get(module.id) ?? (await module.open());
      worlds.current.set(module.id, w);
      const model = doc ? Model.open(w, doc.doc) : new Model(w);
      if (init.recovery && recent !== -2) await invoke("preserve_recovery");
      if (doc && (doc.restored || !doc.path)) model.dirty = true;
      const { prefs } = await info();
      key((x) => x + 1);
      setScene({
        verification: init.verification,
        m: model,
        bytes,
        prefs,
        path: doc?.restored ? null : (doc?.path ?? null),
      });
    } catch (e) {
      setError(explanation(e));
    } finally {
      setBusy(false);
    }
  }
  if (!init || !bytes)
    return error ? (
      <div className="center">
        <p className="warning" role="alert">
          {tr(error)}
        </p>
      </div>
    ) : (
      <div className="center">
        <LoaderCircle className="spin" />
      </div>
    );
  if (scene)
    return (
      <Suspense fallback={<div className="center">{tr("正在打开地图…")}</div>}>
        <Editor
          key={id}
          scene={scene}
          home={home}
          replace={(m, path) => {
            worlds.current.clear();
            worlds.current.set(m.w.vic ? "vic3" : "hoi4", m.w);
            setScene({ ...scene, m, path });
            key((x) => x + 1);
          }}
        />
      </Suspense>
    );
  return (
    <main className={"home" + (init.prefs.matte ? " matte" : "")}>
      <LensFilter />
      <div className="mast">
        <div className="homeBrand">
          <img src={mark} alt="" />
          Edward Map Studio
        </div>
        <ThemeToggle />
        <LanguagePicker />
        <button onClick={() => showAbout(true)}>
          <Info />
          {tr("关于")}
        </button>
      </div>
      <section className="workspace">
        <div className="workspaceHead">
          <h1>{tr("地图工作区")}</h1>
          <button
            className="outline"
            disabled={busy}
            onClick={() => enter(available[0], -1)}
          >
            <FolderOpen />
            {tr("打开项目")}
          </button>
        </div>
        <div className="modules">
          {available.map((mod, i) => (
            <button
              key={mod.id}
              className="moduleCard"
              data-chosen={busy && chosen === mod.id}
              disabled={busy}
              aria-label={tr("{0}，打开地图编辑器", tr(mod.title))}
              onClick={() => enter(mod)}
            >
              <Atlas url={urls[i]} />
              <span className="homeLens" aria-hidden="true">
                <Check />
                {tr("已选择")}
              </span>
              <div className="moduleText">
                <div className="eyebrow">
                  <Globe2 />
                  {tr("世界地图")} <i /> {mod.pack.version}
                </div>
                <h2>{tr(mod.title)}</h2>
                <div className="years">
                  {mod.pack.presets.map((p) => (
                    <span key={p}>{tr(p)}</span>
                  ))}
                </div>
                <span className="enter">
                  {busy && chosen === mod.id
                    ? tr("正在打开地图…")
                    : tr("打开地图编辑器")}
                  {busy && chosen === mod.id ? (
                    <LoaderCircle className="spin" />
                  ) : (
                    <ArrowRight />
                  )}
                </span>
              </div>
            </button>
          ))}
        </div>
        {error && (
          <div role="alert" className="warning">
            {tr(error)}
          </div>
        )}
        {init.recovery && (
          <div className="resume">
            <RotateCcw />
            <div className="grow">
              {tr("上次的自动保存可恢复")}{" "}
              <small>{tr("恢复为未命名项目，保留原文件")}</small>
            </div>
            <button disabled={busy} onClick={() => enter(available[0], -2)}>
              {tr("恢复项目")}
            </button>
          </div>
        )}
        <div className="recentTitle">
          <h3>
            <History />
            {tr("最近项目")}
          </h3>
          <i className="recentLine" />
        </div>
        {init.prefs.recent.length ? (
          init.prefs.recent.map((r, i) => (
            <button
              className="recentEntry"
              key={r}
              title={r}
              disabled={busy}
              onClick={() => enter(available[0], i)}
            >
              <FileText />
              {base(r)}
              <small>{r}</small>
              <ArrowRight />
            </button>
          ))
        ) : (
          <p className="empty">{tr("保存或打开的地图项目会显示在这里。")}</p>
        )}
      </section>
      <div className="imprint">Edward Map Studio　·　1.1.5</div>
      {about && <About close={() => showAbout(false)} />}
    </main>
  );
}
