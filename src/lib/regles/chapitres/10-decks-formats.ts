import { ABILITIES } from "@/lib/game/abilities";
import { CAPABILITY_LIMIT_EXEMPT, CAPABILITY_LIMIT_OVERRIDES, DECK_SIZE, MAX_SAME_CAPABILITY } from "@/lib/game/constants";
import type { Chapitre } from "../livret";

const nom = (id: string) => ABILITIES[id]?.creature?.label ?? ABILITIES[id]?.label ?? null;

/** Capacités dispensées du plafond, par leur nom affiché (sans doublon : `vol`
 *  et `ranged` désignent la même capacité). */
function exemptees(): string {
  const noms = [...new Set([...CAPABILITY_LIMIT_EXEMPT].map(nom).filter((n): n is string => !!n))];
  return noms.join(", ");
}

function derogations(): string {
  const d = [...CAPABILITY_LIMIT_OVERRIDES].map(([id, max]) => `${nom(id) ?? id} : ${max}`);
  return d.length ? ` Plafonds particuliers : ${d.join(", ")}.` : "";
}

export const decksEtFormats: Chapitre = {
  id: "decks-formats",
  titre: "Construire un deck, formats et Singulier",
  texte: () => `
**Un deck contient exactement ${DECK_SIZE} cartes.**
- Une seule alliance principale par deck.
- Une seule faction : c'est elle qui définit le style de jeu.
- Le héros fixe la faction du deck : une fois choisi, seules les cartes de sa faction entrent (en plus des Mercenaires et des cartes Universel). Un héros ne peut pas mener des cartes d'une autre faction ; un deck enregistré dans ce cas est signalé dans la liste des decks et ne se lance pas tant que son héros n'a pas été changé.
- Le plateau et le dos de carte du deck sont ceux de sa faction. Une faction qui n'a pas encore de plateau ou de dos à elle utilise un décor neutre à la place.
- Jusqu'à 4 cartes Mercenaires (sans faction ni allégeance, elles s'ajoutent à n'importe quel deck).
- Les cartes **Universel** n'appartiennent à aucune alliance : ce sont des actions (les Potions, par exemple) et des objets, jamais des unités. Elles entrent dans n'importe quel deck, sans limite de nombre et quel que soit l'alignement du deck. Elles n'ont ni faction ni alignement, et suivent pour le reste les règles communes (exemplaires, répartition par rareté, plafond par capacité).
- On ne mélange pas une alliance bonne et une alliance maléfique.
- Répartition par rareté : 2 Uniques, 4 Épiques, 6 Rares, 8 Peu Communes, 30 Communes.
- Copies : 1 exemplaire par carte non commune, 3 exemplaires par Commune.
- Une même capacité nommée ne peut pas figurer plus de ${MAX_SAME_CAPABILITY} fois dans le deck. Dispensées de ce plafond : ${exemptees()}.${derogations()} Un effet particulier à une carte compte pour la capacité dont il porte le nom et l'icône : une action qui donne Double Attaque à vos unités compte pour Double Attaque.
- Les objets ne se mettent pas dans un deck.

**Format.** Le jeu se joue en **Expert · Standard** : la répartition par rareté ci-dessus, avec les cartes des deux dernières années. C'est le format proposé par défaut à la création d'un deck, et le seul dans lequel on joue hors compétition.
- Un format **Classique · Standard** (Communes seulement, ${DECK_SIZE} cartes à égalité de puissance, mêmes deux dernières années) existe pour les **compétitions**. Il est fermé le reste du temps.
- Tant que le Classique est fermé, on peut déjà **construire** un deck Classique — le deck builder le propose avec la mention « non disponible actuellement » — mais pas le **jouer** : il n'apparaît pas sur l'écran de jeu, et le deck porte la même mention dans la liste des decks.
- Quand une compétition ouvre le Classique, il devient jouable pour tous les joueurs, avec une recherche de partie propre à ce format.

**Singulier.** Un deck sans aucune carte en double est dit singulier. Certaines capacités portent la condition Singulier (icône bicolore) : elles n'agissent que si le **deck de départ** de leur contrôleur ne contenait aucun doublon.
- Cet état est fixé au lancement de la partie et ne change plus : les cartes conquises, générées ou copiées en cours de partie n'y changent rien.
- Une carte gagnée en partie profite de l'état de son nouveau contrôleur, pas de celui de son ancien propriétaire.
- Aucune règle de construction ne l'impose : c'est une prime facultative.
- L'adversaire ne découvre qu'un deck est singulier qu'à la première capacité Singulier qu'il voit jouer.
`,
};
