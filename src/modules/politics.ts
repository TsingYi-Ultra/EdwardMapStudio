import type { Group, World } from "../model";

export const relations: Record<string, string> = {
  protectorate: "保护国",
  puppet: "傀儡国",
  tributary: "朝贡国",
  vassal: "附庸国",
  dominion: "自治领",
  colony: "殖民地",
  personal_union: "共主邦联",
  crown_land: "王室领地",
  chartered_company: "特许公司",
};

export function decentralized(w: World, g: Group) {
  return !!w.vic?.decentralized?.includes(g.tag || g.nativeTag || "");
}

// 只对开局中经源文件确认的英属北美政体计算显示色。调色板和原版 ZIP 仍持有独立色。
function canadianColor(w: World, g: Group) {
  const amount = w.vic?.canada?.[g.tag],
    rule = w.vic?.subjects[g.tag];
  if (
    !amount ||
    !rule?.sharesColor ||
    g.color.toLowerCase() !== w.countries[g.tag]?.color.toLowerCase()
  )
    return;
  const base = w.countries[rule.overlord].color;
  return (
    "#" +
    [1, 3, 5]
      .map((k) =>
        Math.round(
          parseInt(base.slice(k, k + 2), 16) * (1 - amount) + 255 * amount,
        )
          .toString(16)
          .padStart(2, "0"),
      )
      .join("")
  );
}
export function politicalGroups(
  w: World,
  groups: Map<number, Group>,
  tint = false,
) {
  if (!w.vic) return groups;
  const result = new Map(groups);
  for (const g of groups.values()) {
    const color = tint && canadianColor(w, g);
    if (color) result.set(g.id, { ...g, color });
    else if (decentralized(w, g) && !g.label.ink)
      result.set(g.id, { ...g, label: { ...g.label, ink: "#433c32" } });
  }
  return result;
}
