import type { World } from "../model";
import { tr } from "../i18n";
import { validImage } from "./countryMedia";

export const ideologies = {
  neutrality: "中立主义",
  democratic: "民主主义",
  communism: "共产主义",
  fascism: "法西斯主义",
};
export const tiers = {
  city_state: "城邦",
  principality: "公国",
  grand_principality: "大公国",
  kingdom: "王国",
  empire: "帝国",
  hegemony: "霸权",
};
export type Profile = {
  capital?: number;
  city?: string;
  flag?: string;
  leader?: string;
  female?: boolean;
  portrait?: string;
  biography?: string;
  ideology?: keyof typeof ideologies;
  stability?: number;
  support?: number;
  tier?: keyof typeof tiers;
  technology?: number;
  birthYear?: number;
  recognized?: boolean;
};
export const profileKeys = [
  "capital",
  "city",
  "flag",
  "leader",
  "female",
  "portrait",
  "biography",
  "ideology",
  "stability",
  "support",
  "tier",
  "technology",
  "birthYear",
  "recognized",
] as const;
const integer = (n: number, min: number, max: number) =>
  Number.isInteger(n) && n >= min && n <= max;
export function validName(name: string) {
  return (
    typeof name === "string" &&
    name === name.trim() &&
    /^[\p{L}\p{M}\p{N} ·・（）()—'\-]{1,48}$/u.test(name) &&
    /\p{L}/u.test(name)
  );
}

export function profileIssue(w: World, p: Profile) {
  if (
    !p ||
    typeof p !== "object" ||
    Array.isArray(p) ||
    Object.keys(p).some((k) => !profileKeys.includes(k as keyof Profile))
  )
    return tr("国家资料格式无效，请按示例检查字段。");
  if (
    p.capital !== undefined &&
    (!Number.isInteger(p.capital) || w.kind[p.capital] !== 1)
  )
    return tr("请指定有效的陆地省份作为首都。");
  if (p.city && !p.capital) return tr("请先为首都选择省份。");
  for (const name of [p.city, p.leader])
    if (name !== undefined && name !== "" && !validName(name))
      return tr("城市名和姓名须为 1 至 48 个字符，请勿输入脚本符号。");
  if (
    p.biography !== undefined &&
    (typeof p.biography !== "string" ||
      p.biography.length > 320 ||
      /["\\#@$§\[\]{}<>\u0000-\u0009\u000b-\u001f\u007f\uFEFF]/u.test(
        p.biography,
      ))
  )
    return tr("简介最多 320 个字符，请勿输入脚本符号。");
  if ((p.portrait || p.biography) && !p.leader) return tr("请填写领导人姓名。");
  if (
    (p.female !== undefined && typeof p.female !== "boolean") ||
    (p.recognized !== undefined && typeof p.recognized !== "boolean") ||
    (p.tier !== undefined &&
      (typeof p.tier !== "string" || !Object.hasOwn(tiers, p.tier))) ||
    (p.ideology !== undefined &&
      (typeof p.ideology !== "string" ||
        !Object.hasOwn(ideologies, p.ideology))) ||
    (p.stability !== undefined && !integer(p.stability, 0, 100)) ||
    (p.support !== undefined && !integer(p.support, 0, 100)) ||
    (p.technology !== undefined && !integer(p.technology, 1, 7)) ||
    (p.birthYear !== undefined && !integer(p.birthYear, 1746, 1818))
  )
    return tr("请核对开局数据、政体和出生年份。");
  for (const k of ["flag", "portrait"] as const)
    if (p[k] !== undefined && !validImage(k, p[k])) return tr("图片数据无效。");
  return "";
}

export function importProfile(w: World, text: string, base: Profile = {}) {
  const data = JSON.parse(text);
  if (w.vic && typeof data?.capital === "string")
    data.capital = w.vic.ids.indexOf(data.capital);
  if (!data || typeof data !== "object" || Array.isArray(data))
    throw Error(tr("国家资料格式无效，请按示例检查字段。"));
  const merged = { ...base, ...data };
  const issue = profileIssue(w, merged);
  if (issue) throw Error(issue);
  return merged as Profile;
}
