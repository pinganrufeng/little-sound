import { useEffect, useRef } from "react";

interface Props {
  peaks: number[];
  color: string;
  className?: string;
  /** 0..1 playhead position; omit for a static thumbnail */
  position?: number;
  /** visible window as fractions of the song, for zoom */
  view?: [number, number];
  onSeek?: (fraction: number) => void;
  dim?: boolean;
}

/** A canvas can't read CSS variables: "var(--name)" and "var(--name, fallback)" are looked up first. */
function resolveColor(c: string): string {
  const m = c.match(/^var\((--[\w-]+)(?:,\s*(.+))?\)$/);
  return m ? getComputedStyle(document.documentElement).getPropertyValue(m[1]).trim() || (m[2] ? resolveColor(m[2]) : "#b9a3ff") : c;
}

/** Mirrored peak waveform on a canvas, with playhead, zoom window and click-to-seek. */
export default function Waveform({ peaks, color: colorProp, className, position, view = [0, 1], onSeek, dim }: Props) {
  const ref = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const cv = ref.current;
    if (!cv) return;
    const draw = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const w = Math.max(1, Math.floor(cv.clientWidth * dpr));
      const h = Math.max(1, Math.floor(cv.clientHeight * dpr));
      if (cv.width !== w || cv.height !== h) {
        cv.width = w;
        cv.height = h;
      }
      const g = cv.getContext("2d")!;
      const color = resolveColor(colorProp);
      g.clearRect(0, 0, w, h);
      if (!peaks.length) return;
      const [a, b] = view;
      const n = peaks.length;
      const mid = h / 2;
      const bar = Math.max(1, Math.round(dpr * (w > 300 ? 2 : 1)));
      const gap = w > 300 ? bar : 0;
      const cols = Math.floor(w / (bar + gap));
      const played = position == null ? -1 : (position - a) / (b - a);
      for (let i = 0; i < cols; i++) {
        const f0 = a + ((b - a) * i) / cols;
        const f1 = a + ((b - a) * (i + 1)) / cols;
        let m = 0;
        const s = Math.floor(f0 * n);
        const e = Math.max(s + 1, Math.ceil(f1 * n));
        for (let k = s; k < e && k < n; k++) if (peaks[k] > m) m = peaks[k];
        const amp = Math.max(dpr, Math.min(1, m) * (mid - 2));
        const x = i * (bar + gap);
        const isPlayed = played >= 0 && i / cols <= played;
        g.globalAlpha = (dim ? 0.35 : 1) * (position == null ? 0.9 : isPlayed ? 1 : 0.5);
        g.fillStyle = color;
        g.fillRect(x, mid - amp, bar, amp * 2);
      }
      g.globalAlpha = 1;
      if (played >= 0 && played <= 1) {
        g.fillStyle = "#ffffff";
        g.shadowColor = color;
        g.shadowBlur = 8 * dpr;
        g.fillRect(Math.round(played * w), 0, Math.max(1, dpr * 1.5), h);
        g.shadowBlur = 0;
      }
    };
    draw();
    const ro = new ResizeObserver(draw);
    ro.observe(cv);
    return () => ro.disconnect();
  }, [peaks, colorProp, position, view[0], view[1], dim]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <canvas
      ref={ref}
      className={className}
      onClick={(e) => {
        if (!onSeek) return;
        const r = (e.target as HTMLCanvasElement).getBoundingClientRect();
        const f = (e.clientX - r.left) / r.width;
        onSeek(view[0] + f * (view[1] - view[0]));
      }}
    />
  );
}
