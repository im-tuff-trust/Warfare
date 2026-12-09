# Combined Arms '44 — Game Design Document

> **Working title:** Combined Arms '44
> **Genre:** 3D combined-arms WWII action game (infantry squad command, tank combat, air combat)
> **Platform:** Web browser (desktop), deployed as a static site on **Vercel**
> **Audience for this doc:** Claude Code (and human contributors) building the game in this repository

---

## 0. Instructions for Claude Code

Read this whole document before writing code. Then:

1. **Build in the milestone order in [Section 13](#13-development-milestones).** Each milestone must be playable and deployable to Vercel before you start the next one.
2. **All game content is data-driven.** Nations, weapons, tanks, planes, modules and soldier roles live in typed data files under `src/data/`. Do not hard-code stats in gameplay systems.
3. **Keep it static.** No backend server. The game must work as `npm run build` → static files in `dist/` → deployed on Vercel. Save data goes in `localStorage`.
4. **Use placeholder art first.** Primitive shapes (boxes, cylinders) with distinct colors per nation are fine until Milestone 7. Gameplay comes first.
5. **Every tunable number goes in `src/config/balance.ts`** so it can be tweaked without touching systems.
6. **After each milestone:** run `npm run build`, `npm run typecheck`, `npm run test`, and fix all errors before committing.
7. If something in this document is ambiguous, choose the simplest option that fits the design pillars, and leave a `// DESIGN-NOTE:` comment explaining the choice.

---

## 1. Vision

A WWII battlefield where the player can fight as **infantry, tank crew, or pilot**, and move between those roles in a single battle. You lead a small squad on foot, command a tank you built yourself, or fly a customized aircraft from a rear airstrip. When your vehicle is lost, you **bail out** and keep fighting on foot.

### Design pillars

| Pillar | What it means |
|---|---|
| **Combined arms** | Infantry, tanks and planes all matter, and they affect each other on the same map. |
| **Command, not just shoot** | The player gives orders to a squad and can take over any soldier personally. |
| **Crew & component damage** | Hits disable specific abilities (minimap, reload speed, steering) instead of only reducing an HP bar. |
| **Your machine** | Tanks and planes are customized with weapons, armor and gear before the battle. |
| **Never out of the fight** | Bailing out from a tank or plane turns you into infantry instead of ending the round. |

### Playable nations

**Germany, USSR, United Kingdom, France, USA.** Every tank and aircraft for the chosen nation is **unlocked from the start**, with no grinding or unlock trees.

---

## 2. Core Game Loop

```
Main Menu
  └─ Choose Nation → Choose Map → Choose Enemy Nation (AI)
       └─ Loadout Screen
            ├─ Infantry squad: roles + weapons per soldier
            ├─ Tank garage: pick tank + modules
            └─ Hangar: pick plane + modules
       └─ Deploy Screen: choose spawn type
            ├─ Infantry (front-line spawn)
            ├─ Tank (vehicle depot spawn)
            ├─ Plane (rear airstrip spawn)
            └─ Paratrooper (drop from transport plane)
       └─ Battle
            ├─ Capture/hold objectives, destroy enemies
            ├─ Switch roles via bail-out / redeploy
            └─ Win: hold majority of objectives until timer ends OR enemy tickets reach 0
       └─ After-Action Report (kills, objectives, vehicles lost)
```

### Game mode (v1): **Skirmish vs AI**

- Two teams: player's nation vs an AI nation (any of the other four, or a mirror match).
- **Ticket system:** each team starts with 300 tickets. A soldier death costs 1, a tank loss costs 5, a plane loss costs 5.
- **Objectives:** 3–5 capture points. Holding more points than the enemy drains enemy tickets slowly.
- **Redeploy:** when the player dies (and has no squad members left to switch to), they return to the Deploy Screen after a 10-second respawn timer.

Multiplayer (added after v1 on request): **team PvP + AI** over peer-to-peer WebRTC. Vercel static hosting has no game server, so one player's browser hosts the authoritative battle and the free PeerJS service only introduces browsers by a five-letter room code (`src/net/`). Players split across the two sides, AI fills the ranks, and the real players vote on the map in the lobby. Clients move their own soldier locally and send its state and shots; the host decides hits, deaths, captures and tickets, and streams snapshots, effects and sounds at 20 Hz. Stage 1 covers remote infantry; remote players driving vehicles comes later. Clients get the host's weather and hour (rain, fog, dusk, night with flares) and see town houses come down when the host's do (`{t: "house"}`; the rubble heap is laid out locally, so it may differ a little from the host's).

Naval (added after v1 on request): Normandy has the Channel along its west edge, with a beach and a jetty for each side. Deploy as **Navy** to take a torpedo boat (torpedoes, autocannon, depth charges), a landing craft (your squad aboard: beach it and drop the ramp) or a submarine (periscope depth or deep, where guns can't reach; torpedoes; deck gun). Destroyers (several turrets that fire in turn, a torpedo launcher, depth charges and sonar, AA guns) hunt submarines, fight ships and shell enemies ashore. Boats start far out at sea. Boats are faster than the real thing (user requests, `BALANCE.naval.speedMult` by kind): torpedo boats and destroyers ×1.6, landing craft ×10, submarines ×16. At the helm you drive like a car: hold **W** to go ahead, **S** to go astern (let go and she slows to a stop), **A/D** to steer. Hold **Shift** for the gun sight: the guns follow the mouse and stay laid on that bearing when you let go; LMB fires. Submerged, the camera goes under water: you see your own boat and the hulls of the boats overhead against the bright surface, and nothing else. Each side also keeps AI torpedo boats, a submarine and a destroyer at sea (the enemy keeps more: `BALANCE.naval.enemyExtra`, three more torpedo boats, a submarine and a destroyer). Most enemy surface ships patrol the coast off the battle, 400–900 m out where you can see them from the beach, and their destroyers shell what they can see ashore; half the enemy fleet starts there (`BALANCE.naval.enemyCoastPatrol`). Boats are animated: flags wave, radars turn, screws spin, bow waves and foam wakes grow with speed and funnels smoke. Crews and landing-craft troops are posed soldier figures. Planes move their ailerons, elevators, rudders and flaps with the controls and retract their gear. Each side also keeps spare boats at its jetty for anyone to take (E). Each nation has two types of most kinds (e.g. PT boat Elco or Higgins, Gato or Balao, Fletcher or Gleaves), picked under the kind in the Navy menu; helicopters likewise have two types per nation. Data in `src/data/boats.ts`, tunables in `BALANCE.naval`, systems in `src/systems/boat.ts` and `src/systems/navy.ts`.

Beach assault (Normandy): Germany holds the Atlantic Wall — concrete bunkers with firing slits, machine-gun nests, sandbagged trenches and steel hedgehogs on the sand — and the other side comes ashore. Every attacking infantryman, the player's squad and every reinforcement included, starts in a landing craft far out at sea; the craft run in, beach and drop their ramps, escorted by their side's warships (the defenders' fleet comes up from down the coast). Its armour comes from the sea too (user request: in Normandy only the attackers' infantry and tanks start at sea): each tank, the player's included, rides in the well of a landing craft of its own (the nation's biggest, e.g. an LCM), which sails with the first wave, beaches in a cleared lane and drops its ramp; the tank drives off and pushes up to the beach exits. Aboard, its turret and guns still work. If the craft is sunk, the tank goes down with it, and replacement tanks come in by sea the same way. Pilots, paratroopers, glider troops, helicopter crews, snipers and sailors deploy as on any map, and their squad's replacements come up from the camp rather than by landing craft. Ramming damage between boats goes by their real-life closing speed, so the sped-up craft don't stave each other in while forming up. If you play Germany, you defend from behind the bunkers. Map data in `scripts/gen-normandy.mjs` (`assault`, `npcs[].side`), system in `src/systems/beachAssault.ts`, tunables in `BALANCE.beachAssault`.

