import assert from "node:assert/strict";
import type { City, CityAtlas } from "../src/model";
import names from "./city-names-tw.json";
import { Typesetter } from "../src/shape";
export function fontAtlas(
  cities: City[],
  fontBytes: Buffer,
  game: keyof typeof names,
) {
  const taiwan: Record<string, string> = names[game];
  const font = new Typesetter(
    fontBytes.buffer.slice(
      fontBytes.byteOffset,
      fontBytes.byteOffset + fontBytes.length,
    ) as ArrayBuffer,
  );
  const atlas: CityAtlas = { cities, runs: {}, outlines: {} };
  for (const c of cities) {
    for (const [era, n] of Object.entries({ 0: c, ...c.historical })) {
      const key = era === "0" ? c.id : c.id + "@" + era;
      const tw = taiwan[key];
      assert.ok(tw && /\p{Script=Han}/u.test(tw), "缺少台灣地名 " + key);
      n.tw = tw;
      for (const text of [n.zh, n.en, tw]) {
        if (Object.hasOwn(atlas.runs, text)) continue;
        const r = font.shape(text, 0.012);
        assert.deepEqual(r.missing, [], "内置字体缺字 " + text);
        assert.ok(r.letters.length, text);
        const left = Math.min(...r.letters.map((a) => a.mid + a.l));
        const right = Math.max(...r.letters.map((a) => a.mid + a.r));
        const height =
          Math.max(...r.letters.map((a) => a.b)) -
          Math.min(...r.letters.map((a) => a.t));
        atlas.runs[text] = {
          width: Math.ceil((right - left) * 2000),
          height: Math.ceil(height * 2000),
          glyphs: r.letters.flatMap((g) => [
            g.id,
            Math.round((g.mid + g.dx - left) * 2000),
            Math.round(g.dy * 2000),
          ]),
        };
      }
    }
  }
  for (const [id, d] of font.paths) atlas.outlines[id] = d;
  return atlas;
}
