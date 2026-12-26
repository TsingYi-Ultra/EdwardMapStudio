import { invoke } from "@tauri-apps/api/core";
import type { Model, Project } from "./model";
import { tr } from "./i18n";
type Prefs = {
  dark?: boolean;
  language?: string;
  recent: string[];
  matte: boolean;
};
export type Init = { verification?: boolean; prefs: Prefs; recovery: boolean };
export type Scene = {
  verification?: boolean;
  m: Model;
  path: string | null;
  bytes: ArrayBuffer;
  prefs: Prefs;
};
export type Opened = { doc: Project; path: string | null; restored: boolean };
export const info = () => invoke<Init>("settings");
export const explanation = (e: unknown) => {
  const s = e instanceof Error ? e.message : String(e);
  if (s.startsWith("写入失败，"))
    return tr("写入失败，请检查剩余空间或另选位置");
  if (e instanceof Error || /[\u3400-\u9fff]/u.test(s)) return tr(s);
  return tr("无法读取或处理这些数据，请检查文件和本机权限后重试。");
};
export const base = (p: string | null) =>
  p
    ?.split(/[\\/]/)
    .pop()
    ?.replace(/\.ems$/i, "") || tr("未命名地图");