Friendly fire is on (`BALANCE.battle.friendlyFire`): your rounds, shells and torpedoes hurt your own side. AI soldiers, tank crews and captains hold fire when a friendly is in the line, deck gunners won't shoot through their own men, and destroyers don't shell targets with friendly troops close by.

---

### Game modes

Pick one at the top of the main menu's first page (`src/systems/missions.ts`, `BALANCE.missions`).

| Mode | What you do |
|---|---|
| **Battle** | The standard battle: objectives and tickets |
| **Defend the airfield** | Your squad starts among the planes at our airbase. Five waves of enemy paratroopers drop around it, about 70 s apart, with more transports each wave. You lose if 6 or more enemies at the field outnumber its defenders for 25 s. You win when the last wave is beaten, or still holding 2 minutes after it lands. |
| **Bomber escort** | You fly a fighter: the hangar's choice, or the nation's first fighter if that's a bomber. Our bombers set off 40 s in and head for the enemy supply dumps, and three waves of enemy fighters come for them. You win when the bombs are away and at least one bomber turns for home. You lose if they're all shot down. |
| **Bomber escort, in a bomber** | Pick the B-17 in the hangar and you ride in the formation instead of escorting it. When the raid sets off, your bomber joins the next slot in the V and keeps station on autopilot, with you on the top turret. `1`–`6` / `V` change station; the bombsight station drops your stick. |
| **Campaign** | Three battles in order: Normandy (over the beaches, overcast), France (the breakout, at dusk) and the Ardennes (the winter forest, in fog). |

A status line under the battle bar shows the mission's state: the wave and countdown, enemy paratroopers left and how close the field is to being overrun, or the bombers alive and their distance from you.

**Campaign rules** (`src/systems/campaign.ts`, `src/data/campaign.ts`, `BALANCE.campaign`):
- You deploy however you picked in the menu (infantry, tank, plane, helicopter, paratroopers, glider, sniper or navy); on Normandy only infantry and tanks come in by landing craft. A sea choice on a map without a sea goes in on foot.
- Win a battle to move on. Lose and you fight the same battle again, weaker.
- Losses carry over. Every man of your squad killed costs a slot in the next battle, down to 2. Each victory brings one replacement.
- Every man your side has lost trims its starting tickets by 0.4%, down to half.
- Progress, kills and medals are kept in the browser. The campaign card on the menu shows where you are, and you can start it over.

### Medals

The After-Action Report awards medals for what you did, each drawn as a ribbon bar (`src/data/medals.ts`). They are invented, generic awards: no real decorations and no emblems. The report also lists your squad's losses and any aircraft shot down, vehicles destroyed, buildings brought down and wounded patched up. In the campaign, it says where the campaign stands next.

| Medal | For |
|---|---|
| Cross of Valour | 15 kills in a victory |
| Marksman's Badge | 5 headshots at 40% accuracy or better |
| Wound Stripe | wounded and patched up |
| Lifesaver's Clasp | patching up 2 wounded |
| Air Ace Wings | 5 aircraft shot down |
| Armour Breaker | 3 vehicles destroyed |
| Sapper's Bar | 2 buildings brought down |
| Order of the Broken Staff | killing the enemy general yourself |
| Unbroken Squad | a victory without losing a man |
| Airfield Defence Clasp | winning Defend the airfield |
| Escort Wings | winning Bomber escort |
| Search and Rescue Wings | picking up 3 downed airmen by helicopter |
| Campaign Star | finishing the campaign |

## 3. Infantry

### 3.1 The squad

- The player is the **squad commander** and leads **up to 5 soldiers** (squad size = commander + 5, configurable as `SQUAD_MAX_MEMBERS = 5`).
- Squad members are AI-controlled unless the player takes control of one.
- **Soldier switching:** the player can take direct control of **any living squad member** at any time:
  - `1`–`6` keys jump to a specific soldier (1 = commander).
  - `Tab` opens a squad wheel showing each soldier's role, weapon and health.
  - When the player leaves a soldier, that soldier goes back to AI and follows the last squad order.
  - If the soldier the player controls dies, control moves automatically to the nearest living squad member. If the commander dies, the next soldier the player picks becomes the new commander.

### 3.2 Squad orders

Orders are issued with a radial menu (hold `Q`) or hotkeys. They apply to the whole squad, or to one soldier if one is targeted (aim at the soldier and press `Q`).

| Order | Key | Behavior |
|---|---|---|
| **Take Cover** | `F1` | Each soldier finds the nearest cover point (walls, sandbags, craters, wrecks) within 15 m that faces the known threat, then crouches/goes prone. |
| **Hold Position** | `F2` | Soldiers stay at their current spot (or at the point where the player aims) and only engage enemies in range. They do not chase. |
| **Fire** | `F3` | Soldiers open fire on the target the player aims at (enemy, vehicle, or area for suppressive fire). Without a target, they fire at will. |
| **Follow** | `F4` | Soldiers form a loose wedge around the controlled character and move with them. This is the default order. |
| **Rush** | `F5` | Soldiers sprint to the aimed position, ignoring cover, firing on the move. Fast but dangerous. |

Order feedback: a short voice line/text callout ("Taking cover!") and a marker on the ground or target.

### 3.3 Soldier roles

The player picks a **role** for each soldier on the Loadout Screen. Each role also gets a **fire mode choice: Automatic or Semi-automatic**, set per soldier. AI soldiers carry their role's signature weapon (`aiFireModes` in `src/data/roles.ts`): machine gunners the LMG (one in three the semi-auto rifle and anti-tank launcher instead), light troops the SMG, recon the scoped rifle, regulars a mix of rifle and assault rifle/SMG.

| Role | Purpose | Stats & abilities | Weapon options |
|---|---|---|---|
| **Recon** | Scouting and long-range fire | Spots enemies at 1.5× distance; spotted enemies appear on the minimap for the whole team. Has binoculars (`B`). Lower health. | Semi: scoped semi-auto rifle · Auto: SMG |
| **Heavy** | Suppression and anti-tank | Slow movement. Carries an anti-tank weapon (bazooka/Panzerschreck/PIAT etc.) as a secondary. Suppression effect on enemies is stronger. | Semi: semi-auto rifle + AT launcher · Auto: light machine gun + AT grenades |
| **Light** | Fast assault and flanking | Fastest movement and sprint, longer stamina. Lowest armor. Carries extra grenades. | Semi: semi-auto carbine · Auto: SMG |
| **Regular** | All-rounder line infantry | Balanced stats. Carries 2 grenades and 1 smoke grenade. | Semi: semi-auto rifle · Auto: SMG or assault rifle |

### 3.4 Infantry weapons by nation

These are data entries in `src/data/weapons.ts`. Where a nation had no standard-issue semi-auto rifle in the role, the closest historical option is used and noted.

| Nation | Semi-auto rifle | Automatic (SMG/AR) | Light MG (Heavy, auto) | Anti-tank (Heavy) | Pistol |
|---|---|---|---|---|---|
| Germany | Gewehr 43 | MP 40 / StG 44 | MG 42 | Panzerschreck | Walther P38 |
| USSR | SVT-40 | PPSh-41 | DP-28 | PTRD anti-tank rifle | TT-33 |
| UK | Lee-Enfield No. 4 *(fast bolt, treated as "semi" for balance)* | Sten Mk II | Bren | PIAT | Enfield No. 2 |
| France | RSC Mle 1917 | MAS-38 | FM 24/29 | Rifle grenade launcher (VB) | MAS 1935 |
| USA | M1 Garand / M1 Carbine | M1 Thompson | BAR M1918 | M1 Bazooka | M1911 |

