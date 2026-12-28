import { useEffect, useRef } from "react";

export type OrbState = "idle" | "listening" | "thinking" | "speaking";

// Centre and half-height of the eight bars in assets/fasttalk-mark.png.
const bars = [
  [54, 21],
  [108, 47],
  [166, 86],
  [225, 143],
  [286, 143],
  [345, 86],
  [404, 47],
  [457, 21],
];
const stretch: Record<OrbState, (i: number, t: number) => number> = {
  idle: () => 1,
  listening: (i, t) =>
    0.5 + 0.22 * Math.sin(t * 3.1 + i) + 0.14 * Math.sin(t * 5.3 - i * 1.7),
  thinking: (i, t) => 0.3 + 0.75 * Math.max(0, Math.cos(t * 4.6 - i * 0.75)),
  speaking: (i, t) =>
    0.35 + 0.75 * Math.abs(Math.sin(t * 6.2 + i * 1.3) * Math.cos(t * 2.1 + i)),
};

export function Orb({ state }: { state: OrbState }) {
  const ref = useRef<SVGSVGElement>(null);
  const heights = useRef(bars.map(([, h]) => h));
  useEffect(() => {
    if (document.documentElement.hasAttribute("data-calm")) return;
    let frame = 0;
    const draw = (now: number) => {
      let moving = state !== "idle";
      bars.forEach(([, full], i) => {
        const goal = Math.max(21, full * stretch[state](i, now / 1000));
        const gap = goal - heights.current[i];
        if (Math.abs(gap) > 0.5) moving = true;
        const h = (heights.current[i] += gap * 0.2);
        const bar = ref.current?.children[i];
        bar?.setAttribute("y", String(256 - h));
        bar?.setAttribute("height", String(h * 2));
      });
      if (moving) frame = requestAnimationFrame(draw);
    };
    frame = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(frame);
  }, [state]);
  return (
    <svg
      aria-hidden
      ref={ref}
      viewBox="32 112 446 288"
      className={"mark" + (state === "idle" ? "" : " on")}
    >
      {bars.map(([x, h]) => (
        <rect
          key={x}
          x={x - 22}
          y={256 - h}
          width={44}
          height={h * 2}
          rx={22}
        />
      ))}
    </svg>
  );
}
