// CATALOGUE DES TEXTES DU TUTORIEL — tout ce que le tutoriel dit au joueur,
// rangé sous les clés que l'écran demande (cf. `traduit`). Le français des
// leçons reste la source ; `npm run tutoriel:textes` recopie ce catalogue dans
// messages/fr.json (`lecons`), et le test catalogue.test.ts échoue tant que ce
// n'est pas fait — comme le livret de règles.
//
// Une réplique et ses indices sont des clés SŒURS (`exercice`,
// `exercice_indice1`) : une clé ne peut pas être à la fois un texte et un
// groupe dans un fichier de messages.
import { DECLENCHEURS, SIGNES } from "./aide-memoire";
import { LECONS } from "./lecons";
import { MENTORS } from "./mentors";
import { BIENVENUE, HABILLAGE } from "./textes";
import { CHAPITRES } from "./types";

type Arbre = { [cle: string]: string | Arbre };

export function catalogueTutoriel(): Arbre {
  const arbre: Arbre = {
    habillage: { ...HABILLAGE },
    bienvenue: { ...BIENVENUE },
    chapitres: Object.fromEntries(CHAPITRES.map((c) => [c.id, c.titre])),
    saluts: Object.fromEntries(Object.entries(MENTORS).map(([alliance, m]) => [alliance, m.salut])),
    aide: {
      couleur: Object.fromEntries(DECLENCHEURS.map((d) => [d.id, d.couleur])),
      quand: Object.fromEntries(DECLENCHEURS.map((d) => [d.id, d.quand])),
      signe: Object.fromEntries(SIGNES.map((s) => [s.id, s.sens])),
    },
  };
  for (const lecon of LECONS) {
    const textes: Arbre = { titre: lecon.titre, conclusion: lecon.conclusion };
    if (lecon.sansPartie) textes.lien = lecon.sansPartie.libelle;
    for (const etape of lecon.etapes) {
      if (etape.id in textes) throw new Error(`[tutoriel] ${lecon.id} : l'étape « ${etape.id} » porte un nom réservé ou déjà pris`);
      textes[etape.id] = etape.texte;
      const indices = "indices" in etape ? etape.indices ?? [] : [];
      indices.forEach((indice, i) => { textes[`${etape.id}_indice${i + 1}`] = indice; });
    }
    if (lecon.id in arbre) throw new Error(`[tutoriel] l'identifiant de leçon « ${lecon.id} » est réservé`);
    arbre[lecon.id] = textes;
  }
  return arbre;
}
