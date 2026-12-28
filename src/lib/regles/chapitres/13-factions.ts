import { FACTIONS, FACTION_UNIVERSELLE, getAllClanNames, getClanName, getFactionDisplayName } from "@/lib/card-engine/constants";
import type { Chapitre } from "../livret";

/** Généré depuis le registre des factions. */
export const factions: Chapitre = {
  id: "factions",
  titre: "Alliances, factions et races",
  texte: () =>
    Object.entries(FACTIONS)
      .map(([id, f]) => {
        const clans = getAllClanNames(id);
        if (id === FACTION_UNIVERSELLE) return `- **${getFactionDisplayName(id)}** (sans alliance ni alignement ; actions et objets seulement) — familles : ${(f.races ?? []).join(", ")}`;
        const alignement = (f as { alignment?: string }).alignment;
        return `- **${getFactionDisplayName(id)}**${alignement ? ` (${alignement})` : ""} — races : ${(f.races ?? []).join(", ") || "aucune"}${clans.length ? ` — factions : ${clans.map((c) => getClanName(c)).join(", ")}` : ""}`;
      })
      .join("\n"),
};