Each nation's weapons are modelled after the real thing (render/weaponModels.ts, added on request): the Garand's handguards, the Lee-Enfield's box magazine and bolt knob, the PPSh's drum, the Sten's side magazine, the MG 42's perforated jacket, the DP-28's pan, the Bren's curved top magazine, the Panzerschreck's shield, the PTRD's two-metre barrel… Two shared vertex-coloured materials (wood, metal), so a weapon is two draw calls.

Weapon stats (per entry): damage, rate of fire, magazine size, reload time, effective range, spread (hip / aimed), recoil, suppression value.

### 3.5 Infantry controls

| Action | Input |
|---|---|
| Move / sprint | `WASD` / `Shift` |
| Crouch / prone | `C` / `Z` |
| Aim / fire | Right mouse / left mouse |
| Reload | `R` |
| Grenade / smoke | `G` / `T` |
| Radio: choose / call fire support | `J` / `K` |
| Photo mode (save a picture with `Enter`) | `O` |
| Take a fallen soldier's weapon | `E` (standing over the body) |
| Walk around inside your vehicle | `I` |
| Switch weapon | `Mouse wheel` |
| Interact / enter vehicle | `E` |
| Squad order wheel | Hold `Q` |
| Switch soldier | `1`–`6`, `Tab` for wheel |
| Third-person ↔ first-person | `V` |
| Shift lock on / off (third person) | `L`, or a quick tap of `Shift` with no movement key held |

**Grenades** (added on request): `G` throws a frag grenade (an anti-tank grenade if that's all you carry), `T` a smoke grenade, along your aim and a little up (prone: only a short lob). How many you carry comes from your role (Regular 2 frag + 1 smoke, Light 4, Heavy AT grenades, …). Frags bounce and roll and go off after 4 s: deadly within a few metres, but a wall, bank or hull between you and the blast takes most of it. Smoke grenades make a screen that blocks sight. AT grenades go off on impact and punch armour (each nation its own: Stielhandgranate, Mills bomb, Mk 2, F-1, RPG-43, Gammon bomb…). AI soldiers lob frags at enemies 10–30 m away, never near their own men. Data in `src/data/grenades.ts`, tunables in `BALANCE.grenades`. *Single-player and host only for now: clients in a multiplayer game see the blasts but can't throw.*

### 3.6 Damage model (infantry)

- Hit zones: head (instant kill), torso, limbs. Leg hits slow movement. Arm hits increase weapon sway.
- **Suppression:** incoming fire near a soldier blurs the screen edges and increases spread. AI soldiers under heavy suppression go to cover by themselves.
- No health regeneration. Each squad has 1 medkit per soldier (`H`) that heals 50%.

---

## 4. Tanks

### 4.1 Tank roster (all available at start)

| Nation | Light / Medium | Heavy / Other |
|---|---|---|
| Germany | Panzer II Ausf. F, Panzer III Ausf. J, Panzer IV Ausf. H, Panther Ausf. G | Tiger I, Tiger II, StuG III Ausf. G, Jagdpanzer IV/70 |
| USSR | T-70, T-34/76, T-34-85 | KV-1, IS-2, SU-100, ISU-152 |
| UK | Cromwell, Comet I, Sherman Firefly, Matilda II | Churchill Mk VII, Achilles |
| France | Renault R35, Hotchkiss H39, FCM 36, Somua S35, Char D2 | Char B1 bis |
| USA | M5A1 Stuart, M24 Chaffee, M4A3 Sherman, M4A3E8 Sherman | M26 Pershing, M10 Wolverine, M18 Hellcat |

Each tank data entry: hull and turret armor (front/side/rear in mm), main gun (caliber, penetration, reload), top speed, turret traverse speed, crew positions, base module slots, minimap/radio availability.

### 4.2 Tank customization (Garage)

Each tank has a number of **module slots** (light tanks: 3, medium: 4, heavy: 5). Every module adds **weight**, which lowers top speed and acceleration.

| Module category | Examples | Effect |
|---|---|---|
| **Armor** | Extra track links, sandbags, spaced armor plates, side skirts (Schürzen), concrete on hull | + armor on a facing, + weight |
| **Machine guns** | Pintle-mounted MG on the commander hatch, coaxial MG upgrade, extra hull MG | Extra anti-infantry weapon. Pintle MG can only be used with the commander hatch open. |
| **Rockets ("bazookas")** | Side-mounted rocket rails, Calliope-style rocket rack (USA), Panzerschreck mount | Limited-ammo, high-damage launchers fired from the gunner position |
| **Main gun** | Alternate gun variant (e.g. short ↔ long barrel), extra ammo racks, HE / AP / APCR ammo mix | Changes penetration, reload, ammo count |
| **Utility** | Smoke dischargers, better optics (zoom range), improved radio (bigger minimap range), fire extinguisher, spare parts kit (field repair of tracks) | Various |

The tank's 3D model shows installed modules (even as simple placeholder shapes). Loadouts can be saved per tank in `localStorage`.

### 4.3 Commander views

The player plays as the **tank commander**. There are two commander modes plus the gunner sight:

#### A) Commander View (hatch open, "turned out")

- Third-person/over-the-hatch camera with **full 360° view** of the battlefield.
- Full minimap and target spotting.
- Can fire the **pintle MG** if one is installed.
- **Risk:** the commander's head and torso are exposed. Infantry fire, shrapnel, and aircraft strafing can wound or kill the commander.

#### B) Gunner Sight (`Shift`, from either mode)

- Hold or toggle `Shift` to switch to the **gunner's sight**: a zoomed-in reticle view (2.5× to 5× based on optics) with a range scale.
- This is the view used to **aim and fire the main gun** accurately.
- If the commander is turned out when entering gunner sight, the commander **stays exposed** while you aim.

#### C) Inside View (hatch closed, "buttoned up") — toggle with `X`

- The commander is **protected** from small-arms fire.
- Visibility is limited to **vision slots / periscopes**: the screen shows a narrow, framed view through the slit, and the player can cycle between slots (front, left, right, rear) with the mouse or `A`/`D`.
- No 360° camera. The minimap still works (if the radio operator is alive), but enemy spotting range drops by 60%.
- The main gun can still be fired, using `Shift` for the gunner sight.

Switching between turned-out and buttoned-up takes ~1 second (hatch animation), during which the commander is still exposed.

### 4.4 Crew & component damage

Tanks do not use a single HP bar. A shell hit is traced through the tank, and every **crew member** and **component** it passes through takes damage. A knocked-out crew member's role is lost (or performed badly) until the end of the life of the tank.

| Hit position | Effect when knocked out |
|---|---|
| **Commander** | Only if exposed or the shell hits the turret: the player is wounded/killed. If killed, the player is moved to the next crew member and loses Commander View (buttoned-up only). |
| **Gunner** | Turret traverse at 40%, aim sway added, gunner sight zoom reduced. |
| **Loader** | Main gun **reload time ×2.5** (another crewman reloads slowly). |
| **Driver** | Top speed at 30%, slow steering. If both driver and radio operator are out, the tank is immobile. |
| **Radio operator / hull MG gunner** | **Minimap disabled**: no enemy markers from team spotting, no squad/ally positions. Hull MG cannot fire. |
| **Engine** | Speed drops; may catch fire. Fire spreads to crew if not extinguished. |
| **Tracks** | Immobilized on that side until repaired (spare parts kit = 15 s repair). |
| **Ammo rack** | Chance of catastrophic explosion (tank destroyed, crew killed). |
| **Fuel tank** | Fire. |
| **Turret ring** | Turret jammed: cannot traverse. |
| **Gun barrel / breech** | Main gun cannot fire. |

The HUD shows a **crew & damage panel**: a top-down tank silhouette with each crew seat and component colored green / yellow / red / black.

Penetration math: compare shell penetration (adjusted for distance) vs. effective armor thickness (`thickness / cos(impact angle)`). Ricochet if the angle is above ~70°. Keep formulas in `src/systems/ballistics.ts` with unit tests.

### 4.5 Bail out

- Press and hold `B` for 1.5 s to **bail out**. The tank is abandoned (it stays on the map and can be destroyed or re-entered by friendly soldiers).
- The player and all surviving crew exit as **infantry**:
  - The crew becomes a squad the player commands (same order system as Section 3).
  - All crew are armed with their nation's **semi-auto rifle** (or pistol, if the nation's data says so).
  - **Exception:** one crew member (the player chooses which, or the player by default) can **dismount the tank's machine gun** (hull/coax/pintle MG) and carry it as a light MG with the remaining belts.
