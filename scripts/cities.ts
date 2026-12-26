import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import {
  type City,
  type CityName,
  type CityAtlas,
  type World,
  mod,
  cell,
} from "../src/model";
import { visibleCell } from "../src/contour";
import { fontAtlas } from "./fontAtlas";

// 固定为 27391996 版。左右是废弃地名与当期开局的有效胜利点。
// 跨地区的同名城市不按名字合并，如英国与澳大利亚的纽卡斯尔。
const obsolete = new Map([
  [283, 284],
  [513, 422],
  [2054, 1908],
  [3868, 6889],
  [7302, 4286],
  [10887, 10772],
  [12839, 12413],
]);
// 胜利点及本地化表也包含水利设施、山口、要塞和只有岛名的战略位置。
const notCities = new Set([
  636, 2173, 11064, 11431, 11533, 11153, 9968, 4069, 4864, 5152, 1613, 11525,
  2203, 4804, 10609, 11129, 1269, 3995, 2489, 13025, 13028, 13038, 13041, 13046,
  13047, 13052, 13257,
]);
// 同一地名条目明确合记两个聚落，但只有一个省份位置。按各自所在的
// 省内区域选取真实陆格中心，位置为内点估计，绝不把别名拆成聚落。
const pairs: Record<number, [string, string, number, number][]> = {
  3488: [
    ["奥伊彭", "Eupen", 2900, 517],
    ["马尔梅迪", "Malmedy", 2902, 524],
  ],
  4361: [
    ["丹戎加兰", "Tanjung Karang", 4448, 1480],
    ["直落勿洞", "Teluk Betung", 4446, 1485],
  ],
  749: [
    ["昆士顿", "Queenston", 1570, 445],
    ["奇帕瓦", "Chippawa", 1572, 448],
  ],
};
const fallback = new Map([
  [197, 147],
  [919, 798],
  [11411, 89],
  [12994, 506],
]);
// 3870 只有分数，没有独立地名。该州明确写作开塞利的是 6977。
const unnamed = 3870;
function table(source: string) {
  const dict = new Map<string, string>();
  for (const m of source.matchAll(
    /^\s*((?:[A-Z0-9_]+_)?(?:VICTORY_POINTS|STATE)_\d+):\d*\s*"([^"]+)"/gm,
  )) {
    const name = m[2].normalize("NFC").trim();
    assert.ok(name && !/[§$]/.test(name), "未解析地名 " + m[1]);
    dict.set(m[1], name);
  }
  return dict;
}
function anchor(
  w: World,
  zone: Buffer,
  province: number,
  spots: number[],
  hint: number[],
) {
  const [x, y] = hint;
  let best = -1,
    score = Infinity,
    urban = false;
  for (const i of spots) {
    const a = i % w.w,
      b = Math.floor(i / w.w);
    const town = zone[(w.h - 1 - b) * w.w + a] === 13;
    const dx = Math.abs(a + 0.5 - x);
    const distance = Math.hypot(
      w.wrap ? Math.min(dx, w.w - dx) : dx,
      b + 0.5 - y,
    );
    // 城市地形有时只在省界留下相邻城市的一两个残格，不能盲目吸附。
    const near =
      town && distance <= Math.max(3, Math.sqrt(spots.length) * 0.48);
    let rim = 0;
    for (const delta of [1, -1, w.w, -w.w])
      if (w.grid[i + delta] !== province) rim++;
    const loss = distance + rim * 1.25 - (near ? 5 : 0);
    if (loss < score) {
      score = loss;
      best = i;
      urban = town;
    }
  }
  assert.ok(best >= 0);
  return {
    x: (best % w.w) + 0.5,
    y: Math.floor(best / w.w) + 0.5,
    anchor: urban ? ("urban" as const) : ("interior" as const),
  };
}

