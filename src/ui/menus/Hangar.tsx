import { useEffect, useRef } from "react";
import { BALANCE } from "../../config/balance";
import type { GaragePreview } from "../../render/garagePreview";
import { hangarChoice, useGameStore } from "../../core/store";
import { planesOf, type PlaneDef } from "../../data/planes";
import { bombLabel, itemFits, PLANE_ITEM_CATEGORY_NAMES, PLANE_ITEMS, rocketFor, type PlaneItemCategory, type PlaneItemDef } from "../../data/planeItems";
import { applyPlaneItems, canAddItem } from "../../systems/planeLoadout";

const ROLE_NAMES = { fighter: "Fighter", attacker: "Ground attack", transport: "Transport", glider: "Glider" } as const;
const CATEGORIES: PlaneItemCategory[] = ["bombs", "rockets", "guns", "armor", "utility"];
const T = BALANCE.planeItems;

/** Live 3D view of the plane with its hardpoint items (three.js loads on demand). */
function Preview({ plane, items }: { plane: PlaneDef; items: string[] }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const preview = useRef<GaragePreview | null>(null);
  const key = `${plane.id}:${items.join(",")}`;
  const latest = useRef({ plane, items });
  latest.current = { plane, items };

  useEffect(() => {
    let disposed = false;
    void import("../../render/garagePreview").then(({ GaragePreview }) => {
      if (disposed || !canvas.current) return;
      preview.current = new GaragePreview(canvas.current);
      const { plane: p, items: i } = latest.current;
      preview.current.showPlane(p, applyPlaneItems(p, i, T));
    });
    return () => {
      disposed = true;
      preview.current?.dispose();
      preview.current = null;
    };
  }, []);

  useEffect(() => {
    preview.current?.showPlane(plane, applyPlaneItems(plane, items, T));
  }, [key]);

  return <canvas ref={canvas} className="garage-preview" title="Drag to rotate" />;
}

/** Item name as this nation's pilots know it (bomb sizes in lb for the UK/US, rocket names). */
function itemName(it: PlaneItemDef, plane: PlaneDef): string {
  const e = it.effect;
  if (e.kind === "bombs") return e.count > 1 ? `${e.count}× ${bombLabel(e.kg, plane.nation)} rack` : `${bombLabel(e.kg, plane.nation)} bomb`;
  if (e.kind === "rockets") return `${e.count}× ${rocketFor(plane.nation, e.antiTank).name}`;
  return it.name;
}

function delta(now: number, base: number, unit: string, digits = 0) {
  const d = now - base;
  if (Math.abs(d) < 10 ** -digits / 2) return null;
  return (
    <em>
      ({d > 0 ? "+" : ""}
      {d.toFixed(digits)} {unit})
    </em>
  );
}

/**
 * Hangar (README §5.2): pick the plane you fly and fill its hardpoints. Every item adds weight,
 * which lowers speed, climb and turn rate. `compact` is the in-game refit view on the pad.
 */
