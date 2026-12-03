import {
  COMPONENT_NAMES,
  CREW_NAMES,
  DEFAULT_COMPONENTS,
  type ComponentId,
  type CrewRole,
  type TankDef,
  type TankDims,
} from "../data/tanks";

/**
 * Crew & component damage (README §4.4). Pure logic, no Three.js or physics: the Tank converts a
 * penetrating hit into its own hull frame and calls `traceShell`, then applies the result with
 * `applyDamage`. `tankModifiers` turns the damage state into the effects the simulation uses.
 *
 * Hull frame: metres, origin on the ground under the hull centre, +X right, +Y up, -Z forward.
 */

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

/** green / yellow / red / black on the HUD silhouette. */
export type DamageLevel = "ok" | "damaged" | "critical" | "out";

export interface CrewState {
  role: CrewRole;
  health: number;
  /** Left the tank (bailed out or moved up to command); counts as knocked out for its role. */
  absent: boolean;
}

export interface ComponentState {
  id: ComponentId;
  health: number;
}

export interface DamageState {
  crew: CrewState[];
  components: ComponentState[];
  onFire: boolean;
  fireLeft: number;
}

export interface DamageTunables {
  crewHealth: number;
  componentHealth: number;
}

export function createDamageState(def: TankDef, k: DamageTunables): DamageState {
  const layout = def.components ?? DEFAULT_COMPONENTS;
  const casemate = def.casemateTraverseDeg !== undefined;
  return {
    crew: def.crew.map((s) => ({ role: s.role, health: k.crewHealth, absent: false })),
    // Casemate vehicles have no turret ring.
    components: layout.filter((c) => !(casemate && c.id === "turretRing")).map((c) => ({ id: c.id, health: k.componentHealth })),
    onFire: false,
    fireLeft: 0,
  };
}

export function levelOf(health: number, max: number): DamageLevel {
  if (health <= 0) return "out";
  const f = health / max;
  if (f > 0.66) return "ok";
  if (f > 0.33) return "damaged";
  return "critical";
}

export function crewOut(c: CrewState): boolean {
  return c.absent || c.health <= 0;
}

// ── Geometry ───────────────────────────────────────────────────────────────

export type PartKey = { kind: "crew"; index: number } | { kind: "component"; id: ComponentId };

export interface PartSphere {
  key: PartKey;
  centre: Vec3;
  radius: number;
}

/**
 * Every crew seat and component as spheres in the hull frame, with turret parts rotated by
 * `turretYaw` (radians, + = turret turned left, matching Three.js rotation about +Y).
 */
export function partSpheres(def: TankDef, dims: TankDims, hullCentreY: number, turretYaw: number): PartSphere[] {
  const [hw, hh, hl] = dims.hull;
  const cos = Math.cos(turretYaw);
  const sin = Math.sin(turretYaw);
  const casemate = def.casemateTraverseDeg !== undefined;
  // Rotate an offset from the turret axis (x, z) about +Y and move it back onto the axis.
  const turret = (x: number, y: number, zOff: number): Vec3 => ({
    x: x * cos + zOff * sin,
    y,
    z: dims.turretZ + (-x * sin + zOff * cos),
  });
  const out: PartSphere[] = [];
  def.crew.forEach((seat, index) => {
    const [nx, ny, nz] = seat.position;
    const x = nx * hw;
    const y = hullCentreY + ny * hh;
    const z = nz * hl;
    const radius = (seat.hitboxSize[0] + seat.hitboxSize[1] + seat.hitboxSize[2]) / 6;
    out.push({ key: { kind: "crew", index }, centre: seat.inTurret ? turret(x, y, z - dims.turretZ) : { x, y, z }, radius });
  });
  for (const c of def.components ?? DEFAULT_COMPONENTS) {
    if (casemate && c.id === "turretRing") continue;
    for (const s of c.spheres) {
      const [nx, ny, nz] = s.position;
      const x = nx * hw;
      const y = hullCentreY + ny * hh;
      // Turret components are placed relative to the turret axis (casemates: fixed in the hull).
      const centre = c.inTurret
        ? casemate
          ? { x, y, z: dims.turretZ + nz * hl }
          : turret(x, y, nz * hl)
        : { x, y, z: nz * hl };
      out.push({ key: { kind: "component", id: c.id }, centre, radius: s.radius });
    }
  }
  return out;
}

/** Closest distance from point `p` to the segment a→a+dir·len (dir normalised), and the parameter t. */
export function segmentDistance(a: Vec3, dir: Vec3, len: number, p: Vec3): { dist: number; t: number } {
  const px = p.x - a.x;
  const py = p.y - a.y;
  const pz = p.z - a.z;
  const t = Math.max(0, Math.min(len, px * dir.x + py * dir.y + pz * dir.z));
  const dx = px - dir.x * t;
  const dy = py - dir.y * t;
  const dz = pz - dir.z * t;
  return { dist: Math.hypot(dx, dy, dz), t };
}

