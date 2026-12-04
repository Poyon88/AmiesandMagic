// Réglages communs aux trois initialisations de Sentry (navigateur, serveur
// Node, edge). Un seul endroit, pour que la politique de confidentialité
// décrive UNE configuration et pas trois.
//
// Sentry ne sert ici qu'au SUIVI D'ERREURS :
//   - aucune relecture de session (replay), aucun widget de retour ;
//   - aucune mesure de performance (`tracesSampleRate: 0`) ;
//   - `dataCollection` coupe tout ce que le SDK joint par défaut à un
//     événement et qui identifierait un joueur : identité, cookies (donc le
//     jeton de session Supabase), en-têtes, corps de requêtes, paramètres d'URL
//     (le lien de confirmation porte un code à usage unique), variables locales.
// Rouvrir l'un de ces points oblige à relire `src/content/legal/` : la page
// Cookies et la politique de confidentialité décrivent l'état ci-dessous.
//
// Sans `NEXT_PUBLIC_SENTRY_DSN`, ou hors production, rien n'est envoyé.

export const SENTRY_DSN = process.env.NEXT_PUBLIC_SENTRY_DSN ?? "";

export const sentryOptions = {
  dsn: SENTRY_DSN || undefined,
  enabled: SENTRY_DSN.length > 0 && process.env.NODE_ENV === "production",
  environment: process.env.NEXT_PUBLIC_VERCEL_ENV ?? process.env.VERCEL_ENV ?? process.env.NODE_ENV,
  tracesSampleRate: 0,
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
