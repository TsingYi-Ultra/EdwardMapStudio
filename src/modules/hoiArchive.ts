import { tr } from "../i18n";
import { zipSync, unzipSync } from "fflate";
import { blocks, body } from "./jomini";
import type { Model } from "../model";
import {
  heartsPlan,
  positionsFile,
  provinceIds,
  type HeartsSource,
} from "./hoiExport";
import { countryNotes, customTags, newCountries } from "./customCountries";
import { heartsCountries, heartsFlags } from "./countryFiles";
import { sha, type Preview } from "./vicArchive";

// 钢四原版的加载根是 history/states，州文件不加维三的 game/ 目录或 BOM。
export async function heartsArchive(
  m: Model,
  source: HeartsSource,
  assignment: { owners: string[]; changed: Set<number> },
): Promise<Preview> {
  const { w } = m,
    { owners, changed } = assignment;
  const base = m.start ?? w.starts[0],
    date = base.date.slice(0, 3).join(".");
  if (
    w.vic ||
    w.pack?.steamBuild !== "27391996" ||
    w.pack.id !== "hoi4-27391996-e0b78925f7f93634" ||
    !["1936.1.1", "1939.8.14"].includes(date)
  )
    throw Error(tr("钢四开局版本不匹配。"));
  if (!changed.size)
    throw Error(
      tr("没有可写入游戏的归属修改。请给至少一个省份指定新的所有者。"),
    );
  const createdTags = customTags(m);
  const tags = new Set([...base.owners.filter(Boolean), ...createdTags.keys()]);
  const remaining = new Set<number>();
  let transfers = 0;
  for (let p = 1; p < w.state.length; p++) {
    const id = w.state[p];
    if (!changed.has(id)) continue;
    remaining.add(p);
    if (w.kind[p] !== 1) continue;
    if (!tags.has(owners[p]))
      throw Error(
        tr("请将 ") +
          w.states[id].name +
          tr(" 对应到自创国家或本期开局有领土的原版国家。"),
      );
    if (owners[p] !== base.owners[p]) transfers++;
  }
  const {
    files: patch,
    parts,
    destination,
  } = heartsPlan(w, source, owners, changed, m.preset, createdTags);
  const custom = newCountries(m, owners, destination);
  const extra = heartsCountries(custom);
  const flags = heartsFlags(custom);
  const files = [
    ...Object.keys(patch),
    ...Object.keys(extra),
    ...Object.keys(flags),
  ].sort();
  const expected = new Map(parts.map((part) => [part.file, part]));
  const moves: string[] = [],
    versions: string[] = [],
    entries: Record<string, Uint8Array> = {};
  const added = parts.length - changed.size;
  const codec = new TextEncoder();
  for (const file of files) {
    if (Object.hasOwn(extra, file) || Object.hasOwn(flags, file)) {
      entries[file] = flags[file] ?? codec.encode(extra[file]);
      versions.push(
        file +
          tr("\r\n  新增文件，还原时删除") +
          tr("\r\n  导出 SHA-256　") +
          (await sha(entries[file])),
      );
      continue;
    }
    const part = expected.get(file);
    const created = part && part.original !== part.id;
    const name = file.slice("history/states/".length);
    const src = file === positionsFile ? source.buildings : source.states[name];
    if (
      (file !== positionsFile &&
        (!/^history\/states\/\d[\w .()'-]*\.txt$/.test(file) || !part)) ||
      (created
        ? src !== undefined
        : typeof src !== "string" || src.includes("\uFFFD"))
    )
      throw Error(tr("州文件来源或路径无效　") + file);
    if (part) {
      const land = part.provinces.filter((p) => w.kind[p] === 1);
      const prior = base.owners[land[0]];
      if (prior !== part.tag)
        moves.push(
          tr("州 ") +
            part.original +
            "　" +
            w.states[part.original].name +
            "　" +
            prior +
            " → " +
            part.tag +
            "　" +
            tr("{0} 个省份", land.length) +
            (created ? "　→ " + tr("州 ") + part.id : ""),
        );
    }
    entries[file] = codec.encode(patch[file]);
    versions.push(
      file +
        (created
          ? tr("\r\n  新增文件，还原时删除")
          : tr("\r\n  原版 SHA-256　") + (await sha(src))) +
        tr("\r\n  导出 SHA-256　") +
        (await sha(entries[file])),
    );
  }
  const zip = zipSync(entries, {
    level: 6,
    mtime: new Date(2026, 0, 1, 0, 0, 0),
  });
  const names = new Set<string>();
  const raw = unzipSync(zip, {
    filter: (entry) => {
      if (
        !Object.hasOwn(entries, entry.name) ||
        names.has(entry.name.toLowerCase())
      )
        throw Error(tr("ZIP 内州文件路径重复或未知"));
      names.add(entry.name.toLowerCase());
      return true;
    },
  });
  for (const file of files) {
    if (!Object.hasOwn(patch, file)) {
      if (
        raw[file]?.length !== entries[file].length ||
        !entries[file].every((byte, i) => raw[file][i] === byte)
      )
        throw Error(tr("ZIP 回读内容不符　") + file);
      continue;
    }
    const text = new TextDecoder("utf-8", {
      fatal: true,
      ignoreBOM: true,
    }).decode(raw[file]);
    if (text !== patch[file]) throw Error(tr("ZIP 回读内容不符　") + file);
    if (file === positionsFile) continue;
    const part = expected.get(file)!;
    const rows = blocks(text).filter((r) => r.key === "state");
    if (rows.length !== 1) throw Error(tr("州定义数量异常　") + file);
    const state = rows[0],
      id = Number(body(text, state).match(/\bid\s*=\s*(\d+)/)?.[1]);
    const last = state.children
      .find((c) => c.key === "history")
      ?.children.at(-1);
    const prov = state.children.find((c) => c.key === "provinces");
    if (
      !last ||
      last.key !== date ||
      body(text, last).trim() !== "owner = " + part.tag ||
      !prov ||
      id !== part.id
    )
      throw Error(tr("州归属不符　") + file);
    const provinces = provinceIds(text, prov);
    if (
      !provinces.length ||
      provinces.some(
        (p) =>
          !remaining.delete(p) ||
          w.state[p] !== part.original ||
          (w.kind[p] === 1 && owners[p] !== part.tag),
      )
    )
      throw Error(tr("州省份清单不符　") + file);
    expected.delete(file);
  }
  if (names.size !== files.length || expected.size || remaining.size)
    throw Error(tr("ZIP 中缺少改动的州。"));
  const summary = tr(
    "已转交 {0} 个省份，新增 {1} 个州。已校验 {2} 个文件。",
    transfers,
    added,
    files.length,
  );
  const canvas = tr(
    "写入省份归属和自创国家资料。原版国家的改名、改色及绘图标注只保留在项目或 PNG 中。",
  );
  const notes = added
    ? [
        tr(
          "拆分州的人口和资源按陆地省份数分配。还原或换包前，先删除清单中的新增文件，再放回原件。",
        ),
      ]
    : [];
  notes.unshift(...countryNotes(m, custom));
  const receipt =
    "\uFEFF" +
    [
      tr("Edward Map Studio 1.2.0　钢铁雄心 IV 地图"),
      w.version + "　Steam 27391996　" + date,
      tr("扩展　") + w.config.dlc.join("、"),
      tr("基准　") + w.key,
      tr("省份映射　") + w.pack.mapping,
      "ZIP SHA-256　" + (await sha(zip)),
      "",
      tr(
        "请退出游戏并核对版本，备份以下原件。解压 ZIP 至包含 hoi4.exe 和 history 的游戏根目录，允许替换。禁用模组并新开 ",
      ) +
        date +
        tr(" 战局。还原时放回备份或验证游戏文件完整性。不要叠加导出包。"),
      summary,
      ...notes,
      canvas,
      "",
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
