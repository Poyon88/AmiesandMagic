"use client";

import { getAllRaces, ALLIANCES, getAllianceForRace, getFactionNamesForRace, getAllFactionNames, getAllianceDisplayName } from "@/lib/card-engine/constants";

const ALL_RACES = getAllRaces().sort();

/** Tous les factions du jeu, groupés par alliance — pour le cas « faction seul ». */
const FACTIONS_BY_ALLIANCE: { alliance: string; factions: string[] }[] = Object.keys(ALLIANCES)
  .map((f) => ({ alliance: f, factions: getAllFactionNames(f).sort() }))
  .filter((g) => g.factions.length > 0);

/** Sélecteur Race + Faction, chacun optionnel et choisissable SEUL.
 *  Utilisé par le filtre de pool et l'appartenance d'une cible dans les deux
 *  forges. Côté moteur les deux critères se CUMULENT (race ET faction), sans
 *  autre contrainte : `matchesPoolFilter` et `composedTargetPool` lisent la
 *  race et la faction de chaque carte, pas le registre des factions.
 *
 *  La liste propose donc TOUTES les factions du jeu, race choisie ou non : une
 *  race vit aussi hors des factions où elle est principale (des Humains dans
 *  d'autres factions que celles des Royaumes Libres). Avec une race, ses
 *  factions d'origine passent en tête, dans leur propre groupe — c'est le cas
 *  courant — et les autres suivent, groupées par alliance. */
export default function RaceFactionPicker({
  race,
  faction,
  onChange,
}: {
  race: string;
  faction: string;
  onChange: (race: string, faction: string) => void;
}) {
  const alliance = getAllianceForRace(race);
  const factionsForRace = race ? getFactionNamesForRace(alliance, race) : [];
  const sel: React.CSSProperties = {
    padding: "4px 8px", borderRadius: 5, border: "1px solid #e0e0e0", fontSize: 11, background: "#fff",
  };
  return (
    <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
      <select
        value={race}
        onChange={(e) => {
          // La faction choisie reste : toute combinaison race + faction est valide.
          onChange(e.target.value, faction);
        }}
        style={sel}
      >
        <option value="">— Race ciblée —</option>
        {ALL_RACES.map((r) => <option key={r} value={r}>{r}</option>)}
      </select>
      <select
        value={faction}
        onChange={(e) => onChange(race, e.target.value)}
        style={sel}
        title="Faction optionnelle — cumulée avec la race si les deux sont définies"
      >
        <option value="">{race ? "(faction optionnelle)" : "— Faction ciblée —"}</option>
        {factionsForRace.length > 0 && (
          <optgroup label={`Factions de la race ${race}`}>
            {factionsForRace.map((c) => <option key={c} value={c}>{c}</option>)}
          </optgroup>
        )}
        {FACTIONS_BY_ALLIANCE.map((g) => {
          const autres = g.factions.filter((c) => !factionsForRace.includes(c));
          return autres.length === 0 ? null : (
            <optgroup key={g.alliance} label={getAllianceDisplayName(g.alliance)}>
              {autres.map((c) => <option key={c} value={c}>{c}</option>)}
            </optgroup>
          );
        })}
      </select>
    </div>
  );
}
