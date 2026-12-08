import { useGameStore } from "../../core/store";
import { BattleBar } from "./BattleBar";
import { Minimap } from "./Minimap";
import { TankHud } from "./TankHud";
import { PlaneHud } from "./PlaneHud";
import { EnemyChatter, GeneralShout } from "./GeneralShout";

function Crosshair({ spreadDeg, aiming }: { spreadDeg: number; aiming: boolean }) {
  // Convert spread cone angle to an approximate pixel gap at the current vertical FOV.
  const gap = Math.max(4, Math.min(80, (spreadDeg / 37.5) * (window.innerHeight / 2)));
  const op = aiming ? 0.35 : 0.9;
  return (
    <div className="crosshair" style={{ opacity: op }}>
      <i style={{ transform: `translate(-50%, calc(-100% - ${gap}px))` }} className="v" />
      <i style={{ transform: `translate(-50%, ${gap}px)` }} className="v" />
      <i style={{ transform: `translate(calc(-100% - ${gap}px), -50%)` }} className="h" />
      <i style={{ transform: `translate(${gap}px, -50%)` }} className="h" />
      <b className="dot" />
    </div>
  );
}

function HitMarkers() {
  const markers = useGameStore((s) => s.hitMarkers);
  const last = markers[markers.length - 1];
  if (!last) return null;
  return (
    <div key={last.id} className={`hitmarker ${last.kill ? "kill" : ""} ${last.headshot ? "head" : ""}`}>
      <span>✕</span>
      {last.kill && <em>{last.headshot ? "HEADSHOT" : "KILL"}</em>}
    </div>
  );
}

function Feed() {
  const feed = useGameStore((s) => s.feed);
  return (
    <div className="feed">
      {feed.map((f) => (
        <div key={f.id}>{f.text}</div>
      ))}
    </div>
  );
}

function SquadPanel() {
  const squad = useGameStore((s) => s.squadHud);
  return (
    <div className="squad-panel">
      {squad.map((m) => (
        <div key={m.slot} className={`member ${m.controlled ? "controlled" : ""} ${m.alive ? "" : "dead"}`}>
          <span className="num">{m.slot}</span>
          <div className="info">
            <div className="name">
              {m.commander && <span className="star">★</span>}
              {m.role} <small>{m.weapon}</small>
            </div>
            <div className="track">
              <div className="fill" style={{ width: `${(100 * m.health) / m.maxHealth}%`, background: m.health / m.maxHealth < 0.35 ? "#d84a3a" : "#7dbb5a" }} />
            </div>
          </div>
          <span className="order">{m.alive ? (m.controlled ? "YOU" : m.order) : "KIA"}</span>
          {m.suppressed && m.alive && <span className="sup">!</span>}
        </div>
      ))}
    </div>
  );
}

function Wheel() {
  const wheel = useGameStore((s) => s.wheel);
  if (!wheel) return null;
  const n = wheel.options.length;
  const R = 130;
  return (
    <div className="wheel">
      <div className="wheel-title">{wheel.title}</div>
      {wheel.options.map((o, i) => {
        const a = (i / n) * Math.PI * 2;
        const x = Math.sin(a) * R;
        const y = -Math.cos(a) * R;
        return (
          <div
            key={i}
            className={`wheel-opt ${wheel.selected === i ? "sel" : ""} ${o.disabled ? "disabled" : ""}`}
            style={{ transform: `translate(calc(-50% + ${x}px), calc(-50% + ${y}px))` }}
          >
            <b>{o.label}</b>
            {o.sub && <small>{o.sub}</small>}
          </div>
        );
      })}
    </div>
  );
}

function Callouts() {
  const callouts = useGameStore((s) => s.callouts);
  return (
    <div className="callouts">
      {callouts.map((c) => (
        <div key={c.id}>
          <span>{c.speaker}:</span> “{c.text}”
        </div>
      ))}
    </div>
  );
}

