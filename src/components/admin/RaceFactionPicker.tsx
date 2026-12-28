"use client";

import { getAllRaces, ALLIANCES, getAllianceForRace, getFactionNamesForRace, getAllFactionNames, getAllianceDisplayName } from "@/lib/card-engine/constants";

const ALL_RACES = getAllRaces().sort();

/** Tous les factions du jeu, groupés par alliance — pour le cas « faction seul ». */
const FACTIONS_BY_ALLIANCE: { alliance: string; factions: string[] }[] = Object.keys(ALLIANCES)
  .map((f) => ({ alliance: f, factions: getAllFactionNames(f).sort() }))
  .filter((g) => g.factions.length > 0);

/** Sélecteur Race + Faction, chacun optionnel et choisissable SEUL.
 *  Utilisé par le filtre de pool et l'appartenance
 *  d'une cible dans les deux forges. La faction prime sur la race côté moteur.
 *
 *  - race choisie ⇒ la liste des factions se restreint à ceux de cette race ;
 *  - race vide   ⇒ TOUS les factions du jeu, groupés par alliance. Auparavant le
 *    sélecteur de faction restait verrouillé tant qu'aucune race n'était choisie,
 *    alors que le moteur accepte une faction sans race sur tous ces chemins. */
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
          const r = e.target.value;
          // La faction ne survit au changement de race que s'il reste compatible.
          const keep = r ? getFactionNamesForRace(getAllianceForRace(r), r).includes(faction) : true;
          onChange(r, keep ? faction : "");
        }}
        style={sel}
      >
        <option value="">— Race ciblée —</option>
        {ALL_RACES.map((r) => <option key={r} value={r}>{r}</option>)}
      </select>
      <select
        value={faction}
        onChange={(e) => onChange(race, e.target.value)}
        disabled={!!race && factionsForRace.length === 0}
        style={sel}
        title="Faction optionnelle — prioritaire sur la race si elle est définie"
      >
        <option value="">{race ? (factionsForRace.length === 0 ? "aucune faction" : "(faction optionnelle)") : "— Faction ciblée —"}</option>
        {race
          ? factionsForRace.map((c) => <option key={c} value={c}>{c}</option>)
          : FACTIONS_BY_ALLIANCE.map((g) => (
              <optgroup key={g.alliance} label={getAllianceDisplayName(g.alliance)}>
                {g.factions.map((c) => <option key={c} value={c}>{c}</option>)}
              </optgroup>
            ))}
      </select>
    </div>
  );
}
