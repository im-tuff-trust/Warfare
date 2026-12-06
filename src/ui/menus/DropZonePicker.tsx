import { useEffect, useRef, useState } from "react";
import { mapUrl } from "../../data/maps";
import { BALANCE } from "../../config/balance";
import { DEFAULT_DROP_ZONE, useGameStore } from "../../core/store";
import { checkDropZone } from "../../systems/dropZone";

/** The bits of the map JSON the picker draws (fetched directly so the menu stays light). */
interface PickerMap {
  size: number;
  spawn: { pos: [number, number, number] };
  objects: { pos: [number, number, number]; size: [number, number, number] }[];
  vehicles?: { team: number; pos: [number, number, number] }[];
  trees?: { x: number; z: number; r: number }[];
  water?: { x: number; z: number; r: number }[];
  rivers?: { points: [number, number][]; width: number }[];
  noDrop?: { x: number; z: number; r: number; label: string }[];
  airstrip?: { pad: { x: number; z: number } };
}

const PX = 360;
/** Metres shown across the picker: the area around the range, not the whole 7 km map. */
const VIEW_M = 1400;
const CENTRE = { x: 0, z: 0 };
const toPx = (x: number, z: number) => ({ x: ((x - CENTRE.x) / VIEW_M + 0.5) * PX, y: ((z - CENTRE.z) / VIEW_M + 0.5) * PX });
const toWorld = (px: number, py: number) => ({ x: (px / PX - 0.5) * VIEW_M + CENTRE.x, z: (py / PX - 0.5) * VIEW_M + CENTRE.z });

/** Drop zone selection for the paratrooper spawn (README §6.1): click the map. */
export function DropZonePicker() {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [map, setMap] = useState<PickerMap | null>(null);
  const dz = useGameStore((s) => s.selection.dropZone);
  const updateSelection = useGameStore((s) => s.updateSelection);
  const [error, setError] = useState<string | null>(null);

  const mapId = useGameStore((st) => st.selection.map);
  useEffect(() => {
    let live = true;
    fetch(mapUrl(mapId))
      .then((r) => r.json())
      .then((m: PickerMap) => live && setMap(m))
      .catch(() => live && setError("Map failed to load"));
    return () => {
      live = false;
    };
  }, [mapId]);

  const check = map ? checkDropZone(map, dz[0], dz[1], BALANCE.para.edgeMarginM) : null;

  useEffect(() => {
    const c = canvas.current;
    if (!c || !map) return;
    const g = c.getContext("2d")!;
    g.fillStyle = "#3e4a2a";
    g.fillRect(0, 0, PX, PX);
    // Grid every 200 m.
    g.strokeStyle = "rgba(255,255,255,0.06)";
    for (let m = -VIEW_M; m <= VIEW_M; m += 200) {
      const a = toPx(m, m);
      g.beginPath();
      g.moveTo(a.x, 0);
      g.lineTo(a.x, PX);
      g.moveTo(0, a.y);
      g.lineTo(PX, a.y);
      g.stroke();
    }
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
    g.fillStyle = "#8a826c";
    for (const o of map.objects) {
      const p = toPx(o.pos[0], o.pos[2]);
      g.fillRect(p.x - 1, p.y - 1, Math.max(2, (o.size[0] / VIEW_M) * PX), Math.max(2, (o.size[2] / VIEW_M) * PX));
    }
    for (const n of map.noDrop ?? []) {
      disc(n.x, n.z, n.r, "rgba(200,60,50,0.28)");
      const p = toPx(n.x, n.z);
      g.fillStyle = "#f0a090";
      g.font = "10px sans-serif";
      g.textAlign = "center";
      g.fillText(n.label, p.x, p.y);
    }
    for (const v of map.vehicles ?? []) if (v.team === 1) disc(v.pos[0], v.pos[2], 8, "#d84a3a");
    const sp = toPx(map.spawn.pos[0], map.spawn.pos[2]);
    g.fillStyle = "#6aa0ff";
    g.fillRect(sp.x - 4, sp.y - 4, 8, 8);
    g.fillStyle = "#cfd8e8";
    g.font = "10px sans-serif";
    g.textAlign = "left";
    g.fillText("Start line", sp.x + 6, sp.y + 4);
    g.fillText("↓ airstrip 2.9 km (transports fly in from here)", 6, PX - 6);
    // Drop zone marker.
    const d = toPx(dz[0], dz[1]);
    g.strokeStyle = check?.ok ? "#ffd36a" : "#e07a5f";
    g.lineWidth = 2;
    g.beginPath();
    g.arc(d.x, d.y, 9, 0, Math.PI * 2);
    g.moveTo(d.x - 14, d.y);
    g.lineTo(d.x + 14, d.y);
    g.moveTo(d.x, d.y - 14);
    g.lineTo(d.x, d.y + 14);
    g.stroke();
    g.lineWidth = 1;
  }, [map, dz, check?.ok]);

  const onClick = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    const w = toWorld(((e.clientX - r.left) / r.width) * PX, ((e.clientY - r.top) / r.height) * PX);
    updateSelection({ dropZone: [Math.round(w.x), Math.round(w.z)] });
  };

  return (
    <div className="dz-picker">
      <canvas ref={canvas} width={PX} height={PX} onClick={onClick} title="Click to set the drop zone" />
      <div className="dz-info">
        <p>
          Drop zone: <b>{dz[0]}, {dz[1]}</b>{" "}
          {check && !check.ok && <span className="bad">— {check.reason}</span>}
          {check?.ok && <span>— clear</span>}
        </p>
        {error && <p className="bad">{error}</p>}
        <p className="hint">
          Click the map to choose where to jump. Not on an enemy objective (red). Woods and the pond are dangerous to land in.
          Your squad ride with you in the nation's transport; jump with Space on the green light and the squad follows. They
          scatter on landing — use Follow to regroup. Steer the chute with WASD.
        </p>
        <button className="link" onClick={() => updateSelection({ dropZone: DEFAULT_DROP_ZONE })}>
          default drop zone
        </button>
      </div>
    </div>
  );
}
