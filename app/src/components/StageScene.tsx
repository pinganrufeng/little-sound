// The stage behind Live mode: a band's instruments under the lights. Each one lights up
// while its part of the song is sounding, so a glance says who is playing.
import { memo } from "react";
import type { Instrument } from "./StemIcon";

export type Spot = "piano" | "guitar" | "mic" | "drums" | "keys" | "bass" | "congas";

const SPOT: Record<Instrument, Spot[]> = {
  mic: ["mic"],
  voices: ["mic"],
  drums: ["drums"],
  kick: ["drums"],
  snare: ["drums"],
  cymbals: ["drums"],
  toms: ["drums"],
  percussion: ["congas"],
  bass: ["bass"],
  guitar: ["guitar"],
  piano: ["piano"],
  keys: ["keys"],
  strings: ["keys"],
  horn: ["keys"],
  other: ["keys", "congas"],
  band: ["piano", "guitar", "keys", "congas"],
};
/** the instruments that light up for these stems */
export const spotsFor = (list: Instrument[]): Spot[] => [...new Set(list.flatMap((i) => SPOT[i]))].sort();

const white = Array.from({ length: 21 }, (_, i) => i);
const blackAfter = new Set([0, 1, 3, 4, 5]); // C# D# F# G# A#

function Piano() {
  return (
    <>
      <path className="b1" d="M-172,-52 L-160,-196 C-96,-232 -20,-236 38,-200 C86,-170 128,-158 176,-52 Z" />
      <path className="b2" d="M-160,-60 L-149,-187 C-92,-217 -20,-221 30,-190 C76,-162 114,-148 158,-60 Z" />
      <path className="line" d="M92,-54 L70,-160" />
      <path className="b1" d="M-206,-52 H176 C190,-52 190,2 176,2 H-206 C-214,2 -214,-52 -206,-52 Z" />
      <path className="b3" d="M-206,-52 H176 v7 H-206 Z" />
      <rect className="keys" x="-232" y="-30" width="34" height="12" rx="2" />
      <path className="b1" d="M-236,-18 h42 v18 h-42 z" />
      <path className="b2" d="M-176,2 h20 l-5,106 h-10 z M126,2 h20 l-5,106 h-10 z M-30,2 h16 l-4,96 h-8 z" />
      <path className="line" d="M-84,2 v84 M-68,2 v84 M-96,90 h42" />
      <path className="b1" d="M-330,34 h84 v14 h-84 z" />
      <path className="line" d="M-322,48 l-5,60 M-254,48 l5,60" />
      <path className="b2" d="M-122,-86 h96 l8,34 h-112 z" />
    </>
  );
}

function Guitar() {
  return (
    <>
      <path className="line" d="M-46,132 L-20,40 M46,132 L20,40 M-34,96 H34" />
      <g transform="rotate(7)">
        <path className="wood" d="M0,-90 C46,-92 64,-60 50,-30 C42,-10 50,0 64,20 C90,64 52,106 0,106 C-52,106 -90,64 -64,20 C-50,0 -42,-10 -50,-30 C-64,-60 -46,-92 0,-90 Z" />
        <path className="woodin" d="M0,-80 C38,-82 54,-58 42,-32 C32,-8 42,2 55,24 C77,62 44,96 0,96 C-44,96 -77,62 -55,24 C-42,2 -32,-8 -42,-32 C-54,-58 -38,-82 0,-80 Z" />
        <circle className="hole" cx="0" cy="-10" r="20" />
        <circle className="ring" cx="0" cy="-10" r="25" />
        <rect className="b1" x="-26" y="48" width="52" height="9" rx="3" />
        <rect className="b1" x="-8" y="-262" width="16" height="236" />
        <path className="b1" d="M-9,-262 l-5,-52 q14,-9 28,0 l-5,52 z" />
        <path className="line thin" d="M-22,-302 h8 M-20,-286 h8 M-18,-270 h8 M22,-302 h-8 M20,-286 h-8 M18,-270 h-8" />
        <path className="string" d="M-4,-300 V50 M0,-300 V50 M4,-300 V50" />
      </g>
    </>
  );
}

function Bass() {
  return (
    <>
      <path className="line" d="M-46,132 L-18,40 M46,132 L18,40 M-34,96 H34" />
      <g transform="rotate(-7)">
        <path className="paint" d="M-10,-62 C-16,-34 -30,-60 -48,-84 C-62,-100 -76,-84 -70,-58 C-64,-32 -56,-14 -64,14 C-82,62 -48,104 0,104 C50,104 84,64 62,16 C52,-8 50,-20 54,-40 C60,-64 46,-72 34,-60 C22,-48 16,-34 10,-62 Z" />
        <path className="b1" d="M-20,-6 C20,-14 46,6 40,44 C34,70 10,60 -8,50 C-28,38 -34,8 -20,-6 Z" />
        <rect className="b3" x="-20" y="4" width="40" height="9" rx="3" />
        <rect className="b3" x="-20" y="26" width="40" height="9" rx="3" />
        <rect className="b3" x="-18" y="60" width="36" height="12" rx="3" />
        <rect className="b1" x="-7" y="-330" width="14" height="320" />
        <path className="paint" d="M-8,-330 l-8,-22 l4,-52 q14,-10 20,4 l0,70 z" />
        <path className="line thin" d="M-24,-394 h10 M-26,-378 h10 M-27,-362 h10 M-26,-346 h10" />
        <path className="string" d="M-4,-390 V62 M-1,-390 V62 M2,-390 V62 M5,-390 V62" />
      </g>
    </>
  );
}

