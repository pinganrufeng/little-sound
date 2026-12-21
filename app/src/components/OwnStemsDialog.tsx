import { useEffect, useRef, useState } from "react";
import { useApp } from "../App";
import Confirm from "./Confirm";
import { api, isSupported, isTauri, OWN_COLORS, pickFiles, pickFolder, type OwnStemFile, type Project } from "../api";
import { formatTime } from "../i18n";

interface Row extends OwnStemFile {
  label: string;
  color: string;
  edited: boolean; // the label was typed by hand: don't guess it again
}

// what a file name says about the instrument, for the colour
const FAMILIES: [RegExp, string][] = [
  [/click|guide|cue|count|metro/i, "#94a3b8"],
  [/vox|vocal|voice|lead|bgv|backing|choir|harmony|adlib|singer/i, "var(--c-vocals)"],
  [/kick|snare|drum|hat|hh|perc|clap|tom|cym|ride|crash|shaker|conga|loop|beat/i, "var(--c-drums)"],
  [/bass|808|sub\b/i, "var(--c-bass)"],
  [/gtr|guitar/i, "var(--c-instrumental-guitar)"],
  [/piano|keys|ep\b|rhodes|organ|wurli|synth|pad|string|brass|horn|sax/i, "var(--c-instrumental-piano)"],
];

const base = (f: string) => f.replace(/\.[a-z0-9]+$/i, "");

/** Labels from file names: drop what every file shares ("Afrobeat – ", " – 102BPM"),
 *  track numbers, tempo and key. "Afrobeat – Kick – 102BPM.wav" → "Kick". */
export function guessLabels(files: string[]): string[] {
  const names = files.map(base);
  let pre = 0;
  let suf = 0;
  if (names.length > 1) {
    const a = names[0];
    while (pre < a.length && names.every((n) => n[pre] === a[pre])) pre++;
    while (suf < a.length - pre && names.every((n) => n.length - suf - 1 >= pre && n[n.length - 1 - suf] === a[a.length - 1 - suf])) suf++;
    // only cut at a word edge, so "Keys" and "Kick" don't lose their K
    while (pre > 0 && /[A-Za-z0-9]/.test(a[pre - 1])) pre--;
    while (suf > 0 && /[A-Za-z0-9]/.test(a[a.length - suf])) suf--;
  }
  return names.map((n) => {
    let s = n.slice(pre, n.length - suf);
    s = s
      .replace(/\b\d{2,3}\s*bpm\b/gi, " ")
      .replace(/^[\s\d._-]*(?=[A-Za-z])/, "") // "01 - Kick" → "Kick"
      .replace(/[_]+/g, " ")
      .replace(/^[\s\-–—.]+|[\s\-–—.]+$/g, "")
      .replace(/\s{2,}/g, " ");
    return s || n;
  });
}

function colorFor(label: string, i: number): string {
  for (const [re, c] of FAMILIES) if (re.test(label)) return c;
  return OWN_COLORS[i % OWN_COLORS.length];
}

