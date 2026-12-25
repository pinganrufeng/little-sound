// A small drawing of each instrument, shown next to its name.
import type { ReactNode } from "react";
import type { Project } from "../api";

export type Instrument = "mic" | "voices" | "drums" | "kick" | "snare" | "cymbals" | "toms" | "percussion" | "bass" | "guitar" | "piano" | "keys" | "strings" | "horn" | "band" | "other";

/** what the built-in stems are */
const BUILT_IN: Record<string, Instrument> = {
  vocals: "mic",
  "vocals-lead": "mic",
  "vocals-backing": "voices",
  drums: "drums",
  "drums-kick": "kick",
  "drums-snare": "snare",
  "drums-cymbals": "cymbals",
  "drums-toms": "toms",
  bass: "bass",
  instrumental: "band",
  "instrumental-guitar": "guitar",
  "instrumental-piano": "piano",
  "instrumental-other": "other",
  other: "other",
};

/** your own stems: read from the name you gave them; the first match wins */
const BY_NAME: [RegExp, Instrument][] = [
  [/back(ing|ground)?[ _-]*(vo|voc|sing)|\bbgv|\bbv|harmon|choir|chorus|和声|合唱|伴唱/i, "voices"],
  [/kick|bass ?drum|\bbd\b|底鼓/i, "kick"],
  [/snare|clap|军鼓|拍手/i, "snare"],
  [/hi-?hat|\bhats?\b|cymbal|crash|\bride\b|overhead|镲/i, "cymbals"],
  [/\btoms?\b|通鼓|嗵鼓/i, "toms"],
  [/perc|conga|bongo|shaker|tambourine|talking|djembe|打击/i, "percussion"],
  [/drum|\bkit\b|\bbeat\b|鼓/i, "drums"],
  [/bass|\b808\b|贝斯|低音/i, "bass"],
  [/guitar|\bgtr|吉他/i, "guitar"],
  [/piano|钢琴/i, "piano"],
  [/key|synth|\bpads?\b|\bep\b|rhodes|organ|\bpluck|键盘|合成|风琴|电钢/i, "keys"],
  [/string|violin|cello|viola|弦|提琴/i, "strings"],
  [/horn|brass|sax|trumpet|trombone|flute|管|号|笛/i, "horn"],
  [/voc|voice|sing|\blead\b|\brap\b|acapella|人声|主唱|歌/i, "mic"],
  [/instrumental|\bband\b|backing|伴奏/i, "band"],
];

export function instrumentOf(p: Project | undefined | null, id: string): Instrument {
  if (BUILT_IN[id]) return BUILT_IN[id];
  const name = p?.stems.find((s) => s.id === id)?.label ?? id;
  return BY_NAME.find(([re]) => re.test(name))?.[1] ?? "other";
}