export function makeCities(input: string, w: World, fontBytes: Buffer) {
  const read = (p: string) =>
    fs.readFileSync(path.join(input, p), "utf8").replace(/^\uFEFF/, "");
  const local = (lang: string, kind: string) =>
    table(read("localisation/" + lang + "/" + kind + "_l_" + lang + ".yml"));
  const zh = local("simp_chinese", "victory_points"),
    en = local("english", "victory_points");
  const zs = local("simp_chinese", "state_names"),
    es = local("english", "state_names");
  const link = (key: string, z = zh, e = en): CityName => {
    const name = { zh: z.get(key)!, en: e.get(key)! };
    assert.ok(
      name.zh &&
        name.en &&
        /\p{Script=Han}/u.test(name.zh) &&
        !/\p{Script=Han}/u.test(name.en),
      "双语地名不完整 " + key,
    );
    return name;
  };
  const points = new Map<number, number>();
  const statePath = path.join(input, "history/states");
  for (const file of fs
    .readdirSync(statePath)
    .filter((f) => f.endsWith(".txt"))
    .sort()) {
    const s = read("history/states/" + file).replace(/#.*/g, "");
    for (const m of s.matchAll(/\bvictory_points\s*=\s*\{([^{}]*)\}/g)) {
      const values = m[1].trim().split(/\s+/).map(Number);
      assert.equal(values.length % 2, 0);
      for (let i = 0; i < values.length; i += 2) {
        const id = values[i],
          score = values[i + 1];
        assert.ok(
          Number.isInteger(score) && score > 0 && !points.has(id),
          file,
        );
        assert.equal(
          w.state[id],
          Number(s.match(/\bid\s*=\s*(\d+)/)?.[1]),
          file,
        );
        points.set(id, score);
      }
    }
  }
  assert.equal(points.size, 1502);
  assert.match(
    read("common/defines/00_graphics.lua"),
    /VICTORY_POINT_MAP_ICON_AFTER\s*=\s*\{0,\s*9,\s*20\}/,
  );
  const keys = (dict: Map<string, string>) =>
    [...dict.keys()]
      .filter((k) => /^VICTORY_POINTS_\d+$/.test(k))
      .map((k) => +k.slice(15))
      .sort((a, b) => a - b);
  const ids = keys(zh);
  assert.deepEqual(ids, keys(en));
  assert.equal(ids.length, 1706);
  assert.deepEqual(
    [...points.keys()].filter((p) => !ids.includes(p)).sort((a, b) => a - b),
    [197, 919, 3870, 11411, 12994],
  );
  const all = new Set([...ids, ...points.keys()]);
  for (const [stale, active] of obsolete)
    assert.ok(all.has(stale) && !points.has(stale) && points.has(active));
  const eligible = [...all].filter(
    (p) => p !== unnamed && !obsolete.has(p) && !notCities.has(p),
  );
  const terrain = fs.readFileSync(path.join(input, "map/terrain.bmp"));
  assert.equal(terrain.readInt32LE(18), w.w);
  assert.equal(terrain.readInt32LE(22), w.h);
  assert.equal(terrain.readUInt16LE(28), 8);
  assert.equal(terrain.readUInt32LE(30), 0);
  const zone = terrain.subarray(terrain.readUInt32LE(10));
  assert.match(
    read("common/terrain/00_terrain.txt"),
    /type\s*=\s*urban\s+color\s*=\s*\{\s*13\s*\}/,
  );
  // positions.txt 在此版本为空。unitstacks 第 0 类仅为省份定位参考，Z 轴朝上。
  const hint = new Map<number, number[]>();
  for (const row of read("map/unitstacks.txt").split(/\r?\n/)) {
    const [p, kind, x, , z] = row.split(";").map(Number);
    if (kind === 0) hint.set(p, [x + 0.5, w.h - z - 0.5]);
  }
  const grid = new Map(eligible.map((id) => [id, [] as number[]]));
  for (let i = 0; i < w.grid.length; i++) grid.get(w.grid[i])?.push(i);
  const cities: City[] = [];
  const names: Record<number, string> = {};
  for (const province of eligible) {
    const key = "VICTORY_POINTS_" + province,
      state = fallback.get(province);
    const base = state ? link("STATE_" + state, zs, es) : link(key);
    if (state) assert.equal(state, w.state[province]);
    names[province] = base.zh;
    const score = points.get(province) ?? 0;
    const prefix = "vp-" + province;
    const common = { province, points: score, major: score >= 10 };
    const pair = pairs[province];
    if (pair) {
      for (const [i, [zh, en, x, y]] of pair.entries()) {
        cities.push({
          ...common,
          id: prefix + "-" + (i + 1),
          zh,
          en,
          x: x + 0.5,
          y: y + 0.5,
          anchor: "pair",
        });
      }
      continue;
    }
    assert.ok(hint.has(province), "缺少省份参考位置 " + province);
    const pos = anchor(
      w,
      zone,
      province,
      grid.get(province)!,
      hint.get(province)!,
    );
    const city: City = { ...common, ...base, ...pos, id: prefix };
    // 两个开局间发生控制权变化时用当期专名，另保留源表中确有历史差异的租界及殖民地名称。
    const tags = w.starts.map((start) => start.controls[province]);
    if (
      tags[0] !== tags[1] ||
      [11981, 11564, 3943, 5221, 10007, 7125].includes(province)
    )
      tags.forEach((tag, i) => {
        const alt = tag + "_" + key;
        if (zh.has(alt) && en.has(alt)) {
          const historical = link(alt);
          if (historical.zh !== base.zh || historical.en !== base.en)
            (city.historical ??= {})[i + 1] = historical;
        }
      });
    cities.push(city);
  }
  cities.sort(
    (a, b) =>
      b.points - a.points ||
      a.province - b.province ||
      a.id.localeCompare(b.id, "en"),
  );
  const idsSeen = new Set<string>(),
    sites = new Set<number>();
  const byText = new Map<string, City[]>();
  const atlas = fontAtlas(cities, fontBytes, "hoi4");
  for (const c of cities) {
    const i = cell(w, c.x, c.y);
    assert.ok(w.kind[c.province] === 1 && w.state[c.province]);
    assert.ok(!idsSeen.has(c.id) && !sites.has(i));
    idsSeen.add(c.id);
    sites.add(i);
    assert.equal(w.grid[i], c.province, c.en);
    assert.equal(w.grid[visibleCell(w, c.x, c.y)], c.province, c.en);
    const arr = byText.get(c.zh) || [];
    arr.push(c);
    byText.set(c.zh, arr);
  }
  const same = [...byText.values()].filter((a) => a.length > 1);
  for (const group of same)
    for (const a of group)
      for (const b of group)
        if (a !== b) {
          const dx = mod(a.x - b.x, w.w);
          assert.ok(
            Math.hypot(Math.min(dx, w.w - dx), a.y - b.y) > 45,
            "疑似重复城市 " + a.zh,
          );
        }
  const stats = {
    candidates: all.size,
    obsolete: obsolete.size,
    nonCity: notCities.size,
    unnamed: 1,
    pairs: Object.keys(pairs).length,
    cities: cities.length,
    major: cities.filter((c) => c.major).length,
    provinces: grid.size,
    urban: cities.filter((c) => c.anchor === "urban").length,
    interior: cities.filter((c) => c.anchor === "interior").length,
    variants: cities.filter((c) => !!c.historical).length,
    names: Object.keys(atlas.runs).length,
    homonyms: same.length,
  };
  assert.equal(
    stats.cities,
    stats.candidates -
      stats.obsolete -
      stats.nonCity -
      stats.unnamed +
      stats.pairs,
  );
  fs.writeFileSync(
    ".local/cities-audit.json",
    JSON.stringify(
      {
        stats,
        obsolete: [...obsolete],
        nonCity: [...notCities],
        homonyms: same.map((a) => a.map((c) => [c.province, c.zh, c.en])),
        cities,
      },
      null,
      2,
    ),
  );
  return { atlas, names, stats };
}
