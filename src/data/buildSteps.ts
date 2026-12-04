import type { ModuleDef, ModuleVisual } from "./tankModules";

/**
 * Workshop jobs (README §4.2 Garage): fitting or removing a module is done by hand, a few steps
 * at a time. Each step is a small hands-on task in the Workshop overlay (ui/menus/Workshop.tsx).
 */
export type BuildStep =
  /** Hold to pull the chain hoist; keep the load in the marked band until it's lined up. */
  | { kind: "hoist"; label: string }
  /** Put the wrench on each bolt and turn it round (clockwise to tighten, anticlockwise to undo). */
  | { kind: "bolts"; label: string; count: number; undo?: boolean }
  /** Swing when the hammer's power meter is in the sweet spot. */
  | { kind: "hammer"; label: string; hits: number }
  /** Hold the torch and trace along the seam. */
  | { kind: "weld"; label: string }
  /** Click each marked spot to put something there. */
  | { kind: "place"; label: string; count: number; item: string }
  /** Camouflage: smear face paint over the face (coverage counts). */
  | { kind: "facepaint"; label: string }
  /** Camouflage: drag sprigs from the pile into the helmet net and webbing. */
  | { kind: "leaves"; label: string; count: number }
  /** Camouflage: pull hessian strips through the scrim net. */
  | { kind: "net"; label: string; count: number };

/** Getting ready to snipe: face paint, foliage, scrim net. */
export const CAMO_STEPS: BuildStep[] = [
  { kind: "facepaint", label: "Paint your face: darken the forehead, nose, cheeks and chin" },
  { kind: "leaves", label: "Stick foliage in your helmet net and webbing", count: 8 },
  { kind: "net", label: "Pull hessian strips through the scrim net over your shoulders", count: 6 },
];

const hoist = (label: string): BuildStep => ({ kind: "hoist", label });
const bolts = (label: string, count: number): BuildStep => ({ kind: "bolts", label, count });
const hammer = (label: string, hits: number): BuildStep => ({ kind: "hammer", label, hits });
const weld = (label: string): BuildStep => ({ kind: "weld", label });
const place = (label: string, count: number, item: string): BuildStep => ({ kind: "place", label, count, item });

export const FIT_STEPS: Record<ModuleVisual, BuildStep[]> = {
  trackLinks: [hoist("Lift the spare track links onto the glacis"), bolts("Bolt the hanger brackets", 4), hammer("Knock the track pins home", 3)],
  sandbags: [weld("Weld the sandbag cage to the hull"), place("Stack the sandbags", 6, "sandbag")],
  spacedPlates: [hoist("Hoist the spaced plates up to the turret"), weld("Tack-weld the brackets"), bolts("Bolt the plates on", 4)],
  skirts: [hoist("Lift the skirt plates into place"), bolts("Bolt the skirt rails", 6), hammer("Hang the plates on the hooks", 2)],
  concrete: [weld("Weld the rebar frame on the front"), place("Shovel in the concrete", 5, "concrete"), hammer("Tamp it down", 3)],
  pintle: [bolts("Bolt the pintle mount to the cupola ring", 4), hammer("Seat the pintle pin", 2), place("Stow the ammo boxes", 2, "ammo")],
  coaxUpgrade: [bolts("Unbolt the old coax cradle and fit the new one", 3), hammer("Drift in the mounting pin", 1)],
  hullMg: [bolts("Bolt the ball mount into the front plate", 4), place("Stow the ammo belts", 3, "ammo")],
  rocketRails: [hoist("Lift the launch rails"), bolts("Bolt the rails to the turret", 4), weld("Weld the brace bars")],
  calliope: [hoist("Crane the launcher frame onto the turret"), bolts("Bolt the frame down", 6), weld("Weld the elevation link to the gun")],
  schreckMount: [weld("Weld the launcher cradles"), bolts("Clamp the tubes", 2)],
  longBarrel: [hoist("Pull the old barrel"), hoist("Slide the long barrel in"), bolts("Tighten the breech ring", 6), hammer("Knock the muzzle brake on", 2)],
  shortBarrel: [hoist("Pull the old barrel"), hoist("Slide the short barrel in"), bolts("Tighten the breech ring", 6)],
  ammoRacks: [bolts("Bolt in the rack frames", 4), place("Load the rounds", 6, "shell")],
  smoke: [bolts("Bolt on the dischargers", 3)],
  optics: [bolts("Mount the sight", 2), hammer("Tap it true", 1)],
  radio: [bolts("Bolt the set into its tray", 3), weld("Weld the antenna base")],
  extinguisher: [bolts("Strap the extinguisher brackets", 2)],
  spareParts: [place("Load the spares bins", 4, "crate"), bolts("Bolt the bin lids", 2)],
};

/** Steps to fit a module. */
export function fitSteps(m: ModuleDef): BuildStep[] {
  return FIT_STEPS[m.visual] ?? [bolts("Bolt it in", 4)];
}

/** Steps to take a module off: undo the bolts (and hoist anything heavy off). */
export function removeSteps(m: ModuleDef): BuildStep[] {
  const fit = fitSteps(m);
  const n = fit.reduce((a, s) => (s.kind === "bolts" ? a + s.count : a), 0);
  const out: BuildStep[] = [{ kind: "bolts", label: `Undo the bolts on the ${m.name.toLowerCase()}`, count: Math.max(2, Math.min(6, n || 3)), undo: true }];
  if (fit.some((s) => s.kind === "hoist")) out.push(hoist(`Hoist the ${m.name.toLowerCase()} off`));
  return out;
}
