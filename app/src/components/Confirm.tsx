import { useEffect, useRef } from "react";
import { createPortal } from "react-dom";
import { useApp } from "../App";

/** "Are you sure?" before anything is deleted. Enter does not confirm: the safe button has focus. */
export default function Confirm({ message, action, onYes, onNo, undoable }: { message: string; action: string; onYes: () => void; onNo: () => void; undoable?: boolean }) {
  const { t } = useApp();
  const cancel = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    cancel.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onNo();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onNo]);
  // on the page itself: inside a blurred card it would be centred on the card
  return createPortal(
    <div className="backdrop" onClick={onNo}>
      <div className="dialog confirm" role="alertdialog" aria-modal="true" onClick={(e) => e.stopPropagation()}>
        <h2>{t.confirmTitle}</h2>
        <p>{message}</p>
        {undoable ? <p className="muted">{t.undoHint}</p> : <p className="warn">⚠ {t.cantUndo}</p>}
        <div className="row" style={{ justifyContent: "flex-end", gap: 8, marginTop: 18 }}>
          <button ref={cancel} onClick={onNo}>
            {t.cancel}
          </button>
          <button className="danger" onClick={onYes}>
            {action}
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
