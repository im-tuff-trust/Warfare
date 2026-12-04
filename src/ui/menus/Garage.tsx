import { useEffect, useRef, useState } from "react";
import { BALANCE } from "../../config/balance";
import type { GaragePreview } from "../../render/garagePreview";
import { garageChoice, useGameStore } from "../../core/store";
import { tanksOf, type TankDef } from "../../data/tanks";
import { MODULE_CATEGORY_NAMES, TANK_MODULES, type ModuleCategory } from "../../data/tankModules";
import { applyModules, exclusiveGroup, moduleFits } from "../../systems/tankLoadout";
import { fitSteps, removeSteps, type BuildStep } from "../../data/buildSteps";
import { MAX_STROKES, PAINT_COLORS, TOOL_SIZES, type PaintStroke, type PaintTool, type TankPaint } from "../../data/paint";
import { tankLook } from "../../data/tankLooks";
import { NATIONS } from "../../data/nations";
import { Workshop } from "./Workshop";

const CLASS_NAMES = { light: "Light", medium: "Medium", heavy: "Heavy", td: "Tank destroyer" } as const;
const CATEGORIES: ModuleCategory[] = ["armor", "mg", "rockets", "gun", "utility"];
const K = { ...BALANCE.modules, ...BALANCE.tank, ...BALANCE.tankDamage };

function armorText(a: { front: number; side: number; rear: number }) {
  return `${a.front}/${a.side}/${a.rear}`;
}

interface PreviewProps {
  tank: TankDef;
  modules: string[];
  paint: TankPaint | null;
  /** Bumped when the paint job changed other than by painting on the model (undo, respray, strip). */
  paintRev: number;
  brush: { tool: PaintTool; color: number; size: number } | null;
  onStrokes: (s: PaintStroke[]) => void;
  onBarrel: (c: number) => void;
}

/** Live 3D view of the tank with its modules and paint (three.js loads on demand). */
function Preview(props: PreviewProps) {
  const { tank, modules, paint, paintRev, brush } = props;
  const canvas = useRef<HTMLCanvasElement>(null);
  const preview = useRef<GaragePreview | null>(null);
  const key = `${tank.id}:${modules.join(",")}`;
  const latest = useRef(props);
  latest.current = props;

  useEffect(() => {
    let disposed = false;
    void import("../../render/garagePreview").then(({ GaragePreview }) => {
      if (disposed || !canvas.current) return;
      const p = (preview.current = new GaragePreview(canvas.current));
      const l = latest.current;
      p.onStrokes = (s) => latest.current.onStrokes(s);
      p.onBarrel = (c) => latest.current.onBarrel(c);
      p.show(l.tank, applyModules(l.tank, l.modules, K), l.paint);
      p.setBrush(l.brush);
    });
    return () => {
      disposed = true;
      preview.current?.dispose();
      preview.current = null;
    };
  }, []);

  useEffect(() => {
    preview.current?.show(tank, applyModules(tank, modules, K), latest.current.paint);
  }, [key]);
  useEffect(() => {
    if (paintRev) preview.current?.repaint(paint ?? { strokes: [] });
  }, [paintRev]);
  useEffect(() => {
    preview.current?.setBrush(brush);
  }, [brush?.tool, brush?.color, brush?.size]);

  return <canvas ref={canvas} className="garage-preview" title={brush ? "LMB to paint · RMB drag to turn · wheel to zoom" : "Drag to turn · wheel to zoom"} />;
}

const hex = (c: number) => `#${c.toString(16).padStart(6, "0")}`;

