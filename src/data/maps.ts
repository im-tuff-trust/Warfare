/** Battle maps (README §8): files live in public/maps/<id>/map.json. */
export type MapId = "normandy" | "ardennes" | "tobruk" | "narvik" | "steppe" | "france" | "test_range";

export interface MapInfo {
  id: MapId;
  name: string;
  blurb: string;
}

export const MAPS: readonly MapInfo[] = [
  { id: "normandy", name: "Normandy Bocage", blurb: "Hedgerowed fields, Saint-Martin and its church, the Vire bridges. Four objectives." },
  { id: "ardennes", name: "Ardennes Winter", blurb: "Snowbound pine forest, Sainte-Odile crossroads, a sawmill, foxholes and the Ourthe bridge. Four objectives." },
  { id: "tobruk", name: "Tobruk Coast", blurb: "Desert by the sea: a harbour town, Fort Pilastrino, a supply dump and the escarpment. Both navies offshore." },
  { id: "narvik", name: "Narvik Fjord", blurb: "A fjord under snow-capped mountains: the fishing quay, the railway yard, a farm and the church knoll." },
  { id: "steppe", name: "Eastern Front Steppe", blurb: "Open grass and wheat for long-range tank fights: shelterbelts, the kolkhoz, a grain elevator, the tank ditch." },
  { id: "france", name: "France 1940 Countryside", blurb: "Poplar-lined roads, the canal lock and its bridges, a château in its walled park, a watermill." },
  { id: "test_range", name: "Proving Ground", blurb: "The open range, Villers-la-Croix and two hills. Four objectives." },
];

export const DEFAULT_MAP: MapId = "normandy";

export const mapUrl = (id: MapId) => `${import.meta.env.BASE_URL}maps/${id}/map.json`;
