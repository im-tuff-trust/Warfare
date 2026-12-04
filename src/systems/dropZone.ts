/** Drop-zone rules for the paratrooper spawn (README §6.1). Pure, unit tested. */

export interface DropZoneMap {
  size: number;
  noDrop?: { x: number; z: number; r: number; label: string }[];
}

export type DropZoneCheck = { ok: true } | { ok: false; reason: string };

export function checkDropZone(map: DropZoneMap, x: number, z: number, edgeMarginM: number): DropZoneCheck {
  const half = map.size / 2 - edgeMarginM;
  if (Math.abs(x) > half || Math.abs(z) > half) return { ok: false, reason: "Too close to the map edge" };
  for (const n of map.noDrop ?? []) {
    if (Math.hypot(x - n.x, z - n.z) < n.r) return { ok: false, reason: `Too close to an enemy objective (${n.label})` };
  }
  return { ok: true };
}

const COMPASS = ["north", "north-east", "east", "south-east", "south", "south-west", "west", "north-west"] as const;

/** Compass word for the direction from `a` to `b` (-Z is north, +X east). */
export function compassDirection(ax: number, az: number, bx: number, bz: number): (typeof COMPASS)[number] {
  const bearing = Math.atan2(bx - ax, -(bz - az)); // 0 = north, clockwise
  const i = Math.round(((bearing / (Math.PI * 2)) * 8 + 8) % 8) % 8;
  return COMPASS[i];
}
