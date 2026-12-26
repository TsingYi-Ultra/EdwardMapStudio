import { decodePack } from "./decoder";
export const presets = ["空白地图", "1936 年开局", "1939 年开局"] as const;
export const descriptor = {
  id: "hoi4-27391996-e0b78925f7f93634",
  format: 3,
  world: "world.bin",
  art: "atlas.png",
  version: "1.20.2.1",
  presets,
};
export const decodeMap = (b: ArrayBuffer) =>
  decodePack(b, descriptor, 5632, 2048);