/** Common start of the file names (or the folder's name) as the song name. */
function guessName(files: string[], folder?: string): string {
  if (folder) return folder;
  if (files.length < 2) return base(files[0] ?? "");
  const a = base(files[0]);
  let i = 0;
  while (i < a.length && files.every((f) => base(f)[i] === a[i])) i++;
  return a.slice(0, i).replace(/[\s\-–—_.(]+$/, "").trim();
}

export default function OwnStemsDialog({ onClose, onDone, dropRef }: { onClose: () => void; onDone: (p: Project) => void; dropRef: React.MutableRefObject<((paths: string[]) => void) | null> }) {
  const { t } = useApp();
  const [name, setName] = useState("");
  const [nameEdited, setNameEdited] = useState(false);
  const [rows, setRows] = useState<Row[]>([]);
  const [reading, setReading] = useState(0);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [ask, setAsk] = useState<Row | null>(null);
  const input = useRef<HTMLInputElement>(null);

  const add = (got: OwnStemFile[], folder?: string) =>
    setRows((old) => {
      const all = [...old, ...got.filter((g) => !old.some((o) => o.file === g.file && Math.abs(o.duration - g.duration) < 0.01)).map((g) => ({ ...g, label: "", color: "", edited: false }))].slice(0, 32);
      const guesses = guessLabels(all.map((r) => r.file));
      const next = all.map((r, i) => (r.edited ? r : { ...r, label: guesses[i], color: r.color || colorFor(guesses[i], i) }));
      if (!nameEdited) setName((n) => guessName(next.map((r) => r.file), folder) || n);
      return next;
    });

  const addPaths = async (paths: string[]) => {
    for (const p of paths) {
      setReading((r) => r + 1);
      try {
        const folder = !/\.[a-z0-9]{2,5}$/i.test(p) ? p.split(/[\\/]/).filter(Boolean).pop() : undefined;
        add(await api.ownStemPath(p), folder);
      } catch (e) {
        setErr((e as Error).message);
      } finally {
        setReading((r) => r - 1);
      }
    }
  };
  const addFiles = async (files: File[]) => {
    for (const f of files) {
      if (!isSupported(f.name)) {
        setErr(`${f.name} ${t.unsupported}`);
        continue;
      }
      setReading((r) => r + 1);
      try {
        add(await api.ownStemFile(f));
      } catch (e) {
        setErr((e as Error).message);
      } finally {
        setReading((r) => r - 1);
      }
    }
  };

  // files dropped on the window while this is open come here
  useEffect(() => {
    dropRef.current = (paths) => addPaths(paths);
    return () => {
      dropRef.current = null;
    };
  });
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && !ask && !busy && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [ask, busy, onClose]);

  const browse = async () => {
    if (isTauri) {
      const p = await pickFiles();
      if (p?.length) addPaths(p);
    } else input.current?.click();
  };
  const browseFolder = async () => {
    const p = await pickFolder();
    if (p) addPaths([p]);
  };

  const set = (id: string, patch: Partial<Row>) => setRows((r) => r.map((x) => (x.id === id ? { ...x, ...patch } : x)));
  const longest = Math.max(0, ...rows.map((r) => r.duration));
  const uneven = rows.some((r) => longest - r.duration > 1);

  const make = async () => {
    setBusy(true);
    setErr(null);
    try {
      const p = await api.ownSong(name.trim() || t.ownStemsUntitled, rows.map((r) => ({ id: r.id, label: r.label.trim() || base(r.file), color: r.color })));
      onDone(p);
    } catch (e) {
      setErr((e as Error).message);
      setBusy(false);
    }
  };

  return (
    <div className="backdrop" onClick={() => !busy && onClose()}>
      <div className="dialog wide own-stems" onClick={(e) => e.stopPropagation()}>
        <h2>{t.ownStemsTitle}</h2>
        <div className="muted" style={{ marginBottom: 12 }}>
          {t.ownStemsHelp}
        </div>
        <label className="field">
          <span>{t.songName}</span>
          <input
            autoFocus
            value={name}
            maxLength={80}
            placeholder={t.ownStemsUntitled}
            onChange={(e) => {
              setName(e.target.value);
              setNameEdited(true);
            }}
          />
        </label>

        <div
          className="own-drop"
          onDragOver={(e) => e.preventDefault()}
          onDrop={(e) => {
            e.preventDefault();
            addFiles([...e.dataTransfer.files]);
          }}
        >
          <button className="primary" onClick={browse} disabled={busy}>
            + {t.ownStemsAddFiles}
          </button>
          {isTauri && (
            <button onClick={browseFolder} disabled={busy}>
              📁 {t.ownStemsAddFolder}
            </button>
          )}
          <span className="muted">{reading > 0 ? t.reading : t.ownStemsDrop}</span>
          <input
            ref={input}
            type="file"
            multiple
            hidden
            accept="audio/*,.flac,.aiff,.aif,.opus,.wma"
            onChange={(e) => {
              addFiles([...(e.target.files ?? [])]);
              e.target.value = "";
            }}
          />
        </div>

        {rows.length > 0 && (
          <div className="own-list">
            {rows.map((r, i) => (
              <div key={r.id} className="own-row">
                <button
                  className="swatch"
                  style={{ background: r.color }}
                  title={t.ownStemsColor}
                  aria-label={t.ownStemsColor}
                  onClick={() => {
                    const k = OWN_COLORS.indexOf(r.color);
                    set(r.id, { color: OWN_COLORS[(k + 1) % OWN_COLORS.length] });
                  }}
                />
                <input
                  className="own-label"
                  value={r.label}
                  maxLength={40}
                  aria-label={`${t.ownStemsLabel} ${i + 1}`}
                  onChange={(e) => set(r.id, { label: e.target.value, edited: true })}
                />
                <span className="muted file" title={r.file}>
                  {r.file}
                </span>
                <span className="muted">{formatTime(r.duration)}</span>
                <button className="icon ghost" title={t.remove} aria-label={t.remove} onClick={() => setAsk(r)} disabled={busy}>
                  ✕
                </button>
              </div>
            ))}
          </div>
        )}
        {uneven && <div className="muted note">⚠ {t.ownStemsUneven}</div>}
        {err && <div className="error-text">{err}</div>}

        <div className="row" style={{ justifyContent: "flex-end", gap: 8, marginTop: 14 }}>
          <button className="ghost" onClick={onClose} disabled={busy}>
            {t.cancel}
          </button>
          <button className="primary" onClick={make} disabled={busy || reading > 0 || rows.length === 0}>
            {busy ? `${t.ownStemsMaking}…` : `${t.ownStemsMake} (${rows.length})`}
          </button>
        </div>
      </div>
      {ask && (
        <Confirm
          message={t.ownStemsRemove.replace("{name}", ask.label || ask.file)}
          action={t.remove}
          onYes={() => {
            setRows((r) => r.filter((x) => x.id !== ask.id));
            setAsk(null);
          }}
          onNo={() => setAsk(null)}
        />
      )}
    </div>
  );
}
