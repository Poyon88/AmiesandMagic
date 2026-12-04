import * as Sentry from "@sentry/nextjs";
import { sentryOptions } from "@/lib/monitoring/sentry-options";

// Suivi d'erreurs côté navigateur. Volontairement SANS `replayIntegration` ni
// `feedbackIntegration` : voir `src/lib/monitoring/sentry-options.ts`.
Sentry.init(sentryOptions);

export const onRouterTransitionStart = Sentry.captureRouterTransitionStart;
