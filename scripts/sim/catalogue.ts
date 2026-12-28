// Catalogue exporté (export-catalog.mjs) → pools du moteur + decks mono-faction aléatoires.
import { readFileSync } from "node:fs";
import { DECK_SIZE } from "@/lib/game/constants";
import { getAllFactionNames } from "@/lib/card-engine/constants";
import type { Card, HeroDefinition, Race, TokenTemplate } from "@/lib/game/types";
import { pick, type Rand } from "@/lib/sim/random-bot";
import type { DeckSim } from "@/lib/sim/simulate";

interface HeroRow { id: number; name: string; race: string; alliance?: string | null; faction?: string | null; power_name: string; power_cost: number; power_effect: HeroDefinition["powerEffect"]; power_description: string; power_usage_limit?: number | null; starting_hp?: number | null }

export function chargerCatalogue(fichier: string) {
  const cat = JSON.parse(readFileSync(fichier, "utf8")) as { cards: Card[]; tokens: TokenTemplate[]; heroes: HeroRow[]; sets: { id: number; type: string }[] };
  const speciaux = new Set(cat.sets.filter((s) => s.type === "special").map((s) => s.id));
  const cartes = cat.cards.filter((c) => !c.set_id || !speciaux.has(c.set_id));
  const jouables = cartes.filter((c) => c.card_type !== "item");

  const hero = (r: HeroRow): HeroDefinition => ({
    id: r.id, name: r.name, race: r.race as Race, alliance: r.alliance ?? null, faction: r.faction ?? null,
    powerName: r.power_name, powerCost: r.power_cost, powerEffect: r.power_effect, powerDescription: r.power_description,
    powerUsageLimit: r.power_usage_limit ?? null, startingHp: r.starting_hp ?? null, glbUrl: null, thumbnailUrl: null, powerImageUrl: null, powerSfxUrl: null,
  });

  // Decks mono-faction : cartes de la faction + cartes sans faction de l'alliance, 2 ex. max.
  const factions: { alliance: string; faction: string; pool: Card[] }[] = [];
  for (const f of [...new Set(jouables.map((c) => c.alliance).filter(Boolean))] as string[]) {
    for (const faction of getAllFactionNames(f)) {
      const pool = jouables.filter((c) => c.alliance === f && (c.faction === faction || !c.faction));
      if (pool.length >= DECK_SIZE / 2) factions.push({ alliance: f, faction, pool });
    }
  }

  /** `heroForce` : le héros imposé (rapport par héros) ; sinon un héros de la faction au hasard. */
  function deck(rand: Rand, c = pick(rand, factions)!, heroForce?: HeroDefinition): DeckSim {
    const qte = new Map<number, number>();
    const ordre = [...c.pool].sort(() => rand() - 0.5);
    let total = 0;
    for (let tour = 0; total < DECK_SIZE && tour < 2; tour++) {
      for (const card of ordre) { if (total >= DECK_SIZE) break; qte.set(card.id, (qte.get(card.id) ?? 0) + 1); total++; }
    }
    const h = cat.heroes.filter((x) => x.alliance === c.alliance && (!x.faction || x.faction === c.faction));
    return {
      label: `${c.alliance} / ${c.faction}`,
      cards: [...qte].map(([id, quantity]) => ({ card: c.pool.find((x) => x.id === id)!, quantity })),
      hero: heroForce ?? (h.length ? hero(pick(rand, h)!) : null),
    };
  }

  const pools = { allianceCardPool: cartes, allSpellsPool: cartes.filter((c) => c.card_type === "spell"), tokens: cat.tokens };
  const heroes = cat.heroes.map(hero);
  return { cartes, factions, deck, pools, heroes };
}

/** Coupe les journaux du moteur pendant la simulation ; rend la fonction pour les rétablir. */
export function silence(): () => void {
  const { log, warn, info } = console;
  console.log = () => {}; console.warn = () => {}; console.info = () => {};
  return () => { console.log = log; console.warn = warn; console.info = info; };
}
