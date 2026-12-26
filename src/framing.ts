import type { Frame, World } from "./model";

export const maxEdge = 15360;

// 逻辑画幅负责碰撞、可见性和图标大小。输出只改变像素密度。
export function framing(
  w: Pick<World, "w" | "h" | "wrap">,
  f: Frame,
  whole: boolean,
  wide = false,
): Frame {
  if (whole) {
    const scale = Math.min(f.width / w.w, f.height / w.h);
    return {
      left: 0,
      top: 0,
      width: w.w * scale,
      height: w.h * scale,
      scale,
      wrap: w.wrap,
    };
  }
  if (!wide) return f;
  const width = Math.min(f.width, (f.height * 16) / 9),
    height = (width * 9) / 16;
  return {
    ...f,
    width,
    height,
    left: f.left + (f.width - width) / (2 * f.scale),
    top: f.top + (f.height - height) / (2 * f.scale),
  };
}

export function scaled(f: Frame, edge: number): Frame {
  const ratio = edge / Math.max(f.width, f.height);
  return {
    ...f,
    width: Math.max(1, Math.round(f.width * ratio)),
    height: Math.max(1, Math.round(f.height * ratio)),
    scale: f.scale * ratio,
  };
}
