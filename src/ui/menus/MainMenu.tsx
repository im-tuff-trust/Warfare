import { useState } from "react";
import { BALANCE } from "../../config/balance";
import { NATIONS, NATION_IDS } from "../../data/nations";
import { ROLES, ROLE_IDS, resolveLoadout } from "../../data/roles";
import { getWeapon } from "../../data/weapons";
import {
  DEFAULT_SQUAD,
  useGameStore,
  type SquadSlotSelection,
} from "../../core/store";
import { NationMark } from "./NationMark";
import { Garage } from "./Garage";
import { Hangar } from "./Hangar";
import { KeyBindings } from "./KeyBindings";
import { BOAT_KIND_NAMES, boatOf, boatsOf } from "../../data/boats";
import { heliOf, helisOf } from "../../data/helicopters";
import { TIMES, TIMES_OF_DAY, WEATHER, WEATHER_IDS } from "../../data/weather";
import { MODES, MODE_BRIEFS, MODE_NAMES, type GameMode } from "../../systems/missions";
import { currentStage, loadCampaign, newCampaign, saveCampaign, ticketFraction } from "../../systems/campaign";
import { CAMPAIGN } from "../../data/campaign";
import { MEDALS } from "../../data/medals";
import { MAPS } from "../../data/maps";

/** Battle, the two missions, or the campaign; with the campaign's progress when it's picked. */
function ModePicker() {
  const selection = useGameStore((s) => s.selection);
  const updateSelection = useGameStore((s) => s.updateSelection);
  const [, refresh] = useState(0);
  const mode: GameMode = selection.mode ?? "battle";
  const saved = loadCampaign();
  const c = saved && saved.nation === selection.nation && !saved.done ? saved : null;
  const stage = currentStage(c ?? newCampaign(selection.nation));
  return (
    <section>
      <h2>Game mode</h2>
      <div className="segmented">
        {MODES.map((m) => (
          <button key={m} className={mode === m ? "selected" : ""} onClick={() => updateSelection({ mode: m })}>
            {MODE_NAMES[m]}
          </button>
        ))}
      </div>
      <p className="hint">{MODE_BRIEFS[mode]}</p>
      {mode === "escort" && <p className="hint">You fly a fighter (the hangar's choice, or the nation's first fighter if that's a bomber).</p>}
      {mode === "campaign" && (
        <div className="campaign-card">
          <div className="campaign-stages">
            {CAMPAIGN.map((st, i) => (
              <span key={st.map} className={`campaign-stage ${c && i < c.stage ? "done" : ""} ${(c?.stage ?? 0) === i ? "now" : ""}`}>
                {i + 1}. {st.name} <em>{MAPS.find((m) => m.id === st.map)?.name}</em>
              </span>
            ))}
          </div>
          <p>
            <b>{stage.name}.</b> {stage.brief}
          </p>
          <p className="hint">
            {c
              ? `Squad ${c.squad}/${6} · ${c.losses} men lost so far · reinforcements ${Math.round(ticketFraction(c) * 100)}% · ${c.kills} kills`
              : "A fresh campaign: full squad, full reinforcements. Your nation's choice above fights it."}
            {c && c.medals.length > 0 && ` · medals: ${c.medals.map((id) => MEDALS.find((m) => m.id === id)?.name).join(", ")}`}
          </p>
          {c && (
            <button
              className="secondary"
              onClick={() => {
                saveCampaign(null);
                refresh((n) => n + 1);
              }}
            >
              Start the campaign over
            </button>
          )}
        </div>
      )}
    </section>
  );
}

const DEPLOY_OPTIONS = [
  {
    id: "infantry",
    name: "Infantry squad",
    sub: "Commander + 5 soldiers on foot",
    icon: "⚔",
  },
  {
    id: "tank",
    name: "Tank",
    sub: "Command a tank from the Garage",
    icon: "▣",
  },
  {
    id: "plane",
    name: "Aircraft",
    sub: "Start on foot at the airstrip",
    icon: "✈",
  },
  {
    id: "para",
    name: "Paratroopers",
    sub: "Squad jumps from a transport",
    icon: "☂",
  },
  {
    id: "glider",
    name: "Glider landing",
    sub: "Fly the squad down in a glider",
    icon: "⟁",
  },
  {
    id: "sniper",
    name: "Sniper team",
    sub: "One or two men on the hills",
    icon: "⌖",
  },
  {
    id: "heli",
    name: "Helicopter",
    sub: "Pilot, co-pilot, door gunner · troops",
    icon: "✇",
  },
  {
    id: "navy",
    name: "Navy",
    sub: "Torpedo boat, landing craft or submarine",
    icon: "⚓",
  },
] as const;

function SquadRow({
  index,
  slot,
}: {
  index: number;
  slot: SquadSlotSelection;
}) {
  const nation = useGameStore((s) => s.selection.nation);
  const squad = useGameStore((s) => s.selection.squad);
  const updateSelection = useGameStore((s) => s.updateSelection);
  const set = (patch: Partial<SquadSlotSelection>) =>
    updateSelection({
      squad: squad.map((s, i) => (i === index ? { ...s, ...patch } : s)),
    });
  const l = resolveLoadout(nation, slot.role, slot.fireMode);
  const weapons = [l.primary, l.secondary]
    .filter(Boolean)
    .map((id) => getWeapon(id!).name);

  return (
    <tr>
      <td className="slot">
        <b>{index + 1}</b> {index === 0 ? "Commander" : `Soldier`}
      </td>
      <td>
        <div className="seg">
          {ROLE_IDS.map((r) => (
            <button
              key={r}
              className={slot.role === r ? "on" : ""}
              onClick={() => set({ role: r })}
              title={ROLES[r].description}
            >
              {ROLES[r].name}
            </button>
          ))}
        </div>
      </td>
      <td>
        <div className="seg">
          {(["semi", "auto"] as const).map((m) => (
            <button
              key={m}
              className={slot.fireMode === m ? "on" : ""}
              onClick={() => set({ fireMode: m })}
            >
              {m === "semi" ? "Semi" : "Auto"}
            </button>
          ))}
        </div>
      </td>
      <td className="weapons">{weapons.join(" + ")}</td>
    </tr>
  );
}

function FlightHelp() {
  return (
    <p className="hint">
      You start on foot at the airstrip, 2.5 km behind the range: walk to the
      plane and press E. W/S throttle, mouse to aim, A/D rudder, LMB guns, RMB
      rockets, Space bomb, X smoke marker, G gear, F flaps, hold C free-look,
      hold B bail out (Space opens the chute). Land and stop on the yellow pad
      to repair, rearm and refuel — press H there to refit in the Hangar.
    </p>
  );
}

const NAME_KEY = "ca44.name";

/** The menu's pages (M11 stepped flow): three steps to set up a battle, then side pages. */
const STEPS = [
  { id: "side", name: "Side" },
  { id: "role", name: "Role" },
  { id: "outfit", name: "Outfit" },
] as const;
const PAGES = [
  { id: "settings", name: "Settings" },
  { id: "controls", name: "Controls" },
  { id: "mp", name: "Multiplayer" },
] as const;
type Page = (typeof STEPS)[number]["id"] | (typeof PAGES)[number]["id"];

/** Host a room or join one by its code (team PvP + AI, peer-to-peer). */
function Multiplayer({
  onHost,
  onJoin,
}: {
  onHost: (name: string) => void;
  onJoin: (name: string, code: string) => void;
}) {
  const [name, setName] = useState(() => localStorage.getItem(NAME_KEY) ?? "");
  const [code, setCode] = useState("");
  const who = () => {
    const n = name.trim().slice(0, 20) || "Soldier";
    localStorage.setItem(NAME_KEY, n);
    return n;
  };
  return (
    <div className="mp-row">
      <label>
        Name{" "}
        <input
          value={name}
          maxLength={20}
          placeholder="Soldier"
          onChange={(e) => setName(e.target.value)}
        />
      </label>
      <button className="secondary" onClick={() => onHost(who())}>
        Host a game
      </button>
      <label>
        Code{" "}
        <input
          className="code-input"
          value={code}
          maxLength={5}
          placeholder="ABCDE"
          onChange={(e) => setCode(e.target.value.toUpperCase())}
        />
      </label>
      <button
        className="secondary"
        disabled={code.trim().length < 5}
        onClick={() => onJoin(who(), code)}
      >
        Join
      </button>
      <small className="hint">
        Players split across both sides, AI fills the ranks. The host picks
        nations and difficulty here; your soldier is your squad&apos;s first
        slot.
      </small>
    </div>
  );
}

export function MainMenu({
  onDeploy,
  onHost,
  onJoin,
}: {
  onDeploy: () => void;
  onHost: (name: string) => void;
  onJoin: (name: string, code: string) => void;
}) {
  const selection = useGameStore((s) => s.selection);
  const settings = useGameStore((s) => s.settings);
  const updateSelection = useGameStore((s) => s.updateSelection);
  const updateSettings = useGameStore((s) => s.updateSettings);
  const nation = NATIONS[selection.nation];
  const [page, setPage] = useState<Page>("side");
  const stepIdx = STEPS.findIndex((s) => s.id === page);
  const role = DEPLOY_OPTIONS.find((o) => o.id === selection.deployAs);
  const enemy =
    selection.enemy === "auto" || selection.enemy === selection.nation
      ? "any enemy"
      : NATIONS[selection.enemy].name;
  // One line under each step: what is chosen there so far.
  const summary: Record<(typeof STEPS)[number]["id"], string> = {
    side: `${nation.name} vs ${enemy} · ${selection.difficulty}`,
    role: role?.name ?? "",
    outfit:
      selection.deployAs === "navy"
        ? boatOf(selection.nation, selection.boat, selection.boatModel).name
        : selection.deployAs === "heli"
          ? heliOf(selection.nation, selection.heli).name
          : selection.deployAs === "tank" || selection.deployAs === "plane"
            ? selection.deployAs === "tank"
              ? "Garage"
              : "Hangar"
            : selection.deployAs === "sniper"
              ? "Set on the map"
              : `${selection.squad.length} soldiers`,
  };

  return (
    <div className="menu" style={{ ["--accent" as string]: nation.themeColor }}>
      <header className="menu-header">
        <h1>Combined Arms '44</h1>
        <p className="subtitle">
          Skirmish vs AI · pick your side, your role and your kit, then the map
        </p>
      </header>

      <nav className="menu-steps">
        {STEPS.map((s, i) => (
          <button
            key={s.id}
            className={`step ${page === s.id ? "on" : ""} ${stepIdx > i ? "done" : ""}`}
            onClick={() => setPage(s.id)}
          >
            <b>{i + 1}</b>
            <span>{s.name}</span>
            <small>{summary[s.id]}</small>
          </button>
        ))}
        <span className="step-gap" />
        {PAGES.map((p) => (
          <button
            key={p.id}
            className={`step page ${page === p.id ? "on" : ""}`}
            onClick={() => setPage(p.id)}
          >
            <span>{p.name}</span>
          </button>
        ))}
      </nav>

      {page === "side" && (
        <>
          <ModePicker />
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
            <h2>Enemy &amp; difficulty</h2>
            <div className="cards enemy-cards">
              <button
                className={`card ${selection.enemy === "auto" || selection.enemy === selection.nation ? "selected" : ""}`}
                onClick={() => updateSelection({ enemy: "auto" })}
              >
                <span className="icon">?</span>
                <span>Any</span>
              </button>
              {NATION_IDS.filter((id) => id !== selection.nation).map((id) => {
                const n = NATIONS[id];
                return (
                  <button
                    key={id}
                    className={`card ${selection.enemy === id ? "selected" : ""}`}
                    style={{ ["--card-accent" as string]: n.themeColor }}
                    onClick={() => updateSelection({ enemy: id })}
                  >
                    <NationMark marking={n.marking} size={28} />
                    <span>{n.name}</span>
                  </button>
                );
              })}
            </div>
            <div className="segmented">
              {(["easy", "normal", "hard"] as const).map((d) => (
                <button
                  key={d}
                  className={selection.difficulty === d ? "selected" : ""}
                  onClick={() => updateSelection({ difficulty: d })}
                >
                  {d[0].toUpperCase() + d.slice(1)}
                </button>
              ))}
            </div>
          </section>

          <section>
            <h2>Weather &amp; time of day</h2>
            <div className="segmented">
              {WEATHER_IDS.map((w) => (
                <button key={w} className={(selection.weather ?? "clear") === w ? "selected" : ""} onClick={() => updateSelection({ weather: w })}>
                  {WEATHER[w].name}
                </button>
              ))}
            </div>
            <div className="segmented">
              {TIMES.map((t) => (
                <button key={t} className={(selection.timeOfDay ?? "day") === t ? "selected" : ""} onClick={() => updateSelection({ timeOfDay: t })}>
                  {TIMES_OF_DAY[t].name}
                </button>
              ))}
            </div>
            {selection.timeOfDay === "night" && <p className="hint">Illumination flares go up over the fighting; men see little beyond them.</p>}
          </section>
        </>
      )}

      {page === "role" && (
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
      )}

      {page === "outfit" && (
        <>
          {selection.deployAs === "tank" && (
            <section>
              <h2>Garage</h2>
              <Garage />
            </section>
          )}

          {selection.deployAs === "plane" && (
            <section>
              <h2>Hangar</h2>
              <Hangar />
              <FlightHelp />
            </section>
          )}

          {selection.deployAs === "heli" && (
            <section>
              <h2>Helicopter</h2>
              <div className="cards boat-cards">
                {helisOf(selection.nation).map((h) => (
                  <button
                    key={h.id}
                    className={`card ${heliOf(selection.nation, selection.heli).id === h.id ? "selected" : ""}`}
                    onClick={() => updateSelection({ heli: h.id })}
                  >
                    <span className="icon">✇</span>
                    <span>{h.name}</span>
                    <small>
                      {h.maxSpeedKmh} km/h ·{" "}
                      {h.layout === "twin" ? "twin rotors" : "single rotor"} ·
                      armour {h.health}
                    </small>
                  </button>
                ))}
              </div>
              <label className="check">
                <input
                  type="checkbox"
                  checked={selection.heliParas}
                  onChange={(e) =>
                    updateSelection({ heliParas: e.target.checked })
                  }
                />{" "}
                Carry paratroopers in the back (3 men)
              </label>
              <p className="hint">
                You start on the helipad by your camp. 1 pilot · 2 co-pilot
                (nose gun) · 3 door gunner — the other seats are flown and
                fought by your crew. Pilot: W/S A/D to move, Space / C to climb
                and descend, look to turn. G drops the troops: by parachute
                above {BALANCE.heli.paraMinAltM} m, hopping out below{" "}
                {BALANCE.heli.hopMaxAltM} m. On foot anywhere, Y calls a rescue
                helicopter.
              </p>
            </section>
          )}

          {selection.deployAs === "navy" && (
            <section>
              <h2>Navy</h2>
              <div className="cards boat-cards">
                {(["patrol", "destroyer", "landing", "submarine"] as const).map(
                  (k) => {
                    const b = boatOf(selection.nation, k, selection.boatModel);
                    return (
                      <button
                        key={k}
                        className={`card ${selection.boat === k ? "selected" : ""}`}
                        onClick={() => updateSelection({ boat: k })}
                      >
                        <span className="icon">
                          {k === "submarine"
                            ? "◒"
                            : k === "landing"
                              ? "⛴"
                              : k === "destroyer"
                                ? "🚢"
                                : "⚓"}
                        </span>
                        <span>{BOAT_KIND_NAMES[k]}</span>
                        <small>{b.name}</small>
                      </button>
                    );
                  },
                )}
              </div>
              {boatsOf(selection.nation, selection.boat).length > 1 && (
                <div className="cards boat-cards">
                  {boatsOf(selection.nation, selection.boat).map((b) => (
                    <button
                      key={b.id}
                      className={`card ${boatOf(selection.nation, selection.boat, selection.boatModel).id === b.id ? "selected" : ""}`}
                      onClick={() => updateSelection({ boatModel: b.id })}
                    >
                      <span>{b.name}</span>
                      <small>
                        {b.maxSpeedKmh} km/h · {b.gun?.name ?? `${b.mgs} MGs`}
                        {b.torpedoes ? ` · ${b.torpedoes} torpedoes` : ""}
                      </small>
                    </button>
                  ))}
                </div>
              )}
              <p className="hint">
                {selection.boat === "submarine"
                  ? "You start at sea off your dock. C dives (periscope depth, then deep, where guns can't reach you), Space surfaces. R fires a torpedo along your heading; LMB the deck gun when surfaced; hold B for the periscope. Enemy torpedo boats hunt you with sonar and depth charges."
                  : selection.boat === "destroyer"
                    ? "You start at sea off your dock. LMB fires the main guns (every turret that bears, in turn) at what you aim at, R a torpedo along your heading, G rolls depth charges onto a submarine your sonar has found. Slow to turn but hard to sink; AA gunners shoot at aircraft."
                    : selection.boat === "landing"
                      ? "Your squad is aboard, far out at sea with the fleet. Run her onto the beach (W to full ahead, A/D to steer) and press G: the ramp drops and the men storm ashore. E gets you off too."
                      : "Fast and armed: R fires a torpedo straight ahead (lead your target), LMB the cannon at what you aim at, G rolls a depth charge off the stern onto a submarine."}{" "}
                Drive it like a car: hold W to go forward, S to go back, A/D to
                steer. Needs a map with a sea (Normandy, Tobruk or Narvik):
                elsewhere you go in on foot.
              </p>
            </section>
          )}

          {selection.deployAs === "sniper" && (
            <section>
              <h2>Sniper team</h2>
              <p className="hint">
                Team size, camouflage and the firing position are set on the map
                you pick next.
              </p>
            </section>
          )}

          {(selection.deployAs === "para" ||
            selection.deployAs === "glider") && (
            <section>
              <h2>
                {selection.deployAs === "glider" ? "Landing zone" : "Drop zone"}
              </h2>
              <p className="hint">You pick it on the map you choose next.</p>
            </section>
          )}

          {(selection.deployAs === "infantry" ||
            selection.deployAs === "para" ||
            selection.deployAs === "glider") && (
            <section>
              <h2>
                Squad loadout
                <button
                  className="link"
                  onClick={() => updateSelection({ squad: DEFAULT_SQUAD })}
                >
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
                Recon spots at 1.5× range and gets a scope in Semi mode · Heavy
                carries anti-tank in Semi, a light machine gun in Auto · Light
                is fastest · Regular is balanced.
              </p>
            </section>
          )}
        </>
      )}

      {page === "settings" && (
        <section className="row settings">
          <label>
            Mouse sensitivity {settings.mouseSensitivity.toFixed(2)}
            <input
              type="range"
              min={0.2}
              max={3}
              step={0.05}
              value={settings.mouseSensitivity}
              onChange={(e) =>
                updateSettings({ mouseSensitivity: Number(e.target.value) })
              }
            />
          </label>
          <label>
            Volume {Math.round(settings.volume * 100)}%
            <input
              type="range"
              min={0}
              max={1}
              step={0.05}
              value={settings.volume}
              onChange={(e) =>
                updateSettings({ volume: Number(e.target.value) })
              }
            />
          </label>
          <label>
            <input
              type="checkbox"
              checked={settings.invertY}
              onChange={(e) => updateSettings({ invertY: e.target.checked })}
            />
            Invert Y
          </label>
          <label>
            Flight controls
            <select
              value={settings.flightControls}
              onChange={(e) =>
                updateSettings({
                  flightControls: e.target.value as "mouse" | "direct",
                })
              }
            >
              <option value="mouse">Mouse aim</option>
              <option value="direct">Direct</option>
            </select>
          </label>
          <label>
            Graphics
            <select
              value={settings.graphics}
              onChange={(e) =>
                updateSettings({
                  graphics: e.target.value as "low" | "medium" | "high",
                })
              }
            >
              <option value="low">Low</option>
              <option value="medium">Medium</option>
              <option value="high">High</option>
            </select>
          </label>
        </section>
      )}

      {page === "controls" && (
        <section>
          <KeyBindings />
        </section>
      )}

      {page === "mp" && (
        <section>
          <h2>Multiplayer</h2>
          <Multiplayer onHost={onHost} onJoin={onJoin} />
        </section>
      )}

      <div className="menu-footer">
        {stepIdx > 0 && (
          <button
            className="secondary"
            onClick={() => setPage(STEPS[stepIdx - 1].id)}
          >
            Back
          </button>
        )}
        {stepIdx >= 0 && stepIdx < STEPS.length - 1 && (
          <button
            className="secondary"
            onClick={() => setPage(STEPS[stepIdx + 1].id)}
          >
            Next: {STEPS[stepIdx + 1].name}
          </button>
        )}
        {/* Always here: deploy straight away with what's chosen (the map comes next). */}
        <button className="deploy" onClick={onDeploy}>
          Deploy
        </button>
      </div>
    </div>
  );
}
