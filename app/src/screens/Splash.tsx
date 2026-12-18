import { useEffect, useRef, useState } from "react";
import type { Lang } from "../i18n";
import { strings } from "../i18n";

type Stage = "draw" | "text" | "morph" | "leave";

const MAX_PARTICLES = 2600; // particles used for the 中文 morph
const DRAW_MS = 2600;
const MORPH_MS = 3000;

function waveY(x: number, t: number, amp: number) {
  // a calm, musical waveform: a few sines under a soft envelope
  const env = Math.sin(Math.PI * Math.min(Math.max(x, 0), 1)) ** 1.4;
  const s =
    Math.sin(x * 22 + t * 1.6) * 0.55 + Math.sin(x * 47 - t * 2.3) * 0.25 + Math.sin(x * 9 + t * 0.7) * 0.35;
  return s * env * amp;
}

async function textTargets(w: number, h: number, cy: number): Promise<[number, number][]> {
  const size = Math.min(w * 0.3, h * 0.36);
  try {
    await document.fonts.load(`700 ${Math.round(size)}px "Noto Sans SC"`, "小音");
  } catch {
    /* fall back to any CJK font */
  }
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  const g = c.getContext("2d")!;
  g.fillStyle = "#fff";
  g.font = `700 ${size}px "Noto Sans SC", "Microsoft YaHei", "PingFang SC", sans-serif`;
  g.textAlign = "center";
  g.textBaseline = "middle";
  g.fillText("小音", w / 2, cy);
  const data = g.getImageData(0, 0, w, h).data;
  const pts: [number, number][] = [];
  const step = Math.max(2, Math.round(size / 110));
  for (let y = 0; y < h; y += step)
    for (let x = 0; x < w; x += step) if (data[(y * w + x) * 4 + 3] > 128) pts.push([x, y]);
  // shuffle so particles from all along the wave reach all parts of the glyphs
  for (let i = pts.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [pts[i], pts[j]] = [pts[j], pts[i]];
  }
  return pts.slice(0, MAX_PARTICLES);
}

/** First launch: the full opening with the language choice. Later launches pass
 * `remembered` and the splash plays briefly, then opens in that language. */