const DRAWN: Record<Instrument, ReactNode> = {
  mic: (
    <>
      <rect x="9" y="2.5" width="6" height="11" rx="3" />
      <path d="M5.5 11a6.5 6.5 0 0 0 13 0M12 17.5v4M8.5 21.5h7" />
    </>
  ),
  voices: (
    <>
      <circle cx="8" cy="8" r="3.2" />
      <path d="M2.5 19.5c0-3.6 2.4-5.8 5.5-5.8s5.5 2.2 5.5 5.8" />
      <circle cx="16.8" cy="9.2" r="2.5" />
      <path d="M16.4 14.4c3-.1 5.1 1.8 5.1 5.1" />
    </>
  ),
  drums: (
    <>
      <circle cx="12" cy="15.5" r="5.5" />
      <path d="M1.8 4.8 8 3.4M4.9 4.1v16.4M2.8 20.5h4.2M16 3.4l6.2 1.4M19.1 4.1v16.4M17 20.5h4.2M8.3 7h7.4v2.4H8.3z" />
    </>
  ),
  kick: (
    <>
      <circle cx="12" cy="11.5" r="8.5" />
      <circle cx="12" cy="11.5" r="3" />
      <path d="M5.5 17.5 3.5 21.5M18.5 17.5l2 4" />
    </>
  ),
  snare: (
    <>
      <ellipse cx="12" cy="9.5" rx="8.5" ry="3" />
      <path d="M3.5 9.5v6c0 1.7 3.8 3 8.5 3s8.5-1.3 8.5-3v-6M8 12.4v5.7M16 12.4v5.7M13 8 20.5 2.5" />
    </>
  ),
  cymbals: (
    <>
      <path d="M2.5 8.8c3-1.9 16-1.9 19 0-3 1.7-16 1.7-19 0zM12 5v16.5M8 21.5h8M4.5 13c3 1.3 12 1.3 15 0" />
    </>
  ),
  toms: (
    <>
      <ellipse cx="7" cy="7" rx="4.8" ry="2" />
      <path d="M2.2 7v5.5c0 1.1 2.1 2 4.8 2s4.8-.9 4.8-2V7" />
      <ellipse cx="17" cy="11" rx="4.8" ry="2" />
      <path d="M12.2 11v7c0 1.1 2.1 2 4.8 2s4.8-.9 4.8-2v-7" />
    </>
  ),
  percussion: (
    <>
      <ellipse cx="12" cy="4.8" rx="5.5" ry="2" />
      <path d="M6.5 4.8c0 4.5 1.7 5.2 1.7 9.2v5.5c0 1 1.7 1.8 3.8 1.8s3.8-.8 3.8-1.8V14c0-4 1.7-4.7 1.7-9.2M7.5 10.5h9" />
    </>
  ),
  bass: (
    <>
      <path d="M10.2 11.8c-1.6-.9-3.2-.5-3.900.9-.5 1-1.2 1.2-2 1.7-2 1.2-2.3 3.8-.6 5.6 1.8 1.8 4.5 1.5 5.7-.5.5-.8.8-1.5 1.8-2 1.4-.7 1.8-2.300.9-3.9M10.2 13.6 20 3.8M20 3.8l1.5 1.5M18 3.5l-1.2-1.2M20.5 6l1.2 1.2M6 17.9l1.8-1.8" />
    </>
  ),
  guitar: (
    <>
      <path d="M11.3 10.3c-1.3-1.3-3.3-1.2-4.300.2-.6.9-.6 1.6-1.7 2-2.9 1-3.8 4.2-1.9 6.4 2.2 2.1 5.6 1.5 6.6-1.300.4-1.1 1.1-1.2 2-1.7 1.5-1 1.6-3 .3-4.3z" />
      <circle cx="9" cy="14.8" r="1.3" />
      <path d="M12 11.8 18.5 5.3M17.3 4l2.7-1.8L21.8 4 20 6.7z" />
    </>
  ),
  piano: (
    <>
      <rect x="2.5" y="4.5" width="19" height="15" rx="1.8" />
      <path d="M7.25 13v6.5M12 13v6.5M16.75 13v6.5" />
      <path d="M5.9 4.5h2.7V13H5.9zM10.65 4.5h2.7V13h-2.7zM15.4 4.5h2.7V13h-2.7z" fill="currentColor" stroke="none" />
    </>
  ),
  keys: (
    <>
      <rect x="1.8" y="6" width="20.4" height="8" rx="1.5" />
      <path d="M5.2 10v4M8.6 10v4M12 10v4M15.4 10v4M18.8 10v4M6 14l11 7.5M18 14 7 21.5" />
    </>
  ),
  strings: (
    <>
      <path d="M10.8 11.2c-1.2-1-2.8-.9-3.500.2-.6 1 .2 1.7-.9 2.6-1 .8-2 .7-2.9 1.9-1.1 1.5-.6 3.200.4 4.2s2.7 1.5 4.200.4c1.2-.9 1.1-1.9 1.9-2.900.9-1.1 1.6-.3 2.6-.9 1.1-.7 1.2-2.300.2-3.5zM11.3 12.7l8.7-8.7M19 2.8 21.2 5M7 17l2-2M15 21.5 22 11" />
    </>
  ),
  horn: (
    <>
      <path d="M2.5 9.5H14c3 0 5.5-1.8 7.5-4.5v12c-2-2.7-4.5-4.5-7.5-4.5H2.5M2.5 8v6M7.5 12.5v3.7c0 1.3 1 2.3 2.3 2.3h1.9c1.3 0 2.3-1 2.3-2.3v-3.7M8 9.5V7M10.7 9.5V7M13.4 9.5V7" />
    </>
  ),
  band: (
    <>
      <circle cx="6.5" cy="17.5" r="3" />
      <circle cx="17.5" cy="15.5" r="3" />
      <path d="M9.5 17.5V6l11-2.5v12M9.5 9.7l11-2.5" />
    </>
  ),
  other: (
    <>
      <path d="M3 10v4M7.5 6.5v11M12 3v18M16.5 7.5v9M21 10v4" />
    </>
  ),
};

export default function StemIcon({ project, id, size = 18 }: { project?: Project | null; id: string; size?: number }) {
  return (
    <svg className="stem-icon" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {DRAWN[instrumentOf(project, id)]}
    </svg>
  );
}
