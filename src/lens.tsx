// 仅为三处选择表面提供轻微边缘折射。中性灰中心维持原位，文字与图标始终在滤镜上方。
function displacement() {
  const canvas = document.createElement("canvas");
  const w = (canvas.width = 192),
    h = (canvas.height = 96),
    ctx = canvas.getContext("2d")!;
  const map = ctx.createImageData(w, h);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const edge = (pos: number, length: number) => {
        const t = Math.min(1, Math.min(pos, length - pos - 1) / 9);
        return (
          Math.sign(length / 2 - pos) *
          Math.pow(1 - t, 2) *
          (0.55 + Math.sin(t * Math.PI))
        );
      };
      const i = (y * w + x) * 4;
      map.data.set(
        [
          128 + Math.round(115 * edge(x, w)),
          128 + Math.round(115 * edge(y, h)),
          128,
          255,
        ],
        i,
      );
    }
  ctx.putImageData(map, 0, 0);
  return canvas.toDataURL();
}
let pixels: string | undefined;
export function LensFilter() {
  if (!CSS.supports("backdrop-filter", "url('#selectLens') saturate(115%)"))
    return null;
  pixels ??= displacement();
  return (
    <svg
      width="0"
      height="0"
      aria-hidden="true"
      style={{ position: "absolute", pointerEvents: "none" }}
    >
      <defs>
        <filter
          id="selectLens"
          x="0%"
          y="0%"
          width="100%"
          height="100%"
          colorInterpolationFilters="sRGB"
        >
          <feImage
            href={pixels}
            x="0"
            y="0"
            width="100%"
            height="100%"
            preserveAspectRatio="none"
            result="lensMap"
          />
          <feDisplacementMap
            in="SourceGraphic"
            in2="lensMap"
            xChannelSelector="R"
            yChannelSelector="G"
            scale="8"
          />
        </filter>
      </defs>
    </svg>
  );
}
