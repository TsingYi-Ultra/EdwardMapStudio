import { invoke } from "@tauri-apps/api/core";
import { descriptor as victoria, decodeVictoria } from "./vic3";
import type { World, Project } from "../model";
import { descriptor, decodeMap } from "./hoi4";
export const bundled = (name: string) =>
  invoke<ArrayBuffer>("bundled", { name });
export const available = [
  {
    id: "hoi4",
    title: "钢铁雄心 IV",
    pack: descriptor,
    open: async () => decodeMap(await bundled(descriptor.world)),
  },
  {
    id: "vic3",
    title: "维多利亚 3",
    pack: victoria,
    open: async () => decodeVictoria(await bundled(victoria.world)),
  },
];
export const moduleOf = (w: World) =>
  available.find((a) => a.id === (w.vic ? "vic3" : "hoi4"))!;
export function projectModule(p: Project) {
  const module = available.find(
    (a) => a.id === (p.version < 4 ? "hoi4" : p.module),
  );
  if (!module || (p.version > 1 && p.dataset !== module.pack.id))
    throw Error("地图版本不一致。请使用匹配此项目的游戏模块和数据包。");
  return module;
}
