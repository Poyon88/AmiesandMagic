import { ALLIANCES, ALLIANCE_UNIVERSELLE, getAllFactionNames, getFactionName, getAllianceDisplayName } from "@/lib/card-engine/constants";
import { getClansForFaction } from "@/lib/card-engine/clans";
import type { Chapitre } from "../livret";

/** Généré depuis le registre des alliances. */
export const alliances: Chapitre = {
  id: "alliances",
  titre: "Alliances, factions, clans et races",
  texte: () =>
    `**Trois niveaux.** Une alliance regroupe plusieurs factions ; une faction regroupe dix clans.
- L'**alliance** et la **faction** ont des règles : un deck se construit sur une seule alliance et une seule faction (voir « Construire un deck »), et des capacités visent « la même alliance » ou « la même faction ».
- Le **clan** n'a AUCUNE règle. C'est un repère d'univers : il dit à quel groupe appartient une unité et explique son nom (« Stratège Tianheng » est un stratège du clan Tianheng). Aucune capacité ne vise un clan, et un deck peut mêler librement les clans de sa faction.
- Seuls les unités et les héros ont un clan. Les actions, les objets et les jetons n'en ont pas, même quand le nom d'une action cite un clan (« Plan Tianheng »).
- Le clan d'un héros n'apporte aucun bonus et n'impose rien au deck.
- Sur la carte détaillée, l'appartenance se lit sur une ligne : alliance, faction, clan.
- Un nom de clan ne se traduit pas : il est le même dans toutes les langues (transcrit dans les alphabets non latins).

**Les alliances.**
` +
    Object.entries(ALLIANCES)
      .map(([id, f]) => {
        const factions = getAllFactionNames(id);
        if (id === ALLIANCE_UNIVERSELLE) return `- **${getAllianceDisplayName(id)}** (sans alliance ni alignement ; actions et objets seulement) — familles : ${(f.races ?? []).join(", ")}`;
        const alignement = (f as { alignment?: string }).alignment;
        return `- **${getAllianceDisplayName(id)}**${alignement ? ` (${alignement})` : ""} — races : ${(f.races ?? []).join(", ") || "aucune"}${factions.length ? ` — factions : ${factions.map((c) => getFactionName(c)).join(", ")}` : ""}`;
      })
      .join("\n") +
    `

**Les clans de chaque faction.**
` +
    Object.keys(ALLIANCES)
      .flatMap((id) => getAllFactionNames(id))
      .filter((faction, i, toutes) => toutes.indexOf(faction) === i && getClansForFaction(faction).length > 0)
      .map((faction) => `- **${getFactionName(faction)}** : ${getClansForFaction(faction).join(", ")}`)
      .join("\n"),
};
