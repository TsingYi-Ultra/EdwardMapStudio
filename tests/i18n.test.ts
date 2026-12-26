import assert from "node:assert/strict";
import test from "node:test";
import { locale, setLocale, tr, dateName } from "../src/i18n";
import messages from "../src/i18n/messages.json";
import fs from "node:fs";
import { dataNote } from "../src/help";
import { decodeMap } from "../src/modules/hoi4";
import { decodeVictoria } from "../src/modules/vic3";

test("三语目录每条消息都有两份翻译，保留变量和自定义文本", () => {
  const slots = (s: string) => s.match(/\{\d+\}/g)?.sort() ?? [];
  for (const [key, pair] of Object.entries(messages)) {
    assert.equal(pair.length, 2, key);
    for (const text of pair) {
      assert.ok(text.trim(), key);
      assert.deepEqual(slots(text), slots(key), key);
    }
  }
  try {
    setLocale("en-US");
    assert.equal(dateName([1939, 8, 14]), "8/14/1939");
    assert.equal(
      tr("{0}（领地 {1}）", "地图 {1}", 18),
      "地图 {1} (territory 18)",
    );
    assert.equal(tr("导出地图数据"), "Export map data");
    setLocale("zh-TW");
    assert.equal(tr("导出地图数据"), "匯出地圖資料");
    assert.equal(tr("关于"), "關於");
    setLocale("invalid");
    assert.equal(locale(), "zh-CN");
    assert.equal(tr("导出地图数据"), "导出地图数据");
  } finally {
    setLocale();
  }
});

test("两款地图的全部资源说明均有三语文本", () => {
  const load = (module: string) =>
    fs.readFileSync("src-tauri/resources/" + module + "/world.bin")
      .buffer as ArrayBuffer;
  const notes = [
    ...decodeMap(load("hoi4")).notes,
    ...decodeVictoria(load("vic3")).notes,
  ];
  assert.equal(notes.length, 13);
  try {
    for (const note of notes) {
      setLocale("zh-CN");
      assert.equal(dataNote(note), note);
      setLocale("en-US");
      assert.doesNotMatch(dataNote(note), /\p{Script=Han}/u);
      setLocale("zh-TW");
      assert.notEqual(dataNote(note), note);
    }
  } finally {
    setLocale();
  }
});