export default function Splash({ onDone, remembered }: { onDone: (lang: Lang) => void; remembered?: Lang | null }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [stage, setStage] = useState<Stage>("draw");
  const stageRef = useRef<Stage>("draw");
  const morph = useRef<{ start: number; targets: [number, number][] } | null>(null);
  const t = strings.en;

  useEffect(() => {
    stageRef.current = stage;
    if (stage === "text" && remembered) {
      const id = setTimeout(() => {
        setStage("leave");
        setTimeout(() => onDone(remembered), 600);
      }, 1500);
      return () => clearTimeout(id);
    }
  }, [stage, remembered, onDone]);

  useEffect(() => {
    const cv = canvas.current!;
    const g = cv.getContext("2d")!;
    let raf = 0;
    const t0 = performance.now();
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const resize = () => {
      cv.width = cv.clientWidth * dpr;
      cv.height = cv.clientHeight * dpr;
    };
    resize();
    window.addEventListener("resize", resize);
    const textTimer = window.setTimeout(() => setStage((s) => (s === "draw" ? "text" : s)), DRAW_MS);

    const frame = (now: number) => {
      const w = cv.width;
      const h = cv.height;
      const cy = h * 0.4;
      const el = now - t0;
      const ts = el / 1000;
      g.clearRect(0, 0, w, h);
      const left = w * 0.12;
      const span = w * 0.76;
      const settle = Math.min(Math.max((el - DRAW_MS) / 1400, 0), 1);
      const amp = h * (0.13 - 0.07 * settle);
      const m = morph.current;

      if (!m) {
        const reveal = Math.min(el / DRAW_MS, 1);
        const eased = 1 - (1 - reveal) ** 3;
        g.lineWidth = 2.4 * dpr;
        g.lineCap = "round";
        const grad = g.createLinearGradient(left, 0, left + span, 0);
        grad.addColorStop(0, "rgba(139,108,255,0.2)");
        grad.addColorStop(0.5, "#d9ccff");
        grad.addColorStop(1, "rgba(139,108,255,0.2)");
        g.strokeStyle = grad;
        g.shadowColor = "rgba(170,140,255,0.9)";
        g.shadowBlur = 18 * dpr;
        g.beginPath();
        const steps = 600;
        for (let i = 0; i <= steps * eased; i++) {
          const x = i / steps;
          const px = left + x * span;
          const py = cy + waveY(x, ts, amp);
          i === 0 ? g.moveTo(px, py) : g.lineTo(px, py);
        }
        g.stroke();
        g.shadowBlur = 0;
      } else {
        // 中文: the waveform's points travel into the characters 小音
        const p = Math.min((now - m.start) / (MORPH_MS * 0.6), 1);
        const e = p < 0.5 ? 4 * p * p * p : 1 - (-2 * p + 2) ** 3 / 2;
        g.shadowColor = "rgba(170,140,255,0.9)";
        g.shadowBlur = 10 * dpr;
        const N = m.targets.length;
        for (let i = 0; i < N; i++) {
          const x = i / Math.max(N - 1, 1);
          const sx = left + x * span;
          const sy = cy + waveY(x, ts, amp);
          const [tx, ty] = m.targets[i];
          const wob = (1 - e) * 18 * dpr * Math.sin(i * 12.9898 + ts * 3);
          const px = sx + (tx - sx) * e + wob;
          const py = sy + (ty - sy) * e + wob * 0.5;
          g.fillStyle = `hsla(${258 + 20 * x}, 100%, ${78 + 10 * e}%, ${0.55 + 0.45 * e})`;
          g.fillRect(px, py, 2.2 * dpr, 2.2 * dpr);
        }
        g.shadowBlur = 0;
      }
      raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);
    return () => {
      cancelAnimationFrame(raf);
      clearTimeout(textTimer);
      window.removeEventListener("resize", resize);
    };
  }, []);

  const choose = async (lang: Lang) => {
    if (stageRef.current === "morph" || stageRef.current === "leave") return;
    if (lang === "en") {
      setStage("leave");
      setTimeout(() => onDone("en"), 600);
      return;
    }
    const cv = canvas.current!;
    const targets = await textTargets(cv.width, cv.height, cv.height * 0.42);
    morph.current = { start: performance.now(), targets: targets.length ? targets : [[cv.width / 2, cv.height / 2]] };
    setStage("morph");
    setTimeout(() => setStage("leave"), MORPH_MS - 450);
    setTimeout(() => onDone("zh"), MORPH_MS);
  };

  return (
    <div className={`splash ${stage === "leave" ? "leaving" : ""}`}>
      <canvas ref={canvas} />
      <div className="logo-top">
        <img src="/logo.svg" alt="" />
        <span>
          <span style={{ fontFamily: "Noto Sans SC", fontWeight: 700 }}>小音</span> Little Sound
        </span>
      </div>
      {(stage === "text" || stage === "morph" || stage === "leave") && (
        <div className={`center ${morph.current ? "fade-out" : ""}`}>
          <div className="tag-en">{t.tagline}</div>
          <div className="tag-zh">{t.taglineZh}</div>
          <div className="choices" style={remembered ? { display: "none" } : undefined}>
            <button onClick={() => choose("en")}>English</button>
            <button className="zh" onClick={() => choose("zh")}>
              中文
            </button>
          </div>
        </div>
      )}
      {(stage === "draw" || (remembered && stage === "text")) && (
        <button
          className="ghost"
          style={{ position: "absolute", right: 20, bottom: 20, fontSize: 12, color: "#a99cc9" }}
          onClick={() => (remembered ? onDone(remembered) : setStage("text"))}
        >
          Skip
        </button>
      )}
      <div className="studio">{t.by}</div>
    </div>
  );
}
