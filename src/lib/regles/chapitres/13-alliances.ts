import { ALLIANCES, ALLIANCE_UNIVERSELLE, getAllFactionNames, getFactionName, getAllianceDisplayName } from "@/lib/card-engine/constants";
import type { Chapitre } from "../livret";

/** Généré depuis le registre des alliances. */
export const alliances: Chapitre = {
  id: "alliances",
  titre: "Alliances, factions et races",
  texte: () =>
    Object.entries(ALLIANCES)
      .map(([id, f]) => {
        const factions = getAllFactionNames(id);
        if (id === ALLIANCE_UNIVERSELLE) return `- **${getAllianceDisplayName(id)}** (sans alliance ni alignement ; actions et objets seulement) — familles : ${(f.races ?? []).join(", ")}`;
        const alignement = (f as { alignment?: string }).alignment;
        return `- **${getAllianceDisplayName(id)}**${alignement ? ` (${alignement})` : ""} — races : ${(f.races ?? []).join(", ") || "aucune"}${factions.length ? ` — factions : ${factions.map((c) => getFactionName(c)).join(", ")}` : ""}`;
      })
      .join("\n"),
};
