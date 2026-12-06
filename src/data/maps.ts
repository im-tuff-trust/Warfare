/** Battle maps (README §8): files live in public/maps/<id>/map.json. */
export type MapId = "normandy" | "test_range";

export interface MapInfo {
  id: MapId;
  name: string;
  blurb: string;
}

export const MAPS: readonly MapInfo[] = [
  { id: "normandy", name: "Normandy Bocage", blurb: "Hedgerowed fields, Saint-Martin and its church, the Vire bridges. Four objectives." },
  { id: "test_range", name: "Proving Ground", blurb: "The open range, Villers-la-Croix and two hills. Four objectives." },
];

export const DEFAULT_MAP: MapId = "normandy";

export const mapUrl = (id: MapId) => `${import.meta.env.BASE_URL}maps/${id}/map.json`;