- Crew who were knocked out inside the tank do not bail.

### 4.6 Tank controls

| Action | Input |
|---|---|
| Drive | `W/S` throttle, `A/D` steer |
| Turret aim | Mouse |
| Fire main gun / MG | Left mouse / Right mouse (or `Space` for coax/hull MG) |
| Gunner sight | `Shift` |
| Hatch open/close | `X` |
| Cycle vision slots (inside) | `A/D` while aiming, or mouse |
| Switch ammo type | `1` AP / `2` HE / `3` special |
| Smoke dischargers | `G` |
| Repair (if kit) | Hold `F` |
| Bail out | Hold `B` |

---

## 5. Aircraft

### 5.1 Aircraft roster (all available at start)

| Nation | Fighter | Ground attack / Bomber | Ramming | Transport (paratroopers) |
|---|---|---|---|---|
| Germany | Bf 109 G, Fw 190 A, Ta 152 H | Ju 87 Stuka, Hs 129 B | Fw 190 A-8/R8 Sturmbock | Ju 52 |
| USSR | Yak-9, La-5, Yak-3 | Il-2 Sturmovik, Pe-2 | I-16 (taran) | Li-2 |
| UK | Spitfire Mk IX, Hurricane Mk II, Tempest V | Hawker Typhoon, Mosquito FB.VI | Hurricane Mk I (reinforced) | C-47 Dakota |
| France | Dewoitine D.520, Morane-Saulnier MS.406, Curtiss H-75A | Bloch MB.152, Breguet 693, Loire-Nieuport LN.411 | Arsenal VG.33 (renforcé) | Bloch MB.220 *(stand-in)* |
| USA | P-51D Mustang, F6F Hellcat, P-40N Warhawk | P-47D Thunderbolt, P-38 Lightning, F4U-1D Corsair, **B-17G Flying Fortress** (heavy bomber) | P-39Q Airacobra (ram) | C-47 Skytrain |

**Ramming planes** (their own role, user request): an armoured nose that **destroys any aircraft it flies into** outright, plane or helicopter, whatever the speeds; it flies on with light damage. Two rammers meeting: the slower one goes down. Other collisions: the slower aircraft loses.

Transports are AI-flown in v1 (used for the paratrooper spawn). The player flies fighters, ground-attack planes and the B-17.

**B-17G Flying Fortress** (user request): a four-engined heavy bomber, built about 1.2× real size so it dwarfs the fighters (38 m span). It has a **five-man crew**: the pilot (you), the bombardier on the chin turret, the flight engineer in the top turret, the **ball turret gunner** slung under the belly, and the tail gunner. Each gunner is a figure at his gun and turns with his turret. The gunners fight on their own: each picks the nearest enemy aircraft inside his arc, swings onto it and fires twin .50s in bursts (`BALANCE.bomber`). The **bomb bay holds 50 bombs** (250 lb). Hold `Space` and the doors swing open and the bombs go down in a stick, one every 0.14 s, until you let go. The doors close a moment later. It has no forward guns and no hardpoints, and the AI does not fly it.

**Bomber raids** (`src/ai/bomberRaid.ts`, `BALANCE.raid`): every few minutes each side sends three bombers in a V with a two‑fighter escort against the other side's supply dumps. The Americans send B‑17s; other nations send their heaviest twin‑engined bomb carriers.
- The formation flies straight and level at 800 m, with the wingmen holding their slots off the leader.
- Each bomber works out where its bombs would land and drops a stick as that point crosses the target. Then the formation turns for home.
- The escorts weave round the formation and go after enemy fighters. They make no ground attacks.
- The feed announces raids going in and enemy bombers inbound.

**Heavy flak** (`src/systems/heavyFlak.ts`): batteries of big guns in sandbagged pits by each runway and among each side's dumps. They fire time‑fused shells at enemy aircraft above 140 m, aimed ahead of them with some scatter, and the shells burst in black puffs. Shrapnel hits anything within 26 m. Heavy airframes shrug off more of it, and all aircraft heavier than 9 t take reduced damage generally (`BALANCE.air.toughRefKg`).

**Engine‑by‑engine damage:** twin‑ and four‑engined aircraft track each engine separately. Engine hits and some wing hits land on a particular engine. A damaged engine runs rough and smokes; a dead one stops its propeller, trails smoke and loses its share of the power. Engines out on one side pull that wing down.

**Bailing out:** when a multi‑crew aircraft goes out of control or is shot down in the air, its crew jump one after another, free‑fall a moment and drift down under white canopies.

**Commandeering enemy aircraft** (user request): walk up to an empty enemy plane standing on the ground and press `E` (the prompt reads "E — commandeer enemy plane"). That works on planes waiting on the runway at the enemy airbase, and on the two parked on the enemy service pad (`BALANCE.airbase.parkedEnemy`). The pilot is turned out, the plane changes sides and it's yours to fly; it keeps its enemy markings. The enemy doesn't get it back, and its AI won't use it again.

**Crew stations:** in the B-17, `1` is the pilot's seat, `2`–`5` put you on the chin, top, ball or tail guns, and `6` is the **bombsight** (`V` steps to the next). On the bombsight you look down from the nose at where the bombs would land; `A`/`D` steer the autopilot onto the target, hold `Space` as the target meets the cross, and the wheel zooms. On a gun the camera is at the turret (inside the ball, looking out between the barrels) and the mouse aims it, `LMB` fires, and the bomber holds the heading and height it had when you left the controls. That gunner's figure steps aside while you're there.

**Airfields** (user request: lots of aircraft, a real airfield): each runway is dressed for its own side's nation (`src/render/airfield.ts`):
- **Ground:** a parallel taxiway with link roads and threshold markings.
- **Flight line:** concrete hardstands in U‑shaped earth revetments, with the side's fighters and attack planes parked nose‑out.
- **Heavy hardstands:** across the runway, for bombers and transports (B‑17s on the American side).
- **Hangars:** two arched hangars by the pad, each with an aircraft inside.
- **Buildings and kit:** a control tower, fuel bowsers, bomb trolleys, fuel drum stacks, sandbagged flak pits and crew tents.
- **Ground crew:** figures standing about the aircraft.

Parked aircraft are the real plane models, baked into one mesh per material. The rest of the dressing is merged by material, so it costs few draw calls. Counts are in `BALANCE.airfield`.

### 5.2 Aircraft customization (Hangar)

Planes have **hardpoints** (fighters 2–3, attackers 4–6). Every item adds weight, which lowers speed, climb rate and turn rate.