function Drums() {
  return (
    <>
      <path className="line" d="M-196,132 V-150 M-222,136 l26,-34 l26,34 M196,132 V-168 M170,136 l26,-34 l26,34 M-128,136 V-206 M128,136 V-206" />
      <path className="brass" d="M-262,-148 q66,-20 132,0 q-66,14 -132,0 z M-260,-138 q64,16 128,0 q-64,26 -128,0 z" />
      <path className="brass" d="M-206,-216 q78,-30 152,14 q-80,14 -152,-14 z" />
      <path className="brass" d="M206,-222 q-78,-26 -156,18 q82,12 156,-18 z" />
      <path className="brass" d="M130,-164 q66,-24 136,2 q-70,16 -136,-2 z" />
      <g transform="rotate(-6 -58 -110)">
        <path className="shell" d="M-104,-148 v62 q46,20 92,0 v-62 z" />
        <ellipse className="skin" cx="-58" cy="-148" rx="46" ry="13" />
      </g>
      <g transform="rotate(6 58 -110)">
        <path className="shell" d="M12,-148 v62 q46,20 92,0 v-62 z" />
        <ellipse className="skin" cx="58" cy="-148" rx="46" ry="13" />
      </g>
      <path className="shell" d="M104,-32 v128 q58,24 116,0 v-128 z" />
      <ellipse className="skin" cx="162" cy="-32" rx="58" ry="15" />
      <path className="line" d="M112,90 v46 M212,90 v46" />
      <path className="line" d="M-154,0 V136 M-184,136 l30,-30 l30,30" />
      <path className="shell" d="M-212,-34 v40 q58,22 116,0 v-40 z" />
      <ellipse className="skin" cx="-154" cy="-34" rx="58" ry="15" />
      <circle className="shell" cx="0" cy="46" r="94" />
      <circle className="skin" cx="0" cy="46" r="82" />
      <text className="logo" x="0" y="66" textAnchor="middle">
        小音
      </text>
    </>
  );
}

function Keys() {
  return (
    <>
      <path className="line fat" d="M-120,-8 L112,132 M120,-8 L-112,132 M-136,132 h52 M84,132 h52" />
      <rect className="b1" x="-192" y="-64" width="384" height="58" rx="9" />
      <rect className="b3" x="-192" y="-64" width="384" height="8" rx="4" />
      <rect className="screen" x="-34" y="-52" width="68" height="13" rx="3" />
      <path className="line thin" d="M-176,-46 h40 M-124,-46 h70 M54,-46 h34 M104,-46 h70" />
      {white.map((i) => (
        <rect key={i} className="keys" x={-179 + i * 17.05} y="-34" width="16" height="25" rx="1.5" />
      ))}
      {white.map((i) => (blackAfter.has(i % 7) && i < 20 ? <rect key={i} className="b1" x={-179 + i * 17.05 + 11.5} y="-34" width="10" height="15" /> : null))}
    </>
  );
}

function Mic() {
  return (
    <>
      <path className="line fat" d="M0,176 V-104" />
      <ellipse className="b1" cx="0" cy="180" rx="50" ry="10" />
      <g transform="translate(0 -106) rotate(-32)">
        <path className="b1" d="M-9,-4 h18 l-4,58 h-10 z" />
        <rect className="b3" x="-13" y="-12" width="26" height="9" rx="3" />
        <path className="mesh" d="M-15,-12 C-19,-48 19,-48 15,-12 Z" />
      </g>
    </>
  );
}

function Congas() {
  return (
    <>
      {[-34, 36].map((x, i) => (
        <g key={x} transform={`translate(${x} ${i ? 6 : 0})`}>
          <path className="wood" d="M-30,-86 C-42,-20 -30,40 -22,122 H22 C30,40 42,-20 30,-86 Z" />
          <path className="line thin" d="M-34,-50 H34 M-36,-20 H36" />
          <ellipse className="skin" cx="0" cy="-86" rx="31" ry="9" />
        </g>
      ))}
    </>
  );
}

function Amp({ stack }: { stack?: boolean }) {
  return (
    <>
      {stack && <path className="b1" d="M-70,-128 h140 v44 h-140 z" />}
      {stack && <path className="line thin" d="M-54,-104 h70 M34,-104 h22" />}
      <rect className="b1" x="-78" y="-80" width="156" height="182" rx="9" />
      <rect className="b2" x="-66" y="-68" width="132" height="158" rx="5" />
      <circle className="ring" cx="0" cy="-24" r={stack ? 36 : 40} />
      <circle className="ring" cx="0" cy="50" r={stack ? 36 : 26} />
    </>
  );
}

