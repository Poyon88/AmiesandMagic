// Consentement à la RELECTURE DE SESSION (Sentry Replay), seul traitement du
// site qui écrit dans le navigateur sans être strictement nécessaire.
//
// Le choix lui-même est conservé dans le stockage local : mémoriser une
// réponse à une demande de consentement est strictement nécessaire, et ne
// demande donc pas de consentement à son tour.
//
// Trois états : accepté, refusé, pas encore répondu (`null`). Tant que le
// joueur n'a pas répondu, RIEN n'est enregistré : l'absence de réponse vaut
// refus.

export type ChoixDiagnostic = "granted" | "denied";

const CLE = "am-consent-diagnostic";
/** Émis à chaque changement de choix ; `detail` = le nouveau choix. */
export const EVT_CHOIX = "am:consent-diagnostic";
/** Demande de rouvrir le bandeau (page Cookies → « Modifier mon choix »). */
export const EVT_ROUVRIR = "am:consent-diagnostic-open";

export function lireChoixDiagnostic(): ChoixDiagnostic | null {
  try {
    const v = window.localStorage.getItem(CLE);
    return v === "granted" || v === "denied" ? v : null;
  } catch {
    // Stockage indisponible (navigation privée stricte, réglage du navigateur) :
    // on ne peut pas retenir un accord, donc on fait comme s'il n'existait pas.
    return null;
  }
}

export function enregistrerChoixDiagnostic(choix: ChoixDiagnostic) {
  try {
    window.localStorage.setItem(CLE, choix);
  } catch {
    // Le choix vaudra pour la page en cours seulement.
  }
  window.dispatchEvent(new CustomEvent<ChoixDiagnostic>(EVT_CHOIX, { detail: choix }));
}

export function rouvrirBandeauDiagnostic() {
  window.dispatchEvent(new Event(EVT_ROUVRIR));
}