function Bar({ value, max, color, label }: { value: number; max: number; color: string; label: string }) {
  return (
    <div className="bar">
      <span>{label}</span>
      <div className="track">
        <div className="fill" style={{ width: `${(100 * value) / max}%`, background: color }} />
      </div>
      <b>{Math.ceil(value)}</b>
    </div>
  );
}

export function Hud() {
  const hud = useGameStore((s) => s.hud);
  const support = useGameStore((s) => s.support);
  const mission = useGameStore((s) => s.mission);
  const acc = hud.shotsFired > 0 ? Math.round((100 * hud.shotsHit) / hud.shotsFired) : 0;
  const lowHealth = hud.health / hud.maxHealth < 0.35;

  return (
    <div className="hud">
      {hud.suppression > 0.05 && <div className="suppression" style={{ opacity: Math.min(1, hud.suppression * 1.3) }} />}
      {hud.damageFlash > 0 && <div className="damage-flash" style={{ opacity: hud.damageFlash * 0.6 }} />}
      {hud.heli && (
        <div className="heli-hud">
          <b>{hud.heli.name}</b>
          <span>
            {hud.heli.rescue ? "RESCUE · passenger" : hud.heli.seat.toUpperCase()}
            {hud.heli.ammo && ` · ${hud.heli.ammo}`}
          </span>
          <span>
            {hud.heli.speedKmh} km/h · {hud.heli.altM} m · {hud.heli.climb > 0 ? "+" : ""}
            {hud.heli.climb} m/s
          </span>
          <span>
            Airframe {Math.round(hud.heli.health * 100)}% · rotor {Math.round(hud.heli.rotor * 100)}% · {hud.heli.passengers} aboard
          </span>
          {hud.heli.lost && <span className="warn">GOING DOWN</span>}
          {!hud.heli.rescue && (
            <small>
              {hud.heli.seat === "pilot" ? "W/S A/D move · Space/C up/down · look to turn · " : "LMB fire · "}1/2/3 seats · G drop troops · R load/pick up (landed) · E out (landed)
            </small>
          )}
        </div>
      )}
      {hud.interior && (
        <div className="interior-banner">
          <b>INSIDE · {hud.interior}</b>
          <small>WASD walk · Shift hurry · C crouch · mouse look · I back to your seat</small>
        </div>
      )}
      {hud.boat && (
        <div className="heli-hud boat-hud">
          <b>{hud.boat.name}</b>
          <span>
            {hud.boat.seat === "captain" ? "AT THE HELM" : "ABOARD"} · {hud.boat.speedKts} kn{hud.boat.astern ? " astern" : ""} · engines{" "}
            {hud.boat.throttle === 0 ? "STOP" : hud.boat.throttle > 0 ? "AHEAD" : "ASTERN"}
          </span>
          {hud.boat.depthState && (
            <span className={hud.boat.depthState === "DEEP" ? "deep" : ""}>
              {hud.boat.depthState} · {hud.boat.depthM} m
            </span>
          )}
          <span>
            Hull {Math.round(hud.boat.hull * 100)}% · engine {Math.round(hud.boat.engine * 100)}%
            {hud.boat.troops > 0 && ` · ${hud.boat.troops} troops`}
          </span>
          <span>
            {[hud.boat.gun, hud.boat.torpedoes !== null && `${hud.boat.torpedoes} torpedoes`, hud.boat.depthCharges !== null && `${hud.boat.depthCharges} depth charges`].filter(Boolean).join(" · ")}
          </span>
          {hud.boat.sight && <span className="sight">GUN SIGHT{hud.boat.sightRangeM ? ` · range ${hud.boat.sightRangeM} m` : ""} · aim above a distant target</span>}
          {hud.boat.seat === "captain" && hud.boat.gun && !hud.boat.sight && !hud.boat.gunLaid && <span>Hold Shift to aim the guns</span>}
          {hud.boat.hull < 0.3 && <span className="warn">TAKING WATER</span>}
          {hud.boat.beached && <span>BEACHED{hud.boat.kind === "landing" ? " — G: ramp down, troops out" : ""}</span>}
          {hud.boat.seat === "captain" && (
            <small>
              W forward · S back · A/D steer · mouse look{hud.boat.kind === "submarine" ? " · C dive · Space surface" : ""}
              {hud.boat.gun ? " · hold Shift aim guns · LMB fire" : ""}
              {hud.boat.torpedoes !== null ? " · R torpedo" : ""}
              {hud.boat.depthCharges !== null ? " · G depth charge" : ""}
              {hud.boat.kind === "landing" ? " · G unload (beached / jetty)" : ""} · hold B {hud.boat.kind === "submarine" ? "periscope" : "binoculars"} · E get off
            </small>
          )}
        </div>
      )}
      {hud.marks.map((m, i) => (
        <div key={i} className={`spot-mark ${m.by}`} style={{ left: `${m.x * 100}%`, top: `${m.y * 100}%` }}>
          <span className="spot-diamond">{m.tank ? "▣" : "◆"}</span>
          <small>{m.dist} m</small>
        </div>
      ))}
      <GeneralShout />
      <EnemyChatter />
      {hud.mode === "plane" ? <PlaneHud /> : hud.mode === "tank" ? <TankHud /> : hud.scoped ? (
        <div className="scope">
          <ScopeReticle />
          <span className="scope-zoom">{hud.zoom.toFixed(1)}× · wheel / + − to zoom</span>
        </div>
      ) : <Crosshair spreadDeg={hud.spreadDeg} aiming={hud.aiming} />}
      {hud.nearTank && <div className="prompt">E — enter tank</div>}
      {hud.nearEnemyTank && <div className="prompt warn">E — force the hatch open (the crew will fight!)</div>}
      {hud.patching && <div className="prompt">{hud.patching}</div>}
      {hud.downed > 0 && <div className="prompt warn">WOUNDED — crawl to cover, a squad mate can patch you up · {hud.downed} s</div>}
      {hud.nearWeapon && !hud.nearPlane && !hud.nearTank && <div className="prompt">E — take the {hud.nearWeapon}</div>}
      {hud.nearPlane && <div className="prompt">{hud.nearEnemyPlane ? "E — commandeer enemy plane" : "E — enter plane"}</div>}
      {hud.para && (
        <div className={`jump-light ${hud.para.light}`}>
          <i />
          <div>
            {hud.para.jumping ? (
              <b>GO! GO! GO!</b>
            ) : hud.para.light === "green" ? (
              <b>GREEN LIGHT — SPACE to jump</b>
            ) : hud.para.alongM < 0 ? (
              <b>Red light — drop zone in {(-hud.para.alongM / 1000).toFixed(1)} km</b>
            ) : (
              <b>Past the drop zone</b>
            )}
            <small>{hud.para.aboard} aboard · the squad jumps after you</small>
          </div>
        </div>
      )}
      {hud.chute === "freefall" && <div className="prompt">SPACE — open parachute</div>}
      {hud.chute === "open" && <div className="prompt">Parachute open — WASD to steer</div>}
      {lowHealth && hud.health > 0 && <div className="vignette" />}
      <HitMarkers />
      <Minimap />
      <BattleBar />
      {mission && <div className="mission-line">{mission}</div>}
      <Feed />
      <SquadPanel />
      <Callouts />
      <Wheel />

      <div className="hud-tl">
        <div>Kills {hud.kills} · Headshots {hud.headshots} · Accuracy {acc}% · Squad kills {hud.squadKills}</div>
        <div className="dim">{hud.fps} FPS</div>
      </div>

      <div className="hud-bl">
        <Bar label="HP" value={hud.health} max={hud.maxHealth} color={lowHealth ? "#d84a3a" : "#7dbb5a"} />
        {hud.mode === "infantry" && <Bar label="ST" value={hud.stamina} max={100} color="#d8c25a" />}
        {hud.mode === "infantry" && hud.breath !== null && <Bar label="O₂" value={hud.breath * 100} max={100} color={hud.breath < 0.3 ? "#e0765a" : "#7ab8d8"} />}
        <div className="status" style={{ display: hud.mode !== "infantry" ? "none" : undefined }}>
          <span className="chip">{hud.stance.toUpperCase()}</span>
          <span className="chip">MEDKIT ×{hud.medkits}</span>
          {hud.grenades.frag > 0 && <span className="chip">G FRAG ×{hud.grenades.frag}</span>}
          {hud.grenades.frag === 0 && hud.grenades.at > 0 && <span className="chip">G AT GRENADE ×{hud.grenades.at}</span>}
          {hud.grenades.smoke > 0 && <span className="chip">T SMOKE ×{hud.grenades.smoke}</span>}
          {hud.legWounded && <span className="chip warn">LEG HIT</span>}
          {hud.armWounded && <span className="chip warn">ARM HIT</span>}
          {support && <span className={`chip${support.left ? "" : " warn"}`}>J/K RADIO: {support.selected.toUpperCase()} ×{support.left}</span>}
          <span className="chip">{hud.thirdPerson ? "3RD PERSON" : "1ST PERSON"}</span>
          {hud.water && <span className="chip water">{hud.water === "swim" ? "SWIMMING" : "WADING"}</span>}
          {hud.thirdPerson && <span className={`chip${hud.shiftLock ? " on" : ""}`}>{hud.shiftLock ? "SHIFT LOCK" : "FREE CAM"}</span>}
        </div>
        {hud.medkitProgress > 0 && (
          <div className="progress">
            Bandaging… <div className="track"><div className="fill" style={{ width: `${hud.medkitProgress * 100}%` }} /></div>
          </div>
        )}
      </div>

      {hud.mode === "infantry" && (
      <div className="hud-br">
        <div className="weapon-name">{hud.weaponName}</div>
        <div className="ammo">
          <b className={hud.mag === 0 ? "empty" : ""}>{hud.mag}</b> / {hud.reserve}
        </div>
        <div className="chip">{hud.fireMode === "auto" ? "AUTO" : "SEMI"}</div>
        {hud.reloading > 0 && (
          <div className="progress">
            Reloading <div className="track"><div className="fill" style={{ width: `${hud.reloading * 100}%` }} /></div>
          </div>
        )}
      </div>
      )}

      {hud.respawnIn > 0 && (
        <div className="death">
          <h2>SQUAD LOST</h2>
          <p>{Number.isFinite(hud.respawnIn) ? `Redeploying in ${Math.ceil(hud.respawnIn)}…` : "No reinforcements — the general is dead"}</p>
        </div>
      )}
    </div>
  );
}

