import { useMemo, useState, useRef } from "react";
import { Check, FileUp, ImagePlus, Trash2 } from "lucide-react";
import { tr } from "./i18n";
import type { Model, Group } from "./model";
import { cityName } from "./cities";
import { codeIssue, countryIssue } from "./modules/customCountries";
import {
  ideologies,
  tiers,
  profileIssue,
  importProfile,
  type Profile,
} from "./modules/countryProfile";
import {
  previewImage,
  readImage,
  type ImageKind,
} from "./modules/countryMedia";

export function Thumbnail({ kind, data }: { kind: ImageKind; data: string }) {
  const src = useMemo(() => previewImage(kind, data), [kind, data]);
  return (
    <img
      alt={tr(kind === "flag" ? "国旗" : "领导人画像")}
      src={src}
      className={kind}
    />
  );
}

function ownedLand(m: Model, id: number) {
  const { w } = m;
  const cities = new Map<number, string>();
  for (const c of w.cityAtlas?.cities ?? []) {
    if (!cities.has(c.province) || c.id.endsWith("-city"))
      cities.set(c.province, cityName(c, m.preset, m.view.cityLanguage));
  }
  const places = new Map<number, string>();
  for (const [province, blocks] of m.parts) {
    if (blocks.every((b) => m.fill[b] === id))
      places.set(province, cities.get(province) ?? "");
  }
  return new Map(
    [...places].sort(
      ([, a], [, b]) => Number(!!b) - Number(!!a) || a.localeCompare(b, "zh"),
    ),
  );
}