/** Paint shop: spray can and paintbrush, period colours, barrel colour, respray, undo. */
function PaintShop(props: {
  tank: TankDef;
  paint: TankPaint | null;
  tool: PaintTool | null;
  setTool: (t: PaintTool | null) => void;
  color: number;
  setColor: (c: number) => void;
  size: number;
  setSize: (s: number) => void;
  change: (p: TankPaint | null) => void;
  undo: (() => void) | null;
}) {
  const { tank, paint, tool, setTool, color, setColor, size, setSize, change, undo } = props;
  const look = tankLook(tank.id);
  const factory = look.paint ?? NATIONS[tank.nation].vehicleColor;
  return (
    <div className="paint-shop">
      <div className="paint-tools">
        <button className={`tool ${tool === null ? "on" : ""}`} onClick={() => setTool(null)} title="Put the tools down and turn the tank">
          ✋ <small>Hands</small>
        </button>
        <button className={`tool ${tool === "spray" ? "on" : ""}`} onClick={() => setTool("spray")} title="Spray can: soft edges, big areas, camouflage">
          <svg viewBox="0 0 24 24" width="22" height="22">
            <rect x="7" y="8" width="10" height="14" rx="2" fill="currentColor" />
            <rect x="10" y="4" width="4" height="4" fill="currentColor" />
            <circle cx="4" cy="4" r="1" fill="currentColor" />
            <circle cx="2" cy="7" r="1" fill="currentColor" />
            <circle cx="5" cy="1.5" r="1" fill="currentColor" />
          </svg>
          <small>Spray can</small>
        </button>
        <button className={`tool ${tool === "brush" ? "on" : ""}`} onClick={() => setTool("brush")} title="Paintbrush: hard edges, numbers, stripes, details">
          <svg viewBox="0 0 24 24" width="22" height="22">
            <rect x="11" y="1" width="3" height="12" rx="1" fill="#a07a4a" transform="rotate(30 12 12)" />
            <path d="M7 14 l4 2 -3 7 q-4 -1 -4 -4z" fill="currentColor" />
          </svg>
          <small>Paintbrush</small>
        </button>
      </div>
      <div className="swatches">
        {PAINT_COLORS.map((c) => (
          <button key={c.hex} className={`swatch ${c.hex === color ? "on" : ""}`} style={{ background: hex(c.hex) }} title={c.name} onClick={() => setColor(c.hex)} />
        ))}
      </div>
      {tool && (
        <label className="size">
          {tool === "spray" ? "Spray width" : "Brush width"} {Math.round(size * 100)} cm
          <input type="range" min={TOOL_SIZES[tool].min} max={TOOL_SIZES[tool].max} step={0.01} value={size} onChange={(e) => setSize(Number(e.target.value))} />
        </label>
      )}
      <div className="paint-actions">
        <button onClick={() => change({ base: color, barrel: paint?.barrel, strokes: [] })} title="Spray the whole tank in the selected colour (paints over everything)">
          Respray base coat
        </button>
        <button onClick={() => change({ base: paint?.base, barrel: color, strokes: paint?.strokes ?? [] })}>Paint barrel</button>
        <button disabled={!undo} onClick={() => undo?.()}>
          Undo
        </button>
        <button disabled={!paint} onClick={() => change(null)} title="Strip back to the factory finish">
          Factory finish <span className="chip-color" style={{ background: hex(factory) }} />
        </button>
      </div>
      <p className="hint">
        Pick a tool and a colour, then paint on the tank with the left mouse button (right-drag turns it, wheel zooms). Click the barrel to paint it. Your
        paint job goes into battle with you. {paint ? `${paint.strokes.length}/${MAX_STROKES} strokes.` : ""}
      </p>
    </div>
  );
}