/**
 * Sniper reticle: a fine cross through the centre, heavy posts from the rim (a "duplex" cross),
 * mil-dots along each arm and a small aiming dot. Drawn in a 200-unit box filling the scope.
 */
function ScopeReticle() {
  const dots = [-4, -3, -2, -1, 1, 2, 3, 4];
  return (
    <svg className="scope-reticle" viewBox="-100 -100 200 200">
      <g stroke="#000" strokeLinecap="butt">
        <line x1={-100} y1={0} x2={100} y2={0} strokeWidth={0.45} />
        <line x1={0} y1={-100} x2={0} y2={100} strokeWidth={0.45} />
        <line x1={-100} y1={0} x2={-45} y2={0} strokeWidth={2.4} />
        <line x1={45} y1={0} x2={100} y2={0} strokeWidth={2.4} />
        <line x1={0} y1={45} x2={0} y2={100} strokeWidth={2.4} />
        <line x1={0} y1={-100} x2={0} y2={-45} strokeWidth={2.4} />
      </g>
      <g fill="#000">
        {dots.map((d) => (
          <circle key={`h${d}`} cx={d * 9} cy={0} r={0.9} />
        ))}
        {dots.map((d) => (
          <circle key={`v${d}`} cx={0} cy={d * 9} r={0.9} />
        ))}
        <circle cx={0} cy={0} r={0.7} fill="#c62828" />
      </g>
    </svg>
  );
}
