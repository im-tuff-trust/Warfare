import { useGameStore, type TankHud as TankHudData } from "../../core/store";
import type { ShellKind } from "../../data/tanks";
import { ballisticDropAngle } from "../../systems/ballistics";

const RANGE_MARKS = [200, 400, 600, 800, 1000, 1200];
const AMMO_ORDER: ShellKind[] = ["AP", "HE", "APCR"];

/** Gunner's sight: reticle with range marks placed at the shell's drop for each range. */
function GunnerSight({ t }: { t: TankHudData }) {
  const h = window.innerHeight;
  const halfFov = ((t.fovDeg / 2) * Math.PI) / 180;
  const px = (angle: number) => (Math.tan(angle) / Math.tan(halfFov)) * (h / 2);
  return (
    <div className="gunner-sight">
      <div className="sight-ring" />
      <svg className="reticle" width="400" height="400" viewBox="-200 -200 400 400">
        <g stroke="#f4eedc" strokeWidth="4" fill="none" opacity="0.7">
          <path d="M -80 0 L -14 0 M 14 0 L 80 0" />
          <path d="M -11 16 L 0 2 L 11 16" />
        </g>
        <g stroke="#111" strokeWidth="2" fill="none">
          <path d="M -80 0 L -14 0 M 14 0 L 80 0" />
          <path d="M -11 16 L 0 2 L 11 16" />
        </g>
        {/* Range ladder: each mark sits at the drop for that range. Put the mark for the
            target's range on the target. */}
        <line x1="-40" x2="-40" y1="0" y2={Math.min(190, px(ballisticDropAngle(1200, t.shellVelocity)) + 4)} stroke="#111" strokeWidth="1.5" />
        {RANGE_MARKS.map((r) => {
          const y = px(ballisticDropAngle(r, t.shellVelocity));
          if (y > 190) return null;
          return (
            <g key={r}>
              <line x1={-48} x2={-32} y1={y} y2={y} stroke="#111" strokeWidth="1.5" />
              <text x={-54} y={y + 4} fontSize="10" fill="#111" textAnchor="end" stroke="#f4eedc" strokeWidth="2.5" paintOrder="stroke">
                {r / 100}
              </text>
            </g>
          );
        })}
      </svg>
      <div className="sight-info">
        {t.zoom.toFixed(1)}× · {t.selected} {t.rangeM !== null ? `· ${Math.round(t.rangeM)} m` : ""}
      </div>
    </div>
  );
}

function VisionSlot({ t }: { t: TankHudData }) {
  return (
    <div className="vision-slot">
      <div className="slit" />
      <div className="slot-name">
        {t.slotName} vision slot · mouse or RMB + A/D to change · Shift: gunner sight
      </div>
    </div>
  );
}

function TurretIndicator({ yawDeg }: { yawDeg: number }) {
  return (
    <svg width="56" height="72" viewBox="-28 -36 56 72" className="turret-ind">
      <rect x="-14" y="-26" width="28" height="52" rx="3" fill="rgba(0,0,0,0.4)" stroke="#bdb59b" />
      <g transform={`rotate(${-yawDeg})`}>
        <circle r="9" fill="#bdb59b" />
        <line x1="0" y1="0" x2="0" y2="-30" stroke="#bdb59b" strokeWidth="3" />
      </g>
    </svg>
  );
}

function ShotResultBanner() {
  const r = useGameStore((s) => s.shotResult);
  if (!r) return null;
  return (
    <div key={r.id} className={`shot-result ${r.kind}`}>
      <b>{r.text}</b>
      <small>{r.detail}</small>
    </div>
  );
}

export function TankHud() {
  const t = useGameStore((s) => s.tankHud);
  if (!t) return null;
  return (
    <>
      {t.view === "gunner" && <GunnerSight t={t} />}
      {t.view === "inside" && <VisionSlot t={t} />}
      {t.view === "commander" && (
        <>
          <div className="tank-cross" />
          {t.gunScreen && (
            <div className="gun-aim" style={{ left: `${t.gunScreen.x * 100}%`, top: `${t.gunScreen.y * 100}%` }}>
              <span className={t.loaded ? "ready" : ""} />
            </div>
          )}
        </>
      )}
      <ShotResultBanner />
      {t.bail > 0 && (
        <div className="bail">
          Bailing out… <div className="track"><div className="fill" style={{ width: `${t.bail * 100}%` }} /></div>
        </div>
      )}

      <div className="tank-panel">
        <div className="tank-title">
          {t.name} <small>{Math.round(t.speedKmh)} km/h</small>
        </div>
        <div className="tank-row">
          <TurretIndicator yawDeg={t.turretYawDeg} />
          <div className="tank-stats">
            <div className="bar">
              <span>HP</span>
              <div className="track">
                <div className="fill" style={{ width: `${t.structure * 100}%`, background: t.structure < 0.35 ? "#d84a3a" : "#7dbb5a" }} />
              </div>
              <b>{Math.round(t.structure * 100)}</b>
            </div>
            <div className="ammo-types">
              {AMMO_ORDER.map((k, i) => (
                <span key={k} className={`chip ${t.selected === k ? "on" : ""} ${t.ammo[k] === 0 && t.loaded !== k ? "empty" : ""}`}>
                  {i + 1} {k} ×{t.ammo[k] + (t.loaded === k ? 1 : 0)}
                </span>
              ))}
            </div>
            <div className="progress">
              {t.loaded ? `${t.loaded} loaded` : "Loading…"}
              <div className="track">
                <div className="fill" style={{ width: `${t.reload * 100}%`, background: t.loaded ? "#7dbb5a" : "#d8c25a" }} />
              </div>
            </div>
            <div className="dim">
              {t.coaxName}: {t.coaxMag}/{t.coaxReserve}
            </div>
          </div>
        </div>
        <div className="status">
          <span className={`chip ${t.exposed ? "warn" : ""}`}>
            HATCH {t.hatch.toUpperCase()}
            {t.exposed ? " · EXPOSED" : ""}
          </span>
          <span className="chip">{t.view === "commander" ? "COMMANDER" : t.view === "gunner" ? "GUNNER SIGHT" : "BUTTONED UP"}</span>
        </div>
      </div>
    </>
  );
}
