import { tr } from "../i18n";
import type { Countries } from "./customCountries";

export const dimensions = { flag: [384, 256], portrait: [156, 210] } as const;
export type ImageKind = keyof typeof dimensions;

// The project stores fixed-size RGB pixels. No paths or original file metadata are retained.
export function encodeBase64(bytes: Uint8Array) {
  let s = "";
  for (let i = 0; i < bytes.length; i += 32768)
    s += String.fromCharCode(...bytes.subarray(i, i + 32768));
  return btoa(s);
}

export function validImage(kind: ImageKind, data: string) {
  const [width, height] = dimensions[kind];
  return (
    typeof data === "string" &&
    data.length === width * height * 4 &&
    !/[^A-Za-z0-9+/]/.test(data)
  );
}

export function pixels(kind: ImageKind, data: string) {
  if (!validImage(kind, data)) throw Error(tr("图片数据无效。"));
  return Uint8Array.from(atob(data), (s) => s.charCodeAt(0));
}

export async function readImage(kind: ImageKind, file: File) {
  if (
    !["image/jpeg", "image/png", "image/webp"].includes(file.type) ||
    file.size > 12 * 1024 * 1024
  )
    throw Error(tr("请上传 12 MB 以内的 PNG、JPEG 或 WebP 图片。"));
  const image = await createImageBitmap(file);
  try {
    const [w, h] = dimensions[kind];
    const surface = document.createElement("canvas");
    surface.width = w;
    surface.height = h;
    const ctx = surface.getContext("2d")!;
    ctx.imageSmoothingQuality = "high";
    ctx.fillStyle = "#fff";
    ctx.fillRect(0, 0, w, h);
    if (kind === "flag") ctx.drawImage(image, 0, 0, w, h);
    else {
      const scale = Math.max(w / image.width, h / image.height);
      const sw = w / scale,
        sh = h / scale;
      ctx.drawImage(
        image,
        (image.width - sw) / 2,
        (image.height - sh) / 2,
        sw,
        sh,
        0,
        0,
        w,
        h,
      );
    }
    const rgba = ctx.getImageData(0, 0, w, h).data;
    const rgb = new Uint8Array(w * h * 3);
    for (let i = 0; i < w * h; i++)
      rgb.set(rgba.subarray(i * 4, i * 4 + 3), i * 3);
    return encodeBase64(rgb);
  } finally {
    image.close();
  }
}

export function previewImage(kind: ImageKind, data: string) {
  const [width, height] = dimensions[kind];
  const rgb = pixels(kind, data);
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d")!;
  const image = ctx.createImageData(width, height);
  for (let i = 0; i < width * height; i++) {
    image.data.set(rgb.subarray(i * 3, i * 3 + 3), i * 4);
    image.data[i * 4 + 3] = 255;
  }
  ctx.putImageData(image, 0, 0);
  return canvas.toDataURL();
}

// Uncompressed DDS, A8R8G8B8, one level. Both engines accept legacy headers.
export function texture(kind: ImageKind, data: string) {
  const [width, height] = dimensions[kind];
  const image = pixels(kind, data);
  const out = new Uint8Array(128 + width * height * 4);
  const header = new DataView(out.buffer);
  const word = (i: number, n: number) => header.setUint32(i * 4, n, true);
  [0x20534444, 124, 0x100f, height, width, width * 4].forEach((n, i) =>
    word(i, n),
  );
  [32, 0x41, 0, 32, 0xff0000, 0xff00, 0xff, 0xff000000, 0x1000].forEach(
    (n, i) => word(19 + i, n),
  );
  for (let i = 0; i < width * height; i++)
    out.set(
      [image[3 * i + 2], image[3 * i + 1], image[3 * i], 255],
      128 + 4 * i,
    );
  return out;
}

export function textures(custom: Countries, victoria: boolean) {
  const files: Record<string, Uint8Array> = {};
  for (const { tag, profile: p } of custom.values()) {
    if (victoria && p?.flag)
      files[`gfx/coat_of_arms/textured_emblems/te_ems_${tag}.dds`] = texture(
        "flag",
        p.flag,
      );
    if (!victoria && p?.portrait && p.leader)
      files[`gfx/leaders/EMS/Portrait_${tag}.dds`] = texture(
        "portrait",
        p.portrait,
      );
  }
  return files;
}
