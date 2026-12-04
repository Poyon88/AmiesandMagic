"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useTranslations } from "next-intl";
import { AmButton } from "@/components/ui/AmButton";
import { SENTRY_DSN } from "@/lib/monitoring/sentry-options";
import {
  EVT_ROUVRIR,
  enregistrerChoixDiagnostic,
  lireChoixDiagnostic,
  type ChoixDiagnostic,
} from "@/lib/consent/diagnostic";

// Demande d'accord pour la relecture de session. Affichée tant que le joueur
// n'a pas répondu, et de nouveau s'il demande à modifier son choix depuis la
// page Cookies.
//
// « Accepter » et « Refuser » ont le MÊME poids visuel et demandent le même
// nombre de clics : un refus plus difficile qu'un accord ne vaut pas
// consentement.
//
// Jamais pendant une partie (le plateau occupe tout l'écran et un chrono
// tourne) ni dans l'administration.
export default function BandeauDiagnostic() {
  const t = useTranslations("consent");
  const pathname = usePathname();
  const [ouvert, setOuvert] = useState(false);

  useEffect(() => {
    // Lu après le montage : le stockage local n'existe pas côté serveur, et le
    // lire au rendu ferait diverger l'hydratation.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (lireChoixDiagnostic() === null) setOuvert(true);
    const rouvrir = () => setOuvert(true);
    window.addEventListener(EVT_ROUVRIR, rouvrir);
    return () => window.removeEventListener(EVT_ROUVRIR, rouvrir);
  }, []);

  if (!SENTRY_DSN || !ouvert) return null;
  if (pathname.startsWith("/game/") || pathname.startsWith("/admin")) return null;

  const repondre = (choix: ChoixDiagnostic) => {
    enregistrerChoixDiagnostic(choix);
    setOuvert(false);
  };

  return (
    <div
      role="dialog"
      aria-labelledby="am-consent-title"
      className="am-glass"
      style={{
        position: "fixed",
        left: "max(16px, env(safe-area-inset-left))",
        bottom: "max(16px, env(safe-area-inset-bottom))",
        width: "min(420px, calc(100vw - 32px))",
        zIndex: 9000,
        padding: 20,
      }}
    >
      <h2 id="am-consent-title" className="font-display text-base text-am-gold-bright">
        {t("title")}
      </h2>
      <p className="mt-2 text-sm leading-relaxed text-am-ink-soft">{t("body")}</p>
      <p className="mt-2 text-sm">
        <Link href="/legal/cookies" className="underline text-am-ink-soft hover:text-am-ink">
          {t("learn_more")}
        </Link>
      </p>
      <div className="mt-4 flex gap-3">
        <AmButton variant="ghost" size="sm" className="flex-1" onClick={() => repondre("denied")}>
          {t("refuse")}
        </AmButton>
        <AmButton variant="ghost" size="sm" className="flex-1" onClick={() => repondre("granted")}>
          {t("accept")}
        </AmButton>
      </div>
    </div>
  );
}
