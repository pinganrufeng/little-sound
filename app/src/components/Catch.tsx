import React from "react";
import { strings } from "../i18n";

/** If drawing a screen fails, say so and offer a way on, instead of an empty window. Songs are safe on disk. */
export default class Catch extends React.Component<{ children: React.ReactNode }, { error: Error | null }> {
  state = { error: null as Error | null };
  static getDerivedStateFromError(error: Error) {
    return { error };
  }
  render() {
    if (!this.state.error) return this.props.children;
    const t = strings[localStorage.getItem("littlesound.lang") === "zh" ? "zh" : "en"];
    return (
      <div className="page">
        <h1>{t.screenFailed}</h1>
        <p>{t.screenFailedHelp}</p>
        <p className="muted small">{this.state.error.message}</p>
        <button className="primary" onClick={() => location.reload()}>
          {t.screenReload}
        </button>
      </div>
    );
  }
}
