import { invoke } from "@tauri-apps/api/core";
import { useRef, useState } from "react";
import { tr } from "./i18n";

export function applyTheme(dark: boolean) {
  document.documentElement.dataset.theme = dark ? "dark" : "light";
}

// Keep the switch live while the rest of the page is revealed from its knob.
function reveal(dark: boolean, origin: DOMRect) {
  if (
    !document.startViewTransition ||
    matchMedia("(prefers-reduced-motion: reduce)").matches
  ) {
    applyTheme(dark);
    return;
  }
  const cx = origin.left + origin.width / 2,
    cy = origin.top + origin.height / 2;
  const radius = Math.ceil(
    Math.hypot(Math.max(cx, innerWidth - cx), Math.max(cy, innerHeight - cy)),
  );
  const transition = document.startViewTransition(() => applyTheme(dark));
  void transition.ready
    .then(() => {
      const circle = (r: number) => `circle(${r}px at ${cx}px ${cy}px)`;
      document.documentElement.animate(
        [{ clipPath: circle(0) }, { clipPath: circle(radius) }],
        {
          pseudoElement: "::view-transition-new(root)",
          easing: "cubic-bezier(.65,0,.35,1)",
          duration: 820,
        },
      );
    })
    .catch(() => {
      // A second click or a window resize can supersede this snapshot.
    });
}

export function ThemeToggle() {
  const [dark, setDark] = useState(
    () => document.documentElement.dataset.theme === "dark",
  );
  const [failed, setFailed] = useState(false);
  const knob = useRef<HTMLSpanElement>(null);
  const writes = useRef(Promise.resolve());
  function toggle() {
    const next = !dark;
    setDark(next);
    const slider = knob.current!;
    if (!matchMedia("(prefers-reduced-motion: reduce)").matches) {
      slider.animate(
        { scale: ["1 1", ".88 1.1", "1.17 .88", ".94 1.06", "1 1"] },
        { duration: 730, easing: "ease-in-out" },
      );
    }
    reveal(next, slider.getBoundingClientRect());
    // Serialize writes when the user reverses the animation.
    writes.current = writes.current
      .then(() => invoke("set_dark", { value: next }))
      .then(
        () => setFailed(false),
        () => setFailed(true),
      );
  }
  return (
    <div className="themeControl">
      <button
        type="button"
        role="switch"
        className="skySwitch"
        aria-label={tr("深色主题")}
        aria-checked={dark}
        title={tr(dark ? "切换至浅色主题" : "切换至深色主题")}
        onClick={toggle}
      >
        <span aria-hidden="true" className="sky">
          <span className="nightSky" />
          <span className="hills" />
          <span className="clouds" />
          <span className="fireflies" />
        </span>
        <span aria-hidden="true" className="orbit" ref={knob}>
          <span className="sunlight" />
          <span className="orb" />
        </span>
      </button>
      {failed && (
        <small role="alert">{tr("无法保存主题设置，请检查写入权限。")}</small>
      )}
    </div>
  );
}
