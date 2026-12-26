import { tr } from "./i18n";
import type { Point } from "./model";
const classic = ["步兵", "炮兵", "装甲兵"] as const;
export const branches = [
  ...classic,
  "摩托化步兵",
  "机械化步兵",
  "自行火炮",
] as const;
export const specialties = ["常规", "海军陆战", "山地", "空降"] as const;
export type Specialty = (typeof specialties)[number];
export type Branch = (typeof branches)[number];
export const echelons = ["营", "团", "旅", "师"] as const;
export type Echelon = (typeof echelons)[number];
export const insignia: Record<Echelon, string> = {
  营: "II",
  团: "III",
  旅: "X",
  师: "XX",
};
export const defaultEchelon: Echelon = "营";
// 相对大小以地图宽度为基准。两套底图使用同一比例，不受窗口和显示器影响。
export const minSize = 1;
export const maxSize = 300;
export type CounterStyle = { size: number; color: string };
export const standardStyle: CounterStyle = { size: 100, color: "#fff6df" };
export function validSize(n: number) {
  return Number.isInteger(n) && n >= minSize && n <= maxSize;
}
export function validColor(s: string) {
  return typeof s === "string" && /^#[0-9a-f]{6}$/i.test(s);
}
export type UnitIdentity = {
  branch: Branch;
  echelon: Echelon;
  specialty?: Exclude<Specialty, "常规">;
  hq?: boolean;
};
export type UnitValues = CounterStyle & UnitIdentity;

// Keep existing projects readable in 1.0.5 until a new feature is used.
export const requiresV9 = (v: UnitValues) =>
  v.size < 10 ||
  !!v.hq ||
  !!v.specialty ||
  !classic.some((b) => b === v.branch);
type LegacyStats = { attack: number; defense: number; movement: number };
export type Counter = UnitValues &
  Point & { id: number; legacyStats?: LegacyStats };
export type LegacyCounter = Omit<
  Counter,
  "legacyStats" | "echelon" | "size" | "color"
> &
  Partial<CounterStyle> &
  LegacyStats;

// Old numeric attributes cannot determine an echelon. Archive them unchanged.
export function readCounter(
  stored: Counter | LegacyCounter,
  version: number,
): Counter {
  if (version >= 8) return stored as Counter;
  const { attack, defense, movement, ...unit } = stored as LegacyCounter;
  return {
    ...(version < 7 ? standardStyle : {}),
    ...unit,
    echelon: defaultEchelon,
    legacyStats: { attack, defense, movement },
  } as Counter;
}
export type CounterEdit = { index: number; old?: Counter; next?: Counter };
export const describe = (v: UnitValues) =>
  [
    v.specialty && tr(v.specialty),
    tr(v.branch),
    tr(v.echelon) + " " + insignia[v.echelon],
    v.hq && "HQ",
  ]
    .filter(Boolean)
    .join(" · ");
export const sameValues = (a: UnitValues, b: UnitValues) =>
  a.branch === b.branch &&
  a.specialty === b.specialty &&
  !!a.hq === !!b.hq &&
  a.echelon === b.echelon &&
  a.size === b.size &&
  a.color.toLowerCase() === b.color.toLowerCase();
function validLegacy(v?: LegacyStats) {
  return (
    v === undefined ||
    (!!v &&
      [v.attack, v.defense, v.movement].every(
        (n) => Number.isInteger(n) && n >= 0 && n <= 999,
      ))
  );
}
export function validCounter(c: Counter, width: number, height: number) {
  return (
    !!c &&
    Number.isSafeInteger(c.id) &&
    c.id >= 1 &&
    c.id < Number.MAX_SAFE_INTEGER &&
    branches.includes(c.branch) &&
    (c.specialty === undefined || specialties.slice(1).includes(c.specialty)) &&
    (c.hq === undefined || typeof c.hq === "boolean") &&
    validSize(c.size) &&
    validColor(c.color) &&
    [c.x, c.y].every(Number.isFinite) &&
    c.x >= 0 &&
    c.x < width &&
    c.y >= 0 &&
    c.y < height &&
    echelons.includes(c.echelon) &&
    validLegacy(c.legacyStats)
  );
}
