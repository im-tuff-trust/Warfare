import { useEffect, useRef } from "react";
import { BALANCE } from "../../config/balance";
import type { GaragePreview } from "../../render/garagePreview";
import { garageChoice, useGameStore } from "../../core/store";
import { tanksOf, type TankDef } from "../../data/tanks";
import { MODULE_CATEGORY_NAMES, TANK_MODULES, type ModuleCategory } from "../../data/tankModules";
import { applyModules, exclusiveGroup, moduleFits } from "../../systems/tankLoadout";

const CLASS_NAMES = { light: "Light", medium: "Medium", heavy: "Heavy", td: "Tank destroyer" } as const;
const CATEGORIES: ModuleCategory[] = ["armor", "mg", "rockets", "gun", "utility"];
const K = { ...BALANCE.modules, ...BALANCE.tank, ...BALANCE.tankDamage };

function armorText(a: { front: number; side: number; rear: number }) {
  return `${a.front}/${a.side}/${a.rear}`;
}

/** Live 3D view of the tank with its modules (three.js loads on demand). */
function Preview({ tank, modules }: { tank: TankDef; modules: string[] }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const preview = useRef<GaragePreview | null>(null);
  const key = `${tank.id}:${modules.join(",")}`;
  const latest = useRef({ tank, modules });
  latest.current = { tank, modules };

  useEffect(() => {
    let disposed = false;
    void import("../../render/garagePreview").then(({ GaragePreview }) => {
      if (disposed || !canvas.current) return;
      preview.current = new GaragePreview(canvas.current);
      const { tank: t, modules: m } = latest.current;
      preview.current.show(t, applyModules(t, m, K));
    });
    return () => {
      disposed = true;
      preview.current?.dispose();
      preview.current = null;
    };
  }, []);

  useEffect(() => {
    preview.current?.show(tank, applyModules(tank, modules, K));
  }, [key]);

  return <canvas ref={canvas} className="garage-preview" title="Drag to rotate" />;
}

/** Garage (README §4.2): pick the tank you deploy with and fill its module slots. */
export function Garage() {
  const nation = useGameStore((s) => s.selection.nation);
  const garage = useGameStore((s) => s.garage);
  const selectTank = useGameStore((s) => s.selectTank);
  const setLoadout = useGameStore((s) => s.setLoadout);
  const { tank, modules } = garageChoice(garage, nation);
  const spec = applyModules(tank, modules, K);
  const slotsLeft = tank.moduleSlots - modules.length;

  const toggle = (id: string) => {
    if (modules.includes(id)) return setLoadout(tank.id, modules.filter((m) => m !== id));
    const m = TANK_MODULES.find((x) => x.id === id)!;
    const group = exclusiveGroup(m);
    // Picking a second module from an exclusive group swaps it in.
    const kept = group ? modules.filter((x) => exclusiveGroup(TANK_MODULES.find((y) => y.id === x)!) !== group) : modules;
    if (kept.length >= tank.moduleSlots) return;
    setLoadout(tank.id, [...kept, id]);
  };

  return (
    <div className="garage">
      <div className="tank-list">
        {tanksOf(nation).map((t: TankDef) => (
          <button key={t.id} className={`tank-card ${t.id === tank.id ? "selected" : ""}`} onClick={() => selectTank(nation, t.id)}>
            <b>{t.name}</b>
            <small>
              {CLASS_NAMES[t.class]} · {t.massTonnes} t · {t.mainGun.name}
            </small>
          </button>
        ))}
      </div>

      <div className="tank-detail">
        <h3>
          {tank.name} <small>{CLASS_NAMES[tank.class]}</small>
        </h3>
        <Preview tank={tank} modules={modules} />
        <table className="stats">
          <tbody>
            <tr>
              <td>Weight</td>
              <td>
                {(tank.massTonnes + spec.addedWeightTonnes).toFixed(1)} t {spec.addedWeightTonnes !== 0 && <em>({spec.addedWeightTonnes > 0 ? "+" : ""}{spec.addedWeightTonnes.toFixed(1)} t modules)</em>}
              </td>
            </tr>
            <tr>
              <td>Top speed</td>
              <td>
                {spec.def.topSpeedKmh.toFixed(0)} km/h {spec.def.topSpeedKmh < tank.topSpeedKmh - 0.5 && <em>(base {tank.topSpeedKmh})</em>}
              </td>
            </tr>
            <tr>
              <td>Hull armour F/S/R</td>
              <td>{armorText(spec.def.armor.hull)} mm</td>
            </tr>
            <tr>
              <td>Turret armour F/S/R</td>
              <td>{armorText(spec.def.armor.turret)} mm</td>
            </tr>
            <tr>
              <td>Main gun</td>
              <td>
                {tank.mainGun.name}: {spec.def.mainGun.penetrationMm} mm pen · {spec.def.mainGun.reloadSec.toFixed(1)} s reload
              </td>
            </tr>
            <tr>
              <td>Ammunition</td>
              <td>
                {spec.def.mainGun.ammo} rounds — AP {spec.ammo.AP + 1} · HE {spec.ammo.HE} · APCR {spec.ammo.APCR}
              </td>
            </tr>
            <tr>
              <td>Crew</td>
              <td>
                {tank.crew.length} · {tank.hasRadio ? "radio + hull MG" : "no radio"}
              </td>
            </tr>
          </tbody>
        </table>

        <h3>
          Modules <small>{modules.length}/{tank.moduleSlots} slots</small>
          <button className="link" onClick={() => setLoadout(tank.id, [])}>
            clear
          </button>
        </h3>
        {CATEGORIES.map((cat) => {
          const list = TANK_MODULES.filter((m) => moduleFits(m, tank) && m.category === cat);
          if (list.length === 0) return null;
          return (
            <div key={cat} className="module-cat">
              <h4>{MODULE_CATEGORY_NAMES[cat]}</h4>
              <div className="modules">
                {list.map((m) => {
                  const on = modules.includes(m.id);
                  const group = exclusiveGroup(m);
                  const swap = group && modules.some((x) => exclusiveGroup(TANK_MODULES.find((y) => y.id === x)!) === group);
                  const blocked = !on && slotsLeft <= 0 && !swap;
                  return (
                    <button key={m.id} className={`module ${on ? "on" : ""}`} disabled={blocked} onClick={() => toggle(m.id)} title={m.description}>
                      <b>{m.name}</b>
                      <small>{m.description}</small>
                      <em>{m.weightTonnes >= 0 ? "+" : ""}{m.weightTonnes} t</em>
                    </button>
                  );
                })}
              </div>
            </div>
          );
        })}
        <p className="hint">Loadouts are saved per tank. Every module's weight lowers top speed and acceleration.</p>
      </div>
    </div>
  );
}
