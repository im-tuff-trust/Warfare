import { useGameStore } from "../../core/store";
import { MAPS } from "../../data/maps";
import { DropZonePicker } from "./DropZonePicker";
import { SniperSetup } from "./SniperSetup";

/**
 * Map choice before a single-player battle (user request: the player picks the map, nobody
 * votes). Paratroopers, glider troops and snipers then pick their drop zone or nest on it.
 */
export function MapSelect({ onDeploy, onBack }: { onDeploy: () => void; onBack: () => void }) {
  const map = useGameStore((s) => s.selection.map);
  const deployAs = useGameStore((s) => s.selection.deployAs);
  const updateSelection = useGameStore((s) => s.updateSelection);
  const needsPicker = deployAs === "para" || deployAs === "glider" || deployAs === "sniper";
  return (
    <div className="menu map-vote">
      <header className="menu-header">
        <h1>Choose the battlefield</h1>
        <p className="subtitle">{MAPS.find((m) => m.id === map)?.name}</p>
      </header>
      <div className="vote-cards">
        {MAPS.map((m) => (
          <button key={m.id} className={`card vote-card ${map === m.id ? "winner" : ""}`} onClick={() => updateSelection({ map: m.id })} onDoubleClick={needsPicker ? undefined : onDeploy}>
            <b>{m.name}</b>
            <small>{m.blurb}</small>
          </button>
        ))}
      </div>
      {needsPicker && (
        <section>
          <h2>{deployAs === "sniper" ? "Sniper team" : deployAs === "glider" ? "Landing zone" : "Drop zone"}</h2>
          {/* Keyed on the map so the picker redraws for the chosen one. */}
          {deployAs === "sniper" ? <SniperSetup key={map} /> : <DropZonePicker key={map} />}
        </section>
      )}
      <div className="vote-actions">
        <button className="secondary" onClick={onBack}>
          Back
        </button>
        <button className="deploy" onClick={onDeploy}>
          Deploy
        </button>
      </div>
    </div>
  );
}
