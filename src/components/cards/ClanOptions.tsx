import { getClansForFaction } from "@/lib/card-engine/clans";

/** Options d'un sélecteur de clan.
 *
 *  Faction choisie : ses dix clans, à plat. Sinon : tous les clans, regroupés
 *  par faction — le filtre reste donc visible et utilisable sans passer d'abord
 *  par la faction (un sélecteur qui n'apparaît qu'après coup ne se trouve pas). */
export default function ClanOptions({
  faction, factions, clanName, factionName, clanTitle,
}: {
  faction: string | null | undefined;
  /** Factions proposées quand aucune n'est choisie (déjà restreintes à l'alliance). */
  factions: string[];
  clanName?: (clan: string) => string;
  factionName?: (faction: string) => string;
  clanTitle?: (clan: string) => string;
}) {
  const option = (c: string) => (
    <option key={c} value={c} title={clanTitle?.(c)}>{clanName ? clanName(c) : c}</option>
  );
  const propres = getClansForFaction(faction);
  if (propres.length > 0) return <>{propres.map(option)}</>;
  return (
    <>
      {factions.filter((f) => getClansForFaction(f).length > 0).map((f) => (
        <optgroup key={f} label={factionName ? factionName(f) : f}>
          {getClansForFaction(f).map(option)}
        </optgroup>
      ))}
    </>
  );
}
