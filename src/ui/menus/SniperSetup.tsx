import { useEffect, useRef, useState } from "react";
import { mapUrl } from "../../data/maps";
import { useGameStore } from "../../core/store";
import { CAMO_STEPS } from "../../data/buildSteps";
import { Workshop } from "./Workshop";

interface NestMap {
  mountains?: { x: number; z: number; r: number; h: number; label?: string }[];
  sniperNests?: { x: number; z: number; yaw: number; label: string }[];
  trees?: { x: number; z: number; r: number }[];
  water?: { x: number; z: number; r: number }[];
  rivers?: { points: [number, number][]; width: number }[];
  camps?: { team: number; x: number; z: number }[];
}

const PX = 340;
const VIEW_M = 1300;
const C = { x: 0, z: -180 };
const toPx = (x: number, z: number) => ({ x: ((x - C.x) / VIEW_M + 0.5) * PX, y: ((z - C.z) / VIEW_M + 0.5) * PX });

/**
 * Sniper team setup (deploy option): one or two men, where to start (a nest on one of the hills),
 * and camouflage, put on step by step: face paint, foliage, scrim net.
 */
export function SniperSetup() {
  const sel = useGameStore((s) => s.selection);
  const update = useGameStore((s) => s.updateSelection);
  const [map, setMap] = useState<NestMap | null>(null);
  const [camoJob, setCamoJob] = useState(false);
  const canvas = useRef<HTMLCanvasElement>(null);
  const nests = map?.sniperNests ?? [];

  const mapId = useGameStore((st) => st.selection.map);
  useEffect(() => {
    let live = true;
    fetch(mapUrl(mapId))
      .then((r) => r.json())
      .then((m: NestMap) => live && setMap(m))
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [mapId]);

  useEffect(() => {
    const c = canvas.current;
    if (!c || !map) return;
    const g = c.getContext("2d")!;
    g.fillStyle = "#3e4a2a";
    g.fillRect(0, 0, PX, PX);
    const disc = (x: number, z: number, r: number, fill: string) => {
      const p = toPx(x, z);
      g.fillStyle = fill;
      g.beginPath();
      g.arc(p.x, p.y, Math.max(1.5, (r / VIEW_M) * PX), 0, Math.PI * 2);
      g.fill();
    };
    for (const w of map.water ?? []) disc(w.x, w.z, w.r, "#3d6a7a");
    // Rivers.
    g.strokeStyle = "#3d6a7a";
    g.lineCap = "round";
    g.lineJoin = "round";
    for (const r of map.rivers ?? []) {
      g.lineWidth = Math.max(2, (r.width / VIEW_M) * PX);
      g.beginPath();
      r.points.forEach(([x, z], i) => {
        const p = toPx(x, z);
        if (i === 0) g.moveTo(p.x, p.y);
        else g.lineTo(p.x, p.y);
      });
      g.stroke();
    }
    for (const t of map.trees ?? []) disc(t.x, t.z, t.r, "#24391c");
    // Hills as contour rings.
    for (const m of map.mountains ?? []) {
      for (let k = 5; k >= 1; k--) disc(m.x, m.z, (m.r * k) / 5, `rgba(${110 + (5 - k) * 18},${100 + (5 - k) * 14},${70 + (5 - k) * 12},0.9)`);
      const p = toPx(m.x, m.z);
      g.fillStyle = "#f0e6b8";
      g.font = "10px sans-serif";
      g.textAlign = "center";
      g.fillText(`${m.label ?? "Hill"} (${m.h} m)`, p.x, p.y + (m.r / VIEW_M) * PX + 12);
    }
    for (const camp of map.camps ?? []) disc(camp.x, camp.z, 30, camp.team === 0 ? "rgba(90,150,230,0.7)" : "rgba(220,80,60,0.7)");
    nests.forEach((n, i) => {
      const p = toPx(n.x, n.z);
      const on = i === sel.sniperNest;
      g.strokeStyle = on ? "#ffd76a" : "#e8e2c8";
      g.lineWidth = on ? 2.5 : 1.5;
      g.beginPath();
      g.arc(p.x, p.y, on ? 7 : 5, 0, Math.PI * 2);
      g.stroke();
      // Facing.
      g.beginPath();
      g.moveTo(p.x, p.y);
      g.lineTo(p.x - Math.sin(n.yaw) * 16, p.y - Math.cos(n.yaw) * 16);
      g.stroke();
    });
  }, [map, sel.sniperNest]);

  const pick = (e: React.MouseEvent) => {
    const r = (e.target as HTMLCanvasElement).getBoundingClientRect();
    const px = ((e.clientX - r.left) / r.width) * PX;
    const py = ((e.clientY - r.top) / r.height) * PX;
    let best = -1;
    let bd = 18;
    nests.forEach((n, i) => {
      const p = toPx(n.x, n.z);
      const d = Math.hypot(p.x - px, p.y - py);
      if (d < bd) {
        bd = d;
        best = i;
      }
    });
    if (best >= 0) update({ sniperNest: best });
  };

  const camo = sel.camo;
  const meter = (label: string, v: number) => (
    <div className="camo-meter">
      <span>{label}</span>
      <div className="camo-bar">
        <div style={{ width: `${v * 100}%` }} />
      </div>
    </div>
  );

  return (
    <div className="sniper-setup">
      <div className="sniper-left">
        <h3>Team</h3>
        <div className="cards small">
          <button className={`card ${sel.sniperTeam === 1 ? "selected" : ""}`} onClick={() => update({ sniperTeam: 1 })}>
            <span>Alone</span>
            <small>Sniper only</small>
          </button>
          <button className={`card ${sel.sniperTeam === 2 ? "selected" : ""}`} onClick={() => update({ sniperTeam: 2 })}>
            <span>With spotter</span>
            <small>Spots and calls targets with binoculars</small>
          </button>
        </div>

        <h3>Camouflage</h3>
        {meter("Face paint", camo.face)}
        {meter("Foliage", camo.leaves)}
        {meter("Scrim net", camo.net)}
        <div className="row">
          <button className="btn" onClick={() => setCamoJob(true)}>
            {camo.face + camo.leaves + camo.net > 0 ? "Redo camouflage" : "Camouflage yourself"}
          </button>
          {camo.face + camo.leaves + camo.net > 0 && (
            <button className="link" onClick={() => update({ camo: { face: 0, leaves: 0, net: 0 } })}>
              wash off
            </button>
          )}
        </div>
        <p className="hint">
          Camouflage, lying still and lying down (double-tap C) make you far harder to see. Moving or firing gives you away. Hold binoculars or your scope on
          an enemy to mark him.
        </p>
      </div>
      <div className="sniper-right">
        <h3>Start position</h3>
        <canvas ref={canvas} width={PX} height={PX} className="nest-map" onClick={pick} title="Click a nest" />
        <div className="nest-list">
          {nests.map((n, i) => (
            <button key={i} className={`nest ${i === sel.sniperNest ? "on" : ""}`} onClick={() => update({ sniperNest: i })}>
              {n.label}
            </button>
          ))}
        </div>
      </div>
      {camoJob && (
        <Workshop
          title="Camouflage"
          steps={CAMO_STEPS}
          skipLabel={null}
          onCancel={() => setCamoJob(false)}
          onDone={([face, leaves, net]) => {
            update({ camo: { face: face ?? 0, leaves: leaves ?? 0, net: net ?? 0 } });
            setCamoJob(false);
          }}
        />
      )}
    </div>
  );
}
