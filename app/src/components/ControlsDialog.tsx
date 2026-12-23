import { useEffect, useRef, useState } from "react";
import { useApp } from "../App";
import { ACTIONS, actionFor, inputName, keyId, midi, type Action, type Controls } from "../audio/controls";
import Confirm from "./Confirm";

/** Pick what a foot pedal or a key of a MIDI keyboard does: choose an action, press the pedal. */
export default function ControlsDialog({ onClose }: { onClose: () => void }) {
  const { t, settings, updateSettings } = useApp();
  const controls = settings?.controls ?? {};
  const [learning, setLearning] = useState<Action | null>(null);
  const [heard, setHeard] = useState<string | null>(null); // the last press, to test a pedal
  const [removing, setRemoving] = useState<Action | null>(null);
  const [, setTick] = useState(0);
  useEffect(() => {
    const off = midi.onStatus(() => setTick((x) => x + 1));
    midi.start();
    return off;
  }, []);

  const names: Record<Action, string> = {
    play: `${t.play} / ${t.pause}`,
    cue: t.ctlCue,
    start: t.stop,
    next: t.next,
    prev: t.prev,
    switch: t.ctlSwitch,
    loops: t.ctlLoops,
    tap: t.ctlTap,
  };
  const words = { pedal: t.ctlPedal, program: t.ctlProgram };

  // a pedal speaks when it goes down and again when it comes up: whichever came first is
  // the press, the other is not shown or learned
  const seen = useRef(new Set<string>());
  const press = (id: string) => {
    const other = id.startsWith("midi:cc:") ? id.replace("cc:", "cc-:") : id.replace("cc-:", "cc:");
    if (other !== id && seen.current.has(other)) return;
    seen.current.add(id);
    setHeard(id);
    if (!learning) return;
    const patch: Controls = { [learning]: id };
    for (const a of ACTIONS) if (a !== learning && controls[a] === id) patch[a] = null; // one press, one action
    updateSettings({ controls: patch });
    setLearning(null);
  };
  const pressRef = useRef(press);
  pressRef.current = press;
  useEffect(() => midi.onPress((id) => pressRef.current(id)), []);
  const state = useRef({ learning, removing, onClose });
  state.current = { learning, removing, onClose };
  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      const s = state.current;
      if (s.removing) return; // the question has the keyboard
      if (e.key === "Escape") return e.stopPropagation(), s.learning ? setLearning(null) : s.onClose();
      const id = keyId(e);
      // Tab, Enter and Space work the dialog itself unless a pedal is being learned
      if (!id || (!s.learning && ["Tab", "Enter", " "].includes(e.key))) return;
      e.preventDefault();
      e.stopPropagation();
      if (!e.repeat) pressRef.current(id);
    };
    window.addEventListener("keydown", k, true);
    return () => window.removeEventListener("keydown", k, true);
  }, []);

  const does = actionFor(controls, heard);
  return (
    <>
      <div className="backdrop" onClick={onClose}>
        <div className="dialog controls-dialog" role="dialog" aria-modal="true" aria-label={t.ctlTitle} onClick={(e) => e.stopPropagation()}>
          <h2>{t.ctlTitle}</h2>
          <p className="muted">{t.ctlHelp}</p>
          <div className="ctl-status">
            {midi.state === "on" ? (midi.names.length ? `✓ MIDI: ${midi.names.join(", ")}` : t.ctlNoMidi) : midi.state === "refused" ? t.ctlRefused : midi.state === "missing" ? t.ctlMissing : t.ctlAsking}
            {midi.state === "refused" && (
              <button className="ghost small" onClick={() => midi.start()}>
                {t.ctlRetry}
              </button>
            )}
          </div>
          <div className="ctl-list">
            {ACTIONS.map((a) => (
              <div key={a} className={`ctl-row ${learning === a ? "learning" : ""} ${does === a ? "hit" : ""}`}>
                <span>{names[a]}</span>
                <b>{learning === a ? t.ctlPress : controls[a] ? inputName(controls[a]!, words) : "–"}</b>
                <button
                  className={learning === a ? "" : "ghost"}
                  onClick={(e) => {
                    e.currentTarget.blur(); // so Enter or Space from a pedal isn't a click
                    setLearning(learning === a ? null : a);
                  }}
                >
                  {learning === a ? t.cancel : t.ctlLearn}
                </button>
                <button className="icon ghost" style={{ visibility: controls[a] ? "visible" : "hidden" }} aria-label={`${t.remove}: ${names[a]}`} title={t.remove} onClick={() => setRemoving(a)}>
                  ✕
                </button>
              </div>
            ))}
          </div>
          <div className="muted small" aria-live="polite">
            {heard ? `${t.ctlHeard}: ${inputName(heard, words)}${does ? ` → ${names[does]}` : ""}` : t.ctlTry}
          </div>
          <div className="row" style={{ justifyContent: "flex-end", marginTop: 16 }}>
            <button className="primary" onClick={onClose}>
              {t.back}
            </button>
          </div>
        </div>
      </div>
      {removing && (
        <Confirm
          message={t.ctlConfirmRemove.replace("{name}", names[removing])}
          action={t.remove}
          onNo={() => setRemoving(null)}
          onYes={() => {
            updateSettings({ controls: { [removing]: null } });
            setRemoving(null);
          }}
        />
      )}
    </>
  );
}
