import * as Sentry from "@sentry/nextjs";

// Réglages communs aux trois initialisations de Sentry (navigateur, serveur
// Node, edge). Un seul endroit, pour que la politique de confidentialité
// décrive UNE configuration et pas trois.
//
// Ce qui est actif (arbitrage du 2026-12-04 : « tout, relecture comprise ») :
//   - erreurs, partout ;
//   - mesure de performance : 10 % des requêtes en production, tout en local ;
//   - journaux : les `console.warn` et `console.error` sont transmis ;
//   - relecture de session : navigateur seulement, et SEULEMENT après accord
//     du joueur (cf. src/lib/consent/diagnostic.ts) — elle écrit dans le
//     stockage du navigateur, ce qui exige un consentement préalable.
//
// Ce qui reste coupé, et doit le rester sans relecture des textes légaux :
// `dataCollection` retire tout ce que le SDK joint par défaut à un événement
// et qui identifierait un joueur — identité, cookies (donc le jeton de session
// Supabase), en-têtes, corps de requêtes, paramètres d'URL (le lien de
// confirmation porte un code à usage unique), variables locales.
// `src/content/legal/` décrit exactement cet état.
//
// Sans `NEXT_PUBLIC_SENTRY_DSN`, rien n'est envoyé.

export const SENTRY_DSN = process.env.NEXT_PUBLIC_SENTRY_DSN ?? "";

const EN_PRODUCTION = process.env.NODE_ENV === "production";

export const sentryOptions = {
  dsn: SENTRY_DSN || undefined,
  enabled: SENTRY_DSN.length > 0,
  environment: process.env.NEXT_PUBLIC_VERCEL_ENV ?? process.env.VERCEL_ENV ?? process.env.NODE_ENV,
  tracesSampleRate: EN_PRODUCTION ? 0.1 : 1.0,
  integrations: [Sentry.consoleLoggingIntegration({ levels: ["warn", "error"] })],
  dataCollection: {
    userInfo: false,
    cookies: false,
    httpHeaders: false,
    httpBodies: [],
    urlQueryParams: false,
    genAI: { inputs: false, outputs: false },
    databaseQueryData: false,
    stackFrameVariables: false,
  },
};

/** Part des sessions enregistrées, parmi les joueurs qui ont ACCEPTÉ. */
export const replayRates = {
  /** Une session sur dix, tirée au début de la visite. */
  replaysSessionSampleRate: 0.1,
  /** Toute session où une erreur survient : c'est celle qu'on veut revoir. */
  replaysOnErrorSampleRate: 1.0,
};
