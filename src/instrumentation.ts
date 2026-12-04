import * as Sentry from "@sentry/nextjs";

// Point d'entrée d'instrumentation de Next : chargé une fois par runtime
// serveur. Doit rester À CÔTÉ de `app/` (donc dans `src/`), sinon le build de
// production ne le prend pas.
export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    await import("./sentry.server.config");
  }
  if (process.env.NEXT_RUNTIME === "edge") {
    await import("./sentry.edge.config");
  }
}

// Erreurs des composants serveur, des routes d'API et du proxy.
export const onRequestError = Sentry.captureRequestError;
