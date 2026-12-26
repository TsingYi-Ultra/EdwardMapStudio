import { tr } from "../i18n";
import type { World } from "../model";
import { blocks, body, codes, stateHistory } from "./jomini";
export type VictoriaSource = {
  history: string;
  regions: Record<string, string>;
};
export function victoriaFiles(
  w: World,
  source: VictoriaSource,
  owners: string[],
  changed: Set<number>,
  custom?: ReadonlyMap<string, unknown>,
) {
  const { ids, keys } = w.vic!;
  const byID = new Map(ids.map((id, p) => [id, p]));
  const byKey = new Map(Object.entries(keys).map(([s, key]) => [key, +s]));
  const files: Record<string, string> = {};
  const geographic = new Set<number>();
  for (const [file, txt] of Object.entries(source.regions)) {
    for (const b of blocks(txt)) {
      const state = byKey.get(b.key),
        prov = b.children.find((c) => c.key === "provinces");
      if (
        !state ||
        !prov ||
        +body(txt, b).match(/\bid\s*=\s*(\d+)/)![1] !== state
      )
        throw Error(tr("地理州编号无效　") + b.key);
      for (const id of codes(body(txt, prov))) {
        const p = byID.get(id);
        if (!p || w.state[p] !== state)
          throw Error(tr("州与地图省份不一致　") + id);
        geographic.add(p);
      }
    }
    files["map_data/state_regions/" + file] = "\uFEFF" + txt;
  }
  const edits: [number, number, string][] = [];
  let history = source.history;
  for (const s of stateHistory(history)) {
    const state = byKey.get(s.key)!;
    if (!changed.has(state)) continue;
    const portions = new Map<string, string[]>();
    const seen = new Set<string>();
    for (const part of s.parts)
      for (const id of part.ids) {
        if (seen.has(id)) continue;
        seen.add(id);
        const p = byID.get(id)!;
        const tag = owners[p];
        if (!tag || w.state[p] !== state)
          throw Error(tr("无法确定省份归属　") + id);
        if (!portions.has(tag)) portions.set(tag, []);
        portions.get(tag)!.push(id);
      }
    // Keep a transferred state's place in the load order. Dynamic names
    // can query already created islands while later states are initialized.
    const existing = new Set(s.parts.map((p) => p.owner));
    for (const part of s.parts) {
      let owner = part.owner;
      if (!portions.has(owner)) {
        const successor = owners[byID.get(part.ids[0])!];
        if (
          !existing.has(successor) &&
          portions.has(successor) &&
          part.ids.every((id) => owners[byID.get(id)!] === successor)
        ) {
          owner = successor;
          const prefix = history.slice(part.begin, part.owned.start);
          edits.push([
            part.begin,
            part.owned.start,
            prefix.replace(
              /(\bcountry\s*=\s*"?c:)\w+/,
              (_, start) => start + owner,
            ),
          ]);
        }
      }
      const next = portions.get(owner);
      if (!next) edits.push([part.start, part.end, ""]);
      else
        edits.push([
          part.owned.begin,
          part.owned.end - 1,
          " " + next.join(" ") + " ",
        ]);
      portions.delete(owner);
    }
    const tail = s.parts.at(-1)!.end;
    const extra = Array.from(
      portions,
      ([tag, list]) =>
        "\n\t\tcreate_state = {\n\t\t\tcountry = c:" +
        tag +
        "\n\t\t\towned_provinces = { " +
        list.join(" ") +
        " }\n\t\t}",
    ).join("");
    if (extra) edits.push([tail, tail, extra]);
  }
  edits.sort((a, b) => a[0] - b[0]);
  let result = "",
    last = 0;
  for (const [i, j, txt] of edits) {
    result += history.slice(last, i) + txt;
    last = j;
  }
  result += history.slice(last);
  const assigned = new Map<number, string>();
  for (const s of stateHistory(result)) {
    const region = byKey.get(s.key);
    for (const part of s.parts) {
      if (
        !part.ids.length ||
        (!Object.hasOwn(w.countries, part.owner) && !custom?.has(part.owner))
      )
        throw Error(tr("国家或建州记录无效　") + s.key);
      for (const id of part.ids) {
        const p = byID.get(id);
        if (
          !p ||
          w.state[p] !== region ||
          !geographic.has(p) ||
          w.kind[p] !== 1 ||
          (changed.has(region) && assigned.has(p))
        )
          throw Error(tr("无法核对省份　") + id);
        assigned.set(p, part.owner);
      }
    }
  }
  for (let p = 1; p < ids.length; p++)
    if (w.kind[p] === 1 && assigned.get(p) !== owners[p])
      throw Error(tr("导出归属不一致　") + ids[p]);
  files["common/history/states/00_states.txt"] = "\uFEFF" + result;
  return files;
}
