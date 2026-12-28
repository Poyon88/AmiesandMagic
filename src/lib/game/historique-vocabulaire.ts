// Lecture de l'historique des parties écrit AVANT le renommage technique
// faction → alliance (2026-12).
//
// `match_state`, `match_setups` et `match_actions` stockent du JSON produit par
// le moteur : cartes, viviers, filtres. Ces lignes ne sont pas réécrites en
// base ; une partie commencée sous l'ancien code et reprise ou soldée sous le
// nouveau est convertie ICI, à la lecture. Seules les CLÉS changent — les
// valeurs (« Elfes », « Humains »…) sont les mêmes avant et après.
//
// La conversion est idempotente : un document déjà au nouveau format ne
// contient aucune clé « faction », il ressort tel quel.

const ANCIEN = /faction/i;

function nouvelleCle(cle: string): string {
  return cle.replace(/faction/gi, (m) =>
    m === m.toUpperCase() ? "ALLIANCE" : m[0] === "F" ? "Alliance" : "alliance");
}

/** Renvoie `v` avec ses clés d'avant le renommage converties, en profondeur.
 *  Ne modifie pas l'objet reçu ; renvoie le MÊME objet quand rien n'est à
 *  convertir (pas de copie inutile d'un état de partie volumineux). */
export function lireHistorique<T>(v: T): T {
  if (Array.isArray(v)) {
    let change = false;
    const out = v.map((x) => {
      const y = lireHistorique(x);
      if (y !== x) change = true;
      return y;
    });
    return (change ? out : v) as T;
  }
  if (v && typeof v === "object") {
    let change = false;
    const out: Record<string, unknown> = {};
    for (const [k, x] of Object.entries(v as Record<string, unknown>)) {
      const y = lireHistorique(x);
      const cle = ANCIEN.test(k) ? nouvelleCle(k) : k;
      if (y !== x || cle !== k) change = true;
      out[cle] = y;
    }
    return (change ? out : v) as T;
  }
  return v;
}
