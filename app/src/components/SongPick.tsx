import { useEffect, useState } from "react";
import { api, type Project } from "../api";

/** The finished songs, to pick one from. Read again each time the page is shown. */
export function useSongs(active: boolean): Project[] | null {
  const [songs, setSongs] = useState<Project[] | null>(null);
  useEffect(() => {
    if (!active) return;
    let gone = false;
    api.projects().then((all) => !gone && setSongs(all.filter((p) => p.status === "done")), () => !gone && setSongs([]));
    return () => {
      gone = true;
    };
  }, [active]);
  return songs;
}

export default function SongPick({ songs, value, onPick, label, empty }: { songs: Project[]; value: string; onPick: (id: string) => void; label: string; empty: string }) {
  return (
    <select value={value} aria-label={label} onChange={(e) => (onPick(e.target.value), e.target.blur())}>
      {!value && <option value="">{empty}</option>}
      {songs.map((p) => (
        <option key={p.id} value={p.id}>
          {p.name}
          {p.bpm ? ` · ${Math.round(p.bpm)} BPM` : ""}
          {p.key ? ` · ${p.key}` : ""}
        </option>
      ))}
    </select>
  );
}
