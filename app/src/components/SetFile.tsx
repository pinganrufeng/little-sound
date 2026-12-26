// A whole set in one file: save it here, open it on another PC (the engine's setfile.py).
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { api, pickSetFile, type SetFileState } from "../api";
import { useApp } from "../App";

const size = (bytes: number) => (bytes >= 1e9 ? `${(bytes / 1e9).toFixed(1)} GB` : `${Math.max(1, Math.round(bytes / 1e6))} MB`);

/** `save`: the set to put into a file; without it, a file is chosen and opened. */
export default function SetFile({ save, onClose, onOpened }: { save?: { id: string; name: string }; onClose: () => void; onOpened?: (id: string) => void }) {
  const { t } = useApp();
  const [s, setS] = useState<SetFileState>({ state: "none" });
  const [bytes, setBytes] = useState<number | null>(null);
  const working = s.state === "working";
  const begun = useRef(false);
  const fail = (e: Error) => setS({ state: "error", error: e.message });

  const open = async () => {
    const path = await pickSetFile();
    if (path) api.setFileOpen(path).then(setS, fail);
    else onClose();
  };
  useEffect(() => {
    if (begun.current) return; // React runs this twice while developing
    begun.current = true;
    if (save) api.setFileSize(save.id).then((r) => setBytes(r.bytes), fail);
    else open();
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!working) return;
    let gone = false;
    const again = window.setTimeout(() => api.setFile().then((x) => !gone && setS(x), fail), 300);
    return () => {
      gone = true;
      window.clearTimeout(again);
    };
  }, [s]); // eslint-disable-line react-hooks/exhaustive-deps
  // opening was cancelled: nothing more to show
  const was = useRef(false);
  useEffect(() => {
    if (was.current && s.state === "none" && !save) onClose();
    was.current = working;
  }, [s.state]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!save && s.state === "none") return null; // the file window is open
  const done = s.state === "done" ? s : null;
  const percent = Math.round((s.progress ?? 0) * 100);
  return createPortal(
    <div className="backdrop" onClick={() => !working && onClose()}>
      <div className="dialog" role="dialog" aria-modal="true" onClick={(e) => e.stopPropagation()} onKeyDown={(e) => e.stopPropagation()}>
        <h2>{save ? t.setSaveTitle.replace("{name}", save.name) : done ? t.setOpened.replace("{name}", done.name ?? "") : t.setOpenTitle}</h2>
        {save && !done && <p className="muted">{t.setSaveHelp}</p>}
        {save && !done && bytes !== null && <p>{t.setSize.replace("{size}", size(bytes))}</p>}
        {working && (
          <div className="progress" style={{ marginTop: 14 }} role="progressbar" aria-valuenow={percent}>
            <div style={{ width: `${percent}%` }} />
          </div>
        )}
        {s.state === "error" && <div className="error-text">{s.error}</div>}
        {done && save && (
          <>
            <p className="set-path">{done.path}</p>
            <p className="muted">{t.setSaved.replace("{size}", size(done.bytes ?? 0))}</p>
          </>
        )}
        {done && !save && <p className="muted">{!done.added ? t.setHere : done.same ? t.setSome.replace("{n}", String(done.songs)).replace("{m}", String(done.same)) : t.setAll.replace("{n}", String(done.songs))}</p>}
        <div className="row" style={{ justifyContent: "flex-end", gap: 8, marginTop: 18 }}>
          <button className="ghost" onClick={working ? () => api.setFileCancel() : onClose}>
            {working ? t.cancel : done ? t.close : t.back}
          </button>
          {save && !done && (
            <button className="primary" disabled={working || !bytes} onClick={() => api.setFileSave(save.id).then(setS, fail)}>
              {working ? `${percent} %` : t.save}
            </button>
          )}
          {save && done?.path && (
            <button className="primary" onClick={() => api.reveal(done.path!)}>
              {t.showInFolder}
            </button>
          )}
          {!save && s.state === "error" && <button onClick={open}>{t.setOther}</button>}
          {!save && done && (
            <button className="primary" onClick={() => onOpened?.(done.set!)}>
              {t.open}
            </button>
          )}
        </div>
      </div>
    </div>,
    document.body,
  );
}
