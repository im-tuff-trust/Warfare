import { NATIONS, NATION_IDS } from "../../data/nations";
import { ROLES, ROLE_IDS, resolveLoadout } from "../../data/roles";
import { getWeapon } from "../../data/weapons";
import { DEFAULT_SQUAD, useGameStore, type SquadSlotSelection } from "../../core/store";
import { NationMark } from "./NationMark";
import { Garage } from "./Garage";
import { defaultPlane } from "../../data/planes";

const DEPLOY_OPTIONS = [
  { id: "infantry", name: "Infantry squad", sub: "Commander + 5 soldiers on foot", icon: "⚔" },
  { id: "tank", name: "Tank", sub: "Command a tank from the Garage", icon: "▣" },
  { id: "plane", name: "Aircraft", sub: "Start on foot at the airstrip", icon: "✈" },
] as const;

function SquadRow({ index, slot }: { index: number; slot: SquadSlotSelection }) {
  const nation = useGameStore((s) => s.selection.nation);
  const squad = useGameStore((s) => s.selection.squad);
  const updateSelection = useGameStore((s) => s.updateSelection);
  const set = (patch: Partial<SquadSlotSelection>) =>
    updateSelection({ squad: squad.map((s, i) => (i === index ? { ...s, ...patch } : s)) });
  const l = resolveLoadout(nation, slot.role, slot.fireMode);
  const weapons = [l.primary, l.secondary].filter(Boolean).map((id) => getWeapon(id!).name);

  return (
    <tr>
      <td className="slot">
        <b>{index + 1}</b> {index === 0 ? "Commander" : `Soldier`}
      </td>
      <td>
        <div className="seg">
          {ROLE_IDS.map((r) => (
            <button key={r} className={slot.role === r ? "on" : ""} onClick={() => set({ role: r })} title={ROLES[r].description}>
              {ROLES[r].name}
            </button>
          ))}
        </div>
      </td>
      <td>
        <div className="seg">
          {(["semi", "auto"] as const).map((m) => (
            <button key={m} className={slot.fireMode === m ? "on" : ""} onClick={() => set({ fireMode: m })}>
              {m === "semi" ? "Semi" : "Auto"}
            </button>
          ))}
        </div>
      </td>
      <td className="weapons">{weapons.join(" + ")}</td>
    </tr>
  );
}

/** M7: the nation's first fighter with its standard payload (the Hangar arrives in M8). */
function PlaneInfo() {
  const nation = useGameStore((s) => s.selection.nation);
  const p = defaultPlane(nation);
  const payload = p.defaultPayload.map((it) => (it.kind === "bomb" ? `${it.count}× ${it.kg} kg bomb` : `${it.count}× ${it.rocket.name}`)).join(", ");
  return (
    <div className="plane-info">
      <h3>
        {p.name} <small>{p.role}</small>
      </h3>
      <p>
        {p.topSpeedKmh} km/h · stall {p.stallKmh} km/h · {p.guns.map((g) => `${g.count}× ${g.gun.name}`).join(" + ")}
        {payload && ` · ${payload}`}
      </p>
      <p className="hint">
        You start on foot at the airstrip, 2.5 km behind the range: walk to the plane and press E. W/S throttle, mouse to aim,
        A/D rudder, LMB guns, RMB rockets, Space bomb, G gear, F flaps, hold C free-look, hold B bail out (Space opens the chute).
        Land and stop on the yellow pad to repair, rearm and refuel. Mouse-aim or direct controls in Settings below.
      </p>
    </div>
  );
}

export function MainMenu({ onDeploy }: { onDeploy: () => void }) {
  const selection = useGameStore((s) => s.selection);
  const settings = useGameStore((s) => s.settings);
  const updateSelection = useGameStore((s) => s.updateSelection);
  const updateSettings = useGameStore((s) => s.updateSettings);
  const nation = NATIONS[selection.nation];

  return (
    <div className="menu" style={{ ["--accent" as string]: nation.themeColor }}>
      <header className="menu-header">
        <h1>Combined Arms '44</h1>
        <p className="subtitle">Proving Ground · Milestone 6: Tank garage</p>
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

      <section>
        <h2>Deploy as</h2>
        <div className="cards deploy-as">
          {DEPLOY_OPTIONS.map((o) => (
            <button
              key={o.id}
              className={`card ${selection.deployAs === o.id ? "selected" : ""}`}
              onClick={() => updateSelection({ deployAs: o.id })}
            >
              <span className="icon">{o.icon}</span>
              <span>{o.name}</span>
              <small>{o.sub}</small>
            </button>
          ))}
        </div>
      </section>

      {selection.deployAs === "tank" && (
        <section>
          <h2>Garage</h2>
          <Garage />
        </section>
      )}

      {selection.deployAs === "plane" && (
        <section>
          <h2>Aircraft</h2>
          <PlaneInfo />
        </section>
      )}

      {selection.deployAs === "infantry" && (
      <section>
        <h2>
          Squad loadout
          <button className="link" onClick={() => updateSelection({ squad: DEFAULT_SQUAD })}>
            reset
          </button>
        </h2>
        <table className="squad-table">
          <thead>
            <tr>
              <th>#</th>
              <th>Role</th>
              <th>Fire mode</th>
              <th>Weapons (+ {getWeapon(nation.weapons.pistol).name})</th>
            </tr>
          </thead>
          <tbody>
            {selection.squad.map((slot, i) => (
              <SquadRow key={i} index={i} slot={slot} />
            ))}
          </tbody>
        </table>
        <p className="hint">
          Recon spots at 1.5× range and gets a scope in Semi mode · Heavy carries anti-tank in Semi, a light machine gun in Auto ·
          Light is fastest · Regular is balanced.
        </p>
      </section>
      )}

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
          Flight controls
          <select value={settings.flightControls} onChange={(e) => updateSettings({ flightControls: e.target.value as "mouse" | "direct" })}>
            <option value="mouse">Mouse aim</option>
            <option value="direct">Direct</option>
          </select>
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
