"use client";

import { useCallback } from "react";
import { useLocale } from "next-intl";

/** Tri alphabétique d'une liste selon la LANGUE ACTIVE et sur le libellé
 *  AFFICHÉ.
 *
 *  Les listes du jeu (alliances, factions, races, capacités) sont indexées par
 *  leur nom français, qui sert de clé. Les trier sur cette clé — ou avec la
 *  collation "fr" — donne un ordre alphabétique français sous des libellés
 *  traduits : en anglais, « Dwarves » se retrouvait à la place de « Nains ».
 *  On trie donc ce que le joueur lit, avec les règles de sa langue (accents,
 *  umlauts, kana, pinyin…). */
export function triAlpha<T>(items: readonly T[], libelle: (x: T) => string, locale: string): T[] {
  const collator = new Intl.Collator(locale, { sensitivity: "base", numeric: true });
  return items
    .map((x) => [x, libelle(x)] as const)
    .sort((a, b) => collator.compare(a[1], b[1]))
    .map(([x]) => x);
}

export function useTriAlpha(): <T>(items: readonly T[], libelle: (x: T) => string) => T[] {
  const locale = useLocale();
  return useCallback(<T,>(items: readonly T[], libelle: (x: T) => string) => triAlpha(items, libelle, locale), [locale]);
}