/**
 * Distance along a ray from `p` (on or inside the box) to where it leaves an axis-aligned box.
 * A penetrating shell stops at the far wall instead of carrying on through the other side.
 */
export function exitDistance(min: Vec3, max: Vec3, p: Vec3, d: Vec3): number {
  let t = Infinity;
  for (const k of ["x", "y", "z"] as const) {
    if (d[k] > 1e-6) t = Math.min(t, (max[k] - p[k]) / d[k]);
    else if (d[k] < -1e-6) t = Math.min(t, (min[k] - p[k]) / d[k]);
  }
  return Math.max(0, t);
}

export interface TraceHit {
  key: PartKey;
  /** Damage to apply. */
  damage: number;
  /** In the shell's path (true) or only caught by spall (false). */
  direct: boolean;
}

export interface TraceParams {
  /** Shell damage value (ShellStats.damage). */
  damage: number;
  /** How far the shell travels inside after penetrating (m). */
  length: number;
  /** Spall reaches this far beyond a part's radius (m). */
  spallRadius: number;
  spallFraction: number;
  crewDirectMult: number;
  componentDirectMult: number;
  /** HE: burst at this point (hull frame) instead of tracing a path. */
  burst?: { radius: number };
  /** Crew seat indices the shell cannot reach (e.g. a buttoned-up commander on a hull hit). */
  skipCrew?: readonly number[];
}

/**
 * Trace a penetrating shell (or HE burst) through the tank. Each part is hit at most once, by its
 * nearest sphere; parts on the path take direct damage, parts near it take spall damage that
 * falls off with distance.
 */
export function traceShell(parts: readonly PartSphere[], entry: Vec3, dir: Vec3, p: TraceParams): TraceHit[] {
  const best = new Map<string, TraceHit>();
  for (const part of parts) {
    if (part.key.kind === "crew" && p.skipCrew?.includes(part.key.index)) continue;
    const mult = part.key.kind === "crew" ? p.crewDirectMult : p.componentDirectMult;
    let hit: TraceHit | null = null;
    if (p.burst) {
      // HE bursts just inside the armour.
      const c = { x: entry.x + dir.x * 0.4, y: entry.y + dir.y * 0.4, z: entry.z + dir.z * 0.4 };
      const d = Math.hypot(part.centre.x - c.x, part.centre.y - c.y, part.centre.z - c.z) - part.radius;
      if (d <= p.burst.radius) {
        const fall = Math.max(0, 1 - Math.max(0, d) / p.burst.radius);
        hit = { key: part.key, damage: p.damage * mult * fall, direct: d <= 0 };
      }
    } else {
      const { dist } = segmentDistance(entry, dir, p.length, part.centre);
      if (dist <= part.radius) hit = { key: part.key, damage: p.damage * mult, direct: true };
      else if (dist <= part.radius + p.spallRadius) {
        const fall = 1 - (dist - part.radius) / p.spallRadius;
        hit = { key: part.key, damage: p.damage * p.spallFraction * fall, direct: false };
      }
    }
    if (!hit || hit.damage <= 0) continue;
    const id = part.key.kind === "crew" ? `c${part.key.index}` : part.key.id;
    const prev = best.get(id);
    if (!prev || prev.damage < hit.damage) best.set(id, hit);
  }
  return [...best.values()];
}

// ── Applying damage ─────────────────────────────────────────────────────

export interface DamageOutcome {
  /** Names of crew/components knocked out by this hit, for the shot banner and feed. */
  knockedOut: string[];
  /** Components that were hit at all. */
  hitComponents: ComponentId[];
  /** Crew seat indices that were hit. */
  hitCrew: number[];
}

export function componentOf(s: DamageState, id: ComponentId): ComponentState | undefined {
  return s.components.find((c) => c.id === id);
}

export function crewOf(s: DamageState, role: CrewRole): CrewState | undefined {
  return s.crew.find((c) => c.role === role);
}

/**
 * Apply trace hits. `commanderHit` handles the commander seat when a soldier occupies it (the
 * soldier's own health is the source of truth); it returns true if that soldier died.
 */
export function applyDamage(s: DamageState, hits: readonly TraceHit[], commanderHit?: (damage: number) => boolean): DamageOutcome {
  const out: DamageOutcome = { knockedOut: [], hitComponents: [], hitCrew: [] };
  for (const h of hits) {
    if (h.key.kind === "crew") {
      const c = s.crew[h.key.index];
      if (!c || crewOut(c)) continue;
      out.hitCrew.push(h.key.index);
      if (c.role === "commander" && commanderHit) {
        if (commanderHit(h.damage)) {
          c.health = 0;
          out.knockedOut.push(CREW_NAMES[c.role]);
        }
        continue;
      }
      c.health = Math.max(0, c.health - h.damage);
      if (c.health <= 0) out.knockedOut.push(CREW_NAMES[c.role]);
    } else {
      const c = componentOf(s, h.key.id);
      if (!c) continue;
      out.hitComponents.push(c.id);
      if (c.health <= 0) continue;
      c.health = Math.max(0, c.health - h.damage);
      if (c.health <= 0) out.knockedOut.push(COMPONENT_NAMES[c.id]);
    }
  }
  return out;
}

