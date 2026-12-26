import { Model, type World } from "../src/model";
import { Topology } from "../src/geometry";
// 1936 年地图中的三片真实陆地以及爱尔兰外海一座只有两个栅格的岛。
export function exampleCountry(w: World) {
  const m = new Model(w),
    base = new Model(w, 1),
    t = new Topology({ ...w, grid: w.blocks! });
  const find = (tag: string) =>
    [...base.groups.values()].find((g) => g.tag === tag)!.id;
  const parts = (tag: string) => t.parts(base.fill, find(tag));
  const ireland = parts("IRE");
  const regions = [
    parts("FRA").find((a) => a.left === 2732)!,
    parts("ENG").find((a) => a.left === 2699)!,
    ireland[0],
    ireland.find((a) => a.pixels.length === 2)!,
  ];
  const ids = regions.map((a) => [
    ...new Set(a.pixels.map((i) => w.blocks![i])),
  ]);
  for (const b of ids.flat()) m.fill[b] = m.active;
  m.group.label.text = m.group.name = "海峡联邦";
  m.group.color = "#356d72";
  Object.assign(m.view, {
    cityMode: "关闭",
    x: 2782,
    y: 505,
    zoom: 6.95,
    provinces: false,
    states: false,
  });
  return { m, ids, areas: regions.map((a) => a.pixels.length) };
}
