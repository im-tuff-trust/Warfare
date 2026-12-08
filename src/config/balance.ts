/**
 * Every tunable number lives here (README §0.5). Systems import from this file only.
 */
export const BALANCE = {
  /**
   * Incendiary rounds (RAF de Wilde in the Spitfire's guns; user request: "make the Spitfire's
   * bullets actually cause fire"). Chances are per round that hits.
   */
  incendiary: {
    planeFuelFireChance: 0.35,
    planeEngineFireChance: 0.2,
    planeOtherFireChance: 0.05,
    /** Small arms on a tank's outside: only the engine deck really catches. */
    tankFireChance: 0.02,
    boatFireChance: 0.05,
    soldierFireChance: 0.3,
    /** Rounds into the ground, grass or a wall start a small fire this often. */
    groundFireChance: 0.06,
    groundFireSec: 9,
    groundFireRadiusM: 1.6,
    /** At most this many ground fires burn at once (oldest go out first). */
    maxGroundFires: 24,
    /** A soldier alight: damage per second, for this long (wading into water puts it out). */
    soldierBurnDps: 14,
    soldierBurnSec: 4,
    /** A burning boat: this share of its full hull burnt away per second, for boatBurnSec. */
    boatBurnHullPerSec: 0.012,
    boatBurnSec: 25,
  },
  /** Hand grenades (user request). Counts carried come from the role's equipment. */
  grenades: {
    /** Throw speed (m/s) and how far above the aim line it leaves the hand (degrees). */
    throwSpeed: 17,
    throwLiftDeg: 10,
    /** Lying prone you can only lob it. */
    proneSpeedMult: 0.6,
    /** Time between throws. */
    throwCooldownSec: 1.1,
    fragFuseSec: 4,
    fragRadiusM: 7,
    fragDamage: 170,
    /** Size of the flash (explosion effect). */
    fragFlashM: 2.5,
    /** Damage through solid cover (the line to the blast blocked). */
    coverMult: 0.2,
    /** Frags do little to armour. */
    vehicleMult: 0.15,
    /** Bounce: share of the into-surface speed returned, and of all speed kept. */
    bounce: 0.3,
    bounceKeep: 0.55,
    smokeFuseSec: 1.5,
    smokeRadiusM: 6,
    smokeDurationSec: 28,
    /** Anti-tank grenades: impact fuse, shorter throw. */
    atSpeedMult: 0.75,
    atDamage: 220,
    atSplashRadiusM: 2.5,
    atSplashDamage: 120,
    /** AI: throws at enemies this far away (m), now and then, and not into its own men. */
    aiMinRangeM: 10,
    aiMaxRangeM: 30,
    aiChancePerThink: 0.06,
    aiCooldownSec: 14,
    aiFriendlyClearM: 8,
  },
  /** Performance pass (README §12.5). */
  perf: {
    /** A soldier standing still re-runs the character controller only this often. */
    idleSoldierRecheckSec: 0.5,
  },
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
    /** A fallen AI squadmate comes back at the friendly camp after this long. */
    memberRespawnSec: 25,
    /** Enemy garrison infantry come back at their camp after this long. */
    garrisonRespawnSec: 30,
    /**
     * Friendly fire (user request: on). Bullets, shells, bombs, torpedoes and depth charges hurt
     * your own side too; AI still only aims at enemies.
     * DESIGN-NOTE: a shooter is never hurt by their own blast (see Combat.canDamage), so a boat
     * isn't sunk by its own depth charges nor a tank by a shell bursting at its muzzle.
     */
    friendlyFire: true,
  },

  /** Visual effects. */
  effects: {
    /** Shell trails: a point every this many metres of flight; the wake fades over this long. */
    shellTrailStepM: 5,
    shellTrailFadeSec: 1.8,
  },

  /** AI soldiers far from the player update less often (README §12.5). */
  aiLod: {
    /** Beyond this, every 2nd tick… */
    midM: 70,
    /** …and beyond this, every 3rd. */
    farM: 160,
    /** Never simulate more than this in one go (keeps movement and fire timing sane). */
    maxStepSec: 0.06,
  },

  /** Capture points and the battle clock (README §2). */
  objectives: {
    /** One man alone swings a point from neutral to held in this long (twice that from enemy-held). */
    captureSec: 20,
    /** Each extra man inside adds this fraction of one man's rate… */
    extraCapturerRate: 0.5,
    /** …counting at most this many. */
    maxCapturers: 4,
    /** A crewed tank on a point counts as this many men. */
    tankStrength: 2,
    /** Tickets per second the other side loses for each point you hold more than them. */
    bleedPerPointPerSec: 0.25,
    timeLimitSec: 30 * 60,
    /** How often AI squads are re-tasked toward the points. */
    directorSec: 20,
    /** Fraction of each side's AI infantry sent at the points (the rest hold their posts). */
    attackFraction: 0.6,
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
    suppressionDecayPerSec: 0.25,
    /** Spread multiplier at full suppression is 1 + this. */
    suppressionSpreadMult: 1.5,
  },

  ai: {
    thinkHz: 10,
    /** Base enemy spotting range (Recon multiplies it). */
    spotRangeM: 110,
    turnRateRadPerSec: 5,
    /** Aim error in degrees right after acquiring a target, settling to the minimum. */
    aimErrorStartDeg: 2.5,
    aimErrorMinDeg: 0.35,
    aimSettleSec: 1.5,
    reactionSec: [0.25, 0.6],
    burstSec: [0.25, 0.55],
    burstPauseSec: [0.35, 0.8],
    semiExtraDelaySec: [0.2, 0.55],
    /** Engage only inside effective range × this (Fire order ignores it). */
    engageRangeMult: 1.6,
    /** Suppression above which AI seeks cover on its own. */
    suppressionCoverThreshold: 0.55,
    selfCoverSec: 5,
    coverSearchRadiusM: 15,
    followSprintDistM: 9,
    arriveRadiusM: 1.0,
    areaFireSec: 8,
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
    /** Sniper role's high-power scope. */
    sniperScopeZoom: 7.0,
    /** Mouse wheel / + - adjust a scope or binoculars between these multiples of its base power. */
    scopeZoomRange: [0.5, 2.2] as [number, number],
    scopeZoomStep: 1.2,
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

  tank: {
    /** SPAAG autocannon spread, degrees. */
    aaDispersionDeg: 0.35,
    /** Seconds to accelerate from 0 to top speed (scaled by power-to-weight later in M6). */
    accelSec: 6,
    brakeDecel: 8,
    reverseSpeedFraction: 0.3,
    /** Neutral-steer turn rate at standstill by class, degrees/sec. */
    turnRateDeg: { light: 42, medium: 34, heavy: 24, td: 30 },
    /** Turn rate multiplier at top speed (turning is slower when fast). */
    turnAtSpeedMult: 0.6,
    gunElevateDegPerSec: 8,
    hatchSec: 1.0,
    enterRangeM: 4.5,
    bailHoldSec: 1.5,
    /** Gunner sight zoom range (README: 2.5× to 5× by optics). */
    gunnerZoom: [2.5, 5] as [number, number],
    /** The gunner can wind the sight out wider / in further than its rated range by these factors. */
    gunnerZoomRangeMult: [0.5, 2] as [number, number],
    commanderCamDist: 9,
    commanderCamHeight: 3.2,
    /** Inside view: vision slot field of view and how far you can look within a slot. */
    slotFovDeg: 48,
    slotLookDeg: 28,
    /** Ammo counts for the special round (APCR), taken from the main gun's total. */
    apcrRounds: 6,
    heFraction: 0.35,
    heSplashPerMm: 0.05,
    hePenFraction: 0.18,
    apcrPenMult: 1.35,
    apcrVelMult: 1.2,
    /** APCR loses penetration faster with range. */
    apcrExtraLossPer100m: 0.04,
    shellGravityMult: 1,
    shellMaxLifeSec: 5,
    targetRespawnSec: 12,
    /** Enemy crews come back at their camp after this long and drive back up to their post. */
    enemyRespawnSec: 25,
    /** Crew climb out one at a time, this far apart. */
    crewExitIntervalSec: 1.1,
    /** After a forced hatch the crew take this long to grab weapons before the first comes out. */
    forcedHatchDelaySec: 2.5,
    coaxSpreadDeg: 0.6,
  },

  /** Enemy tank crews (README §9: enemy vehicle AI). */
  tankAI: {
    /** SPAAG gunners: aim error at aircraft once settled (doubles while acquiring), fire cone. */
    aaAimErrorDeg: 0.6,
    aaFireConeDeg: 3,
    thinkHz: 3,
    /** Engage enemy armour out to this range; infantry only much closer. */
    armorRangeM: 850,
    infantryRangeM: 220,
    /** Spotting → first shot. */
    reactionSec: [1.4, 2.4] as [number, number],
    /** Gunner's aim error right after acquiring a target, settling to the minimum. */
    aimErrorStartDeg: 2.4,
    aimErrorMinDeg: 0.3,
    aimSettleSec: 6,
    /** Fire when the gun is this close to the firing solution. */
    fireConeDeg: 0.6,
    coaxConeDeg: 3,
    coaxRangeM: 300,
    coaxBurstSec: [0.6, 1.4] as [number, number],
    coaxPauseSec: [0.8, 2] as [number, number],
    /** Turn the hull to face a threat beyond this angle (keeps the front armour forward). */
    faceThreatDeg: 28,
    /** How far a crew will advance from its post toward a target it lost sight of. */
    leashM: 90,
    /** Forget a target not seen for this long. */
    memorySec: 12,
    arriveM: 6,
  },

  /** Glider landings (README §6): released from the tug this far short of the landing zone. */
  glider: {
    releaseDistM: 1700,
    releaseAltM: 320,
    /** Damage to everyone aboard when it crashes low (it may be survived). */
    crashDamage: [35, 95] as [number, number],
    /** Seconds stopped on the ground before everyone piles out. */
    unloadSec: 0.8,
  },

  /** Enemy pilots (README §9). */
  /** Airbases (README §5): supply dumps keep a side's air force flying. */
  /** Chain of command (README §10): generals at each side's headquarters. */
  /**
   * Difficulty (README §9: AI director). `enemySkill` divides enemy aim error (infantry and tank
   * gunners); `enemyRespawnMult` scales how long enemy reinforcements take.
   */
  difficulty: {
    easy: { enemySkill: 0.65, enemyRespawnMult: 1.6 },
    normal: { enemySkill: 1, enemyRespawnMult: 1 },
    hard: { enemySkill: 1.45, enemyRespawnMult: 0.65 },
  },
  /** Synthesised battle audio (README §11). */
  audio: {
    /** Speed-of-sound delay is capped at this. */
    maxDelaySec: 3,
    /** Distance over which the high end fades, and the floor it fades to. */
    muffleM: 450,
    farCutoffHz: 700,
    tankEngineM: 350,
    planeEngineM: 3000,
    heliEngineM: 1800,
    maxEngines: 10,
    /** Engine Doppler: 1 = physical; the pitch shift is clamped to ×/÷ this (a 600 km/h fly-by would otherwise swing by ±50%). */
    dopplerStrength: 1,
    dopplerMax: 1.45,
  },
  render: {
    /** Soldiers beyond this (at normal zoom) are drawn as instanced stand-ins. */
    soldierLodM: 110,
    /** Within this a soldier's body is the fine mesh (face, fingers); beyond it the coarse one. */
    soldierDetailM: 25,
    /** Model parts covering fewer pixels than this (bounding radius on screen) are not drawn. */
    detailHidePx: 1.2,
    /** …and parts under this many pixels stop casting shadows. */
    detailShadowPx: 5,
    /** Parts smaller than this never cast a shadow (below a shadow-map texel). */
    minShadowRadiusM: 0.08,
    /** Dynamic resolution: frame time held around this (ms), scaling the pixel ratio. */
    targetFrameMs: 18,
    /** Foliage LOD (medium/high): full tree and bush crowns within this of the camera, low-poly beyond; bushes not drawn past bushFarM. */
    foliageNearM: 200,
    bushFarM: 650,
    /** Tree trunks are not drawn past this (thinner than a pixel). */
    trunkFarM: 900,
    /** Lowest render scale dynamic resolution may use (of the quality's pixel ratio). */
    minRenderScale: 0.6,
    /** Medium/high: how strongly the sky's environment map lights and reflects on materials. */
    envIntensity: 0.07,
    /** Medium/high: sky fill light (hemisphere) — how lit the faces turned away from the sun are. */
    skyFill: 1.45,
    /** High: post-processing — ambient occlusion strength, bloom (strength, radius, threshold). */
    aoIntensity: 0.85,
    bloomStrength: 0.1,
    bloomRadius: 0.2,
    bloomThreshold: 14,
  },
  command: {
    /** AI aim error is divided by morale: lower morale, worse shooting. */
    moraleAfterGeneral: 0.7,
    moraleLeaderless: 0.55,
    /** With both commanders dead: surrender if this share of the side has already fallen. */
    surrenderLossFraction: 0.7,
    guardRiflemen: 4,
  },
  /** Mid-air collisions between any two aircraft, friend or foe (README §5): one goes down. */
  ramming: {
    /** Collision reach of a plane: this share of its wingspan, plus half a metre. */
    reachMult: 0.32,
    /** Collision reach of a helicopter: this share of its rotor radius, plus half a metre. */
    heliReachMult: 0.85,
    /** Within this speed difference (km/h) a coin decides which one goes down. */
    tieKmh: 6,
    /** A ramming plane wins if it is no slower than this fraction of the other's speed. */
    rammerSpeedEdge: 0.85,
    /** Damage to the winner: this share of component health to the engine and one wing. */
    winnerDamage: 0.6,
    /** Ramming planes' armoured noses take only this share of it. */
    rammerDamageMult: 0.2,
    /** Damage to a helicopter that survives a collision: this share of its airframe health. */
    heliWinnerDamage: 0.35,
    /** AI rammers press in with no break-off and lead by closing time. */
    enemyRammers: 1,
    friendlyRammers: 1,
  },
  airbase: {
    dumpHealth: 1200,
    /** Real enemy planes parked on their pad (to be commandeered). */
    parkedEnemy: 2,
    /** Bullets do this fraction of their damage to a dump; blasts this multiple. */
    bulletMult: 0.6,
    blastMult: 1.6,
    burnSec: 90,
    /** AI planes leave the runway this far apart at the start. */
    launchGapSec: 9,
    /** Replacements take longer as dumps are lost: respawn × (1 + lost fraction × this). */
    respawnLostMult: 2,
    /** Climb-out height before the AI pilot takes over. */
    takeoffAltM: 90,
  },
  planeAI: {
    /** Go after an airborne enemy plane inside this range. */
    interceptRangeM: 2200,
    /** Friendly AI planes patrolling for the player's side. */
    friendlyCount: 2,
    bulletSpeed: 820,
    gunRangeM: 650,
    gunConeDeg: 2.5,
    /** Ground attack: seconds before the first run and between runs. */
    firstRunSec: [25, 45] as [number, number],
    runIntervalSec: [30, 55] as [number, number],
    /** Only targets this far from the patrol area. */
    groundSearchM: 900,
    attackAltM: 380,
    rollInM: 900,
    strafeRangeM: 750,
    rocketRangeM: 650,
    bombReleaseErrM: 18,
    pullOutAltM: 110,
    breakOffM: 160,
    egressSec: [7, 11] as [number, number],
    floorAltM: 70,
    /** Respawned planes come back from this far behind their own lines. */
    respawnBackM: 2200,
  },

  /** Heavy flak batteries around the airbases (bursts at altitude). */
  flak: {
    gunsPerBattery: 4,
    batterySpreadM: 70,
    reloadSec: 6.5,
    rangeM: 2600,
    /** Only aircraft above this height draw heavy flak. */
    minAltM: 140,
    shellSpeed: 750,
    /** Aim error (m) close in, growing with range. */
    scatterM: 22,
    puffRadiusM: 9,
    /** Shrapnel reaches this far from the burst; damage per splinter at point blank. */
    lethalM: 26,
    damage: 20,
    /** Heavy airframes shrug off splinters: damage × (this ÷ mass in kg), at most ×1. */
    toughKg: 9000,
  },
  /** Bomber crews bailing out. */
  bailout: { gapSec: 0.9, freefallSec: 2.2, sinkMps: 5.5, windX: 2.5, windZ: 1, lingerSec: 14, rescueWaitSec: 240, rescueRadiusM: 30 },
  /**
   * Bomber raids: every so often each side sends a formation of bombers with a fighter escort to
   * bomb the other side's supply dumps, then fly home.
   */
  raid: {
    firstSec: 70,
    intervalSec: 210,
    bombers: 3,
    escorts: 2,
    altM: 800,
    /** Formation spacing (m): wingmen back and out from the leader. */
    slotBackM: 45,
    slotOutM: 38,
    /** Bombs go down while the predicted impact is within half this of the target along the track, and this far to the side. */
    stickM: 170,
    lateralM: 160,
    /** Bombers start this far behind their own lines, and go home past it. */
    startBackM: 1800,
  },
  /** The general's shouted orders (HUD banner at the top). */
  /** Photo mode: free-camera speed, zoom limits, and how far from you it may wander. */
  photo: {
    speedMps: 8,
    fastMult: 5,
    minFov: 8,
    maxFov: 100,
    maxRangeM: 600,
  },
  /** Intercepted enemy radio traffic (data/radioVoices.ts). */
  chatter: {
    /** A routine line about this often; events (a point lost, shelling) prompt one sooner. */
    everySec: 55,
    minGapSec: 12,
    showSec: 6,
  },
  /** Campaign carry-over (systems/campaign.ts). */
  campaign: {
    /** Your squad, you included: never more than the full six, never fewer than two. */
    squadMax: 6,
    squadMin: 2,
    replacementsPerWin: 1,
    /** Each man the side has lost costs this fraction of its starting tickets, down to the floor. */
    ticketLossPerMan: 0.004,
    minTicketFraction: 0.5,
  },
  /** Game modes other than the plain battle (systems/missions.ts). */
  missions: {
    airfield: {
      waves: 5,
      firstSec: 25,
      intervalSec: 70,
      /** Transports per wave: base + one more every other wave. */
      transportsBase: 1,
      /** Drop zones lie this far from the field's centre. */
      dropMinM: 120,
      dropMaxM: 260,
      /** Within this of the centre counts as "at the field". */
      holdRadiusM: 140,
      /** Overrun: this many enemies at the field, outnumbering the defenders, for this long. */
      overrunCount: 6,
      overrunSec: 25,
      /** After the last wave, the enemy left has this long to take it before you win. */
      graceSec: 120,
    },
    escort: {
      /** Our bombers set off this long after the start (time to take off and climb). */
      raidAtSec: 40,
      /** Waves of enemy fighters sent at the bombers, how many each, and how far apart. */
      interceptWaves: 3,
      interceptors: 3,
      interceptEverySec: 35,
      firstInterceptSec: 30,
    },
  },
  /** Destructible houses (systems/buildings.ts). */
  buildings: {
    /**
     * Structural strength per cubic metre of house: a 9×8 m two-storey house ≈ 230, about three
     * 75 mm HE shells; a big three-storey block takes ten, or a few artillery rounds; one bomb
     * flattens either.
     */
    healthPerM3: 0.45,
    /** Blast damage × radius / 4 (a stand-in for the charge's weight) counts against a house, out to reachMult × its radius. */
    blastMult: 1,
    /** Hand grenades barely scratch masonry. */
    grenadeMult: 0.1,
    reachMult: 1.5,
    /** Damage to anyone inside when it comes down. */
    crushDamage: 90,
    dustSec: 25,
    stumpMaxM: 2.2,
  },
  /** Weather and time of day (data/weather.ts). */
  weather: {
    rainDrops: 3500,
    rainBoxM: 60,
    rainSpeed: 28,
    streakM: 0.9,
    flareFirstSec: 8,
    flareEverySec: 22,
    flareMax: 3,
    flareBurstM: 160,
    flareSinkMps: 4,
    flareBurnSec: 35,
    flareIntensity: 9000,
    flareRadiusM: 320,
  },
  /** Wounded instead of killed (README: medics and wounded). */
  wounded: {
    /** Chance a killing hit (not to the head, not a direct blast) leaves him down instead. */
    chance: 0.4,
    bleedOutSec: 45,
    /** Seconds a friend must stay beside him to patch him up, and how close. */
    patchSec: 4,
    patchM: 2,
    /** Health he gets back (fraction of max). */
    reviveHealth: 0.35,
    callEverySec: 7,
    crawlMult: 0.35,
    /** An AI friend this close runs over to help. */
    medicRangeM: 60,
  },
  /** Little things soldiers do (README: soldier bodies). */
  soldierLife: {
    /** Chance a killed soldier's helmet comes off, and how long it lies there. */
    helmetOffChance: 0.55,
    helmetLingerSec: 60,
    /** Squad leaders wave the men on when you order a rush; chance an AI rifleman shouts as he opens fire. */
    shoutOnFireChance: 0.15,
    /** How close you need to be to swap weapons with a body (E), and how long a dropped weapon lies. */
    pickupM: 2.2,
  },
  /** The HQ's people going about their work. */
  hqLife: {
    runnerFirstSec: 30,
    runnerEverySec: 70,
    /** How long the runner is out before heading back. */
    runnerAwaySec: 60,
    /** The general leans over and points at the map about this often. */
    pointEverySec: 12,
  },
  /** Radio calls to HQ (README: fire support). */
  support: {
    /** Calls per battle, each kind. */
    artilleryUses: 3,
    smokeUses: 3,
    airstrikeUses: 1,
    /** Seconds from the call to the first round landing ("shot… splash"). */
    delaySec: 6,
    artilleryRounds: 10,
    artilleryOverSec: 7,
    artilleryScatterM: 26,
    artilleryRadiusM: 7,
    artilleryDamage: 140,
    smokeRounds: 4,
    smokeScatterM: 16,
    smokeRadiusM: 12,
    smokeSec: 45,
    /** Furthest you can call it from your position. */
    maxRangeM: 1400,
    /** Closer than this to friendly troops and HQ refuses ("danger close"). */
    dangerCloseM: 30,
    /** The enemy calls artillery on contested points held by us this often (with their general alive). */
    enemyIntervalSec: 150,
  },
  generals: {
    /** A standing order when nothing has happened for this long. */
    standingOrderSec: 40,
    /** Never two shouts closer than this, nor the same kind of shout within repeatSec. */
    minGapSec: 8,
    repeatSec: 30,
    /** Ticket lead (fraction of the start) for "winning" / "losing" shouts. */
    swing: 0.15,
    /** Seconds the banner stays up. */
    showSec: 7,
  },
  /** Airfield dressing: parked aircraft on the flight line and the heavy hardstands, ground crew figures. */
  airfield: { flightLine: 14, heavies: 5, groundCrew: 10 },
  /** Heavy bombers (B-17): the bomb-bay stick and the AI gunners in the turrets. */
  bomber: {
    /** Seconds between bombs in a stick while the release is held. */
    stickIntervalSec: 0.14,
    /** The bay doors stay open this long after the release is let go. */
    bayDoorHoldSec: 2.5,
    /** Seconds for the doors to swing fully open. */
    bayDoorSec: 0.8,
    gunnerRangeM: 650,
    gunnerRescanSec: 0.35,
    /** How fast a turret swings, degrees per second. */
    turretSlewDeg: 110,
    /** Fire once the guns are this close to the lead point (degrees). */
    fireErrorDeg: 4,
    gunnerSpreadDeg: 1.3,
    burstSec: 1.1,
    burstPauseSec: 0.7,
    /** The player on a turret: how fast it follows his aim and how tight it shoots. */
    mannedSlewDeg: 160,
    mannedSpreadDeg: 0.7,
    /** While he is on a gun the bomber flies on, holding this heading and height. */
    autopilotLeadM: 900,
    /** Bombsight: how fast A/D turn the autopilot's heading. */
    sightSteerDegPerSec: 6,
  },
  /** Aircraft (README §5). */
  air: {
    /** Multi-engined: chance a wing hit lands on an engine, and the roll pull of engines out on one side. */
    wingHitsEngine: 0.4,
    /** Aircraft heavier than this take damage × √(this ÷ mass): bombers are tough. */
    toughRefKg: 9000,
    engineOutRoll: 0.5,
    /** Plane view zoom: each wheel step / +− press scales the chase distance (or the gun sight's magnification). */
    zoom: { step: 1.18, chaseMin: 0.35, chaseMax: 4, gunMax: 4 },
    gearHeightM: 1.9,
    yawRateDeg: 25,
    componentHealth: 100,
    pilotHealth: 100,
    /** Chance a round hitting the engine or fuselage tank goes on into the cockpit. */
    pilotPassChance: 0.18,
    /** Armour stops this fraction of damage from rounds that don't penetrate it. */
    armorBlockFraction: 0.85,
    engineLeakBelow: 0.6,
    engineFireChance: 0.12,
    fuelFireChance: 0.2,
    fuelLeakPerSec: 0.004,
    fireSec: 22,
    fireEngineDps: 5,
    gunConvergenceM: 350,
    gunSpreadDeg: 0.35,
    gunRangeM: 900,
    hardLandingDamage: 35,
    bellyLandingDamage: 30,
    repairSec: 10,
    repairPadRadiusM: 40,
    bailHoldSec: 1.0,
    chuteAutoOpenM: 150,
    chuteFallSpeed: 5.5,
    chuteSteerSpeed: 5,
    freefallTerminal: 55,
    /** Landing faster than this without a chute is fatal; half this hurts. */
    fatalFallSpeed: 16,
    camDist: 16,
    camHeight: 4,
    cameraFarM: 6000,
    targetPlaneRespawnSec: 20,
    payloadDragPerKg: 0.0004,
  },

  /** Paratroopers (README §6). */
  para: {
    jumpAltitudeM: 200,
    /** The transport starts this far before the drop zone. */
    approachM: 1600,
    /** Green light while within this distance of the drop zone (along the track). */
    greenLightM: 260,
    /** Squad members follow the player out at this interval. */
    jumpIntervalSec: 0.45,
    staticLineSec: 1.4,
    /** Random sideways push on each jumper (m/s): the squad scatters. */
    scatterMps: 6,
    treeLandingDamage: 45,
    waterLandingDamage: 75,
    /** A drop zone must be at least this far inside the map edge. */
    edgeMarginM: 300,
    /** AI airborne assaults: first after this long, then every min–max seconds. */
    enemyFirstSec: 45,
    enemyIntervalSec: [240, 360] as const,
    enemySquadSize: 6,
  },

  /** Hangar items (README §5.2): fixed weight lowers performance by (mass / loaded mass) ^ exponent. */
  planeItems: {
    speedExponent: 0.5,
    climbExponent: 1.6,
    turnExponent: 0.9,
    smokeMarkerSec: 45,
  },

  /** Garage modules (README §4.2). */
  /** Garage workshop jobs (fitting modules by hand). */
  workshop: {
    /** Full turns of the wrench per bolt. */
    boltTurns: 1.5,
    /** Hammer meter speed (rad/s of its swing) and the sweet-spot width (0..1 of the meter). */
    hammerSpeed: 3.2,
    hammerZone: 0.16,
    /** How close (SVG px) the torch has to stay to the seam. */
    weldTolPx: 16,
    /** Chain hoist pull / sag (meter units per s²) and how long to hold the load lined up. */
    hoistPull: 1.4,
    hoistDrop: 0.9,
    hoistHoldSec: 1.2,
  },
  modules: {
    /** Top speed and acceleration scale with (base mass / loaded mass) ^ this. */
    weightSpeedExponent: 0.8,
    weightAccelExponent: 1.0,
    coaxUpgradeMagazine: 250,
    coaxUpgradeReserveMult: 1.5,
    coaxUpgradeRpmMult: 1.2,
    pintleArcDeg: 360,
    /** Seconds to lift the pintle MG off its stowage onto the mount, and to put it away. */
    pintleDeploySec: 0.9,
    pintleStowSec: 0.7,
    /** The MG stays up this long after the last burst. */
    pintleHoldSec: 5,
    smokeDurationSec: 18,
    smokeRadiusM: 6,
    smokeDistanceM: 14,
    rocketMaxLifeSec: 6,
  },

  /** Crew & component damage (README §4.4). */
  tankDamage: {
    crewHealth: 100,
    componentHealth: 100,
    /**
     * Sniper rounds on armour (user request: snipers can wear a tank down a little): each hit
     * chips the nearest outside part (tracks, engine deck, gun) by this much, and this share of
     * hits finds a vision slit and wounds the crewman behind it.
     */
    sniperChipDamage: 7,
    /** Infantry anti-tank weapons always get through; then this share of rocket / AT-rifle hits knock the tank out at once. */
    atRocketKillChance: 0.75,
    atRifleKillChance: 0.3,
    sniperSlitChance: 0.08,
    sniperSlitDamage: 25,
    /** Any gun (user request): a round striking within this of a track chips it by this much. */
    trackChipDamage: 3,
    trackHitReachM: 0.6,
    /** Shell travel inside the tank after penetrating: base + excess penetration / divisor (m). */
    traceBaseM: 1.6,
    traceExcessDivisor: 25,
    /** Things this close to the shell's path take spall damage (m, plus calibre / 150). */
    spallRadiusM: 0.45,
    spallFraction: 0.45,
    /** Direct damage multipliers on the shell's damage value. */
    crewDirectMult: 2.2,
    componentDirectMult: 1.6,
    /** HE that penetrates bursts inside with this radius. */
    heInsideRadiusM: 1.8,
    /** Component radius scale (normalised size → sphere). */
    gunnerTraverseMult: 0.4,
    gunnerSwayDeg: 0.6,
    gunnerZoomMult: 0.6,
    loaderReloadMult: 2.5,
    driverSpeedMult: 0.3,
    driverTurnMult: 0.4,
    engineDamagedSpeedMult: 0.7,
    engineCriticalSpeedMult: 0.4,
    engineFireChance: 0.25,
    fuelFireChance: 0.6,
    ammoRackDetonateChance: 0.45,
    /** Fire: damage per second to the engine and to each crew member; spreads, burns out. */
    fireDurationSec: 20,
    fireEngineDps: 6,
    fireCrewDps: 2.5,
    fireCookOffChancePerSec: 0.02,
    repairSec: 15,
    /** Bailed crew within this range climb back in when the tank is re-entered. */
    recrewRangeM: 30,
    /** Without the Garage's extinguisher / spare parts modules a tank carries none. */
    defaultExtinguishers: 0,
    defaultRepairKits: 0,
    hullMgRangeM: 250,
    hullMgArcDeg: 25,
    /** Spotting range multiplier while buttoned up (README: −60%). */
    buttonedSpotMult: 0.4,
  },

  /** Sniper team (deploy option). */
  sniper: {
    /** Scope glint: visible inside this cone around where the glass points, out to this range. */
    glintConeDeg: 9,
    glintMaxM: 1400,
    /** Sprite size (screen fraction) at full strength. */
    glintSize: 0.16,
    /** Marks stay on screen this long. */
    markSec: 25,
    /** Spotter: how far he can pick targets out with binoculars, and how often he calls one. */
    spotterRangeM: 750,
    scanSec: 3.5,
    /** Don't call the same target again within this. */
    recallSec: 30,
    /** Holding the binoculars / scope on a target this long (within this cone) marks it. */
    glassHoldSec: 0.6,
    glassConeDeg: 1.5,
    markRangeM: 1200,
    /** Double-tap C within this to drop prone. */
    doubleTapSec: 0.35,
  },
  /** Helicopters (deploy option, rescue). */
  heli: {
    accel: 9,
    rotorHealth: 320,
    tailHealth: 220,
    cockpitHealth: 400,
    /** Falling speed when out of control (m/s), and touchdown speeds. */
    lostFallMs: 14,
    crashSpeedMs: 9,
    hardLandingMs: 4,
    ceilingM: 600,
    /** Drop the passengers: parachutes above this height, hop out below the low one. */
    paraMinAltM: 45,
    hopMaxAltM: 4,
    dropIntervalSec: 0.6,
    /** Rescue call: cooldown, cruise height, how close you must be to climb aboard. */
    rescueCooldownSec: 120,
    rescueAltM: 70,
    boardRadiusM: 7,
    /** The rescue helicopter waits this long on the ground for you. */
    rescueWaitSec: 45,
    /** Landed this close to the friendly camp or pad: R loads fresh riflemen. */
    campLoadRadiusM: 80,
    /** Landed elsewhere: R picks up friendly soldiers within this radius (wounded first). */
    pickupRadiusM: 35,
    /** AI pilot (the player in another seat or another soldier): cruise height, gunship orbit. */
    aiCruiseAltM: 60,
    aiOrbitRadiusM: 140,
    aiOrbitAltM: 45,
    aiOrbitThrottle: 0.55,
    /** Airframe or rotor below this share: the AI pilot heads home to the pad. */
    aiRetreatHealth: 0.35,
  },
  /** Boats and submarines on the sea (src/systems/boat.ts, src/systems/navy.ts). */
  /** Beach assault (Normandy): the attackers' landing craft. */
  beachAssault: {
    /** A craft forming up offshore waits this long for more men (or sails when full). */
    formSec: 10,
    /** After unloading it backs off the beach this long, then is gone (back to the transports). */
    leaveSec: 25,
    /** Craft forming on the same lane are spaced this far apart. */
    spacingM: 30,
    /** The landing side's AI tanks come ashore with the first wave, or after this long at the latest. */
    armourLatestSec: 240,
  },
  naval: {
    /** Speed change per second (share of top speed), and how fast the rudder takes effect. */
    accelShare: 0.18,
    /** Turning still works at this share of the turn rate when stopped (thrusters/rudder wash). */
    minTurnShare: 0.45,
    /**
     * Top speed × this, by kind (user requests: submarines "like 10 times faster", then "make all
     * boats faster", then "make landing craft 10 times faster").
     * DESIGN-NOTE: "all boats faster" read as ×1.6 on every kind; landing craft are ×10 on their
     * real speed (an LCVP does ~220 km/h), so the 1.6 isn't stacked on top of that.
     */
    speedMult: { patrol: 1.6, destroyer: 1.6, landing: 10, submarine: 16 } as Record<"patrol" | "destroyer" | "landing" | "submarine", number>,
    /** Reverse top speed as a share of forward. */
    reverseShare: 0.3,
    /** Waves: bob height (m) and roll/pitch (rad) at rest; small boats bob more. */
    bobM: 0.25,
    rollRad: 0.05,
    /** Submarine depths (m, keel below the surface): periscope depth, and how fast it dives. */
    periscopeDepthM: 11,
    diveRateMs: 1.6,
    /** Torpedoes: speed, range, arming distance, damage, blast radius, how many can be in the water from one boat at once. */
    torpedoSpeedMs: 22,
    torpedoRangeM: 2200,
    torpedoArmM: 45,
    torpedoDamage: 2600,
    torpedoRadiusM: 9,
    torpedoReloadSec: 4,
    /** Torpedoes run this deep: they pass over submarines deeper than this. */
    torpedoRunDepthM: 3,
    /** Depth charges: sink rate, burst depth set by the thrower, damage, radius. */
    depthChargeSinkMs: 2.5,
    depthChargeDamage: 2400,
    depthChargeRadiusM: 14,
    depthChargeIntervalSec: 1.2,
    /** Sonar (ASDIC/hydrophones): AI boats hear a submerged sub within this range if it's moving. */
    sonarRangeM: 380,
    /** A sub at periscope depth or shallower can be seen like a ship within this range. */
    periscopeSpotM: 260,
    // An AI sub goes deep when an enemy sub hunter (torpedo boat or destroyer with depth charges) comes this close.
    subEvadeHunterM: 280,
    /** AI: how far each side's boats range from their dock, how far they look for targets. */
    patrolRadiusM: 900,
    /** Fleets (and boats deployed at sea) start this far out from their dock; patrols centre this far out. */
    startOffshoreM: 1300,
    patrolStationM: 650,
    /** Beach assault: the defenders' fleet starts this far down the coast from the landing lanes. */
    assaultDefenderFleetM: 2300,
    engageRangeM: 900,
    gunRangeM: 700,
    torpedoAttackRangeM: 900,
    /** AI fleet per side: torpedo boats and submarines kept at sea, replaced after this delay. */
    aiPatrolBoats: 2,
    aiSubmarines: 1,
    aiDestroyers: 1,
    /** The enemy side keeps this many more of each at sea (user request: more enemy boats). */
    enemyExtra: { patrol: 3, submarine: 1, destroyer: 1 },
    /** Enemy surface ships: this share of their patrol legs run along the coast off the battle, about this far out, within ± span of its centre. */
    enemyCoastPatrol: { share: 0.7, offshoreM: 480, spanM: 700 },
    /** Destroyers: with nothing to fight at sea, the AI shells enemies ashore it can see within this range. */
    shoreBombardRangeM: 1500,
    /** Spread (deg) of a destroyer's main guns, and how often the AI picks a new shore target. */
    destroyerSpreadDeg: 0.35,
    shoreRetargetSec: 6,
    aiRespawnSec: 60,
    /** Board from the jetty or a friendly boat's side within this distance. */
    boardRadiusM: 9,
    /** Landing craft: unload when the water at the bow is this shallow or less. */
    beachDepthM: 1.2,
    /** Damage per km/h of closing speed when two boats collide (each). */
    rammingDamagePerKmh: 12,
    /** Sinking: how long a wreck takes to go under. */
    sinkSec: 14,
  },
  /** Rivers and ponds. */
  water: {
    /** Above this depth (m) you're swimming: no weapons, slow, tiring. */
    swimDepthM: 1.3,
    /** Wading slows you down to this fraction by this depth (and stops you sprinting). */
    wadeDepthM: 1.0,
    wadeSpeedMult: 0.45,
    swimSpeed: 1.4,
    /** Stamina drain while swimming; at zero you go under. */
    swimStaminaPerSec: 7,
    /** How deep the swimmer's body sits (m below the surface line). */
    swimSinkM: 1.3,
    /** Lying or crouching in water deeper than this puts your head under. */
    proneHeadM: 0.25,
    crouchHeadM: 0.85,
    breathSec: 12,
    breathRegenPerSec: 3,
    drownDps: 18,
    /** Tanks: ford up to this depth at a crawl; deeper they barely move. */
    tankFordM: 1.1,
    tankFordSpeedMult: 0.55,
    tankDeepSpeedMult: 0.15,
  },
  /** Concealment (sniper camouflage): multipliers on enemy detection range. */
  camouflage: {
    proneMult: 0.65,
    crouchMult: 0.85,
    faceWeight: 0.2,
    leavesWeight: 0.5,
    netWeight: 0.3,
    /** Full camouflage cuts detection range by this fraction. */
    maxCut: 0.6,
    /** Moving this fast (m/s) cancels concealment entirely. */
    movingFullSpeed: 4,
    shotRevealSec: 3,
    shotRevealMult: 0.9,
    /** Looking through a scope or binoculars: the glint gives you away (concealment floor). */
    glassRevealMult: 0.45,
    /** Face paint coverage that counts as a full job. */
    faceGoal: 0.7,
    /** Detection multiplier inside a bush: standing / crouched or prone. */
    bushStandMult: 0.85,
    bushLowMult: 0.55,
  },
  spotting: {
    intervalSec: 0.5,
    rangeM: 160,
    /** Spotted enemies stay on the minimap this long. */
    memorySec: 6,
    vehicleRangeMult: 2.5,
    tankExposedRangeMult: 1.3,
    minimapRadiusM: 180,
  },

  camera: {
    fovDeg: 75,
    thirdPersonOffset: { right: 0.8, up: 0.32, back: 2.6, sprintBack: 0.5 },
    /** Third-person aiming: closer over the shoulder, with only a light zoom (the full zoom is first person's). */
    thirdPersonAim: { right: 0.9, up: 0.2, back: 1.7, zoomFraction: 0.3 },
    /** Unlocked camera: how fast the soldier turns to face where he runs (rad/s). */
    freeTurnRadPerSec: 10,
    /** Tap Shift shorter than this (no movement key held during the press) to toggle shift lock. */
    shiftLockTapSec: 0.25,
    /** Turning shift lock back on, the soldier swings to the aim this many times his running turn rate. */
    lockSwingMult: 1.5,
    aimFovLerpPerSec: 14,
    pitchLimitDeg: 85,
  },

  dummies: {
    respawnSec: 3,
    /** Hostile targets jog back from their camp at this speed (m/s). */
    returnSpeed: 4.5,
    health: 100,
    strafeSpeed: 2.2,
    /** Hostile dummies: detection range, reaction and accuracy penalty. */
    hostileRangeM: 130,
    hostileExtraSpreadDeg: 1.6,
    hostileBurstPauseSec: [1.2, 2.6],
    hostileDamageMult: 0.6,
  },
} as const;

export type Balance = typeof BALANCE;
