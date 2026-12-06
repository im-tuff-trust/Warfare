import { MAPS, type MapId } from "../data/maps";

/** Count the votes: most votes wins; a tie goes to a random one of the tied maps. */
export function tallyVotes(votes: readonly MapId[], rand = Math.random): MapId {
  const counts = new Map<MapId, number>();
  for (const v of votes) counts.set(v, (counts.get(v) ?? 0) + 1);
  const best = Math.max(0, ...counts.values());
  const top = MAPS.map((m) => m.id).filter((id) => (counts.get(id) ?? 0) === best);
  return top[Math.floor(rand() * top.length)] ?? MAPS[0].id;
}
