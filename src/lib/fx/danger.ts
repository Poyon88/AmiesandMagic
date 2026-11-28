// HÉROS EN DANGER — règle unique, partagée par le voile plein écran
// (DangerOverlay) et l'anneau du médaillon (HeroPortrait).
//
// Le seuil est celui où le CHIFFRE des PV passe déjà au rouge sur l'écu du
// héros (10 PV) : le joueur lit un seul signal, pas deux qui se contredisent
// (à 8 PV sur 30, le chiffre était rouge mais rien ne battait — un quart de 30
// fait 7,5). Plafonné à 40 % des PV de départ pour qu'un héros fragile (20 PV)
// ne soit pas « en danger » dès la moitié de sa vie.

/** PV à partir desquels le chiffre du héros s'affiche en rouge. */
export const PV_ROUGES = 10;
const PART_MAX = 0.4;

export function herosEnDanger(pv: number, pvMax: number | null | undefined): boolean {
  if (pv <= 0) return false;
  const depart = pvMax && pvMax > 0 ? pvMax : 30; // anciens états sans maxHp
  return pv <= Math.min(PV_ROUGES, depart * PART_MAX);
}
