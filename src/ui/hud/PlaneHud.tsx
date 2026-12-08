import { useGameStore } from "../../core/store";

const LEVEL = (h: number) => (h <= 0 ? "#111" : h < 0.34 ? "#d84a3a" : h < 0.67 ? "#d8c25a" : "#7dbb5a");

/** Top-down damage silhouette (README §10: plane damage silhouette). */
function DamageSilhouette({ c }: { c: Record<string, number> }) {
  return (
    <svg width="110" height="96" viewBox="-55 -48 110 96" className="plane-dmg">
      <rect x="-50" y="-14" width="44" height="14" rx="4" fill={LEVEL(c.wingL)} />
      <rect x="6" y="-14" width="44" height="14" rx="4" fill={LEVEL(c.wingR)} />
      <rect x="-7" y="-44" width="14" height="18" rx="5" fill={LEVEL(c.engine)} />
      <rect x="-7" y="-26" width="14" height="12" fill={LEVEL(c.fuel)} />
      <rect x="-7" y="-14" width="14" height="14" fill={LEVEL(c.pilot)} />
      <rect x="-5" y="0" width="10" height="30" fill="#bdb59b" opacity="0.5" />
      <rect x="-22" y="30" width="44" height="10" rx="3" fill={LEVEL(c.tail)} />
      <circle cx="-14" cy="6" r="4" fill={LEVEL(c.gear)} />
      <circle cx="14" cy="6" r="4" fill={LEVEL(c.gear)} />
      <circle cx="-34" cy="-7" r="3" fill={LEVEL(c.guns)} />
      <circle cx="34" cy="-7" r="3" fill={LEVEL(c.guns)} />
    </svg>
  );
}

export function PlaneHud() {
  const p = useGameStore((s) => s.planeHud);
  if (!p) return null;
  const comp = Object.fromEntries(p.components.map((c) => [c.id, c.health]));
  const pilotHurt = 1 - p.pilotHealth;
  return (
    <>
      {pilotHurt > 0.05 && <div className="pilot-blur" style={{ opacity: Math.min(0.85, pilotHurt) }} />}
      {/* Mouse-aim circle (where you want to fly) and the gun cross (where the nose points). */}
      {p.aimScreen && <div className="air-aim" style={{ left: `${p.aimScreen.x * 100}%`, top: `${p.aimScreen.y * 100}%` }} />}
      {p.leadScreen && <div className="air-lead" style={{ left: `${p.leadScreen.x * 100}%`, top: `${p.leadScreen.y * 100}%` }} />}
      {p.noseScreen && <div className="air-nose" style={{ left: `${p.noseScreen.x * 100}%`, top: `${p.noseScreen.y * 100}%` }}>+</div>}
      {p.station && <div className="turret-cross">+</div>}
      {p.station && (
        <div className="air-station">
          {p.station === "Bombsight"
            ? `BOMBSIGHT · ${Math.round(p.altitudeM)} m · ${Math.round(p.speedKmh)} km/h · A/D steer onto the target · hold Space when it meets the cross · ${p.bombs.length} bombs`
            : `${p.station.toUpperCase()} · LMB fire · mouse aim · autopilot holding course`}
        </div>
      )}
      {p.stall && <div className="air-warn">STALL</div>}
      {p.lost && <div className="air-warn lost">PLANE LOST — HOLD B TO BAIL OUT</div>}
      {p.bail > 0 && (
        <div className="bail">
          Bailing out… <div className="track"><div className="fill" style={{ width: `${p.bail * 100}%` }} /></div>
        </div>
      )}
      <div className="home-arrow" style={{ transform: `translateX(-50%) rotate(${p.homeBearingDeg}deg)` }}>
        ▲
      </div>
      <div className="home-label">AIRSTRIP {(p.homeDistM / 1000).toFixed(1)} km</div>
      {p.onPad && (
        <div className="service">
          Servicing: repair · rearm · refuel · <b>H</b> Hangar refit
          <div className="track"><div className="fill" style={{ width: `${p.service * 100}%` }} /></div>
        </div>
      )}
      <div className="plane-panel">
        <div className="tank-title">
          {p.name} {p.freeLook && <small>FREE LOOK</small>}
        </div>
        <div className="tank-row">
          <DamageSilhouette c={comp} />
          <div className="tank-stats air-stats">
            <div>
              <b>{Math.round(p.speedKmh)}</b> km/h · <b>{Math.round(p.altitudeM)}</b> m <small>{p.climbMps >= 0 ? "+" : ""}{p.climbMps.toFixed(0)} m/s</small>
            </div>
            <div className="bar">
              <span>THR</span>
              <div className="track"><div className="fill" style={{ width: `${p.throttle * 100}%`, background: "#d8c25a" }} /></div>
              <b>{Math.round(p.throttle * 100)}</b>
            </div>
            <div className="bar">
              <span>FUEL</span>
              <div className="track"><div className="fill" style={{ width: `${p.fuel * 100}%`, background: p.fuel < 0.2 ? "#d84a3a" : "#7dbb5a" }} /></div>
              <b>{Math.round(p.fuel * 100)}</b>
            </div>
            {p.guns.map((g) => (
              <div key={g.name} className="dim">
                {g.name}: {g.ammo}
              </div>
            ))}
            <div className="dim">
              {p.rockets > 0 && `RMB rockets ×${p.rockets} · `}
              {p.bombs.length > 0 ? (p.bombs.length > 6 ? `Hold Space: bomb stick · ${p.bombs.length} bombs` : `Space bombs ${p.bombs.map((b) => `${b}kg`).join(" ")}`) : p.rockets === 0 ? "No payload" : ""}
              {p.markers > 0 && ` · X smoke ×${p.markers}`}
            </div>
          </div>
        </div>
        <div className="status">
          <span className={`chip ${p.gearDown ? "" : "warn"}`}>G GEAR {p.gearDown ? "DOWN" : "UP"}</span>
          <span className="chip">F FLAPS {p.flaps ? "DOWN" : "UP"}</span>
          {!p.engineOn && <span className="chip bad">ENGINE OUT</span>}
          {p.onFire && <span className="chip bad">FIRE</span>}
          <span className="chip">{p.scheme === "mouse" ? "MOUSE AIM" : "DIRECT"} · hold C free-look</span>
          {p.stations.length > 0 && (
            <span className="chip">
              {p.stations.map((n, i) => `${i + 1} ${n}`).join(" · ")} · V next
            </span>
          )}
        </div>
      </div>
    </>
  );
}