const BAND: [Spot, number, number, number, string, () => JSX.Element][] = [
  // which, x, y, size, the colour of its light, the drawing
  ["drums", 800, 496, 1.06, "--c-drums", Drums],
  ["piano", 372, 600, 1.12, "--c-instrumental-piano", Piano],
  ["congas", 1084, 560, 0.94, "--c-drums-toms", Congas],
  ["keys", 1330, 640, 0.98, "--c-instrumental-other", Keys],
  ["guitar", 596, 700, 0.98, "--c-instrumental-guitar", Guitar],
  ["bass", 1124, 710, 0.94, "--c-bass", Bass],
  ["mic", 914, 672, 1.1, "--c-vocals", Mic],
];

function StageScene({ lit }: { lit: string }) {
  const on = new Set(lit.split(" "));
  return (
    <svg className="stage-scene" viewBox="0 0 1600 900" preserveAspectRatio="xMidYMax slice" aria-hidden="true">
      <defs>
        <linearGradient id="st-wall" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" className="s-wall0" />
          <stop offset="1" className="s-wall1" />
        </linearGradient>
        <linearGradient id="st-floor" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" className="s-floor0" />
          <stop offset="1" className="s-floor1" />
        </linearGradient>
        {["var(--accent)", "var(--c-vocals)"].map((c, i) => (
          <linearGradient key={c} id={`st-beam${i}`} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" style={{ stopColor: c, stopOpacity: 0.55 }} />
            <stop offset="1" style={{ stopColor: c, stopOpacity: 0 }} />
          </linearGradient>
        ))}
        {BAND.map(([spot, , , , color]) => (
          <radialGradient key={spot} id={`st-pool-${spot}`}>
            <stop offset="0" style={{ stopColor: `var(${color})`, stopOpacity: 0.6 }} />
            <stop offset="1" style={{ stopColor: `var(${color})`, stopOpacity: 0 }} />
          </radialGradient>
        ))}
        <linearGradient id="st-curtain" x1="0" x2="1" y1="0" y2="0" spreadMethod="repeat" gradientUnits="userSpaceOnUse" gradientTransform="scale(46 1)">
          <stop offset="0" className="s-cur0" />
          <stop offset="0.5" className="s-cur1" />
          <stop offset="1" className="s-cur0" />
        </linearGradient>
      </defs>
      <rect width="1600" height="900" fill="url(#st-wall)" />
      <path d="M0,650 H1600 V900 H0 Z" fill="url(#st-floor)" />
      <path className="boards" d="M0,650 H1600 M0,676 H1600 M0,712 H1600 M0,762 H1600 M0,830 H1600" />
      {[150, 420, 800, 1180, 1450].map((x, i) => (
        <path key={x} className="beam" d={`M${x - 14},52 L${x + 14},52 L${x + (800 - x) * 0.4 + 170},690 L${x + (800 - x) * 0.4 - 170},690 Z`} fill={`url(#st-beam${i % 2})`} />
      ))}
      <path className="truss" d={`M0,22 H1600 M0,46 H1600 ${Array.from({ length: 41 }, (_, i) => `M${i * 40},${i % 2 ? 22 : 46} L${i * 40 + 40},${i % 2 ? 46 : 22}`).join(" ")}`} />
      {[150, 420, 800, 1180, 1450].map((x) => (
        <path key={x} className="lamp" d={`M${x - 16},46 h32 l6,24 h-44 z`} />
      ))}
      <path d="M0,0 H112 C96,240 60,420 74,672 H0 Z" fill="url(#st-curtain)" />
      <path d="M1600,0 H1488 C1504,240 1540,420 1526,672 H1600 Z" fill="url(#st-curtain)" />
      <path className="riser" d="M500,640 H1180 L1206,676 H474 Z M474,676 H1206 V706 H474 Z" />
      <g className="gear" transform="translate(470 590) scale(0.86)">
        <Amp />
      </g>
      <g className="gear" transform="translate(1236 566) scale(0.98)">
        <Amp stack />
      </g>
      {BAND.map(([spot, x, y, size, color, Draw]) => (
        <g key={spot} className={`inst ${on.has(spot) ? "lit" : ""}`} data-spot={spot} style={{ ["--spot" as string]: `var(${color})` }} transform={`translate(${x} ${y}) scale(${size})`}>
          <ellipse className="pool" cx="0" cy={spot === "mic" ? 180 : 122} rx={spot === "mic" ? 130 : spot === "drums" || spot === "piano" || spot === "keys" ? 300 : 150} ry="42" fill={`url(#st-pool-${spot})`} />
          <Draw />
        </g>
      ))}
      <path className="wedge" d="M650,874 l18,-46 h84 l18,46 z M830,874 l18,-46 h84 l18,46 z" />
    </svg>
  );
}

export default memo(StageScene);
