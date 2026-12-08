import { useEffect, useRef, useState } from "react";
import { planeLook } from "../../data/planeLooks";
import {
  PLANE_CAMOS,
  PLANE_COLORS,
  PLANE_PRESETS,
  paintedLook,
  type PlaneCustom,
} from "../../data/planePaint";
import { BALANCE } from "../../config/balance";
import type { GaragePreview } from "../../render/garagePreview";
import { hangarChoice, useGameStore } from "../../core/store";
import { planesOf, type PlaneDef } from "../../data/planes";
import {
  bombLabel,
  itemFits,
  PLANE_ITEM_CATEGORY_NAMES,
  PLANE_ITEMS,
  rocketFor,
  type PlaneItemCategory,
  type PlaneItemDef,
} from "../../data/planeItems";
import { applyPlaneItems, canAddItem } from "../../systems/planeLoadout";

const ROLE_NAMES = {
  fighter: "Fighter",
  attacker: "Ground attack",
  rammer: "Ramming",
  transport: "Transport",
  glider: "Glider", bomber: "Heavy bomber",
} as const;
const CATEGORIES: PlaneItemCategory[] = [
  "bombs",
  "rockets",
  "guns",
  "armor",
  "utility",
];
const T = BALANCE.planeItems;

/** Live 3D view of the plane with its hardpoint items (three.js loads on demand). */
function Preview({
  plane,
  items,
  paint,
}: {
  plane: PlaneDef;
  items: string[];
  paint: PlaneCustom | null;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const preview = useRef<GaragePreview | null>(null);
  const key = `${plane.id}:${items.join(",")}:${JSON.stringify(paint)}`;
  const latest = useRef({ plane, items, paint });
  latest.current = { plane, items, paint };

  useEffect(() => {
    let disposed = false;
    void import("../../render/garagePreview").then(({ GaragePreview }) => {
      if (disposed || !canvas.current) return;
      preview.current = new GaragePreview(canvas.current);
      const { plane: p, items: i, paint: c } = latest.current;
      preview.current.showPlane(p, applyPlaneItems(p, i, T), c);
    });
    return () => {
      disposed = true;
      preview.current?.dispose();
      preview.current = null;
    };
  }, []);

  useEffect(() => {
    preview.current?.showPlane(plane, applyPlaneItems(plane, items, T), paint);
  }, [key]);

  return (
    <canvas ref={canvas} className="garage-preview" title="Drag to rotate" />
  );
}

const hex = (n: number) => `#${n.toString(16).padStart(6, "0")}`;
type Slot =
  "top0" | "top1" | "top2" | "under" | "spinner" | "noseBand" | "tailBand";

/** Paint shop: camouflage pattern, colours per surface, bands, stripes and code letters. */
function PlanePaintShop({
  plane,
  paint,
  onChange,
}: {
  plane: PlaneDef;
  paint: PlaneCustom | null;
  onChange: (p: PlaneCustom | null) => void;
}) {
  const look = paintedLook(planeLook(plane.id), paint);
  const [slot, setSlot] = useState<Slot>("top0");
  const camo = PLANE_CAMOS.find((c) => c.id === look.camo)!;
  const top = [
    look.top[0],
    look.top[1] ?? look.top[0],
    look.top[2] ?? look.top[1] ?? look.top[0],
  ];
  const set = (patch: PlaneCustom) => onChange({ ...(paint ?? {}), ...patch });
  const slots: { id: Slot; label: string; value: number | undefined }[] = [
    {
      id: "top0",
      label: camo.colours > 1 ? "Upper 1" : "Upper",
      value: top[0],
    },
    ...(camo.colours > 1
      ? [{ id: "top1" as const, label: "Upper 2", value: top[1] }]
      : []),
    ...(camo.colours > 2
      ? [{ id: "top2" as const, label: "Upper 3", value: top[2] }]
      : []),
    { id: "under", label: "Underside", value: look.under },
    { id: "spinner", label: "Spinner", value: look.spinner },
    { id: "noseBand", label: "Nose band", value: look.noseBand },
    { id: "tailBand", label: "Tail band", value: look.tailBand },
  ];
  const apply = (c: number | null) => {
    if (slot === "top0" || slot === "top1" || slot === "top2") {
      const t = top.slice();
      t[Number(slot[3])] = c ?? t[0];
      set({ top: t });
    } else if (slot === "noseBand" || slot === "tailBand") set({ [slot]: c });
    else if (c !== null) set({ [slot]: c });
  };
  const current = slots.find((s) => s.id === slot)?.value;
  return (
    <div className="paint-shop">
      <div className="paint-tools">
        {PLANE_CAMOS.map((c) => (
          <button
            key={c.id}
            className={`tool ${look.camo === c.id ? "on" : ""}`}
            onClick={() => set({ camo: c.id })}
          >
            <small>{c.name}</small>
          </button>
        ))}
      </div>
      <div className="paint-tools">
        {slots.map((s) => (
          <button
            key={s.id}
            className={`tool ${slot === s.id ? "on" : ""}`}
            onClick={() => setSlot(s.id)}
          >
            <small>
              {s.label}
              <span
                className="chip-color"
                style={{
                  background:
                    s.value === undefined ? "transparent" : hex(s.value),
                }}
              />
            </small>
          </button>
        ))}
      </div>
      <div className="swatches">
        {PLANE_COLORS.map((c) => (
          <button
            key={c.hex}
            className={`swatch ${c.hex === current ? "on" : ""}`}
            style={{ background: hex(c.hex) }}
            title={c.name}
            onClick={() => apply(c.hex)}
          />
        ))}
        {(slot === "noseBand" || slot === "tailBand") && (
          <button
            className={`swatch ${current === undefined ? "on" : ""}`}
            title="None"
            onClick={() => apply(null)}
          >
            ✕
          </button>
        )}
      </div>
      <div className="paint-actions">
        <label>
          <input
            type="checkbox"
            checked={!!look.stripes}
            onChange={(e) => set({ stripes: e.target.checked })}
          />{" "}
          Invasion stripes
        </label>
        <label>
          <input
            type="checkbox"
            checked={!!look.propTips}
            onChange={(e) => set({ propTips: e.target.checked })}
          />{" "}
          Yellow prop tips
        </label>
        <label>
          <input
            type="checkbox"
            checked={!!look.gloss}
            onChange={(e) => set({ gloss: e.target.checked })}
          />{" "}
          Gloss finish
        </label>
        <label>
          Codes{" "}
          <input
            className="code-input"
            value={look.code ?? ""}
            maxLength={4}
            placeholder="e.g. ZD"
            onChange={(e) =>
              set({
                code: e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ""),
              })
            }
          />
        </label>
      </div>
      <div className="paint-actions">
        {PLANE_PRESETS.map((p) => (
          <button key={p.name} onClick={() => set(p.paint)}>
            {p.name}
          </button>
        ))}
        <button disabled={!paint} onClick={() => onChange(null)}>
          Factory scheme
        </button>
      </div>
      <p className="hint">
        Pick a surface, then a colour. National insignia stay as issued. The
        scheme is saved per plane.
      </p>
    </div>
  );
}

