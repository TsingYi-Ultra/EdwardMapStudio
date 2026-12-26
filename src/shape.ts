import * as hb from "harfbuzzjs";
type Letter = {
  id: number;
  mid: number;
  dx: number;
  dy: number;
  l: number;
  r: number;
  t: number;
  b: number;
};
export type Run = {
  letters: Letter[];
  span: number;
  missing: string[];
  text: string;
};
export class Typesetter {
  font: hb.Font;
  paths = new Map<number, string>();
  constructor(bytes: ArrayBuffer) {
    const face = new hb.Face(new hb.Blob(bytes));
    this.font = new hb.Font(face);
    this.font.setScale(2000, 2000);
  }
  shape(text: string, spacing: number): Run {
    const letters: Letter[] = [],
      missing: string[] = [];
    // 同一字素共享簇编号，拉丁连字和组合附标作为一组变换。
    const clusters = new Intl.Segmenter("zh-CN", { granularity: "grapheme" });
    let x = 0,
      top = Infinity,
      bottom = -Infinity;
    const buffer = new hb.Buffer();
    for (const { segment, index } of clusters.segment(text)) {
      for (const c of segment) {
        const u = c.codePointAt(0)!;
        if (
          !this.font.nominalGlyph(u) &&
          !/[\u200c\u200d\ufe00-\ufe0f]/u.test(c)
        )
          missing.push(c);
        buffer.add(u, index);
      }
    }
    if (!text.length) return { letters, span: 0, missing, text };
    buffer.guessSegmentProperties();
    buffer.setLanguage("zh-cn");
    hb.shape(this.font, buffer);
    const glyphs = buffer.getGlyphInfosAndPositions();
    for (let i = 0; i < glyphs.length;) {
      let j = i + 1;
      while (j < glyphs.length && glyphs[j].cluster === glyphs[i].cluster) j++;
      const adv = glyphs
          .slice(i, j)
          .reduce((n, g) => n + (g.xAdvance || 0) / 2000, 0),
        mid = x + adv / 2;
      for (; i < j; i++) {
        const g = glyphs[i],
          id = g.codepoint,
          e = this.font.glyphExtents(id);
        const dx = x + (g.xOffset || 0) / 2000 - mid,
          dy = -(g.yOffset || 0) / 2000;
        if (e && e.width && e.height) {
          const l = dx + e.xBearing / 2000,
            t = dy - e.yBearing / 2000,
            b = t - e.height / 2000;
          top = Math.min(top, t);
          bottom = Math.max(bottom, b);
          letters.push({ id, mid, dx, dy, l, r: l + e.width / 2000, t, b });
          if (!this.paths.has(id))
            this.paths.set(id, this.font.glyphToPath(id));
        }
        x += (g.xAdvance || 0) / 2000;
      }
      if (i < glyphs.length) x += spacing;
    }
    for (const g of letters) {
      g.mid -= x / 2;
      g.dy -= (top + bottom) / 2;
      g.t -= (top + bottom) / 2;
      g.b -= (top + bottom) / 2;
    }
    return { letters, span: x, missing, text };
  }
}
