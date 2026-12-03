import { NATIONS, NATION_IDS } from "../../data/nations";
import { ROLES, ROLE_IDS, resolveLoadout } from "../../data/roles";
import { getWeapon } from "../../data/weapons";
import { useGameStore } from "../../core/store";
import { NationMark } from "./NationMark";

export function MainMenu({ onDeploy }: { onDeploy: () => void }) {
  const selection = useGameStore((s) => s.selection);
  const settings = useGameStore((s) => s.settings);
  const updateSelection = useGameStore((s) => s.updateSelection);
  const updateSettings = useGameStore((s) => s.updateSettings);
  const nation = NATIONS[selection.nation];
  const loadout = resolveLoadout(selection.nation, selection.role, selection.fireMode);
  const weapons = [loadout.primary, loadout.secondary, loadout.pistol].filter(Boolean).map((id) => getWeapon(id!));

  return (
    <div className="menu" style={{ ["--accent" as string]: nation.themeColor }}>
      <header className="menu-header">
        <h1>Combined Arms '44</h1>
        <p className="subtitle">Proving Ground · Milestone 2: Infantry basics</p>
      </header>

      <section>
        <h2>Nation</h2>
        <div className="cards">
          {NATION_IDS.map((id) => {
            const n = NATIONS[id];
            return (
              <button
                key={id}
                className={`card ${selection.nation === id ? "selected" : ""}`}
                style={{ ["--card-accent" as string]: n.themeColor }}
                onClick={() => updateSelection({ nation: id })}
              >
                <NationMark marking={n.marking} size={40} />
                <span>{n.name}</span>
              </button>
            );
          })}
        </div>
      </section>

      <section className="row">
        <div>
          <h2>Role</h2>
          <div className="cards small">
            {ROLE_IDS.map((id) => (
              <button
                key={id}
                className={`card ${selection.role === id ? "selected" : ""}`}
                onClick={() => updateSelection({ role: id })}
                title={ROLES[id].description}
              >
                <span>{ROLES[id].name}</span>
                <small>{ROLES[id].description}</small>
              </button>
            ))}
          </div>
        </div>
        <div>
          <h2>Fire mode</h2>
          <div className="cards small">
            {(["semi", "auto"] as const).map((m) => (
              <button
                key={m}
                className={`card ${selection.fireMode === m ? "selected" : ""}`}
                onClick={() => updateSelection({ fireMode: m })}
              >
                <span>{m === "semi" ? "Semi-automatic" : "Automatic"}</span>
              </button>
            ))}
          </div>
          <h2>Loadout</h2>
          <ul className="loadout">
            {weapons.map((w) => (
              <li key={w.id}>
                <b>{w.name}</b>
                <span>
                  {w.class.replace("_", " ")} · {w.fireMode} · {w.magazine} rds · {w.effectiveRangeM} m
                </span>
              </li>
            ))}
          </ul>
        </div>
      </section>

      <section className="row settings">
        <label>
          Mouse sensitivity {settings.mouseSensitivity.toFixed(2)}
          <input
            type="range"
            min={0.2}
            max={3}
            step={0.05}
            value={settings.mouseSensitivity}
            onChange={(e) => updateSettings({ mouseSensitivity: Number(e.target.value) })}
          />
        </label>
        <label>
          <input type="checkbox" checked={settings.invertY} onChange={(e) => updateSettings({ invertY: e.target.checked })} />
          Invert Y
        </label>
        <label>
          Graphics
          <select
            value={settings.graphics}
            onChange={(e) => updateSettings({ graphics: e.target.value as "low" | "medium" | "high" })}
          >
            <option value="low">Low</option>
            <option value="medium">Medium</option>
            <option value="high">High</option>
          </select>
        </label>
      </section>

      <button className="deploy" onClick={onDeploy}>
        Deploy
      </button>
    </div>
  );
}