/** Garage (README §4.2): pick the tank you deploy with and fill its module slots. */
export function Garage() {
  const nation = useGameStore((s) => s.selection.nation);
  const garage = useGameStore((s) => s.garage);
  const selectTank = useGameStore((s) => s.selectTank);
  const setLoadout = useGameStore((s) => s.setLoadout);
  const paints = useGameStore((s) => s.paints);
  const setPaint = useGameStore((s) => s.setPaint);
  const { tank, modules } = garageChoice(garage, nation);
  const spec = applyModules(tank, modules, K);
  const slotsLeft = tank.moduleSlots - modules.length;
  const paint = paints[tank.id] ?? null;

  const [tab, setTab] = useState<"modules" | "paint">("modules");
  const [job, setJob] = useState<{ title: string; steps: BuildStep[]; result: string[] } | null>(null);
  const [tool, setTool] = useState<PaintTool | null>(null);
  const [color, setColor] = useState(PAINT_COLORS[0].hex);
  const [sizes, setSizes] = useState({ spray: TOOL_SIZES.spray.default, brush: TOOL_SIZES.brush.default });
  const [paintRev, setPaintRev] = useState(0);
  const history = useRef<{ tank: string; stack: (TankPaint | null)[] }>({ tank: tank.id, stack: [] });
  if (history.current.tank !== tank.id) history.current = { tank: tank.id, stack: [] };
  const [, bump] = useState(0);

  /** Change the paint job (remembering the old one for undo); `live` = already on the model. */
  const changePaint = (p: TankPaint | null, live = false) => {
    history.current.stack.push(paint);
    if (history.current.stack.length > 60) history.current.stack.shift();
    setPaint(tank.id, p);
    if (!live) setPaintRev((r) => r + 1);
    bump((x) => x + 1);
  };
  const undo = history.current.stack.length
    ? () => {
        const prev = history.current.stack.pop() ?? null;
        setPaint(tank.id, prev);
        setPaintRev((r) => r + 1);
        bump((x) => x + 1);
      }
    : null;
  const base = paint ?? { strokes: [] };

  const toggle = (id: string) => {
    const m = TANK_MODULES.find((x) => x.id === id)!;
    // Taking a module off: undo its bolts in the workshop.
    if (modules.includes(id)) return setJob({ title: `Removing: ${m.name}`, steps: removeSteps(m), result: modules.filter((x) => x !== id) });
    const group = exclusiveGroup(m);
    // Picking a second module from an exclusive group swaps it in.
    const kept = group ? modules.filter((x) => exclusiveGroup(TANK_MODULES.find((y) => y.id === x)!) !== group) : modules;
    if (kept.length >= tank.moduleSlots) return;
    setJob({ title: `Fitting: ${m.name}`, steps: fitSteps(m), result: [...kept, id] });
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
        <Preview
          tank={tank}
          modules={modules}
          paint={paint}
          paintRev={paintRev}
          brush={tab === "paint" && tool ? { tool, color, size: sizes[tool] } : null}
          onStrokes={(st) => changePaint({ ...base, strokes: [...base.strokes, ...st].slice(-MAX_STROKES) }, true)}
          onBarrel={(c) => changePaint({ ...base, barrel: c }, true)}
        />
        <div className="garage-tabs">
          <button className={tab === "modules" ? "on" : ""} onClick={() => setTab("modules")}>
            🔧 Workshop
          </button>
          <button className={tab === "paint" ? "on" : ""} onClick={() => setTab("paint")}>
            🎨 Paint shop
          </button>
        </div>
        {tab === "paint" && (
          <PaintShop
            tank={tank}
            paint={paint}
            tool={tool}
            setTool={setTool}
            color={color}
            setColor={setColor}
            size={tool ? sizes[tool] : 0}
            setSize={(v) => tool && setSizes({ ...sizes, [tool]: v })}
            change={(p) => changePaint(p)}
            undo={undo}
          />
        )}
        {job && (
          <Workshop
            title={job.title}
            steps={job.steps}
            onCancel={() => setJob(null)}
            onDone={() => {
              setLoadout(tank.id, job.result);
              setJob(null);
            }}
          />
        )}
        {tab === "modules" && (
          <>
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
        <p className="hint">Loadouts are saved per tank. Fitting or removing a module is a workshop job. Every module's weight lowers top speed and acceleration.</p>
          </>
        )}
      </div>
    </div>
  );
}
