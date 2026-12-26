export async function profile(page, click) {
  const bench = async (mode) =>
    page.evaluate(async (mode) => {
      const c = document.querySelector(".world"),
        frames = [],
        delays = [],
        draws = [];
      let before = 0,
        stamp = 0,
        frame = 0;
      const gl = c.getContext("webgl2"),
        original = gl.drawArrays;
      gl.drawArrays = function (...args) {
        const r = original.apply(this, args);
        if (stamp && frame > 20) draws.push(performance.now() - stamp);
        return r;
      };
      await new Promise((resolve) => {
        function loop(now) {
          if (frame > 20) {
            frames.push(now - before);
            delays.push(performance.now() - stamp);
          }
          before = now;
          stamp = performance.now();
          const opts = {
            clientX: 1220 + 200 * Math.sin(frame * 0.052),
            clientY: 440 + 45 * Math.cos(frame * 0.093),
            bubbles: true,
            cancelable: true,
          };
          if (mode === "缩放")
            c.dispatchEvent(
              new WheelEvent("wheel", {
                ...opts,
                deltaY: frame % 80 < 40 ? -14 : 14,
              }),
            );
          else
            c.dispatchEvent(
              new PointerEvent("pointermove", {
                ...opts,
                pointerId: 1,
                pointerType: "mouse",
                buttons: mode === "平移" ? 4 : 1,
              }),
            );
          if (++frame < 201) requestAnimationFrame(loop);
          else resolve();
        }
        requestAnimationFrame(loop);
      });
      gl.drawArrays = original;
      const stats = (a) => {
        a.sort((a, b) => a - b);
        return [
          a.length,
          a[Math.floor(a.length / 2)],
          a[Math.ceil(a.length * 0.95) - 1],
        ];
      };
      return {
        mode,
        frame: stats(frames),
        submit: stats(draws),
        next: stats(delays),
      };
    }, mode);
  console.log(await bench("缩放"));
  await page.mouse.move(1220, 485);
  await page.mouse.down({ button: "middle" });
  console.log(await bench("平移"));
  await page.mouse.up({ button: "middle" });
  await click("适应全图");
  await click("拖动填色");
  await page.mouse.move(1220, 485);
  await page.mouse.down();
  console.log(await bench("笔刷"));
  await page.keyboard.press("Escape");
  await page.mouse.up();
}
