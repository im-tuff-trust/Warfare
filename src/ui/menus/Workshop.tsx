import { useEffect, useRef, useState, type PointerEvent as RPointerEvent } from "react";
import { BALANCE } from "../../config/balance";
import type { BuildStep } from "../../data/buildSteps";

const W = BALANCE.workshop;
const VW = 400;
const VH = 260;

/** Pointer position in the SVG's own coordinates. */
function svgPoint(svg: SVGSVGElement | null, e: { clientX: number; clientY: number }) {
  if (!svg) return { x: 0, y: 0 };
  const r = svg.getBoundingClientRect();
  return { x: ((e.clientX - r.left) / r.width) * VW, y: ((e.clientY - r.top) / r.height) * VH };
}

/** requestAnimationFrame loop with dt in seconds. */
function useFrame(fn: (dt: number) => void) {
  const ref = useRef(fn);
  ref.current = fn;
  useEffect(() => {
    let last = performance.now();
    let raf = 0;
    const loop = (now: number) => {
      ref.current(Math.min(0.05, (now - last) / 1000));
      last = now;
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, []);
}

function Plate({ children }: { children?: React.ReactNode }) {
  return (
    <>
      <defs>
        <linearGradient id="ws-steel" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#5d6056" />
          <stop offset="1" stopColor="#3c3e37" />
        </linearGradient>
      </defs>
      <rect x="0" y="0" width={VW} height={VH} fill="#23231f" />
      <rect x="30" y="30" width={VW - 60} height={VH - 60} rx="6" fill="url(#ws-steel)" stroke="#20211d" strokeWidth="3" />
      {children}
    </>
  );
}

/** Put the wrench on a bolt and turn it round, by circling the mouse (or the wheel). */
function Bolts({ step, done }: { step: Extract<BuildStep, { kind: "bolts" }>; done: () => void }) {
  const svg = useRef<SVGSVGElement>(null);
  const n = step.count;
  const spots = Array.from({ length: n }, (_, i) => {
    const cols = Math.min(n, 3);
    const rows = Math.ceil(n / cols);
    const c = i % cols;
    const r = Math.floor(i / cols);
    return { x: VW / 2 + (c - (cols - 1) / 2) * 100, y: VH / 2 + (r - (rows - 1) / 2) * 80 };
  });
  const goal = W.boltTurns * Math.PI * 2;
  const [turn, setTurn] = useState<number[]>(() => spots.map(() => 0));
  const [active, setActive] = useState<number | null>(null);
  const [wrenchA, setWrenchA] = useState(0);
  const lastA = useRef<number | null>(null);
  const sign = step.undo ? -1 : 1;
  const finished = turn.every((t) => t >= goal);
  useEffect(() => {
    if (!finished) return;
    const t = setTimeout(done, 350);
    return () => clearTimeout(t);
  }, [finished]);

  const twist = (i: number, d: number) => {
    // Only turning the right way counts; the wrench ratchets back freely.
    const add = d * sign;
    if (add <= 0) return;
    setTurn((t) => t.map((v, k) => (k === i ? Math.min(goal, v + add) : v)));
  };
  const onMove = (e: RPointerEvent) => {
    if (active === null || !(e.buttons & 1)) return;
    const p = svgPoint(svg.current, e);
    const s = spots[active];
    const a = Math.atan2(p.y - s.y, p.x - s.x);
    setWrenchA(a);
    if (lastA.current !== null) {
      let d = a - lastA.current;
      d = Math.atan2(Math.sin(d), Math.cos(d));
      twist(active, d);
    }
    lastA.current = a;
  };
  return (
    <svg
      ref={svg}
      viewBox={`0 0 ${VW} ${VH}`}
      className="ws-svg"
      onPointerMove={onMove}
      onPointerUp={() => (lastA.current = null)}
      onWheel={(e) => active !== null && twist(active, sign * 0.6 * (e.deltaY > 0 ? 1 : -1))}
    >
      <Plate />
      {spots.map((s, i) => {
        const k = turn[i] / goal;
        const angle = (turn[i] * sign * 180) / Math.PI;
        const rise = step.undo ? k * 6 : (1 - k) * 6;
        const pts = Array.from({ length: 6 }, (_, j) => `${Math.cos((j * Math.PI) / 3) * 16},${Math.sin((j * Math.PI) / 3) * 16}`).join(" ");
        return (
          <g
            key={i}
            transform={`translate(${s.x} ${s.y})`}
            onPointerDown={(e) => {
              (e.target as Element).setPointerCapture?.(e.pointerId);
              setActive(i);
              lastA.current = null;
            }}
            style={{ cursor: "grab" }}
          >
            <circle r="24" fill="#2a2b26" />
            <circle r="10" fill="#1a1a17" />
            <g transform={`translate(${-rise * 0.6} ${-rise}) rotate(${angle})`}>
              <polygon points={pts} fill={k >= 1 ? (step.undo ? "#6b5d43" : "#8c8f80") : "#a3a493"} stroke="#222" strokeWidth="2" />
              <line x1="-8" y1="0" x2="8" y2="0" stroke="#555" strokeWidth="2" />
            </g>
            <circle r="27" fill="none" stroke={k >= 1 ? "#7bc46b" : "#d8b22a"} strokeWidth="3" strokeDasharray={`${k * 170} 170`} transform="rotate(-90)" />
            {active === i && k < 1 && (
              <g transform={`rotate(${(wrenchA * 180) / Math.PI})`}>
                <rect x="10" y="-7" width="90" height="14" rx="5" fill="#8a8c84" stroke="#2c2c28" strokeWidth="2" />
                <circle r="20" fill="none" stroke="#8a8c84" strokeWidth="8" />
              </g>
            )}
          </g>
        );
      })}
      <text x={VW / 2} y={VH - 10} textAnchor="middle" className="ws-hint">
        {active === null ? "Click a bolt to put the wrench on" : step.undo ? "Circle the mouse anticlockwise (hold LMB) to undo it" : "Circle the mouse clockwise (hold LMB) to tighten"}
      </text>
    </svg>
  );
}

/** Hit when the swing meter is in the sweet spot. */
function Hammer({ step, done }: { step: Extract<BuildStep, { kind: "hammer" }>; done: () => void }) {
  const [hits, setHits] = useState(0);
  const [meter, setMeter] = useState(0);
  const [swing, setSwing] = useState(0);
  const [miss, setMiss] = useState(0);
  const t = useRef(0);
  const zone = useRef(0.55 + Math.random() * 0.3);
  useFrame((dt) => {
    t.current += dt * W.hammerSpeed;
    setMeter(0.5 - Math.cos(t.current) * 0.5);
    setSwing((s) => Math.max(0, s - dt * 6));
    setMiss((m) => Math.max(0, m - dt * 3));
  });
  const strike = () => {
    if (hits >= step.hits || swing > 0.3) return;
    setSwing(1);
    if (Math.abs(meter - zone.current) < W.hammerZone / 2) {
      const h = hits + 1;
      setHits(h);
      zone.current = 0.5 + Math.random() * 0.4;
      if (h >= step.hits) setTimeout(done, 400);
    } else setMiss(1);
  };
  useEffect(() => {
    const k = (e: KeyboardEvent) => e.code === "Space" && (e.preventDefault(), strike());
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  });
  const sink = (hits / step.hits) * 30;
  return (
    <svg viewBox={`0 0 ${VW} ${VH}`} className="ws-svg" onPointerDown={strike}>
      <Plate />
      {/* The pin being driven in. */}
      <g transform={`translate(${VW / 2 - 40} ${150 + (miss ? Math.sin(miss * 30) * 3 : 0)})`}>
        <rect x="-10" y={-50 + sink} width="20" height="50" fill="#a3a493" stroke="#222" strokeWidth="2" />
        <rect x="-18" y={-58 + sink} width="36" height="10" rx="3" fill="#b4b5a5" stroke="#222" strokeWidth="2" />
      </g>
      {/* Hammer. */}
      <g transform={`translate(${VW / 2 + 60} ${95 + sink}) rotate(${-50 + (1 - swing) * -10 + swing * 45})`}>
        <rect x="-110" y="-6" width="110" height="12" rx="3" fill="#7a5a36" stroke="#2c2016" strokeWidth="2" />
        <rect x="-130" y="-20" width="26" height="40" rx="3" fill="#56584f" stroke="#222" strokeWidth="2" />
      </g>
      {/* Power meter. */}
      <rect x="340" y="40" width="24" height="180" fill="#1a1a17" stroke="#555" />
      <rect x="340" y={40 + (1 - zone.current - W.hammerZone / 2) * 180} width="24" height={W.hammerZone * 180} fill="#4d8a3d" />
      <rect x="336" y={40 + (1 - meter) * 180 - 2} width="32" height="4" fill="#f0eee6" />
      <text x="50" y="58" className="ws-big">
        {hits}/{step.hits}
      </text>
      {miss > 0 && (
        <text x={VW / 2 - 40} y="70" textAnchor="middle" className="ws-miss">
          glanced off!
        </text>
      )}
      <text x={VW / 2} y={VH - 10} textAnchor="middle" className="ws-hint">
        Click (or Space) when the needle is in the green
      </text>
    </svg>
  );
}

/** Hold the torch on the seam and follow it to the end. */
function Weld({ done }: { done: () => void }) {
  const svg = useRef<SVGSVGElement>(null);
  const path = useRef(
    Array.from({ length: 60 }, (_, i) => {
      const x = 60 + (i / 59) * 280;
      return { x, y: 130 + Math.sin(i / 7) * 28 + Math.sin(i / 3.1) * 6 };
    }),
  );
  const [prog, setProg] = useState(0);
  const [torch, setTorch] = useState<{ x: number; y: number; on: boolean }>({ x: 0, y: 0, on: false });
  const [sparks, setSparks] = useState<{ x: number; y: number; vx: number; vy: number; life: number }[]>([]);
  const pts = path.current;
  useFrame((dt) => {
    setSparks((s) => s.map((p) => ({ ...p, x: p.x + p.vx * dt, y: p.y + p.vy * dt, vy: p.vy + 400 * dt, life: p.life - dt })).filter((p) => p.life > 0));
  });
  const onMove = (e: RPointerEvent) => {
    const p = svgPoint(svg.current, e);
    const on = !!(e.buttons & 1);
    setTorch({ ...p, on });
    if (!on || prog >= pts.length - 1) return;
    // The bead advances while the torch is on the seam just ahead of it.
    let k = prog;
    for (let i = prog; i < Math.min(pts.length, prog + 4); i++) if (Math.hypot(pts[i].x - p.x, pts[i].y - p.y) < W.weldTolPx) k = i;
    if (k !== prog) {
      setProg(k);
      if (k >= pts.length - 1) setTimeout(done, 400);
    }
    if (Math.hypot(pts[k].x - p.x, pts[k].y - p.y) < W.weldTolPx * 1.5)
      setSparks((s) => [...s.slice(-60), ...Array.from({ length: 4 }, () => ({ x: p.x, y: p.y, vx: (Math.random() - 0.5) * 220, vy: -Math.random() * 200, life: 0.3 + Math.random() * 0.3 }))]);
  };
  const line = (a: typeof pts) => a.map((p, i) => `${i ? "L" : "M"}${p.x},${p.y}`).join(" ");
  return (
    <svg ref={svg} viewBox={`0 0 ${VW} ${VH}`} className="ws-svg" onPointerMove={onMove} onPointerDown={onMove} style={{ cursor: "none" }}>
      <Plate />
      <path d={line(pts)} stroke="#20211d" strokeWidth="6" fill="none" strokeDasharray="2 5" />
      <path d={line(pts.slice(0, prog + 1))} stroke="#b9a684" strokeWidth="9" fill="none" strokeLinecap="round" />
      <path d={line(pts.slice(Math.max(0, prog - 4), prog + 1))} stroke="#ffb347" strokeWidth="9" fill="none" strokeLinecap="round" opacity="0.8" />
      <circle cx={pts[prog].x} cy={pts[prog].y} r="9" fill="none" stroke="#d8b22a" strokeWidth="2" />
      {sparks.map((s, i) => (
        <circle key={i} cx={s.x} cy={s.y} r="1.6" fill="#ffe08a" opacity={s.life * 2} />
      ))}
      <g transform={`translate(${torch.x} ${torch.y}) rotate(35)`}>
        <rect x="-4" y="-80" width="8" height="70" rx="3" fill="#56584f" />
        <rect x="-3" y="-12" width="6" height="12" fill="#2c2c28" />
        {torch.on && <circle r="6" fill="#bfe6ff" opacity="0.9" />}
      </g>
      <text x={VW / 2} y={VH - 10} textAnchor="middle" className="ws-hint">
        Hold LMB and follow the seam from the yellow ring
      </text>
    </svg>
  );
}

/** Pull the chain to raise the load and hold it in the band while it's lined up. */
function Hoist({ done }: { done: () => void }) {
  const [y, setY] = useState(0);
  const [held, setHeld] = useState(0);
  const pulling = useRef(false);
  const band = useRef(0.62 + Math.random() * 0.2);
  const v = useRef(0);
  const fin = useRef(false);
  useFrame((dt) => {
    if (fin.current) return;
    v.current += (pulling.current ? W.hoistPull : -W.hoistDrop) * dt;
    v.current *= Math.exp(-dt * 3);
    const ny = Math.max(0, Math.min(1, y + v.current * dt));
    if (ny <= 0 || ny >= 1) v.current = 0;
    setY(ny);
    const inBand = Math.abs(ny - band.current) < 0.06;
    const h = inBand ? held + dt : Math.max(0, held - dt * 2);
    setHeld(h);
    if (h >= W.hoistHoldSec) {
      fin.current = true;
      setTimeout(done, 300);
    }
  });
  useEffect(() => {
    const d = (e: KeyboardEvent) => e.code === "Space" && (e.preventDefault(), (pulling.current = true));
    const u = (e: KeyboardEvent) => e.code === "Space" && (pulling.current = false);
    window.addEventListener("keydown", d);
    window.addEventListener("keyup", u);
    return () => {
      window.removeEventListener("keydown", d);
      window.removeEventListener("keyup", u);
    };
  }, []);
  const ly = 210 - y * 150;
  const by = 210 - band.current * 150;
  return (
    <svg
      viewBox={`0 0 ${VW} ${VH}`}
      className="ws-svg"
      onPointerDown={() => (pulling.current = true)}
      onPointerUp={() => (pulling.current = false)}
      onPointerLeave={() => (pulling.current = false)}
    >
      <rect x="0" y="0" width={VW} height={VH} fill="#23231f" />
      <rect x="60" y="14" width="280" height="12" fill="#56584f" />
      <rect x="132" y={by - 26} width="136" height="52" fill="none" stroke="#4d8a3d" strokeWidth="3" strokeDasharray="6 4" />
      <text x="320" y={by + 4} textAnchor="middle" className="ws-hint">
        mounting point
      </text>
      <line x1="200" y1="26" x2="200" y2={ly - 22} stroke="#8a8c84" strokeWidth="3" strokeDasharray="4 3" />
      <path d={`M200,${ly - 22} q-10,0 -10,-10`} stroke="#8a8c84" strokeWidth="3" fill="none" />
      <rect x="140" y={ly - 20} width="120" height="40" rx="3" fill="#5d6056" stroke="#222" strokeWidth="2" transform={`rotate(${v.current * 4} 200 ${ly})`} />
      <rect x="0" y="226" width={VW} height="34" fill="#3b3a2c" />
      <rect x="30" y={20 + (1 - held / W.hoistHoldSec) * 200} width="14" height={(held / W.hoistHoldSec) * 200} fill="#4d8a3d" />
      <text x={VW / 2} y={VH - 10} textAnchor="middle" className="ws-hint">
        Hold LMB / Space to pull the chain; keep the load in the green box
      </text>
    </svg>
  );
}

/** Click each marked spot to put the item there. */
function Place({ step, done }: { step: Extract<BuildStep, { kind: "place" }>; done: () => void }) {
  const n = step.count;
  const spots = Array.from({ length: n }, (_, i) => {
    const cols = Math.min(n, 3);
    return { x: VW / 2 + ((i % cols) - (cols - 1) / 2) * 90, y: 190 - Math.floor(i / cols) * 52 };
  });
  const [placed, setPlaced] = useState<number[]>([]);
  const color = { sandbag: "#9c8a62", concrete: "#8d8b84", ammo: "#4a4f36", shell: "#b08d3a", crate: "#6b5233" }[step.item] ?? "#6b5233";
  return (
    <svg viewBox={`0 0 ${VW} ${VH}`} className="ws-svg">
      <Plate />
      {spots.map((s, i) => {
        const on = placed.includes(i);
        // Bottom row first: things have to stack.
        const ready = !on && spots.every((o, j) => placed.includes(j) || o.y <= s.y || j === i);
        return (
          <g
            key={i}
            onPointerDown={() => {
              if (!ready) return;
              const p = [...placed, i];
              setPlaced(p);
              if (p.length >= n) setTimeout(done, 400);
            }}
            style={{ cursor: ready ? "pointer" : "default" }}
          >
            {on ? (
              <rect className="ws-drop" x={s.x - 38} y={s.y - 22} width="76" height="44" rx={step.item === "sandbag" ? 16 : 4} fill={color} stroke="#222" strokeWidth="2" />
            ) : (
              <rect x={s.x - 38} y={s.y - 22} width="76" height="44" rx="4" fill="none" stroke={ready ? "#d8b22a" : "#555"} strokeWidth="2" strokeDasharray="6 4" />
            )}
          </g>
        );
      })}
      <text x={VW / 2} y={VH - 10} textAnchor="middle" className="ws-hint">
        Click the marked spots ({placed.length}/{n}), bottom row first
      </text>
    </svg>
  );
}

/**
 * Workshop overlay: fitting or removing a module, step by step. Calls onDone when every step is
 * finished; Esc / Cancel leaves the tank as it was.
 */
export function Workshop({ title, steps, onDone, onCancel }: { title: string; steps: BuildStep[]; onDone: () => void; onCancel: () => void }) {
  const [i, setI] = useState(0);
  useEffect(() => {
    const k = (e: KeyboardEvent) => e.code === "Escape" && onCancel();
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [onCancel]);
  const next = () => (i + 1 >= steps.length ? onDone() : setI(i + 1));
  const s = steps[i];
  return (
    <div className="workshop-overlay">
      <div className="workshop">
        <h3>
          {title} <small>step {i + 1} of {steps.length}</small>
        </h3>
        <ol className="ws-steps">
          {steps.map((st, k) => (
            <li key={k} className={k < i ? "done" : k === i ? "now" : ""}>
              {st.label}
            </li>
          ))}
        </ol>
        <div className="ws-stage" key={i}>
          {s.kind === "bolts" && <Bolts step={s} done={next} />}
          {s.kind === "hammer" && <Hammer step={s} done={next} />}
          {s.kind === "weld" && <Weld done={next} />}
          {s.kind === "hoist" && <Hoist done={next} />}
          {s.kind === "place" && <Place step={s} done={next} />}
        </div>
        <div className="ws-buttons">
          <button className="link" onClick={onCancel}>
            Cancel (Esc)
          </button>
          <button className="link" onClick={onDone} title="Skip the job and fit it straight away">
            Quick fit
          </button>
        </div>
      </div>
    </div>
  );
}
