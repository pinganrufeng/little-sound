import { useEffect, useState } from "react";
import { useApp } from "../App";
import type { LivePlayer } from "../audio/LivePlayer";
import { SAME, findOutputs, saveOutputs, type EarsMode, type OutputSetup } from "../audio/outputs";

/** Where the click, the count-in and the 🎧 stems go: with the music, or only to the
 *  band's earphones. Kept on this computer, for every song. */
export default function OutputsDialog({ player, onClose }: { player: LivePlayer; onClose: () => void }) {
  const { t } = useApp();
  const out = player.out;
  const [setup, setSetup] = useState<OutputSetup>(out.setup);
  const [devices, setDevices] = useState<MediaDeviceInfo[]>([]);
  const [note, setNote] = useState("");

  const change = (patch: Partial<OutputSetup>) => {
    const next = { ...setup, ...patch };
    setSetup(next);
    saveOutputs(next);
    out.apply(next);
  };
  const look = async (ask: boolean) => {
    setNote("");
    try {
      const found = await findOutputs(ask);
      setDevices(found);
      if (ask && !found.length) setNote(t.outNone);
    } catch {
      setNote(t.outRefused);
    }
  };
  useEffect(() => {
    look(false);
    const k = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.stopPropagation();
      onClose();
    };
    window.addEventListener("keydown", k, true);
    return () => window.removeEventListener("keydown", k, true);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const modes: [EarsMode, string, string][] = [
    ["same", t.outSame, t.outSameHelp],
    ["sides", t.outSides, t.outSidesHelp],
    ["four", t.outFour, out.maxChannels >= 4 ? t.outFourHelp : t.outFourNo],
    ["other", t.outOther, t.outOtherHelp],
  ];
  return (
    <div className="backdrop" onClick={onClose}>
      {/* keys typed here (arrows on a slider, Space on a button) are not Project mode's */}
      <div className="dialog outputs-dialog" role="dialog" aria-modal="true" aria-label={t.outTitle} onClick={(e) => e.stopPropagation()} onKeyDown={(e) => e.key !== "Escape" && e.stopPropagation()}>
        <h2>{t.outTitle}</h2>
        <p className="muted">{t.outHelp}</p>
        <div className="out-modes" role="radiogroup" aria-label={t.outTitle}>
          {modes.map(([mode, name, help]) => (
            <label key={mode} className={setup.mode === mode ? "on" : ""}>
              <input
                type="radio"
                name="ears"
                checked={setup.mode === mode}
                disabled={mode === "four" && out.maxChannels < 4 && setup.mode !== "four"}
                onChange={() => (change({ mode }), mode === "other" && look(true))}
              />
              <span>
                <b>{name}</b>
                <span className="muted small">{help}</span>
              </span>
            </label>
          ))}
        </div>
        {setup.mode === "other" && (
          <div className="row">
            <select
              value={setup.device}
              aria-label={t.outOther}
              onChange={(e) => change({ device: e.target.value, deviceName: devices.find((d) => d.deviceId === e.target.value)?.label ?? "" })}
            >
              <option value="">{t.outPick}</option>
              {setup.device && !devices.some((d) => d.deviceId === setup.device) && <option value={setup.device}>{setup.deviceName || "?"}</option>}
              {devices.map((d) => (
                <option key={d.deviceId} value={d.deviceId}>
                  {d.label}
                </option>
              ))}
            </select>
            <button className="ghost small" onClick={() => look(true)}>
              {t.outFind}
            </button>
          </div>
        )}
        {note && <div className="warn small">{note}</div>}
        {out.state !== "ok" && !(setup.mode === "other" && !setup.device) && <div className="warn small">{t[`outState_${out.state}`]}</div>}
        {setup.mode !== "same" && (
          <>
            <label className="out-slider">
              <span>{t.outMusic}</span>
              <input type="range" min={0} max={1} step={0.01} value={setup.music} onChange={(e) => change({ music: +e.target.value })} />
              <b>{Math.round(setup.music * 100)}%</b>
            </label>
            {setup.mode === "other" && (
              <label className="out-slider" title={t.outWaitHelp}>
                <span>{t.outWait}</span>
                <input type="range" min={-200} max={400} step={5} value={setup.wait} onChange={(e) => change({ wait: +e.target.value })} onDoubleClick={() => change({ wait: SAME.wait })} />
                <b>{setup.wait} ms</b>
              </label>
            )}
            <div className="row">
              <button onClick={() => out.test("speakers")}>{t.outTestSpeakers}</button>
              <button onClick={() => out.test("ears")}>{t.outTestEars}</button>
              {setup.mode === "other" && <button onClick={() => out.test("both")}>{t.outTestBoth}</button>}
            </div>
            <p className="muted small">{setup.mode === "other" ? `${t.outWaitHelp} ${t.outGuide}` : t.outGuide}</p>
          </>
        )}
        <div className="row" style={{ justifyContent: "flex-end", marginTop: 16 }}>
          <button className="primary" onClick={onClose}>
            {t.back}
          </button>
        </div>
      </div>
    </div>
  );
}
