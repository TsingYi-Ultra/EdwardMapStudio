import { indexBlocks, type World } from "../model";
export function decodePack(
  b: ArrayBuffer,
  descriptor: { id: string; format: number; presets: readonly string[] },
  width: number,
  height: number,
): World {
  try {
    const size = new DataView(b).getUint32(0, true);
    const m = JSON.parse(
      new TextDecoder().decode(new Uint8Array(b, 4, size)),
    ) as World;
    const n = m.w * m.h,
      start = 4 + size + n * 2;
    const p = m.pack;
    if (
      !p ||
      p.id !== descriptor.id ||
      p.format !== descriptor.format ||
      m.key !== p.source ||
      (p.curves + p.locked) * 8 + start + 32 !== b.byteLength ||
      !m.cityAtlas ||
      m.cityAtlas.cities.length !== p.cityCount ||
      m.starts.length !== descriptor.presets.length - 1 ||
      m.w !== width ||
      m.h !== height ||
      (descriptor.format === 4 &&
        (!m.vic ||
          m.vic.ids.length !== m.kind.length ||
          !m.vic.ids.slice(1).every((id) => /^x[0-9A-F]{6}$/.test(id))))
    )
      throw Error();
    m.grid = new Uint16Array(b, 4 + size, n);
    indexBlocks(m);
    const sparse = new Uint32Array(b, start, (p.curves + p.locked) * 2);
    m.curves = new Uint32Array(n);
    for (let i = 0; i < sparse.length; i += 2)
      m.curves[sparse[i]] = sparse[i + 1];
    return m;
  } catch {
    throw Error(
      "内置地图不完整，请重新运行 Edward Map Studio 1.1.5 安装程序。",
    );
  }
}
