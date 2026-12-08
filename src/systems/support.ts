import * as THREE from "three";
import { BALANCE } from "../config/balance";
import type { Damageable, World } from "../core/World";
import type { Effects } from "../render/effects";
import { audio } from "../audio/audio";
import type { Combat } from "./combat";

/**
 * Fire support by radio (user request: radio calls to HQ). The player picks a kind of support and
 * calls it on the point they're looking at; after a few seconds the rounds come in. Each kind has
 * a few uses per battle, and HQ only answers while the general is alive.
 *  - artillery: a barrage of HE rounds scattered round the point over several seconds;
 *  - smoke: a few smoke rounds that build a screen nothing can see through;
 *  - air strike: a bomber formation sent at the point (through the raid system).
 * The enemy does the same now and then to points of ours they're fighting over.
 */
export type SupportKind = "artillery" | "smoke" | "airstrike";
export const SUPPORT_KINDS: SupportKind[] = ["artillery", "smoke", "airstrike"];
export const SUPPORT_NAMES: Record<SupportKind, string> = { artillery: "Artillery barrage", smoke: "Smoke screen", airstrike: "Air strike" };

interface Round {
  at: THREE.Vector3;
  t: number;
  kind: "he" | "smoke";
  shooter: Damageable;
  whistled: boolean;
}

export type CallResult = { ok: true; eta: number } | { ok: false; reason: "none-left" | "no-hq" | "too-far" | "danger-close" | "unavailable" };

export class FireSupport {
  readonly left: Record<SupportKind, number> = {
    artillery: BALANCE.support.artilleryUses,
    smoke: BALANCE.support.smokeUses,
    airstrike: BALANCE.support.airstrikeUses,
  };
  selected: SupportKind = "artillery";
  private rounds: Round[] = [];
  private enemyNext: number = BALANCE.support.enemyIntervalSec;

  constructor(
    private world: World,
    private combat: Combat,
    private effects: Effects,
    /** Send bombers at a point for a team; false if it can't. */
    private airstrike: (team: number, at: THREE.Vector3) => boolean,
  ) {}

  cycle() {
    this.selected = SUPPORT_KINDS[(SUPPORT_KINDS.indexOf(this.selected) + 1) % SUPPORT_KINDS.length];
  }

  /**
   * Call the selected support on `at`. `from` is the caller; `friendlies` are positions that
   * mustn't be shelled (danger close); `hq` is false when the general is dead.
   */
  call(caller: Damageable, from: THREE.Vector3, at: THREE.Vector3, friendlies: THREE.Vector3[], hq: boolean, kind: SupportKind = this.selected): CallResult {
    const S = BALANCE.support;
    if (!hq) return { ok: false, reason: "no-hq" };
    if (this.left[kind] <= 0) return { ok: false, reason: "none-left" };
    if (Math.hypot(at.x - from.x, at.z - from.z) > S.maxRangeM) return { ok: false, reason: "too-far" };
    if (kind === "artillery" && friendlies.some((f) => Math.hypot(f.x - at.x, f.z - at.z) < S.dangerCloseM + S.artilleryScatterM)) return { ok: false, reason: "danger-close" };
    if (kind === "airstrike") {
      if (!this.airstrike(caller.team, at)) return { ok: false, reason: "unavailable" };
      this.left[kind]--;
      return { ok: true, eta: 40 };
    }
    this.left[kind]--;
    this.barrage(caller, at, kind === "smoke" ? "smoke" : "he");
    return { ok: true, eta: S.delaySec };
  }

  /** Queue a barrage on a point (also the enemy's). */
  barrage(shooter: Damageable, at: THREE.Vector3, kind: "he" | "smoke") {
    const S = BALANCE.support;
    const n = kind === "he" ? S.artilleryRounds : S.smokeRounds;
    const scatter = kind === "he" ? S.artilleryScatterM : S.smokeScatterM;
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2;
      const r = Math.sqrt(Math.random()) * scatter;
      const p = new THREE.Vector3(at.x + Math.cos(a) * r, 0, at.z + Math.sin(a) * r);
      p.y = this.world.terrainHeight(p.x, p.z);
      const t = S.delaySec + (kind === "he" ? (i / n) * S.artilleryOverSec + Math.random() * 0.6 : i * 0.7);
      this.rounds.push({ at: p, t, kind, shooter, whistled: false });
    }
  }

  /** Pending rounds (tests). */
  pending(): number {
    return this.rounds.length;
  }

  /**
   * Advance the rounds; `enemyTargets` are points of ours the enemy is fighting over (they shell
   * one now and then while their general lives), and `enemyShooter` is who gets the blame.
   */
  update(dt: number, enemy?: { shooter: Damageable; targets: THREE.Vector3[]; hq: boolean }) {
    const S = BALANCE.support;
    if (enemy) {
      this.enemyNext -= dt;
      if (this.enemyNext <= 0) {
        this.enemyNext = S.enemyIntervalSec * (0.7 + Math.random() * 0.6);
        const t = enemy.targets[Math.floor(Math.random() * enemy.targets.length)];
        if (enemy.hq && t) this.barrage(enemy.shooter, t, "he");
      }
    }
    for (let i = this.rounds.length - 1; i >= 0; i--) {
      const r = this.rounds[i];
      r.t -= dt;
      if (!r.whistled && r.t < 1.2) {
        r.whistled = true;
        audio.play("whistle", r.at.clone().setY(r.at.y + 30));
      }
      if (r.t > 0) continue;
      this.rounds.splice(i, 1);
      if (r.kind === "he") this.combat.blast(r.shooter, r.at.clone().setY(r.at.y + 0.3), S.artilleryRadiusM, S.artilleryDamage, "Artillery");
      else {
        this.effects.dust(r.at, 2);
        audio.play("cannon", r.at, 0.6);
        const c = r.at.clone().setY(r.at.y + S.smokeRadiusM * 0.5);
        this.effects.smokeCloud(c, S.smokeRadiusM, S.smokeSec);
        this.world.addSmoke(c, S.smokeRadiusM, S.smokeSec);
      }
    }
  }
}
