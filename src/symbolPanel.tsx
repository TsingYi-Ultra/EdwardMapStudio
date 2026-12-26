import { tr } from "./i18n";
import { useEffect, useRef, useState } from "react";
import { ArrowDownToLine, ArrowUpToLine, Plus, Trash2, X } from "lucide-react";
import type { Engine } from "./engine";
import { badges } from "./model";
import { artwork } from "./symbols";
import { Action, NumberField } from "./ui";

export function SymbolPanel({ engine: e }: { engine: Engine }) {
  const tool = e.symbols,
    selected = tool.item,
    shape = selected?.shape ?? tool.settings.shape;
  const color = useRef<HTMLInputElement>(null);
  const [bottom, setBottom] = useState(false);
  useEffect(() => {
    const el = color.current;
    if (!el) return;
    const commit = () => tool.style({ color: el.value });
    el.addEventListener("change", commit);
    return () => el.removeEventListener("change", commit);
  }, [tool, selected?.id, selected?.color]);
  return (
    <div
      className={
        "arrowPanel badgePanel popover float" + (bottom ? " bottom" : "")
      }
      role="group"
      aria-label={tr("战斗图标设置")}
    >
      <div className="row">
        <div className="seg">
          {badges.map((name) => (
            <Action
              key={name}
              label={name}
              shortcut={artwork[name].hint}
              selected={shape === name}
              go={() =>
                selected ? tool.style({ shape: name }) : tool.choose(name)
              }
            >
              <svg viewBox="-20 -20 40 40" aria-hidden="true">
                {artwork[name].body.map((d) => (
                  <path key={d} d={d} fill="currentColor" stroke="none" />
                ))}
                <path
                  d={artwork[name].detail}
                  stroke="var(--paper,#fff9ed)"
                  strokeWidth="2"
                  fill="none"
                />
              </svg>
              {tr(name)}
            </Action>
          ))}
        </div>
        {selected && (
          <>
            <i className="divider" />
            <NumberField
              title="大小"
              value={selected.size}
              min={1}
              max={128}
              update={(size) => tool.style({ size })}
            />
            <NumberField
              title="角度"
              value={selected.angle}
              min={0}
              max={360}
              step={0.1}
              update={(angle) => tool.style({ angle })}
            />
            <label>
              {tr("颜色")}
              <input
                key={selected.id + "-" + selected.color}
                type="color"
                title={tr("图标颜色")}
                aria-label={tr("图标颜色")}
                ref={color}
                defaultValue={selected.color}
              />
            </label>
            <i className="divider" />
            <Action label="新建图标" go={() => tool.reset()}>
              <Plus />
              {tr("新建")}
            </Action>
            <Action label="删除图标" shortcut="Delete" go={() => tool.remove()}>
              <Trash2 />
            </Action>
          </>
        )}
        <Action
          label={bottom ? tr("面板移到上方") : tr("面板移到下方")}
          go={() => setBottom(!bottom)}
        >
          {bottom ? <ArrowUpToLine /> : <ArrowDownToLine />}
        </Action>
        <Action
          label="退出图标工具"
          shortcut="Esc"
          go={() => {
            e.cancel();
            tool.reset();
            e.tool = "单点填色";
            e.cursor();
          }}
        >
          <X />
        </Action>
      </div>
      <small>
        {tr("图标随地图同比缩放。")}{" "}
        {selected
          ? tr("拖动图标移动，单击空处继续放置。按 Delete 删除，Esc 退出。")
          : tr("单击地图放置，也可标在水面或线条上。空格拖动平移。")}
      </small>
    </div>
  );
}