| Category | Examples | Effect |
|---|---|---|
| **Machine guns / cannons** | Extra wing MGs, 20 mm cannon pods, gun pods | More forward firepower |
| **Rockets ("bazookas")** | Rocket rails (e.g. RP-3, M8, RS-82), underwing anti-tank rocket tubes | Unguided rockets for ground attack |
| **Bombs** | 50 / 250 / 500 kg (or 100 / 500 / 1000 lb) bombs | Ground attack; drop with `Space` |
| **Armor** | Cockpit armor plate, engine armor | Survive ground fire, + weight |
| **Utility** | Drop tank (more fuel), better gunsight, smoke marker | Various |

### 5.3 Flight flow

1. **Spawn at the airstrip**, which is **far behind the front line** (2–3 km away). The player spawns **on foot** next to their plane.
2. Walk to the plane and press `E` to **get in**.
3. **Takeoff:** throttle up, roll down the runway, pull up at takeoff speed.
4. Fly to the battlefield, attack ground and air targets.
5. **Land back at the airstrip** to:
   - **Repair all damage** (takes ~10 s while stopped on the repair zone),
   - **Rearm** weapons, bombs and rockets,
   - **Refuel**,
   - Optionally change loadout in the hangar.
6. Landing too fast or at a bad angle damages or destroys the plane.

### 5.4 Flight model

- **Arcade-leaning, simplified physics** (not a full sim): lift based on airspeed and angle of attack, drag, gravity, engine thrust, and stall below a minimum speed.
- Two control schemes (setting): **Mouse aim** (plane steers toward the cursor — default) and **Direct** (keyboard/mouse controls pitch/roll/yaw directly).
- Fuel is limited; when fuel runs out the engine stops and the plane glides.

### 5.5 Aircraft damage

Component damage, like tanks:

| Component | Effect |
|---|---|
| Engine | Less power → oil leak → fire → engine stops |
| Wings | Less lift, roll pulls to one side; a wing can be torn off (plane lost) |
| Tail / control surfaces | Reduced pitch/yaw control |
| Fuel tank | Leak (lose fuel) or fire |
| Pilot | Blurred/red vision; if killed, plane is lost |
| Landing gear | Cannot land normally (belly landing damages the plane) |
| Weapons | Individual guns/hardpoints disabled |

**Vehicle interiors** (added on request): in any vehicle, `I` gets you out of your seat to walk around inside it (WASD, Shift to hurry, C to crouch, mouse to look); `I` again puts you back. You move with the vehicle as it drives, flies, rolls or dives, and the vehicle's controls are idle while you're up. Every type has its own: a tank's fighting compartment (driver's and radio operator's seats, the breech, ammunition racks, the turret basket), a submarine's torpedo room, control room and engine room, a destroyer's magazine, mess and boiler/engine rooms, a patrol boat's quarters, chart room and engines, a landing craft's open well, a helicopter cabin, a transport's or glider's cabin with its benches. Single-seat fighters and attackers have no room to walk: you shift and lean about in the cockpit. Built in `src/render/interiors.ts`, movement in `src/systems/interiorWalk.ts`.

