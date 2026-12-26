import { tr } from "../i18n";
import type { Model } from "../model";
import { blocks, body, stateHistory } from "./jomini";
import { victoriaFiles, type VictoriaSource } from "./vicExport";
import { historyPath, setup, spliceText, validateSetup } from "./vicSetup";
import { countryNotes, newCountries } from "./customCountries";
import { textures } from "./countryMedia";
import { victoriaCountries } from "./countryFiles";
import { zipSync, unzipSync } from "fflate";
type Files = Record<string, string>;
type Baseline = VictoriaSource & {
  files: Files;
  digests: Files;
  revision: string;
  config: Model["w"]["config"];
  dyn: Files;
};
type Allocation = { owners: string[]; changed: Set<number> };
const fail = (s: string): never => {
  throw Error(s);
};
const utf8 = new TextEncoder();
const decode = (bytes: Uint8Array) =>
  new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes);
export async function sha(b: string | Uint8Array) {
  const data = typeof b === "string" ? utf8.encode(b) : b;
  const h = await crypto.subtle.digest("SHA-256", new Uint8Array(data));
  return Array.from(new Uint8Array(h), (x) =>
    x.toString(16).padStart(2, "0"),
  ).join("");
}
function writeNames(files: Files, edited: Map<string, string>) {
  for (const [file, txt] of Object.entries(files)) {
    if (!file.includes("/localization/")) continue;
    let next = txt;
    for (const [key, name] of edited) {
      if (
        !name.trim() ||
        name.length > 120 ||
        /["\\$#@\[\]\u0000-\u001f\u007f\uFEFF]/u.test(name)
      )
        fail(tr("国家名称含有游戏脚本符号，请先修改「领地名称」。"));
      let found = 0;
      next = next.replace(
        new RegExp("^([ \\t]*" + key + ':\\d*[ \\t]*")[^"\\r\\n]*(".*)$', "gm"),
        (_, a, b) => {
          found++;
          return a + name + b;
        },
      );
      if (found !== 1)
        fail(
          tr("无法唯一定位 ") +
            key +
            tr(" 的本地化名称。请恢复原名，或仅编辑地图文字。"),
        );
    }
    files[file] = next;
  }
}
function countries(
  m: Model,
  base: Baseline,
  capitals: Map<string, string>,
  notes: string[],
  retired: Set<string>,
) {
  const changes = new Map<string, string>(),
    names = new Map<string, string>(),
    colors = new Map<string, string>();
  const w = m.w,
    world = base.files;
  for (const g of m.groups.values()) {
    const c = w.countries[g.tag];
    if (!g.tag || !c || retired.has(g.tag)) continue;
    const initialName = m.defaultCountryName(g.tag);
    if (g.name !== initialName) {
      const key = base.dyn[g.tag] || g.tag;
      names.set(key, g.name);
      notes.push(
        tr("名称　") +
          g.tag +
          "　" +
          initialName +
          " → " +
          g.name +
          tr("（中英文开局词条 ") +
          key +
          "）",
      );
    }
    if (g.color.toLowerCase() !== c.color.toLowerCase()) {
      const rel = w.vic!.subjects[g.tag];
      colors.set(g.tag, g.color);
      notes.push(
        tr("国家色　") +
          g.tag +
          "　" +
          c.color +
          " → " +
          g.color +
          (rel?.sharesColor
            ? tr("（原版随 ") + rel.overlord + tr("，此处只改独立色）")
            : ""),
      );
    }
  }
  const result: Files = {};
  const named: Files = { JAP: "tokugawa_green", KOR: "joseon_blue" };
  for (const [file, txt] of Object.entries(world)) {
    if (file.includes("/localization/") && names.size) result[file] = txt;
    if (!file.includes("/country_definitions/")) continue;
    const patches: [number, number, string][] = [];
    for (const b of blocks(txt)) {
      const tag = b.key,
        color = colors.get(tag),
        capital = capitals.get(tag);
      if (!color && !capital) continue;
      if (changes.has(tag)) fail(tr("重复国家定义 ") + tag);
      let entry = txt.slice(b.start, b.end);
      if (color) {
        const rgb = [1, 3, 5].map((i) => parseInt(color.slice(i, i + 2), 16));
        let found = 0;
        entry = entry.replace(
          /^[ \t]*color\s*=\s*(?:hsv360|hsv|rgb)?\s*\{[^}]+\}/gm,
          () => {
            found++;
            return "\tcolor = { " + rgb.join(" ") + " }";
          },
        );
        if (found !== 1) fail(tr("无法写入国家色 ") + tag);
        if (named[tag]) {
          const f = "game/common/named_colors/00_country_colors.txt",
            src = result[f] ?? world[f];
          const modified = src.replace(
            new RegExp("(\\b" + named[tag] + "\\s*=\\s*rgb\\s*)\\{[^}]+\\}"),
            (_, p) =>
              p + "{ " + rgb.map((v) => (v / 255).toFixed(7)).join(" ") + " }",
          );
          if (modified === src) fail(tr("找不到开局动态色 ") + tag);
          result[f] = modified;
        }
      }
      if (capital) {
        entry = entry.replace(
          /^([ \t]*capital\s*=\s*)"?STATE_\w+"?/m,
          "$1" + capital,
        );
        if (!new RegExp("\\bcapital\\s*=\\s*" + capital + "\\b").test(entry))
          fail(tr("无法重设首都 ") + tag);
        notes.push(
          tr("首都　") + tag + " → " + capital + tr("（剩余领地面积最大）"),
        );
      }
      changes.set(tag, file);
      patches.push([b.start, b.end, entry]);
    }
    if (patches.length) result[file] = spliceText(txt, patches);
  }
  for (const tag of [...colors.keys(), ...capitals.keys()])
    if (!changes.has(tag)) fail(tr("未找到国家定义 ") + tag);
  writeNames(result, names);
  return result;
}
function approved(name: string, base: Files) {
  return (
    /^game\/(?:common|localization)\/(?:[a-z0-9_]+\/)*[a-zA-Z0-9_ -]+\.(?:txt|yml)$/.test(
      name,
    ) && Object.hasOwn(base, name)
  );
}
export function inspectArchive(
  bytes: Uint8Array,
  patch: Files,
  baseline: Files,
  binary: Record<string, Uint8Array> = {},
) {
  const seen = new Set<string>();
  const unpacked = unzipSync(bytes, {
    filter: (e) => {
      const image =
        Object.hasOwn(binary, e.name) &&
        /^game\/gfx\/coat_of_arms\/textured_emblems\/te_ems_[A-Z][A-Z0-9]{2}\.dds$/.test(
          e.name,
        );
      if (
        seen.has(e.name.toLowerCase()) ||
        (!image &&
          (!approved(e.name, baseline) || !Object.hasOwn(patch, e.name)))
      )
        fail(tr("压缩包包含未知或重复路径 ") + e.name);
      seen.add(e.name.toLowerCase());
      return true;
    },
  });
  if (seen.size !== Object.keys(patch).length + Object.keys(binary).length)
    fail(tr("压缩包文件不完整。"));
  for (const [file, data] of Object.entries(binary))
    if (
      unpacked[file]?.length !== data.length ||
      !data.every((b, i) => b === unpacked[file][i])
    )
      fail(tr("ZIP 回读内容不符　") + file);
  for (const [file, txt] of Object.entries(patch)) {
    if (
      !txt.startsWith("\uFEFF") ||
      txt.includes("\uFFFD") ||
      decode(unpacked[file]) !== txt
    )
      fail(tr("文件编码或回读不一致 ") + file);
    if (file.endsWith(".txt")) blocks(txt);
  }
}
export async function archive(
  m: Model,
  source: Baseline,
  { owners, changed }: Allocation,
) {
  const w = m.w,
    vic = w.vic!;
  if (
    !vic ||
    w.version !== "1.15.3" ||
    w.pack?.steamBuild !== "27028128" ||
    source.revision !== "95a042d0b25a664a55c2d2e8e3675742945b0e2d" ||
    JSON.stringify(source.config) !== JSON.stringify(w.config) ||
    w.config.mods.length
  )
    fail(tr("内置开局与项目不匹配。"));
  const custom = newCountries(m, owners);
  const added: Files = {};
  for (const [file, text] of Object.entries(victoriaCountries(w, custom)))
    added["game/" + file] = text;
  const old = w.starts[0].owners,
    active = new Set([...old.filter(Boolean), ...custom.keys()]),
    notes = countryNotes(m, custom),
    moves: string[] = [];
  for (let p = 1; p < old.length; p++) {
    if (old[p] === owners[p]) continue;
    if (w.kind[p] !== 1 || !active.has(owners[p]))
      fail(
        tr("省份") +
          " " +
          vic.ids[p] +
          tr(" 无法对应开局国家 ") +
          owners[p] +
          tr("，请使用自创国家或 1836 年有领土的原版国家。"),
      );
    moves.push(
      vic.ids[p] +
        "　" +
        old[p] +
        " → " +
        owners[p] +
        "　" +
        vic.keys[w.state[p]],
    );
  }
  const original: Files = {
    ...source.files,
    [historyPath]: "\uFEFF" + source.history,
  };
  const plan = setup(w, original, owners, changed);
  if (plan.retired.size)
    notes.push(
      tr(
        "退出开局的国家　{0}。已移除相关开局关系和条约，保留国家定义。",
        [...plan.retired]
          .sort()
          .map((tag) => m.defaultCountryName(tag) + " (" + tag + ")")
          .join(", "),
      ),
    );
  if (plan.released.size)
    notes.push(
      tr(
        "解除附属关系　{0}。已调整依赖原宗主国的开局设置。",
        [...plan.released].sort().join(", "),
      ),
    );
  const patch: Files = {
    ...plan.files,
    ...added,
    ...countries(m, source, plan.capitals, notes, plan.retired),
  };
  const regenerated = victoriaFiles(w, source, owners, changed, custom);
  if (changed.size) {
    const states = regenerated[historyPath.slice(5)];
    patch[historyPath] = plan.retired.size
      ? plan.rewriteHistory(historyPath, states)
      : states;
  }
  for (const [name, text] of Object.entries(patch))
    if (original[name] === text) delete patch[name];
  const binary: Record<string, Uint8Array> = {};
  for (const [name, bytes] of Object.entries(textures(custom, true)))
    binary["game/" + name] = bytes;
  const files = [...Object.keys(patch), ...Object.keys(binary)].sort();
  if (!files.length)
    fail(
      tr(
        "没有可写入游戏的修改。请调整整省归属、原版国家的领地名称或国家色。像素覆盖、地图文字与标注只用于项目和图片。",
      ),
    );
  const versions: string[] = [],
    entries: Record<string, Uint8Array> = {};
  const allowed = { ...original, ...added };
  for (const f of files) {
    if (binary[f]) {
      entries[f] = binary[f];
      versions.push(
        f +
          tr("\r\n  新增文件，还原时删除") +
          tr("\r\n  导出 SHA-256　") +
          (await sha(binary[f])),
      );
      continue;
    }
    if (!approved(f, allowed)) fail(tr("未授权的原版路径　") + f);
    const fresh = Object.hasOwn(added, f);
    const before = fresh ? "" : await sha(original[f]);
    if (
      fresh ? Object.hasOwn(original, f) : before !== source.digests[f.slice(5)]
    )
      fail(tr("文件与基准签名不符　") + f);
    versions.push(
      f +
        (fresh
          ? tr("\r\n  新增文件，还原时删除")
          : tr("\r\n  原版 SHA-256　") + before) +
        tr("\r\n  导出 SHA-256　") +
        (await sha(patch[f])),
    );
    entries[f] = utf8.encode(patch[f]);
  }
  const zip = zipSync(entries, {
    level: 6,
    mtime: new Date(2026, 0, 1, 0, 0, 0),
  });
  inspectArchive(zip, patch, allowed, binary);
  const merged = { ...original, ...patch };
  const scopes = stateHistory(merged[historyPath]),
    ids = new Map(vic.ids.map((id, i) => [id, i]));
  const combined = new Map<number, string>(),
    states = new Set<string>();
  for (const r of scopes) {
    if (states.has(r.key)) fail(tr("地理州定义重复 ") + r.key);
    states.add(r.key);
    for (const item of r.parts) {
      if (!active.has(item.owner)) fail(tr("未识别开局国家 ") + item.owner);
      for (const id of item.ids) {
        const p = ids.get(id)!;
        if (!p || w.kind[p] !== 1 || vic.keys[w.state[p]] !== r.key)
          fail(tr("原版省份与州不符 ") + id);
        combined.set(p, item.owner);
      }
    }
  }
  if (
    states.size !== 676 ||
    combined.size !== 40718 ||
    [...combined].some(([p, t]) => t !== owners[p])
  )
    fail(tr("州历史回读不完整。"));
  const defined = new Set<string>();
  for (const [file, src] of Object.entries(merged))
    if (file.includes("/country_definitions/")) {
      const seen = defined;
      for (const b of blocks(src)) {
        if (!active.has(b.key)) continue;
        if (seen.has(b.key)) fail(tr("国家定义重名 ") + b.key);
        seen.add(b.key);
        const country = custom.get(b.key);
        const dest = country
          ? vic.keys[country.capital]
          : plan.capitals.get(b.key);
        if (
          dest &&
          (!body(src, b).includes(dest) ||
            !plan.present.has(dest + ":" + b.key))
        )
          fail(tr("首都不在领地内 ") + b.key);
      }
    }
  if (defined.size !== active.size) fail(tr("开局国家定义不完整。"));
  validateSetup(original, patch, plan.present, plan.gone, plan.retired);
  const summary =
    moves.length +
    tr(" 个省份变更归属，涉及 ") +
    changed.size +
    tr(" 个地理州。") +
    files.length +
    tr(" 个文件通过回读校验。");
  const canvas =
    tr("像素覆盖（") +
    m.pixels.size +
    tr(
      " 格）、自定义调色板、地图文字、线条、战斗图标、兵棋、城市、加拿大开局色与白底彩边仅用于项目和 PNG。附属国配色由原版规则决定，动态国名和动态色可能覆盖基础值。",
    );
  const receipt =
    "\uFEFF" +
    [
      tr("Edward Map Studio 1.2.0　维多利亚 3 原版地图"),
      "1.15.3　Steam 27028128　1836.1.1　" + source.revision,
      tr("内容　") + w.config.dlc.join("、") + tr("　无模组"),
      tr("基准　") + w.key,
      tr("省份映射　") + w.pack!.mapping,
      "ZIP SHA-256　" + (await sha(zip)),
      "",
      tr(
        "请退出游戏，备份下列原件。核对版本和原版哈希后，将 ZIP 直接解压至包含 binaries 与 game 的安装根目录并允许替换。禁用模组，新开 1836 年战局。还原时放回备份或验证游戏文件完整性。不要叠加不同的导出包。",
      ),
      "",
      summary,
      canvas,
      tr(
        "地理州和省界不变。拆分人口按原图陆地面积估算，保留人口总数。建筑留在原州实例，实例消失时移交最大承接方。",
      ),
      "",
      ...notes,
      ...moves,
      "",
      ...versions,
    ].join("\r\n");
  return {
    zip,
    receipt,
    summary,
    files,
    moves,
    notes,
    canvas,
    revision: m.revision,
  };
}
export type Preview = Awaited<ReturnType<typeof archive>>;
