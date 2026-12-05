import { useEffect, useState } from "react";
import { ACTION_LABELS, BINDINGS, keyLabel, resetBindings, setBinding, type Action } from "../../config/controls";

/**
 * Key bindings (README §10 settings). Click an action, press the new key (Esc cancels). Saved
 * in the browser and used from the next deploy.
 */
export function KeyBindings() {
  const [listening, setListening] = useState<Action | null>(null);
  const [, setVersion] = useState(0);
  const bump = () => setVersion((v) => v + 1);

  useEffect(() => {
    if (!listening) return;
    const onKey = (e: KeyboardEvent) => {
      e.preventDefault();
      e.stopPropagation();
      if (e.code !== "Escape" || listening === "pause") setBinding(listening, e.code);
      setListening(null);
      bump();
    };
    window.addEventListener("keydown", onKey, { capture: true });
    return () => window.removeEventListener("keydown", onKey, { capture: true });
  }, [listening]);

  return (
    <details className="keybinds">
      <summary>Key bindings</summary>
      <div className="keybind-grid">
        {(Object.keys(ACTION_LABELS) as Action[]).map((a) => (
          <div key={a} className="keybind-row">
            <span>{ACTION_LABELS[a]}</span>
            <button className={`keycap ${listening === a ? "listening" : ""}`} onClick={() => setListening(listening === a ? null : a)}>
              {listening === a ? "Press a key…" : BINDINGS[a].map(keyLabel).join(" / ") || "—"}
            </button>
          </div>
        ))}
      </div>
      <button
        className="link"
        onClick={() => {
          resetBindings();
          bump();
        }}
      >
        Reset to defaults
      </button>
    </details>
  );
}