**Incendiary rounds** (the Spitfire's de Wilde ammunition, added on request): hits can set a plane's fuel tank or engine alight (and, less often, the rest of it), set boats burning (the fire eats the hull until it burns out; diving puts it out), now and then light a tank's engine deck, and set soldiers on fire (they burn for a few seconds; wading into water puts it out; the kill goes to the shooter). Rounds into the ground start small fires that burn whoever stands in them. Chances in `BALANCE.incendiary`.

### 5.6 Bail out (parachute)

- Hold `B` to **bail out**: the pilot jumps out, then presses `Space` to **open the parachute** (it opens automatically below 150 m).
- On landing the player **functions as infantry** with only their nation's **pistol** (no squad). They can pick up weapons from fallen soldiers, join a friendly squad, or redeploy.
- Abandoned planes crash and explode.

### 5.7 Aircraft controls

| Action | Input |
|---|---|
| Pitch / roll (mouse aim) | Mouse |
| Throttle up/down | `W` / `S` |
| Yaw (rudder) | `A` / `D` |
| Fire guns | Left mouse |
| Fire rockets | Right mouse |
| Drop bomb | `Space` |
| Landing gear | `G` |
| Flaps | `F` |
| Free-look | Hold `C` |
| Bail out | Hold `B` |
| Zoom the view out / in | Mouse wheel or `-` / `=` (chase distance ×0.35–×4; on a turret, sight magnification up to ×4) |
| B-17: bomb stick | Hold `Space` |
| B-17: crew station | `1` pilot · `2`–`5` chin / top / ball / tail guns · `6` bombsight · `V` next |

---

## 6. Paratroopers

Paratroopers work in two ways:

### 6.1 Player paratrooper spawn

- On the Deploy Screen, choose **Paratrooper**. The player and their squad ride in an AI-flown transport (Ju 52 / Li-2 / C-47 / etc.).
- The player chooses a **drop zone** on the map before deploying (it must not be right on an enemy objective).
- Over the drop zone, a green light comes on and the player presses `Space` to jump; the squad jumps after them.
- **Steerable parachutes:** `WASD` steers during descent. Landing in water or trees hurts or kills the soldier.
- Paratroopers use the normal squad roles and loadouts. The squad may be **scattered** on landing (random spread) and must regroup with the Follow order.
- Transports can be shot down by enemy fighters and anti-aircraft fire before the drop (anyone still inside dies).

### 6.2 AI paratrooper events

- Both teams can launch **airborne assaults** during a battle (AI director decides, roughly every 4–6 minutes, more often if a team is losing).
- A transport flight crosses the map, and AI paratroopers land behind the lines and attack the nearest objective.
- The player gets a warning ("Enemy paratroopers sighted to the north!") and can shoot down transports with fighters or AA.

---

## 7. Nations & Visual Identity

| Nation | Uniform color (placeholder) | Vehicle base color | Marking |
|---|---|---|---|
| Germany | Field grey | Dunkelgelb (dark yellow) | Balkenkreuz (cross) |
| USSR | Khaki brown | 4BO green | Red star |
| UK | Khaki | Olive drab / SCC 15 | Roundel / white star on tanks late-war |
| France | Mustard khaki | Three-tone camo | Tricolour roundel |
| USA | Olive drab | Olive drab | White star |

**Content rule:** use only military markings (Balkenkreuz, stars, roundels). **No swastikas or Nazi party symbols** anywhere in the game (UI, models, flags, decals). Germany's in-game flag/icon is the Balkenkreuz.

Each nation has: voice callout set (text is fine for v1), weapon list, tank list, plane list, uniforms, and menu theme color.

### Soldier bodies

Every soldier is **one continuous skinned mesh**, not a stack of capsules and spheres (`src/render/sdfBody.ts`). The body is modelled as a smooth signed-distance sculpture (hips, jacket skirt, chest, shoulders, sleeves, hands with fingers and thumb, thighs, calves, boots) with a separately finer head (skull, jaw, cheekbones, brow ridge, nose, lips, ears, eye sockets with eyeballs that have iris and pupil). It is polygonised once with marching cubes and skinned to the existing rig, so walking, sprinting, aiming, crouching, crawling, throwing and dying all bend the one surface at the joints. Colours are painted per vertex (uniform or camouflage smock, trousers, puttees/gaiters/jackboots, skin tone, hair, eyebrows, lips, eye colour; face paint repaints the skin) with baked cavity shading. Helmets, webbing, packs and weapons stay separate pieces on the rig.

Two detail levels share one skeleton: the fine body (about 41k triangles) within `BALANCE.render.soldierDetailM` (25 m, scaled by zoom), a coarse one (about 12k) beyond, and the existing far stand-ins past `soldierLodM`. The shapes are built once on first use and cached per outfit. Boat crews bake the coarse body on the CPU into their single static mesh.

**Faces and hand signals.** Soldiers blink every few seconds. Their mouths open and work when they shout: callouts, the general's orders, sometimes when they open fire. The squad leader (you) signals each order: a wave forward for rush and follow, a point for fire, a raised hand for hold. Your general leans over his map and points at it, and returns your salute when you report to him. During a gesture the weapon hangs in the left hand (`SoldierModel.gesture`: point, pointDown, wave, salute, halt).

**Helmets and weapons.** A killed soldier's helmet comes off about half the time (`BALANCE.soldierLife`) and bounces away across the ground. Stand over a body carrying a different weapon and press `E` ("E — take the …") to swap yours for it. You get its magazine and reserve as they are, and the body keeps yours.

### Wounded and medics

A killing hit that isn't to the head, and isn't a blast big enough to tear him apart, leaves a soldier **down** 40% of the time instead (`BALANCE.wounded`). This applies to both sides, including you. A downed man lies prone and can only crawl. He can't shoot. He calls "Medic!" every few seconds (squad mates call it out on your HUD), and he bleeds out after 45 s.

Any friend who stays within 2 m of him for 4 s patches him up, and he gets back up with 35% health. That includes you: the HUD counts the patching down. The nearest AI soldier of his garrison runs over to help. Shoot a downed man again and he dies. The AI doesn't waste rounds on the helpless while others are fighting.

---

## 8. Maps

### v1 map: **"Normandy Bocage"** (start with this one)

- Size: ~4 km × 4 km total area, with a **1.5 km × 1.5 km main combat zone**.
- Each team has a **main base** (infantry spawn + tank depot) on opposite edges of the combat zone.
- Each team has an **airstrip** 1–1.5 km behind its main base, outside the combat zone.
- Terrain: fields with hedgerows, a small village (5–10 buildings, some enterable), a river with 2 bridges, a forest, roads.
- 4 capture points: Village Church, Crossroads, Bridge, Farmhouse.

### More maps (added after v1 on request)

The player picks the map before each single-player battle (no bot vote; in a multiplayer lobby the real players still vote). Each map has a **climate** (`climate` in its map.json, colours in `src/data/climates.ts`): the ground, grass, tree and bush colours, the hills (with a snow line), the sky haze, fog and light.

- **Ardennes Winter** (winter): snow and dense pine forest, the crossroads village of Sainte-Odile, a sawmill, a foxhole line with log bunkers, felled trees across the tracks, the Ourthe bridge. No sea.
- **Tobruk Coast** (desert): a harbour town on the Mediterranean with a stone mole and a sunken freighter, Fort Pilastrino, a sandbagged supply dump and a ridge post under the escarpment. Both navies offshore.
- **Narvik Fjord** (Nordic): a fishing quay on the fjord, the ore railway yard, a farm and a church knoll, with pine woods climbing into snow-capped mountains. Both navies in the fjord.

- **Eastern Front Steppe** (steppe): open grass and wheat for long-range tank fights. Shelterbelts of trees are the only cover for a hull; there's a kolkhoz, a grain elevator, a railway halt, an anti-tank ditch with dragon's teeth, the Mius and burial mounds for the snipers.
- **France 1940 Countryside** (temperate): roads lined with poplars, a canal with a lock and three bridges, a château in its walled park, a watermill with an orchard, the Chemin des Dames ridge.

They are generated by `scripts/gen-maps.mjs` (`node scripts/gen-maps.mjs`); `tests/maps.test.ts` checks every map (camps and objectives on flat dry ground, docks on the coast, runways clear).

Map data: heightmap + object placement JSON in `public/maps/<mapId>/`. Each map defines spawn points, airstrips, capture points, cover points, and AI navigation data.

---

## 9. AI

| AI type | Behavior |
|---|---|
| **Squad member (friendly)** | Follows the active order (Section 3.2). Uses cover points, engages visible enemies, reacts to suppression, reloads in cover. |
| **Enemy infantry squads** | Squad leader picks an objective; squad moves with bounding overwatch (half move, half cover). Throws grenades at enemies behind cover. Heavy soldiers target tanks with AT weapons. |
| **Enemy tanks** | Move between objectives along roads and open ground, stop to fire, prefer facing the front armor toward threats, retreat when badly damaged. |
| **Enemy planes** | Fighters: chase the nearest enemy plane. Attackers: dive on tanks and infantry groups, then climb away. Return to the airstrip when out of ammo. |
| **AA guns** | Self-propelled AA (Wirbelwind, ZSU-37, Crusader AA, S35 DCA, M19) cover each camp and airbase: they lead aircraft and fire proximity/time-fuzed flak. Playable from the Garage. |
| **AI director** | Balances the battle: spawns enemy reinforcements, triggers paratrooper drops, adjusts the mix of infantry/tanks/planes based on difficulty (Easy / Normal / Hard). |

Implementation: behavior trees or simple utility-based state machines in `src/ai/`. Pathfinding on a navmesh (use `three-pathfinding` or `recast-navigation` WASM).

---

## 10. UI / HUD

### Menus
- Main Menu → Nation Select (5 nation cards) → Map Select → Enemy Nation & Difficulty → Loadout (tabs: **Squad**, **Garage**, **Hangar**) → Deploy Screen (map with spawn options) → Battle → After-Action Report.
- Settings: graphics quality (Low/Medium/High — Medium adds sky reflections/ambient light on every material and wind-swept grass around you; High adds denser grass, ambient occlusion, a light bloom and SMAA; tunables in `BALANCE.render`), mouse sensitivity, invert Y, flight control scheme, volume, key bindings.

### HUD (always visible)
- **Minimap** (top right): friendlies, spotted enemies, objectives. *Disabled in a tank if the radio operator is knocked out.*
- Ticket counters and objective status (top center).
- Weapon & ammo (bottom right).
- Health / stamina (bottom left).

### Mode-specific HUD
- **Infantry:** squad panel (portrait, role icon, health, current order for each soldier), order wheel.
- **Tank:** crew & damage panel (Section 4.4), ammo type, reload bar, hatch state (open/closed icon), vision slot frame overlay when buttoned up, gunner reticle in gunner sight.
- **Plane:** airspeed, altitude, throttle, fuel, ammo per weapon, bombs/rockets remaining, damage silhouette, direction arrow to home airstrip.

---

### The general's orders

Your side's general shouts orders over the radio, in a banner across the top of the screen. Where the browser has a voice, he is also spoken aloud in a gruff voice at the game volume (`src/systems/generalOrders.ts`, lines in `src/data/generals.ts`).

**When he shouts:**
- at the start, naming the objective to take;
- when an objective is taken, lost or comes under attack;
- when new enemy armour or aircraft are spotted;
- when the enemy general falls;
- otherwise, a standing order every 40 s or so: push on the next objective, or "keep the pressure on" or "hold the line" when the tickets swing.

Each kind of shout has its own cool‑down (`BALANCE.generals`). A dead general says nothing. The generals are fictional.

### Fire support by radio

Call HQ for help (`src/systems/support.ts`, `BALANCE.support`):
- `J` cycles the kind of support. The HUD chip shows it and the uses left.
- `K` calls it on the point under your crosshair.
- The general acknowledges in the banner ("Fire mission at grid …, shot, 6 seconds!").

| Kind | Uses | What arrives |
|---|---|---|
| Artillery barrage | 3 | 10 HE rounds scattered 26 m round the point over 7 s, each heralded by a whistle |
| Smoke screen | 3 | 4 smoke rounds building a screen that blocks sight for 45 s |
| Air strike | 1 | a bomber formation sent at the point |

HQ refuses:
- calls more than 1.4 km from you;
- artillery "danger close" to your own men;
- any call once the general is dead.

The enemy does the same: every couple of minutes, while their general lives, they shell a point of ours their men are fighting for.

### A living HQ

Each headquarters tent has:
- a hand-drawn situation map pinned to the table;
- a field radio on a crate with its whip antenna up;
- a plain unit pennant on a pole (no national or party emblems);
- two staff officers at the map table;
- a radioman crouched at his set;
- a runner who carries messages to the nearest point his side holds and comes back (`BALANCE.hqLife`).

### Rescuing downed aircrew

Our own bomber crews who bail out wait where they land for 4 minutes (the enemy's slip away after a few seconds). The feed says where they came down. Set a helicopter down within 30 m of them and they climb in (`BALANCE.bailout`). The After-Action Report counts the airmen rescued, and three earn the Search and Rescue Wings.

### Shift lock

The third-person camera has two modes (`src/core/shiftLock.ts`):

| Mode | Camera | Soldier |
|---|---|---|
| **Shift lock on** (default) | over the shoulder | faces where you look and strafes |
| **Shift lock off** | free, straight behind | turns to run the way you steer |

With shift lock off, aiming or firing snaps the soldier to your aim so the shot goes where you're looking. When you turn shift lock back on, he swings round to the aim quickly instead of snapping.

`L` toggles it. So does a quick tap of `Shift` with no movement key held at any point during the press, so letting go of Shift as you stop sprinting never flips it. The HUD chip shows the mode. Your choice is saved with the settings and works in multiplayer too.

### Radio voices and enemy chatter

The general's orders are spoken in a voice of his nation's language and accent where the browser has one: American or British English, French, German or Russian (`src/data/radioVoices.ts`, `src/audio/voice.ts`). Otherwise the browser's default voice reads them.

Our sets also pick up the enemy's radio. A red-edged line appears under the general's banner, in their language with a translation, spoken more quietly in their voice. They talk about:
- our artillery or bombers landing on them;
- falling back when they lose a point;
- our tanks hitting theirs;
- their wounded;
- running short of reinforcements;
- otherwise, routine contact reports every minute or so.

There are never two lines within 12 s (`src/systems/chatter.ts`, `BALANCE.chatter`). An English-speaking enemy talks in English.

### Photo mode

Press `O` to freeze the battle, hide the HUD and take a free camera.

| Key | Action |
|---|---|
| `WASD` | fly (`Shift` is faster) |
| `Space` / `C` | up / down |
| Mouse | look |
| Wheel or `+` / `-` | zoom (8°–100° field of view) |
| `Q` / `E` | roll |
| `Enter` | save the frame as a PNG |
| `O` | back to the battle |

The camera stays above ground and within 600 m of your soldier (`BALANCE.photo`).

### Weather and time of day

Pick them on the main menu under "Weather & time of day" (`src/data/weather.ts`, `src/render/weather.ts`, `BALANCE.weather`). They scale the map's own climate lighting, so a snow map at dusk still reads as snow.

| Weather | Effect | Spotting range |
|---|---|---|
| Clear | | ×1 |
| Overcast | weak sun, flat grey sky | ×0.95 |
| Rain | rain streaks round the camera, fog from 120 m | ×0.75 |
| Fog | fog closes in from 15 m to 260 m | ×0.45 |

| Time | Effect | Spotting range |
|---|---|---|
| Day | | ×1 |
| Dusk | the sun sits on the horizon, long shadows, orange light | ×0.75 |
| Night | faint moonlight; illumination flares go up over the fighting | ×0.4 |

At night, a flare goes up over a contested objective every 20 s or so. It bursts 160 m up, drifts down under its little parachute and lights 300 m of ground. Under a flare, men can see each other again.

### Destructible buildings

Every house, shop and block in a town can be knocked down (`src/systems/buildings.ts`, `BALANCE.buildings`). Each has structural strength in proportion to its size. Explosions in or beside it wear it down: shells, bombs, artillery, and (barely) grenades. Rifle and armour-piercing rounds don't count.

As a rough guide:
- a small house takes about three 75 mm HE shells;
- a big three-storey block takes about ten, or a few artillery rounds;
- one bomb flattens either.

When a house gives out, it comes down in a cloud of dust, and anyone inside takes heavy damage. What's left is broken wall stumps round a heap of rubble, solid enough to climb and take cover behind. The church and its tower stand. Each house has its own mesh and its own trimesh collider, so it can be removed cleanly.

## 11. Audio

- Distinct sounds for each weapon class, tank engines (idle/moving), tank gun shots, aircraft engines (with doppler), explosions, ricochets.
- Squad voice callouts (text-only acceptable in v1, sound later).
- Use free/CC0 assets only; record license info in `CREDITS.md`.
- Audio via Howler.js or Three.js positional audio.

---

## 12. Technical Design

### 12.1 Tech stack

| Area | Choice | Why |
|---|---|---|
| Language | **TypeScript** (strict mode) | Type-safe data files and systems |
| Build tool | **Vite** | Fast, outputs static files Vercel can host |
| 3D rendering | **Three.js** | Mature WebGL engine |
| Physics | **Rapier** (`@dimforge/rapier3d-compat`, WASM) | Vehicles, collisions, raycasts |
| UI | **React** for menus + HUD overlay (DOM over the canvas) | Easy menus and panels |
| State | **Zustand** | Simple shared state between React UI and the game loop |
| Pathfinding | `recast-navigation` (WASM) or `three-pathfinding` | AI navigation |
| Audio | Howler.js | Simple web audio |
| Tests | **Vitest** | Unit tests for ballistics, damage, data validation |
| Hosting | **Vercel** (static) | Required |

### 12.2 Vercel deployment

- `npm run build` outputs to `dist/`.
- Add `vercel.json`:
  ```json
  {
    "buildCommand": "npm run build",
    "outputDirectory": "dist",
    "framework": "vite"
  }
  ```
- No serverless functions are needed in v1. All game logic runs in the browser.
- Large assets (models, textures, audio) go in `public/assets/` and are loaded lazily per map. Keep the initial JS bundle under ~2 MB gzipped; use code splitting for each mode (infantry/tank/plane).
- Persistent data (settings, saved loadouts, stats) → `localStorage` with a versioned schema.

### 12.3 Architecture

Use a simple **Entity-Component-System** style (or a clear component pattern) so infantry, tanks and planes share systems.

```
src/
  main.tsx                 # entry: mounts React UI + starts game
  config/
    balance.ts             # all tunable numbers
    controls.ts            # default key bindings
  data/
    nations.ts             # nation definitions
    weapons.ts             # infantry weapons
    tanks.ts               # tank definitions
    tankModules.ts         # tank customization modules
    planes.ts              # aircraft definitions
    planeModules.ts        # aircraft hardpoint items
    roles.ts               # soldier roles (recon/heavy/light/regular)
  core/
    Game.ts                # game loop (fixed physics step + render)
    World.ts               # entities, components, systems
    Input.ts               # keyboard/mouse → actions
    Camera.ts              # camera rigs per mode
  systems/
    ballistics.ts          # projectiles, penetration, ricochet
    damage.ts              # hit zones, crew/component damage
    infantry.ts            # soldier movement & weapons
    squad.ts               # orders, soldier switching
    tank.ts                # tank driving, turret, hatch, vision slots
    aircraft.ts            # flight model
    parachute.ts           # bail-out & paratrooper descent
    capture.ts             # objectives & tickets
    spawn.ts               # deploy, respawn, airstrip, repair zones
  ai/
    squadAI.ts
    tankAI.ts
    planeAI.ts
    director.ts
  ui/
    menus/                 # React menu screens
    hud/                   # React HUD components
  maps/
    loader.ts
tests/
public/
  assets/
  maps/
```

### 12.4 Data schema examples

```ts
// src/data/tanks.ts
export interface TankDef {
  id: string;                    // "de_tiger1"
  nation: NationId;              // "germany"
  name: string;                  // "Tiger I"
  class: "light" | "medium" | "heavy" | "td";
  armor: {
    hull:   { front: number; side: number; rear: number }; // mm
    turret: { front: number; side: number; rear: number };
  };
  mainGun: { name: string; caliberMm: number; penetrationMm: number; reloadSec: number; ammo: number };
  topSpeedKmh: number;
  turretTraverseDegPerSec: number;
  crew: CrewSeat[];              // commander, gunner, loader, driver, radio
  moduleSlots: number;
  massTonnes: number;
}

export type CrewRole = "commander" | "gunner" | "loader" | "driver" | "radio";
export interface CrewSeat { role: CrewRole; position: [number, number, number]; hitboxSize: [number, number, number] }
```

```ts
// src/data/roles.ts
export interface SoldierRoleDef {
  id: "recon" | "heavy" | "light" | "regular";
  moveSpeedMult: number;
  health: number;
  spotRangeMult: number;
  weapons: { semi: WeaponSlotRule; auto: WeaponSlotRule };
  equipment: string[];           // ["binoculars"], ["at_launcher"], ...
}
```

Add a Vitest test that validates every data file (all IDs unique, every nation has at least one tank, one plane and all weapon slots filled, all references resolve).

### 12.5 Performance targets

- **60 FPS** on a mid-range laptop (integrated GPU) at Medium settings, 1080p.
- Up to ~60 AI soldiers, 12 tanks and 8 planes active at once.
- Techniques: instanced meshes for soldiers and foliage, LOD models, frustum culling, AI updates at a lower tick rate (e.g. 10 Hz) for far-away units, object pools for projectiles and effects.
- Performance pass 2 (after v1, user request "less laggy"): measured with the Chrome profiler and per-draw triangle counts on Normandy at high quality. Trees and bushes were 90% of the triangles drawn (full crowns at any distance): foliage now has a near layer (full crowns, shadows) within `BALANCE.render.foliageNearM` and a low-poly far layer beyond, chosen per instance in the vertex shader; bushes stop at `bushFarM`, trunks at `trunkFarM`; the near layer is tiled at 125 m, the far at 1 km, and static foliage skips per-frame matrix updates. Normandy went from 5.2 M to 1.0 M triangles and from 830 to 660 draw calls, Ardennes from 2.9 M to 0.7 M. Vehicles no longer recompute their whole model's matrices every physics tick (that was half the simulation time); only the root's, which is all the tick reads.
- Map surfaces (user request "make the graphics better"): on medium/high the maps' box objects get a surface for what they are instead of a flat colour — leafy hedgerows, stacked sandbags, logs, planks, coursed stone, plaster, board-formed concrete, earth banks, steel, hay — each a tiling colour texture with a matching normal map, mapped in metres so sizes stay true on any box (`src/render/surfaces.ts`; the kind comes from the object's colour). The sky fill light was raised (`BALANCE.render.skyFill`) so faces turned from the sun aren't near-black.
- Shell trajectories (user request): tank and naval shells fly with a glowing base tracer and leave a ribbon along the path they actually flew, warm just behind the head, then grey smoke that spreads and fades (`src/render/shellTrail.ts`, `BALANCE.effects`). It faces the camera, fades when seen end-on so from behind the gun you follow the tracer dot, and is widened with distance so a long shot is still visible. Multiplayer clients replay the host's shells along the same ballistic path.
- Engine Doppler (M12): tank, plane and helicopter engines rise in pitch as they close on you and drop as they pass, from how fast their distance to the camera changes (your own motion counts too); clamped to ×/÷ `BALANCE.audio.dopplerMax`, scaled by `dopplerStrength`.
- Menu flow (M11): the main menu is three steps, **Side** (nation, enemy, difficulty) → **Role** (deploy as) → **Outfit** (squad loadout, Garage, Hangar, helicopter or boat), each showing what's chosen, with Settings, Controls and Multiplayer as their own pages. **Deploy** is always at the bottom and leads to the map choice.
- Done in the M12 pass (measured on Normandy mid-assault, ~80 soldiers, 11 tanks, 14 boats, 7 planes): about 350–500 draw calls; a soldier standing still re-checks its footing only every 0.5 s instead of running the character controller every tick (`BALANCE.perf`); the bush concealment check is cached per soldier; effects are pooled. Fixed on the way: a physics-engine crash when a soldier killed in mid-air was removed before landing, and bunker garrisons spawning inside the bunker wall.

---

## 13. Development Milestones

Each milestone ends with a playable build deployed to Vercel.

| # | Milestone | Done when… |
|---|---|---|
| **M1** | **Project setup** | Vite + TS + Three.js + Rapier + React + Zustand. Flat test map, sky, lighting. Deploys to Vercel. `vercel.json`, lint, typecheck, Vitest in place. |
| **M2** | **Infantry basics** | One player soldier: movement, first/third-person camera, semi-auto and automatic weapons, hit zones, health, enemy dummy targets. |
| **M3** | **Squad command** | Squad of commander + 5 AI soldiers, 4 roles, per-soldier semi/auto choice, 5 orders (Take Cover, Hold, Fire, Follow, Rush), soldier switching (`1`–`6`, `Tab`), cover points. |
| **M4** | **Tanks** | Drivable tank, turret, main gun with ballistics & penetration, Commander View, Gunner Sight (`Shift`), Inside View with vision slots (`X`), commander vulnerability. |
| **M5** | **Tank crew damage & bail-out** | Crew/component damage per Section 4.4 (minimap off for radio op, slow reload for loader, etc.), damage HUD panel, bail-out with semi-auto crew + dismountable MG. |
| **M6** | **Tank garage** | Module system (armor, MGs, rockets, utility), weight effects, all tanks for all 5 nations as data with placeholder models, saved loadouts. |
| **M7** | **Aircraft** | Airstrip spawn on foot, enter plane, takeoff, flight model, guns/rockets/bombs, landing to repair/rearm/refuel, component damage, bail-out with parachute → pistol infantry. |
| **M8** | **Hangar & aircraft roster** | Hardpoint customization, all planes for all 5 nations as data. |
| **M9** | **Paratroopers** | Player paratrooper spawn with drop zone selection, transport flight, steerable chutes, squad scatter; AI paratrooper events. |
| **M10** | **Battle loop & AI** | Normandy Bocage map, capture points, tickets, enemy squad/tank/plane AI, AA guns, AI director, Deploy Screen, After-Action Report. |
| **M11** | **Nations & menus** | Nation select for Germany / USSR / UK / France / USA, nation-specific weapons, colors, markings, full menu flow, settings. |
| **M12** | **Polish** | Real low-poly models, sounds, effects (muzzle flash, smoke, fire, explosions), performance pass to hit targets in 12.5. |

---

## 14. Out of Scope for v1

- Dedicated-server online multiplayer (peer-to-peer team play exists, see §1)
- Campaign / story missions
- Player-controlled transports and bombers with multiple turret positions
- Capital ships (torpedo boats, destroyers, landing craft and submarines exist — see §1)
- Mobile / touch controls (desktop keyboard + mouse only)

---

## 15. Open Questions (decide later)

- Should friendly AI squads (not the player's) be commandable through a "platoon" layer?
- Should the player be able to crew a tank with their infantry squad (squad members become crew)?
- Friendly fire on or off by default?
- Should France have a separate 1940 map/era where its roster fits better against early-war German tanks?

**Link preview** (added on request): `index.html` carries Open Graph and Twitter card tags, so a link to the site shows `public/og-image.jpg` (1200×630, a bomber formation over France at dusk with the title), and the tab shows `public/favicon.svg`.
