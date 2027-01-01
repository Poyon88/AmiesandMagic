"use client";

// Tuile « Deck au hasard » et son réglage de portée : hasard complet, une
// alliance, ou une faction. Partagée par la recherche de partie en ligne et
// l'écran « contre l'ordinateur ». Les factions proposées sont celles où un
// tirage est POSSIBLE pour le tireur (collection du joueur, ou tout le
// catalogue pour l'ordinateur) — lues à la première ouverture seulement.
import { useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import { useVocab } from "@/i18n/useVocab";

export type PorteeHasard = { portee: "tout" } | { portee: "alliance"; valeur: string } | { portee: "faction"; valeur: string };
type Tireur = "moi" | "ordinateur";
interface FactionTirable { faction: string; alliance: string }

/** Tire le deck éphémère côté serveur. Rend son id et son nom, ou un code
 *  d'erreur (`aucune_faction`, `portee_invalide`, `erreur`…). */
export async function creerDeckHasard(pour: Tireur, portee: PorteeHasard): Promise<{ deckId: number; nom: string } | { erreur: string }> {
  try {
    const r = await fetch("/api/decks/hasard", {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ pour, ...portee }),
    });
    const corps = await r.json().catch(() => null);
    if (!r.ok || typeof corps?.deckId !== "number") return { erreur: (corps?.error as string) ?? "erreur" };
    return { deckId: corps.deckId, nom: corps.nom as string };
  } catch {
    return { erreur: "erreur" };
  }
}

const cle = (p: PorteeHasard) => (p.portee === "tout" ? "tout" : `${p.portee}:${p.valeur}`);
function lire(v: string): PorteeHasard {
  const i = v.indexOf(":");
  if (i === -1) return { portee: "tout" };
  return { portee: v.slice(0, i) as "alliance" | "faction", valeur: v.slice(i + 1) };
}

export default function ChoixDeckHasard({
  pour, choisi, onChoisir, portee, onPortee, onDisponible, classeTuile,
}: {
  pour: Tireur;
  choisi: boolean;
  onChoisir: () => void;
  portee: PorteeHasard;
  onPortee: (p: PorteeHasard) => void;
  /** Un tirage est-il possible ? `false` tant que la liste n'est pas lue ou si elle est vide. */
  onDisponible: (possible: boolean) => void;
  classeTuile: (choisie: boolean) => string;
}) {
  const t = useTranslations("game");
  const vocab = useVocab();
  const [factions, setFactions] = useState<FactionTirable[] | null>(null);
  const [echec, setEchec] = useState(false);

  useEffect(() => {
    if (!choisi || factions !== null || echec) return;
    let vivant = true;
    fetch(`/api/decks/hasard?pour=${pour}`)
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
      .then((d: { factions: FactionTirable[] }) => { if (vivant) { setFactions(d.factions ?? []); onDisponible((d.factions ?? []).length > 0); } })
      .catch(() => { if (vivant) { setEchec(true); onDisponible(false); } });
    return () => { vivant = false; };
  }, [choisi, factions, echec, pour, onDisponible]);

  const alliances = [...new Set((factions ?? []).map((f) => f.alliance))]
    .sort((a, b) => vocab.allianceName(a).localeCompare(vocab.allianceName(b)));

  return (
    <div>
      <button onClick={onChoisir} data-deck-hasard={pour} className={classeTuile(choisi)}>
        <div className="font-display font-semibold text-am-ink tracking-wide">🎲 {t("hasard_tuile")}</div>
        <div className="text-xs text-am-jade mt-0.5">{t(pour === "moi" ? "hasard_sous_titre_moi" : "hasard_sous_titre_ordinateur")}</div>
      </button>
      {choisi && (
        <div className="mt-2 mb-1 pl-3 border-l border-am-gold/30">
          {echec ? (
            <p className="text-sm text-am-ember">{t("hasard_erreur")}</p>
          ) : factions === null ? (
            <p className="text-sm text-am-ink-soft italic">{t("hasard_chargement")}</p>
          ) : factions.length === 0 ? (
            <p className="text-sm text-am-ink-soft italic">{t("hasard_aucune_faction")}</p>
          ) : (
            <select
              value={cle(portee)}
              onChange={(e) => onPortee(lire(e.target.value))}
              aria-label={t("hasard_portee")}
              className="w-full rounded-md border border-am-gold/30 bg-am-bg-1 px-3 py-2 text-sm text-am-ink focus:outline-none focus-visible:ring-2 focus-visible:ring-am-gold/60"
            >
              <option value="tout">{t("hasard_tout")}</option>
              {alliances.map((a) => (
                <optgroup key={a} label={vocab.allianceName(a)}>
                  <option value={`alliance:${a}`}>{t("hasard_toute_alliance", { alliance: vocab.allianceName(a) })}</option>
                  {factions.filter((f) => f.alliance === a).map((f) => (
                    <option key={f.faction} value={`faction:${f.faction}`}>{vocab.factionName(f.faction)}</option>
                  ))}
                </optgroup>
              ))}
            </select>
          )}
        </div>
      )}
    </div>
  );
}
