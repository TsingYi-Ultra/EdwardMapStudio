import { tr } from "../i18n";
import { profileIssue, validName, type Profile } from "./countryProfile";
import type { Group, Model } from "../model";

// CON, AUX, NUL and PRN are also invalid Windows flag filenames.
const reserved = new Set([
  "ALL",
  "AND",
  "NOT",
  "TAG",
  "YES",
  "NAN",
  "CON",
  "AUX",
  "NUL",
  "PRN",
  "END",
]);
export function codeIssue(m: Model, id: number, tag: string) {
  if (typeof tag !== "string" || !/^[A-Z][A-Z0-9]{2}$/.test(tag))
    return tr("代码为三位大写英文字母或数字，首位须为字母。");
  if (
    reserved.has(tag) ||
    /^D\d\d$/.test(tag) ||
    Object.hasOwn(m.w.countries, tag) ||
    m.w.reservedTags?.includes(tag)
  )
    return tr("代码 {0} 已由游戏使用或保留。", tag);
  for (const g of m.groups.values())
    if (g.id !== id && g.customTag === tag)
      return tr("代码 {0} 已分配给「{1}」。", tag, g.name);
  return "";
}
export function countryIssue(m: Model, id: number, tag: string, name: string) {
  const issue = codeIssue(m, id, tag);
  if (issue) return issue;
  if (!validName(name))
    return tr(
      "请输入 1 至 48 个字符的国名，可用汉字、字母、数字、空格、间隔号、连字符和括号。",
    );
  return "";
}

export function validateCustom(m: Model, g: Group) {
  if (g.profile !== undefined) {
    if (g.customTag === undefined) throw Error(tr("自创国家的领地设置无效。"));
    const issue = profileIssue(m.w, g.profile);
    if (issue) throw Error(issue);
  }
  if (g.customTag === undefined) return;
  if (
    g.tag !== "" ||
    g.nativeTag !== undefined ||
    !m.w.pack ||
    !/^#[\da-f]{6}$/i.test(g.color)
  )
    throw Error(tr("自创国家的领地设置无效。"));
  const issue = countryIssue(m, g.id, g.customTag, g.name);
  if (issue) throw Error(issue);
}

export function customTags(m: Model) {
  const tags = new Map<string, number | undefined>();
  for (const g of m.groups.values())
    if (g.customTag) tags.set(g.customTag, g.profile?.capital);
  return tags;
}

export type Country = {
  tag: string;
  name: string;
  color: string;
  capital: number;
  donor: string;
  profile?: Profile;
};
export type Countries = Map<string, Country>;

// Select the largest owned state by land province count, breaking ties by state ID.
// HOI4 uses the resulting split state's ID, not the original state's ID.
export function newCountries(
  m: Model,
  owners: string[],
  destination?: Map<number, number>,
): Countries {
  const groups = new Map<string, Group>();
  for (const g of m.groups.values()) {
    validateCustom(m, g);
    if (g.customTag) groups.set(g.customTag, g);
  }
  const result: Countries = new Map();
  if (!groups.size) return result;
  const base = m.start ?? m.w.starts[0];
  const states = new Map<string, Map<number, string[]>>();
  for (let p = 1; p < owners.length; p++) {
    const tag = owners[p];
    if (m.w.kind[p] !== 1 || !groups.has(tag)) continue;
    const id = destination ? destination.get(p) : m.w.state[p];
    if (!id) throw Error(tr("自创国家的领地设置无效。"));
    if (!states.has(tag)) states.set(tag, new Map());
    const owned = states.get(tag)!;
    if (!owned.has(id)) owned.set(id, []);
    owned.get(id)!.push(base.owners[p]);
  }
  for (const [tag, owned] of states) {
    const { name, color, profile } = groups.get(tag)!;
    const choice = profile?.capital;
    if (choice && owners[choice] !== tag)
      throw Error(
        tr("「{0}」的首都已不在本国境内，请重新选择或改为自动。", name),
      );
    const capital = choice
      ? (destination?.get(choice) ?? m.w.state[choice])
      : [...owned].sort(([a, x], [b, y]) => y.length - x.length || a - b)[0][0];
    const previous = owned.get(capital)!;
    const counts = new Map<string, number>();
    for (const owner of previous)
      counts.set(owner, (counts.get(owner) ?? 0) + 1);
    const donor = [...counts].sort(([, a], [, b]) => b - a)[0][0];
    result.set(tag, { tag, name, color, capital, donor, profile });
  }
  return result;
}

export function countryNotes(m: Model, countries: Countries) {
  return [...countries.values()].flatMap((c) => {
    const p = c.profile;
    const lines = [
      tr(
        "自创国家　{0}（{1}）　首都州　{2}",
        c.name,
        c.tag,
        m.w.vic?.keys[c.capital] ?? c.capital,
      ),
    ];
    if (p?.capital)
      lines.push(
        c.tag +
          "　" +
          tr(
            "首都省份　{0}　{1}",
            m.w.vic?.ids[p.capital] ?? p.capital,
            p.city || m.w.names?.[p.capital] || "",
          ),
      );
    if (p?.leader) lines.push(tr("领导人　{0}　{1}", c.tag, p.leader));
    lines.push(
      [
        c.tag,
        tr(p?.flag ? "国旗已上传" : "自动生成国旗"),
        ...(!m.w.vic ? [tr("默认国策树")] : []),
      ].join("　·　"),
    );
    return lines;
  });
}
