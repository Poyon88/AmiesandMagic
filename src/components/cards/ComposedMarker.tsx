import { composedMarkerColor } from "@/lib/game/composed-display";
import { DON_CIBLE_ARIA_FR, donLisible } from "@/lib/game/target-scope";
import type { Capability, KeywordMode } from "@/lib/game/types";

/** Marqueur ✦ (étincelle) posé dans le coin haut-droit d'une icône d'effet
 *  COMPOSÉ, coloré par le déclencheur — le signal statique « ceci est un effet
 *  composé » (les mots-clés classiques n'en ont pas). À placer comme enfant d'un
 *  wrapper `position: relative` entourant l'icône. `size` = taille du glyphe (px),
 *  à échelonner grossièrement sur la taille de l'icône (~0,5×). */
/** Facteur appliqué à TOUTES les tailles reçues. Le marqueur est répliqué sur
 *  une douzaine de rendus (carte en jeu, main, plateau, mulligan, aperçu,
 *  forge…) : le grossir ici évite d'avoir à retoucher chaque appel — et d'en
 *  oublier un, ce qui laisserait un ✦ à l'ancienne échelle sur un seul écran.
 *  `size` reste donc une taille de RÉFÉRENCE, pas une valeur en px finale. */
const MARKER_SCALE = 1.5;

export default function ComposedMarker({ mode, size = 7, color, cap }: {
  /** L'effet marqué. Un DON LISIBLE (cf. `donLisible`) n'a pas d'étincelle :
   *  conféré à une unité alliée désignée, il porte un « C » en bas à gauche ;
   *  à toutes ou à la porteuse, le « A » ou le « S » de l'appelant suffit. */
  cap?: Pick<Capability, "composed" | "effectKind" | "alternative"> | null;
  mode: KeywordMode | undefined;
  /** Taille de référence, calée sur ~0,5× l'icône ; l'échelle commune s'applique par-dessus. */
  size?: number;
  /** Couleur imposée (plus d'appelant depuis que la portée « tous les
   *  alliés » a son propre marqueur, AllAlliesMarker). */
  color?: string;
}) {
  const don = donLisible(cap);
  if (don) {
    if (don !== "cible") return null;
    return (
      <span
        aria-label={DON_CIBLE_ARIA_FR}
        style={{
          position: "absolute", left: 0, bottom: 0, fontSize: size * 1.3, lineHeight: 1, fontWeight: 900,
          fontFamily: "'Cinzel', serif", color: color ?? composedMarkerColor(mode), pointerEvents: "none",
          textShadow: "0 0 1px #000, 0 0 1.5px #000, 0 0 3px rgba(0,0,0,0.7)",
        }}
      >
        C
      </span>
    );
  }
  return (
    <span
      aria-hidden="true"
      style={{
        position: "absolute",
        top: 0,
        right: 0,
        fontSize: size * MARKER_SCALE,
        lineHeight: 1,
        color: color ?? composedMarkerColor(mode),
        fontWeight: 900,
        pointerEvents: "none",
        // Ombre sombre + fine lueur : reste lisible sur fond clair comme foncé.
        textShadow: "0 0 1px #000, 0 0 1.5px #000, 0 0 3px rgba(0,0,0,0.7)",
      }}
    >
      ✦
    </span>
  );
}
