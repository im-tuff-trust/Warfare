/**
 * Every tunable number lives here (README §0.5). Systems import from this file only.
 */
export const BALANCE = {
  physics: {
    fixedStepHz: 60,
    gravity: -9.81,
    maxSubSteps: 5,
  },

  battle: {
    startingTickets: 300,
    ticketCostSoldier: 1,
    ticketCostTank: 5,
    ticketCostPlane: 5,
    respawnDelaySec: 10,
  },

  squad: {
    SQUAD_MAX_MEMBERS: 5,
  },

  infantry: {
    walkSpeed: 4.4,
    sprintSpeed: 6.8,
    crouchSpeed: 2.4,
    proneSpeed: 0.9,
    aimMoveMult: 0.6,
    jumpVelocity: 4.6,
    airControl: 0.35,
    staminaMax: 100,
    staminaDrainPerSec: 18,
    staminaRegenPerSec: 14,
    staminaMinToSprint: 10,
    standHeight: 1.8,
    crouchHeight: 1.2,
    proneHeight: 0.5,
    radius: 0.32,
    eyeOffsetFromTop: 0.12,
    stanceLerpPerSec: 8,
    /** Seconds a leg hit slows the soldier, and how much. */
    legHitSlowSec: 6,
    legHitSpeedMult: 0.6,
    /** Seconds an arm hit adds weapon sway, and how much (degrees of extra spread). */
    armHitSwaySec: 8,
    armHitExtraSpreadDeg: 1.2,
    medkitHealFraction: 0.5,
    medkitUseSec: 2.0,
  },

  weapons: {
    /** Hitscan bullet max distance in metres. */
    bulletMaxRangeM: 900,
    /** Damage falls linearly from 100% at effective range to this fraction at 2× range. */
    minDamageFractionAtTwiceRange: 0.5,
    /** Spread multipliers by state. */
    spreadMoveMult: 1.8,
    spreadSprintMult: 3.0,
    spreadCrouchMult: 0.75,
    spreadProneMult: 0.55,
    spreadAirMult: 3.0,
    /** Extra spread per consecutive auto shot, capped. */
    spreadBloomPerShotDeg: 0.12,
    spreadBloomMaxDeg: 2.0,
    spreadBloomRecoverPerSec: 4.0,
    recoilRecoverPerSec: 6.0,
    recoilYawJitter: 0.35,
    scopeZoom: 4.0,
    rocketGravityMult: 0.35,
    rocketMaxLifeSec: 6,
    /** Suppression gained per near-miss bullet within this radius. */
    suppressionRadiusM: 3,
    tracerLifeSec: 0.06,
    tracerEveryNthRound: 1,
  },

  damage: {
    zoneMultiplier: {
      head: 10, // effectively an instant kill; see damage.ts
      torso: 1.0,
      arm: 0.6,
      leg: 0.7,
    },
  },

  ballistics: {
    /** Ricochet when impact angle from armour normal exceeds this (degrees). */
    ricochetAngleDeg: 70,
    /** Fraction of penetration lost per 100 m of travel for AP shells. */
    penetrationLossPer100m: 0.025,
    /** Penetration never drops below this fraction of the base value. */
    penetrationMinFraction: 0.5,
  },

  camera: {
    fovDeg: 75,
    thirdPersonOffset: { right: 0.75, up: 0.3, back: 2.4 },
    aimFovLerpPerSec: 14,
    pitchLimitDeg: 85,
  },

  dummies: {
    respawnSec: 3,
    health: 100,
    strafeSpeed: 2.2,
  },
} as const;

export type Balance = typeof BALANCE;
