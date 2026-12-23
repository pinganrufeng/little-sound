import { useMemo, useState } from "react";
import { useApp } from "../App";
import { api, fileUrl, isTauri, stemColor, stemLabel, type ExportFormat, type Project } from "../api";
import type { Strings } from "../i18n";

const FORMATS: ExportFormat["format"][] = ["wav", "aiff", "flac", "mp3", "aac", "ogg"];
const LOSSLESS = ["wav", "aiff", "flac"];
const EXT: Record<string, string> = { wav: "wav", aiff: "aiff", flac: "flac", mp3: "mp3", aac: "m4a", ogg: "ogg" };
const ZH_STEMS: Record<string, string> = { vocals: "人声", drums: "鼓", bass: "贝斯", instrumental: "伴奏", "instrumental-guitar": "吉他", "instrumental-piano": "钢琴", "instrumental-other": "其他乐器" };
const EN_STEMS: Record<string, string> = { vocals: "Vocals", drums: "Drums", bass: "Bass", instrumental: "Instrumental", "instrumental-guitar": "Guitar", "instrumental-piano": "Piano", "instrumental-other": "Keys & Other" };

export function fileName(p: Project, stem: string, fmt: ExportFormat, lang: string) {
  const own = p.stems.find((s) => s.id === stem)?.label;
  const parts = [p.name, own ?? (lang === "zh" ? ZH_STEMS : EN_STEMS)[stem] ?? stem];
  if (p.bpm) parts.push(`${Math.round(p.bpm)}BPM`);
  if (p.key) parts.push(p.key);
  return parts.join(" – ") + "." + EXT[fmt.format];
}

