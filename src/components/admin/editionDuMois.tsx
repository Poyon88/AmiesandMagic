"use client";

// « Du mois » — rattacher un héros, un plateau ou un dos à l'édition
// d'abonnement d'un mois, depuis sa propre fiche d'administration.
//
// Ce n'est PAS une rareté en base : un élément du mois est Peu Commun, réservé
// à l'abonnement et rattaché à une édition. Le sélecteur de rareté le propose
// comme une catégorie à part, et un second sélecteur choisit le mois.
import { useCallback, useEffect, useState } from "react";
import { getAllianceDisplayName } from "@/lib/card-engine/constants";
import { editionMonth, nextEditionMonth } from "@/lib/payments/subscription";

/** Valeur du sélecteur de rareté pour un élément du mois. */
export const DU_MOIS = "__du_mois";

export type CleEdition = "hero_id" | "board_id" | "card_back_id";

export interface EditionAdmin {
  month: string;
  alliance: string | null;
  hero_id: number | null;
  board_id: number | null;
  card_back_id: number | null;
  published_at: string | null;
}

export const nomDuMois = (month: string) =>
  new Date(`${month}T12:00:00Z`).toLocaleDateString("fr-FR", { month: "long", year: "numeric", timeZone: "UTC" });

/** Le mois en cours et les onze suivants (clés AAAA-MM-01, mois de Paris). */
function moisProposes(): string[] {
  const mois = [editionMonth()];
  while (mois.length < 12) mois.push(nextEditionMonth(mois[mois.length - 1]));
  return mois;
}

async function lireEditions(): Promise<EditionAdmin[]> {
  try {
    const res = await fetch("/api/admin/subscription");
    const json = await res.json();
    // Sans la migration de l'abonnement, la route échoue : aucun élément du mois.
    return res.ok && Array.isArray(json?.editions) ? json.editions : [];
  } catch {
    return [];
  }
}

/** Éditions connues, vues depuis un type d'élément. */
export function useEditions(cle: CleEdition) {
  const [editions, setEditions] = useState<EditionAdmin[]>([]);
  const reload = useCallback(async () => setEditions(await lireEditions()), []);
  useEffect(() => {
    let actif = true;
    lireEditions().then((e) => { if (actif) setEditions(e); });
    return () => { actif = false; };
  }, []);

  return {
    editions,
    reload,
    /** Édition à laquelle l'élément est rattaché, ou null. */
    editionDe: (id: number) => editions.find((e) => e[cle] === id) ?? null,
    /** Mois encore modifiables : une édition publiée ne change plus. */
    moisLibres: moisProposes().filter((m) => !editions.find((e) => e.month === m)?.published_at),
  };
}

/** Options d'un sélecteur de mois : le nom du mois, l'alliance déjà fixée par
 *  l'édition, et l'avertissement si un autre élément occupe déjà la place. */
export function OptionsMois({
  mois, editions, cle, idCourant, moisCourant,
}: {
  mois: string[];
  editions: EditionAdmin[];
  cle: CleEdition;
  /** L'élément en cours d'édition : il n'est pas « un autre » dans son propre mois. */
  idCourant?: number | null;
  /** Mois actuel de l'élément : gardé dans la liste même s'il n'est plus proposé. */
  moisCourant?: string | null;
}) {
  const liste = moisCourant && !mois.includes(moisCourant) ? [moisCourant, ...mois] : mois;
  return (
    <>
      {liste.map((m) => {
        const ed = editions.find((e) => e.month === m);
        const occupe = ed?.[cle] != null && ed[cle] !== idCourant;
        return (
          <option key={m} value={m}>
            {nomDuMois(m)}
            {ed?.alliance ? ` — ${getAllianceDisplayName(ed.alliance)}` : ""}
            {occupe ? " (remplace l'élément déjà choisi)" : ""}
          </option>
        );
      })}
    </>
  );
}

/** Rappel affiché sous le sélecteur de mois. */
export const AIDE_DU_MOIS =
  "Peu Commun, réservé aux abonnés de ce mois : ni forge, ni enchères, tirage illimité numéroté dans l'ordre d'arrivée. " +
  "L'édition prend l'alliance du premier élément retenu ; elle se publie dans Abonnement. " +
  "Le plateau et le dos du mois sont ceux d'une même faction, et le héros du mois, s'il a une faction, est de la même.";
