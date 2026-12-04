import * as Sentry from "@sentry/nextjs";
import { replayRates, sentryOptions } from "@/lib/monitoring/sentry-options";
import { EVT_CHOIX, lireChoixDiagnostic, type ChoixDiagnostic } from "@/lib/consent/diagnostic";

Sentry.init({ ...sentryOptions, ...replayRates });

// Relecture de session : l'intégration n'est AJOUTÉE qu'après accord. Tant
// qu'elle ne l'est pas, les taux ci-dessus sont sans effet et rien n'est écrit
// dans le navigateur.
//
// Texte et saisies masqués (noms de joueurs, emails, mots de passe ne quittent
// pas le navigateur) ; les images restent visibles : ce sont les illustrations
// des cartes, sans lesquelles une relecture de partie ne montre rien.
let relectureAjoutee = false;

function appliquerChoix(choix: ChoixDiagnostic | null) {
  if (!sentryOptions.enabled) return;
  if (choix === "granted") {
    if (relectureAjoutee) {
      Sentry.getReplay()?.start();
      return;
    }
    relectureAjoutee = true;
    Sentry.addIntegration(
      Sentry.replayIntegration({ maskAllText: true, maskAllInputs: true, blockAllMedia: false }),
    );
  } else if (relectureAjoutee) {
    // Retrait de l'accord en cours de visite : arrêt immédiat.
    void Sentry.getReplay()?.stop();
  }
}

appliquerChoix(lireChoixDiagnostic());
window.addEventListener(EVT_CHOIX, (e) => {
  appliquerChoix((e as CustomEvent<ChoixDiagnostic>).detail);
});

export const onRouterTransitionStart = Sentry.captureRouterTransitionStart;