export function FormatPicker({ value, onChange, t, compact }: { value: ExportFormat; onChange: (f: ExportFormat) => void; t: Strings; compact?: boolean }) {
  const set = (patch: Partial<ExportFormat>) => {
    const next = { ...value, ...patch };
    if (next.format === "flac" && next.bit_depth === 32) next.bit_depth = 24;
    onChange(next);
  };
  if (compact) {
    // one select per stem in "a format per stem" mode
    const key = LOSSLESS.includes(value.format) ? `${value.format}:${value.bit_depth}` : `${value.format}:${value.bitrate}k`;
    const options: [string, string][] = [];
    for (const f of FORMATS) {
      if (LOSSLESS.includes(f)) for (const b of f === "flac" ? [16, 24] : [16, 24, 32]) options.push([`${f}:${b}`, `${f.toUpperCase()} ${b === 32 ? t.bit32 : b + "-bit"}`]);
      else for (const r of [128, 192, 320]) options.push([`${f}:${r}k`, `${f.toUpperCase()} ${r} kbps`]);
    }
    return (
      <select
        value={key}
        onChange={(e) => {
          const [f, v] = e.target.value.split(":");
          if (v.endsWith("k")) set({ format: f as ExportFormat["format"], bitrate: Number(v.slice(0, -1)) as ExportFormat["bitrate"] });
          else set({ format: f as ExportFormat["format"], bit_depth: Number(v) as ExportFormat["bit_depth"] });
        }}
      >
        {options.map(([k, l]) => (
          <option key={k} value={k}>
            {l}
          </option>
        ))}
      </select>
    );
  }
  return (
    <div>
      <div className="field">
        <span className="muted">{t.format}</span>
        <div className="chips">
          {FORMATS.map((f) => (
            <button key={f} className={value.format === f ? "on" : ""} onClick={() => set({ format: f })}>
              {f.toUpperCase()}
            </button>
          ))}
        </div>
      </div>
      {LOSSLESS.includes(value.format) ? (
        <div className="field">
          <span className="muted">{t.bitDepthLabel}</span>
          <div className="chips">
            {([16, 24, 32] as const)
              .filter((b) => !(value.format === "flac" && b === 32))
              .map((b) => (
                <button key={b} className={value.bit_depth === b ? "on" : ""} onClick={() => set({ bit_depth: b })}>
                  {b === 32 ? t.bit32 : `${b}-bit`}
                </button>
              ))}
          </div>
        </div>
      ) : (
        <div className="field">
          <span className="muted">{t.bitrate}</span>
          <div className="chips">
            {([128, 192, 320] as const).map((r) => (
              <button key={r} className={value.bitrate === r ? "on" : ""} onClick={() => set({ bitrate: r })}>
                {r} kbps
              </button>
            ))}
          </div>
        </div>
      )}
      <div className="field">
        <span className="muted">{t.sampleRateLabel}</span>
        <div className="chips">
          {([44100, 48000, 96000] as const).map((r) => (
            <button key={r} className={value.sample_rate === r ? "on" : ""} onClick={() => set({ sample_rate: r })}>
              {r / 1000} kHz
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}

export function Saved({ result, t }: { result: { paths: string[]; folder: string }; t: Strings }) {
  return (
    <div className="card" style={{ padding: 12, marginTop: 14 }}>
      <div className="muted" style={{ marginBottom: 6 }}>
        {t.savedTo}
      </div>
      <div className="filename">{result.folder}</div>
      <div className="row" style={{ marginTop: 10, flexWrap: "wrap" }}>
        {isTauri ? (
          <button onClick={() => api.reveal(result.paths[0] ?? result.folder)}>{t.showInFolder}</button>
        ) : (
          result.paths.map((p) => (
            <a key={p} href={fileUrl(p)} download style={{ color: "var(--accent)", fontSize: 12 }}>
              ⬇ {p.split(/[\\/]/).pop()}
            </a>
          ))
        )}
      </div>
    </div>
  );
}

/** `bpm` is set when the user changed the tempo: the export is stretched to it (pitch kept). */
function TempoNote({ project, bpm, t }: { project: Project; bpm?: number; t: Strings }) {
  if (!bpm) return null;
  return (
    <div className="muted" style={{ fontSize: 12.5, marginTop: 8 }}>
      ♩ {t.exportTempo.replace("{new}", fmtBpm(bpm)).replace("{old}", fmtBpm(project.bpm ?? 0))}
    </div>
  );
}
const fmtBpm = (b: number) => (Number.isInteger(b) ? String(b) : b.toFixed(1));

export function DownloadDialog({ project, stem, onClose, bpm }: { project: Project; stem: string; onClose: () => void; bpm?: number }) {
  const { t, lang, settings } = useApp();
  const [fmt, setFmt] = useState<ExportFormat>(settings!.export);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [result, setResult] = useState<{ paths: string[]; folder: string } | null>(null);
  const save = async () => {
    setBusy(true);
    setErr(null);
    try {
      setResult(await api.export(project.id, [{ ...fmt, stem }], "folder", lang, bpm));
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="backdrop" onClick={onClose}>
      <div className="dialog" onClick={(e) => e.stopPropagation()}>
        <h2>
          ⬇ {t.download} · {stemLabel(project, stem, t)}
        </h2>
        <FormatPicker value={fmt} onChange={setFmt} t={t} />
        <TempoNote project={project} bpm={bpm} t={t} />
        <div className="filename" style={{ margin: "12px 0" }}>
          {fileName(bpm ? { ...project, bpm } : project, stem, fmt, lang)}
        </div>
        {err && <div className="error-text">{err}</div>}
        {result && <Saved result={result} t={t} />}
        <div className="row" style={{ justifyContent: "flex-end", marginTop: 16 }}>
          <button className="ghost" onClick={onClose}>
            {t.back}
          </button>
          <button className="primary" disabled={busy} onClick={save}>
            {busy ? t.saving_ : t.save}
          </button>
        </div>
      </div>
    </div>
  );
}

export function DownloadAllDialog({ project, onClose, bpm }: { project: Project; onClose: () => void; bpm?: number }) {
  const { t, lang, settings } = useApp();
  const stems = project.stems.map((s) => s.id);
  const [checked, setChecked] = useState<Set<string>>(new Set(stems));
  const [perStem, setPerStem] = useState(false);
  const [fmt, setFmt] = useState<ExportFormat>(settings!.export);
  const [fmts, setFmts] = useState<Record<string, ExportFormat>>(() => Object.fromEntries(stems.map((s) => [s, settings!.export])));
  const [mode, setMode] = useState<"folder" | "zip">("folder");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [result, setResult] = useState<{ paths: string[]; folder: string } | null>(null);

  const items = useMemo(() => stems.filter((s) => checked.has(s)).map((s) => ({ ...(perStem ? fmts[s] : fmt), stem: s })), [stems, checked, perStem, fmts, fmt]);

  const toggle = (s: string) =>
    setChecked((c) => {
      const n = new Set(c);
      n.has(s) ? n.delete(s) : n.add(s);
      return n;
    });

  const save = async () => {
    setBusy(true);
    setErr(null);
    try {
      setResult(await api.export(project.id, items, mode, lang, bpm));
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="backdrop" onClick={onClose}>
      <div className="dialog wide" onClick={(e) => e.stopPropagation()}>
        <h2>{t.downloadAll}</h2>
        <div className="row">
          <button className="ghost" onClick={() => setChecked(new Set(stems))}>
            {t.selectAll}
          </button>
          <button className="ghost" onClick={() => setChecked(new Set())}>
            {t.selectNone}
          </button>
          <div className="spacer" />
          <div className="chips">
            <button className={!perStem ? "on" : ""} onClick={() => setPerStem(false)}>
              {t.oneFormat}
            </button>
            <button className={perStem ? "on" : ""} onClick={() => setPerStem(true)}>
              {t.formatPerStem}
            </button>
          </div>
        </div>
        <div className="checklist">
          {stems.map((s) => (
            <label key={s} className="check-row" style={{ borderLeft: `3px solid ${stemColor(project, s)}` }}>
              <input type="checkbox" checked={checked.has(s)} onChange={() => toggle(s)} />
              <div>
                <div>{stemLabel(project, s, t)}</div>
                <div className="filename">{fileName(bpm ? { ...project, bpm } : project, s, perStem ? fmts[s] : fmt, lang)}</div>
              </div>
              {perStem && <FormatPicker compact value={fmts[s]} onChange={(f) => setFmts((x) => ({ ...x, [s]: { ...f, sample_rate: x[s].sample_rate } }))} t={t} />}
            </label>
          ))}
        </div>
        {!perStem && <FormatPicker value={fmt} onChange={setFmt} t={t} />}
        <TempoNote project={project} bpm={bpm} t={t} />
        <div className="field">
          <span className="muted">{t.exportAs}</span>
          <div className="chips">
            <button className={mode === "folder" ? "on" : ""} onClick={() => setMode("folder")}>
              {t.asFolder}
            </button>
            <button className={mode === "zip" ? "on" : ""} onClick={() => setMode("zip")}>
              {t.asZip}
            </button>
          </div>
        </div>
        <div className="muted" style={{ fontSize: 12 }}>
          {t.dragHint}
        </div>
        {err && <div className="error-text">{err}</div>}
        {result && <Saved result={result} t={t} />}
        <div className="row" style={{ justifyContent: "flex-end", marginTop: 16 }}>
          <button className="ghost" onClick={onClose}>
            {t.back}
          </button>
          <button className="primary" disabled={busy || items.length === 0} onClick={save}>
            {busy ? t.saving_ : `${t.save} (${items.length})`}
          </button>
        </div>
      </div>
    </div>
  );
}