/** True when nobody is left inside to fight the tank. */
export function allCrewOut(s: DamageState): boolean {
  return s.crew.every(crewOut);
}

// ── Effects ───────────────────────────────────────────────────────────────

export interface TankModifiers {
  speedMult: number;
  turnMult: number;
  /** Cannot drive at all (tracks, engine, or no one at the controls). */
  immobile: boolean;
  traverseMult: number;
  turretJammed: boolean;
  canFireMain: boolean;
  reloadMult: number;
  /** Extra gun sway, degrees. */
  swayDeg: number;
  /** Multiplier on gunner-sight zoom. */
  zoomMult: number;
  /** Minimap available (radio operator alive, or the tank never had one). */
  minimap: boolean;
  hullMg: boolean;
  /** Commander View lost (commander knocked out, replaced by another crewman). */
  buttonedOnly: boolean;
}

export interface ModifierTunables {
  gunnerTraverseMult: number;
  gunnerSwayDeg: number;
  gunnerZoomMult: number;
  loaderReloadMult: number;
  driverSpeedMult: number;
  driverTurnMult: number;
  engineDamagedSpeedMult: number;
  engineCriticalSpeedMult: number;
  componentHealth: number;
  crewHealth: number;
}

/**
 * Derive the simulation effects of the current damage (README §4.4 table). A role only matters
 * if the tank has that seat: on a tank without a loader the gunner/commander already loads, and
 * that cost is part of the gun's base reload time.
 */
export function tankModifiers(s: DamageState, def: TankDef, k: ModifierTunables, commanderReplaced: boolean): TankModifiers {
  const out = (role: CrewRole) => {
    const c = crewOf(s, role);
    return c ? crewOut(c) : false;
  };
  const has = (role: CrewRole) => !!crewOf(s, role);
  const comp = (id: ComponentId) => {
    const c = componentOf(s, id);
    return c ? levelOf(c.health, k.componentHealth) : "ok";
  };

  let speedMult = 1;
  let turnMult = 1;
  let immobile = false;
  const driverOut = out("driver");
  // DESIGN-NOTE: with the driver out, the radio operator drives badly; with no one to take over
  // (radio operator out or never carried) the tank is immobile.
  if (driverOut) {
    if (has("radio") && !out("radio")) {
      speedMult *= k.driverSpeedMult;
      turnMult *= k.driverTurnMult;
    } else immobile = true;
  }
  const engine = comp("engine");
  if (engine === "out") immobile = true;
  else if (engine === "critical") speedMult *= k.engineCriticalSpeedMult;
  else if (engine === "damaged") speedMult *= k.engineDamagedSpeedMult;
  if (comp("trackL") === "out" || comp("trackR") === "out") immobile = true;

  const gunnerOut = has("gunner") && out("gunner");
  const loaderOut = has("loader") && out("loader");
  const ring = comp("turretRing");
  return {
    speedMult,
    turnMult,
    immobile,
    traverseMult: (gunnerOut ? k.gunnerTraverseMult : 1) * (ring === "critical" ? 0.6 : 1),
    turretJammed: ring === "out",
    canFireMain: comp("breech") !== "out",
    reloadMult: loaderOut ? k.loaderReloadMult : 1,
    swayDeg: gunnerOut ? k.gunnerSwayDeg : 0,
    zoomMult: gunnerOut ? k.gunnerZoomMult : 1,
    minimap: !has("radio") || !out("radio"),
    hullMg: def.hasRadio && has("radio") && !out("radio"),
    buttonedOnly: commanderReplaced,
  };
}

/**
 * Repair with a spare parts kit: every knocked-out or critical component comes back to a working
 * (yellow) state. Crew cannot be repaired.
 */
export function repairComponents(s: DamageState, k: { componentHealth: number }): ComponentId[] {
  const fixed: ComponentId[] = [];
  for (const c of s.components) {
    if (c.health / k.componentHealth <= 0.33) {
      c.health = k.componentHealth * 0.5;
      fixed.push(c.id);
    }
  }
  return fixed;
}

/** Whether anything is worth a repair kit. */
export function needsRepair(s: DamageState, k: { componentHealth: number }): boolean {
  return s.components.some((c) => c.health / k.componentHealth <= 0.33);
}

/**
 * Order in which a surviving crewman moves up when the commander is killed.
 * DESIGN-NOTE: the least critical role takes over first so the tank keeps fighting.
 */
export const PROMOTION_ORDER: readonly CrewRole[] = ["radio", "loader", "gunner", "driver"];

export function nextCommander(s: DamageState): number {
  for (const role of PROMOTION_ORDER) {
    const i = s.crew.findIndex((c) => c.role === role && !crewOut(c));
    if (i >= 0) return i;
  }
  return -1;
}