/** Item name as this nation's pilots know it (bomb sizes in lb for the UK/US, rocket names). */
function itemName(it: PlaneItemDef, plane: PlaneDef): string {
  const e = it.effect;
  if (e.kind === "bombs")
    return e.count > 1
      ? `${e.count}× ${bombLabel(e.kg, plane.nation)} rack`
      : `${bombLabel(e.kg, plane.nation)} bomb`;
  if (e.kind === "rockets")
    return `${e.count}× ${rocketFor(plane.nation, e.antiTank).name}`;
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
  const planePaints = useGameStore((s) => s.planePaints);
  const setPlanePaint = useGameStore((s) => s.setPlanePaint);
  const [tab, setTab] = useState<"loadout" | "paint">("loadout");
  const { plane, items } = hangarChoice(hangar, nation);
  const spec = applyPlaneItems(plane, items, T);
  const L = spec.loaded;

  const add = (id: string) => {
    if (canAddItem(items, plane, id)) setPlaneLoadout(plane.id, [...items, id]);
  };
  const remove = (id: string) => {
    const i = items.lastIndexOf(id);
    if (i >= 0)
      setPlaneLoadout(plane.id, [...items.slice(0, i), ...items.slice(i + 1)]);
  };

  const payloadText = spec.payload.length
    ? spec.payload
        .map((p) =>
          p.kind === "bomb"
            ? `${p.count}× ${bombLabel(p.kg, plane.nation)}`
            : `${p.count}× ${p.rocket.name}`,
        )
        .join(", ")
    : "none";

  return (
    <div className={`garage hangar ${compact ? "compact" : ""}`}>
      <div className="tank-list">
        {planesOf(nation, true).map((p) => (
          <button
            key={p.id}
            className={`tank-card ${p.id === plane.id ? "selected" : ""}`}
            onClick={() => selectPlane(nation, p.id)}
          >
            <b>{p.name}</b>
            <small>
              {ROLE_NAMES[p.role]} · {p.topSpeedKmh} km/h ·{" "}
              {p.bombBay
                ? `${p.bombBay.count} bombs · crew ${p.crew ?? 1}`
                : `${p.hardpoints} hardpoints`}
            </small>
          </button>
        ))}
      </div>

      <div className="tank-detail">
        <h3>
          {plane.name} <small>{ROLE_NAMES[plane.role]}</small>
        </h3>
        <Preview
          plane={plane}
          items={items}
          paint={planePaints[plane.id] ?? null}
        />
        <div className="garage-tabs">
          <button
            className={tab === "loadout" ? "on" : ""}
            onClick={() => setTab("loadout")}
          >
            🔧 Loadout
          </button>
          <button
            className={tab === "paint" ? "on" : ""}
            onClick={() => setTab("paint")}
          >
            🎨 Paint shop
          </button>
        </div>
        {tab === "paint" && (
          <PlanePaintShop
            plane={plane}
            paint={planePaints[plane.id] ?? null}
            onChange={(c) => setPlanePaint(plane.id, c)}
          />
        )}
        {tab === "loadout" && (
          <>
            <table className="stats">
              <tbody>
                <tr>
                  <td>Weight</td>
                  <td>
                    {Math.round(
                      plane.massKg + spec.fixedWeightKg + spec.payloadWeightKg,
                    )}{" "}
                    kg{" "}
                    <em>
                      (+{Math.round(spec.fixedWeightKg)} kg fittings, +
                      {Math.round(spec.payloadWeightKg)} kg ordnance)
                    </em>
                  </td>
                </tr>
                <tr>
                  <td>Top speed</td>
                  <td>
                    {L.topSpeedKmh.toFixed(0)} km/h loaded ·{" "}
                    {spec.def.topSpeedKmh.toFixed(0)} empty{" "}
                    {delta(L.topSpeedKmh, plane.topSpeedKmh, "km/h")}
                  </td>
                </tr>
                <tr>
                  <td>Climb</td>
                  <td>
                    {L.climbMps.toFixed(1)} m/s loaded{" "}
                    {delta(L.climbMps, plane.climbMps, "m/s", 1)}
                  </td>
                </tr>
                <tr>
                  <td>Roll / pitch rate</td>
                  <td>
                    {L.rollRateDeg.toFixed(0)}° / {L.pitchRateDeg.toFixed(0)}°
                    per s {delta(L.rollRateDeg, plane.rollRateDeg, "°/s roll")}
                  </td>
                </tr>
                <tr>
                  <td>Stall · fuel</td>
                  <td>
                    {plane.stallKmh} km/h · {spec.def.fuelMinutes.toFixed(0)}{" "}
                    min at full throttle
                  </td>
                </tr>
                <tr>
                  <td>Guns</td>
                  <td>
                    {spec.def.guns
                      .map((g) => `${g.count}× ${g.gun.name} (${g.ammo})`)
                      .join(" + ")}
                  </td>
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
                    {spec.smokeMarkers > 0 &&
                      ` · ${spec.smokeMarkers} smoke markers`}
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
              <button
                className="link"
                onClick={() => setPlaneLoadout(plane.id, [])}
              >
                clear
              </button>
              <button
                className="link"
                onClick={() =>
                  setPlaneLoadout(plane.id, [...plane.defaultItems])
                }
              >
                standard
              </button>
            </h3>
            {CATEGORIES.map((cat) => {
              const list = PLANE_ITEMS.filter(
                (m) => m.category === cat && itemFits(m, plane),
              );
              if (list.length === 0) return null;
              return (
                <div key={cat} className="module-cat">
                  <h4>{PLANE_ITEM_CATEGORY_NAMES[cat]}</h4>
                  <div className="modules">
                    {list.map((m) => {
                      const n = items.filter((x) => x === m.id).length;
                      const can = canAddItem(items, plane, m.id);
                      return (
                        <div
                          key={m.id}
                          className={`module item ${n > 0 ? "on" : ""}`}
                          title={m.description}
                        >
                          <button
                            className="item-main"
                            disabled={!can && n === 0}
                            onClick={() => (can ? add(m.id) : remove(m.id))}
                          >
                            <b>
                              {itemName(m, plane)}
                              {n > 1 && <span className="count"> ×{n}</span>}
                            </b>
                            <small>{m.description}</small>
                            <em>
                              +{m.weightKg} kg ·{" "}
                              {m.hardpoints === 0
                                ? "internal"
                                : `${m.hardpoints} hardpoint${m.hardpoints > 1 ? "s" : ""}`}
                            </em>
                          </button>
                          {m.maxCount > 1 && (
                            <span className="steppers">
                              <button
                                disabled={n === 0}
                                onClick={() => remove(m.id)}
                              >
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
              Loadouts are saved per plane. Fittings (gun pods, armour, drop
              tank) cost speed, climb and turn all flight; bombs and rockets
              only until you drop or fire them.
            </p>
          </>
        )}
      </div>
    </div>
  );
}
