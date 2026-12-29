// Dit à qui veut l'entendre qu'un bandeau d'étape occupe le haut du plateau.
// La bulle du mentor (tutoriel) s'en écarte : le bandeau porte des boutons
// (OK, Annuler) que le joueur doit pouvoir atteindre.
import { useEffect, useSyncExternalStore } from "react";

let visibles = 0;
const abonnes = new Set<() => void>();
const prevenir = () => abonnes.forEach((f) => f());

/** À appeler par un bandeau tant qu'il est affiché. */
export function useSignalerBandeau(): void {
  useEffect(() => {
    visibles += 1; prevenir();
    return () => { visibles -= 1; prevenir(); };
  }, []);
}

/** Vrai tant qu'au moins un bandeau est affiché. */
export function useBandeauVisible(): boolean {
  return useSyncExternalStore(
    (f) => { abonnes.add(f); return () => { abonnes.delete(f); }; },
    () => visibles > 0,
    () => false,
  );
}