export function Hangar({ compact = false }: { compact?: boolean }) {
  const nation = useGameStore((s) => s.selection.nation);
  const hangar = useGameStore((s) => s.hangar);
  const selectPlane = useGameStore((s) => s.selectPlane);
  const setPlaneLoadout = useGameStore((s) => s.setPlaneLoadout);
  const { plane, items } = hangarChoice(hangar, nation);
  const spec = applyPlaneItems(plane, items, T);
  const L = spec.loaded;

  const add = (id: string) => {
    if (canAddItem(items, plane, id)) setPlaneLoadout(plane.id, [...items, id]);
  };
  const remove = (id: string) => {
    const i = items.lastIndexOf(id);
    if (i >= 0) setPlaneLoadout(plane.id, [...items.slice(0, i), ...items.slice(i + 1)]);
  };

  const payloadText = spec.payload.length
    ? spec.payload.map((p) => (p.kind === "bomb" ? `${p.count}× ${bombLabel(p.kg, plane.nation)}` : `${p.count}× ${p.rocket.name}`)).join(", ")
    : "none";

  return (
    <div className={`garage hangar ${compact ? "compact" : ""}`}>
      <div className="tank-list">
        {planesOf(nation, true).map((p) => (
          <button key={p.id} className={`tank-card ${p.id === plane.id ? "selected" : ""}`} onClick={() => selectPlane(nation, p.id)}>
            <b>{p.name}</b>
            <small>
              {ROLE_NAMES[p.role]} · {p.topSpeedKmh} km/h · {p.hardpoints} hardpoints
            </small>
          </button>
        ))}
      </div>

      <div className="tank-detail">
        <h3>
          {plane.name} <small>{ROLE_NAMES[plane.role]}</small>
        </h3>
        <Preview plane={plane} items={items} />
        <table className="stats">
          <tbody>
            <tr>
              <td>Weight</td>
              <td>
                {Math.round(plane.massKg + spec.fixedWeightKg + spec.payloadWeightKg)} kg{" "}
                <em>
                  (+{Math.round(spec.fixedWeightKg)} kg fittings, +{Math.round(spec.payloadWeightKg)} kg ordnance)
                </em>
              </td>
            </tr>
            <tr>
              <td>Top speed</td>
              <td>
                {L.topSpeedKmh.toFixed(0)} km/h loaded · {spec.def.topSpeedKmh.toFixed(0)} empty {delta(L.topSpeedKmh, plane.topSpeedKmh, "km/h")}
              </td>
            </tr>
            <tr>
              <td>Climb</td>
              <td>
                {L.climbMps.toFixed(1)} m/s loaded {delta(L.climbMps, plane.climbMps, "m/s", 1)}
              </td>
            </tr>
            <tr>
              <td>Roll / pitch rate</td>
              <td>
                {L.rollRateDeg.toFixed(0)}° / {L.pitchRateDeg.toFixed(0)}° per s {delta(L.rollRateDeg, plane.rollRateDeg, "°/s roll")}
              </td>
            </tr>
            <tr>
              <td>Stall · fuel</td>
              <td>
                {plane.stallKmh} km/h · {spec.def.fuelMinutes.toFixed(0)} min at full throttle
              </td>
            </tr>
            <tr>
              <td>Guns</td>
              <td>{spec.def.guns.map((g) => `${g.count}× ${g.gun.name} (${g.ammo})`).join(" + ")}</td>
            </tr>
            <tr>
              <td>Ordnance</td>
              <td>{payloadText}</td>
            </tr>
            <tr>
              <td>Armour pilot / engine</td>
              <td>
                {spec.pilotArmorMm} / {spec.engineArmorMm} mm
                {spec.gunsight && " · gyro gunsight"}
                {spec.smokeMarkers > 0 && ` · ${spec.smokeMarkers} smoke markers`}
              </td>
            </tr>
          </tbody>
        </table>

        <h3>
          Hardpoints{" "}
          <span className="pips">
            {Array.from({ length: plane.hardpoints }, (_, i) => (
              <i key={i} className={i < spec.hardpointsUsed ? "on" : ""} />
            ))}
          </span>
          <small>
            {spec.hardpointsUsed}/{plane.hardpoints}
          </small>
          <button className="link" onClick={() => setPlaneLoadout(plane.id, [])}>
            clear
          </button>
          <button className="link" onClick={() => setPlaneLoadout(plane.id, [...plane.defaultItems])}>
            standard
          </button>
        </h3>
        {CATEGORIES.map((cat) => {
          const list = PLANE_ITEMS.filter((m) => m.category === cat && itemFits(m, plane));
          if (list.length === 0) return null;
          return (
            <div key={cat} className="module-cat">
              <h4>{PLANE_ITEM_CATEGORY_NAMES[cat]}</h4>
              <div className="modules">
                {list.map((m) => {
                  const n = items.filter((x) => x === m.id).length;
                  const can = canAddItem(items, plane, m.id);
                  return (
                    <div key={m.id} className={`module item ${n > 0 ? "on" : ""}`} title={m.description}>
                      <button className="item-main" disabled={!can && n === 0} onClick={() => (can ? add(m.id) : remove(m.id))}>
                        <b>
                          {itemName(m, plane)}
                          {n > 1 && <span className="count"> ×{n}</span>}
                        </b>
                        <small>{m.description}</small>
                        <em>
                          +{m.weightKg} kg · {m.hardpoints === 0 ? "internal" : `${m.hardpoints} hardpoint${m.hardpoints > 1 ? "s" : ""}`}
                        </em>
                      </button>
                      {m.maxCount > 1 && (
                        <span className="steppers">
                          <button disabled={n === 0} onClick={() => remove(m.id)}>
                            −
                          </button>
                          <button disabled={!can} onClick={() => add(m.id)}>
                            +
                          </button>
                        </span>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          );
        })}
        <p className="hint">
          Loadouts are saved per plane. Fittings (gun pods, armour, drop tank) cost speed, climb and turn all flight; bombs and
          rockets only until you drop or fire them.
        </p>
      </div>
    </div>
  );
}
