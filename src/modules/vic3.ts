import { decodePack } from "./decoder";
export const descriptor = {
  id: "vic3-27028128-7890b13deae9cffd",
  format: 4,
  world: "vic3.bin",
  art: "victoria.png",
  version: "1.15.3",
  presets: ["空白地图", "1836 年开局"] as const,
};
export const decodeVictoria = (b: ArrayBuffer) =>
  decodePack(b, descriptor, 8192, 3616);
