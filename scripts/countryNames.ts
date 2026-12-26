import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import type { World } from "../src/model";

// Match the opening political names used by the map importer.
const openingKeys: Record<string, string> = {
  AFA: "AFA_neutrality",
  CHI: "CHI_neutrality",
  ENG: "ENG_democratic",
  MAN: "MAN_JAP_fascism_autonomy_puppet",
  PRC: "PRC_communism",
  SAU: "SAU_neutrality",
  SOV: "SOV_communism",
  USA: "USA_democratic",
};
export function heartsNames(read: (path: string) => string) {
  const en = new Map<string, string>();
  for (const file of ["countries", "countries_cosmetic"]) {
    const text = read("localisation/english/" + file + "_l_english.yml");
    for (const m of text.matchAll(/^\s*([A-Za-z0-9_]+):\d*\s*"([^"]+)"/gm))
      en.set(m[1], m[2].normalize("NFC"));
  }
  return (tag: string) => en.get(openingKeys[tag] ?? tag) ?? "";
}

// These place names differ by more than their character forms.
const taiwan: Record<string, string> = {
  意大利: "義大利",
  澳大利亚: "澳洲",
  新西兰: "紐西蘭",
  沙特阿拉伯: "沙烏地阿拉伯",
  老挝: "寮國",
  哥斯达黎加: "哥斯大黎加",
  危地马拉: "瓜地馬拉",
  洪都拉斯: "宏都拉斯",
  多米尼加: "多明尼加",
  萨尔瓦多: "薩爾瓦多",
  厄瓜多尔: "厄瓜多",
  埃塞俄比亚: "衣索比亞",
  也门: "葉門",
  叙利亚: "敘利亞",
  利比里亚: "賴比瑞亞",
  格鲁吉亚: "喬治亞",
  克罗地亚: "克羅埃西亞",
  塞尔维亚: "塞爾維亞",
  黑山: "蒙特內哥羅",
  突尼斯: "突尼西亞",
  塞拉利昂: "獅子山",
  卢旺达: "盧安達",
  布隆迪: "蒲隆地",
  马尔代夫: "馬爾地夫",
  塞浦路斯: "賽普勒斯",
  奥斯曼帝国: "鄂圖曼帝國",
  台湾: "臺灣",
  斯威士兰: "史瓦濟蘭",
  新南威尔士: "新南威爾斯",
};

export function localizeCountries(
  countries: World["countries"],
  english: (tag: string) => string,
  active: Iterable<string>,
) {
  // Convert at pack time only. The offline editor needs no conversion library.
  const entries = Object.entries(countries);
  const text = entries.map(([, c]) => c.name).join("\n");
  const converted = execFileSync(
    "powershell.exe",
    [
      "-NoProfile",
      "-NonInteractive",
      "-Command",
      [
        "$ErrorActionPreference='Stop'",
        "[Console]::InputEncoding=[Console]::OutputEncoding=[Text.UTF8Encoding]::new($false)",
        "Add-Type -AssemblyName Microsoft.VisualBasic",
        "[Console]::Write([Microsoft.VisualBasic.Strings]::StrConv([Console]::In.ReadToEnd(), [Microsoft.VisualBasic.VbStrConv]::TraditionalChinese, 2052))",
      ].join(";"),
    ],
    { input: text, encoding: "utf8", windowsHide: true },
  ).split(/\r?\n/);
  assert.equal(converted.length, entries.length);
  for (const [i, [tag, country]] of entries.entries()) {
    country.en = english(tag);
    country.tw =
      taiwan[country.name] ??
      converted[i].replaceAll("裏", "里").replaceAll("裡", "里");
  }
  for (const tag of active) {
    if (!tag) continue;
    const { en, tw } = countries[tag];
    assert.ok(
      en && tw && en !== tag && !/[\[\]$#\p{Script=Han}]/u.test(en),
      tag + " " + en,
    );
  }
}