export function CountryEditor({
  m,
  g,
  edit,
  close,
}: {
  m: Model;
  g: Group;
  edit: (g: Group) => void;
  close: () => void;
}) {
  const { w } = m;
  const vic = !!w.vic;
  const [tab, setTab] = useState(0);
  const [code, setCode] = useState(g.customTag ?? "");
  const [name, setName] = useState(
    g.name === tr("领地 {0}", g.id) ? "" : g.name,
  );
  const [profile, setProfile] = useState<Profile>(g.profile ?? {});
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState("");
  const [imported, setImported] = useState(false);
  const json = useRef<HTMLInputElement>(null);
  const land = useMemo(() => ownedLand(m, g.id), [m, g.id]);
  const issue =
    countryIssue(m, g.id, code, name.trim()) || profileIssue(w, profile);
  const conflict = code.length >= 3 && codeIssue(m, g.id, code);
  const offMap = profile.capital && !land.has(profile.capital);
  const hint = conflict || (code.length === 3 && name.trim() ? issue : "");
  function update(patch: Profile) {
    setProblem("");
    setImported(false);
    setProfile((old) => ({ ...old, ...patch }));
  }
  async function upload(file: File, kind: ImageKind | "json") {
    setBusy(true);
    setProblem("");
    setImported(false);
    try {
      if (kind === "json") {
        if (file.size > 2 * 1024 * 1024)
          throw Error(tr("国家资料文件不能超过 2 MB。"));
        setProfile(importProfile(w, await file.text(), profile));
        setImported(true);
      } else update({ [kind]: await readImage(kind, file) });
    } catch (e) {
      setProblem(
        e instanceof SyntaxError
          ? tr("国家资料格式无效，请按示例检查字段。")
          : e instanceof Error && !(e instanceof DOMException)
            ? e.message
            : tr("图片数据无效。"),
      );
    } finally {
      setBusy(false);
    }
  }
  function image(kind: ImageKind) {
    const title = tr(kind === "flag" ? "上传国旗" : "上传画像");
    const data = profile[kind];
    return (
      <div className={"mediaInput " + kind}>
        <label className="mediaPick" title={title}>
          {data ? <Thumbnail kind={kind} data={data} /> : <ImagePlus />}
          <span>{title}</span>
          <input
            type="file"
            aria-label={title}
            disabled={busy}
            accept="image/png,image/jpeg,image/webp"
            onChange={(e) => {
              const file = e.target.files?.[0];
              e.target.value = "";
              if (file) void upload(file, kind);
            }}
          />
        </label>
        {data && (
          <button
            type="button"
            className="removeMedia"
            aria-label={tr(kind === "flag" ? "移除国旗" : "移除画像")}
            onClick={() => update({ [kind]: undefined })}
          >
            <Trash2 />
          </button>
        )}
      </div>
    );
  }
  function percent(
    field: "stability" | "support",
    title: string,
    initial: number,
  ) {
    return (
      <label>
        {tr(title)}
        <input
          type="number"
          min={0}
          max={100}
          value={profile[field] ?? initial}
          onChange={(e) => update({ [field]: Number(e.target.value) })}
        />
      </label>
    );
  }
  const sample = vic
    ? {
        capital: "xD080A0",
        tier: "kingdom",
        technology: 3,
        leader: "林清川",
        birthYear: 1798,
      }
    : {
        capital: 9575,
        city: "新莱茵城",
        ideology: "democratic",
        stability: 72,
        support: 51,
        leader: "林清川",
      };
  return (
    <form
      className="countrySheet"
      onKeyDown={(ev) => ev.stopPropagation()}
      onSubmit={(ev) => {
        ev.preventDefault();
        if (busy || issue || offMap) return;
        const text = name.trim();
        const sync = !g.label.text || g.label.text === g.name;
        edit({
          ...g,
          nativeTag: undefined,
          customTag: code,
          name: text,
          profile: Object.values(profile).some(
            (v) => v !== undefined && v !== "",
          )
            ? profile
            : undefined,
          label: sync ? { ...g.label, text } : g.label,
        });
        close();
      }}
    >
      <div className="countryHeading">
        {image("flag")}
        <div>
          <div className="countryFields">
            <label>
              {tr("新代码")}
              <input
                autoFocus
                type="text"
                placeholder="QZX"
                value={code}
                spellCheck={false}
                onChange={(e) => setCode(e.target.value.trim().toUpperCase())}
                aria-invalid={!!conflict}
              />
            </label>
            <label>
              {tr("中文国名")}
              <input
                type="text"
                placeholder={tr("例如，云海共和国")}
                value={name}
                onChange={(e) => setName(e.target.value)}
              />
            </label>
          </div>
          <small>{tr("代码为三位大写英文字母或数字，首位须为字母。")}</small>
        </div>
      </div>
      <div className="seg countryTabs">
        {["首都与开局", "领导人", "导入资料"].map((s, i) => (
          <button
            type="button"
            key={s}
            aria-pressed={tab === i}
            onClick={() => setTab(i)}
          >
            {tr(s)}
          </button>
        ))}
      </div>
      {tab === 0 && (
        <div className="nationGrid">
          <label>
            {tr("首都城市")}
            <select
              aria-label={tr("首都城市")}
              value={profile.capital ?? 0}
              onChange={(e) =>
                update({
                  capital: Number(e.target.value) || undefined,
                  city: undefined,
                })
              }
            >
              <option value="0">{tr("自动选择首都州")}</option>
              {offMap ? (
                <option value={profile.capital}>{tr("已失去该省份")}</option>
              ) : null}
              {[...land].map(([p, city]) => (
                <option key={p} value={p}>
                  {city || w.states[w.state[p]].name}　{w.vic?.ids[p] ?? p}
                </option>
              ))}
            </select>
          </label>
          <label>
            {tr("首都名称")}
            <input
              disabled={!profile.capital}
              type="text"
              placeholder={
                profile.capital
                  ? land.get(profile.capital) || tr("可选")
                  : tr("先选首都城市")
              }
              value={profile.city ?? ""}
              onChange={(e) => update({ city: e.target.value })}
            />
          </label>
          <small className="wide">
            {!land.size
              ? tr("可先创建国家，给它分配完整省份后再回来指定首都。")
              : tr(
                  vic
                    ? "游戏按州设置首都。自填城市名显示在编辑器和 PNG 中。"
                    : "游戏按州设置首都，州内的首都图标由游戏定位。",
                )}
          </small>
          {vic ? (
            <>
              <label>
                {tr("国家等级")}
                <select
                  value={profile.tier ?? "grand_principality"}
                  onChange={(e) =>
                    update({ tier: e.target.value as Profile["tier"] })
                  }
                >
                  {Object.entries(tiers).map(([k, v]) => (
                    <option key={k} value={k}>
                      {tr(v)}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                {tr("初始科技等级")}
                <select
                  value={profile.technology ?? 2}
                  onChange={(e) =>
                    update({ technology: Number(e.target.value) })
                  }
                >
                  {[1, 2, 3, 4, 5, 6, 7].map((n) => (
                    <option key={n}>{n}</option>
                  ))}
                </select>
              </label>
              <label>
                {tr("国际承认")}
                <select
                  value={profile.recognized === false ? "no" : "yes"}
                  onChange={(e) =>
                    update({ recognized: e.target.value === "yes" })
                  }
                >
                  <option value="yes">{tr("已承认")}</option>
                  <option value="no">{tr("未承认")}</option>
                </select>
              </label>
              <small>{tr("主要文化沿用首都州内提供省份最多的原属国。")}</small>
            </>
          ) : (
            <>
              <label className="wide">
                {tr("执政党意识形态")}
                <select
                  value={profile.ideology ?? "neutrality"}
                  onChange={(e) =>
                    update({ ideology: e.target.value as Profile["ideology"] })
                  }
                >
                  {Object.entries(ideologies).map(([k, v]) => (
                    <option key={k} value={k}>
                      {tr(v)}
                    </option>
                  ))}
                </select>
              </label>
              {percent("stability", "稳定度 (%)", 60)}
              {percent("support", "战争支持度 (%)", 30)}
              <small className="wide">
                {tr("使用游戏默认国策树。国旗留空时按领地颜色生成。")}
              </small>
            </>
          )}
        </div>
      )}
      {tab === 1 && (
        <div className="leaderCard">
          {image("portrait")}
          <div className="nationGrid">
            <label className="wide">
              {tr("领导人姓名")}
              <input
                type="text"
                placeholder={tr("留空由游戏生成")}
                value={profile.leader ?? ""}
                onChange={(e) => update({ leader: e.target.value })}
              />
            </label>
            <label>
              {tr("性别")}
              <select
                value={profile.female ? "f" : "m"}
                onChange={(e) => update({ female: e.target.value === "f" })}
              >
                <option value="m">{tr("男")}</option>
                <option value="f">{tr("女")}</option>
              </select>
            </label>
            {vic && (
              <label>
                {tr("出生年份")}
                <input
                  type="number"
                  min="1746"
                  max="1818"
                  value={profile.birthYear ?? 1796}
                  onChange={(e) =>
                    update({ birthYear: Number(e.target.value) })
                  }
                />
              </label>
            )}
            <label className="wide">
              {tr("人物简介")}
              <textarea
                rows={3}
                maxLength={320}
                value={profile.biography ?? ""}
                onChange={(e) => update({ biography: e.target.value })}
              />
            </label>
            <small className="wide">
              {tr(
                vic
                  ? "游戏按人物资料生成三维角色。画像与简介只保存在工程里。"
                  : "画像居中裁切为 156 × 210 像素，姓名和简介会写入 ZIP。",
              )}
            </small>
          </div>
        </div>
      )}
      {tab === 2 && (
        <div className="dataUpload">
          <p>
            {tr(
              "导入 UTF-8 编码的 JSON 文件，只更新列出的字段。修改示例中的省份编号，确保它属于本国。",
            )}
          </p>
          <pre>{JSON.stringify(sample, null, 2)}</pre>
          <input
            ref={json}
            hidden
            aria-label={tr("国家资料文件")}
            type="file"
            accept=".json,application/json"
            onChange={(e) => {
              const file = e.target.files?.[0];
              e.target.value = "";
              if (file) void upload(file, "json");
            }}
          />
          <button
            type="button"
            className="outline"
            disabled={busy}
            onClick={() => json.current?.click()}
          >
            <FileUp />
            {tr("导入 JSON")}
          </button>
          {imported && (
            <small role="status">{tr("已导入，请核对后保存。")}</small>
          )}
        </div>
      )}
      {problem || hint || offMap ? (
        <p className="warning" role="alert">
          {problem || hint || tr("选定的首都已不属于本国，请重新选择。")}
        </p>
      ) : null}
      <div className="row end">
        <button type="button" onClick={close}>
          {tr("取消")}
        </button>
        <button
          type="submit"
          disabled={busy || !!issue || !!offMap}
          className="primary"
        >
          <Check />
          {tr(g.customTag ? "保存修改" : "创建国家")}
        </button>
      </div>
    </form>
  );
}
