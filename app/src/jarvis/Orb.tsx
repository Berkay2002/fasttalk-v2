import { useEffect, useRef } from "react";

// Latitude rings on a gently distorted sphere. The back hemisphere is dimmer.
export function Orb({ active }: { active: boolean }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = ref.current!,
      ctx = canvas.getContext("2d")!;
    const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
    const dpr = Math.min(devicePixelRatio, 2);
    canvas.width = 320 * dpr;
    canvas.height = 220 * dpr;
    ctx.scale(dpr, dpr);
    let frame = 0,
      prev = -100;
    const render = (now: number) => {
      if (!reduced) frame = requestAnimationFrame(render);
      if (now - prev < 1000 / (active ? 36 : 14)) return;
      prev = now;
      const t = now * (active ? 0.002 : 0.00045);
      ctx.clearRect(0, 0, 320, 220);
      ctx.globalCompositeOperation = "lighter";
      for (let i = 0; i < 78; i++) {
        const lat = Math.PI * (i / 77 - 0.5),
          r = Math.cos(lat),
          h = Math.sin(lat);
        const n = Math.floor(160 * r) + 4;
        for (let j = 0; j < n; j++) {
          const a = (Math.PI * 2 * j) / n + t * 0.33;
          const x = r * Math.cos(a),
            z = r * Math.sin(a);
          const wave =
            Math.sin(4 * x + 2 * z + t) * Math.cos(3 * h - t) +
            0.42 * Math.cos(8 * z + t);
          const radius = 77 + wave * (active ? 12 : 5);
          const y = h * radius + x * 17 + 10 * z + wave * 8;
          const rim = Math.max(0, 1 - Math.abs(z));
          ctx.fillStyle = y > 20 ? "#a495ff" : x < 0.1 ? "#67caff" : "#758bff";
          ctx.globalAlpha = Math.min(
            1,
            (z < 0 ? 0.12 : 0.56) + 0.37 * rim + 0.1 * wave,
          );
          const size = 0.68 + 0.62 * rim + 0.36 * Math.sin(a * 3 + lat * 8 + t);
          ctx.fillRect(160 + x * radius, 110 + y, size, size);
        }
      }
    };
    render(0);
    return () => cancelAnimationFrame(frame);
  }, [active]);
  return <canvas aria-hidden ref={ref} className="orb" />;
}
