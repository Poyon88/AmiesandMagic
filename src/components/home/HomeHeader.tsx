"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { createClient } from "@/lib/supabase/client";
import GoldBalance from "@/components/shared/GoldBalance";
import NotificationBell from "@/components/shared/NotificationBell";
import RewardGiftModal from "@/components/shared/RewardGiftModal";
import EssenceBadge from "@/components/shared/EssenceBadge";
import CreditBadge from "@/components/shared/CreditBadge";
import TicketBadge from "@/components/shared/TicketBadge";
import SubscriptionBadge from "@/components/shared/SubscriptionBadge";
import SettingsModal from "@/components/shared/SettingsModal";
import LanguageSelector from "@/components/shared/LanguageSelector";
import { useTranslations } from "next-intl";
import Marque from "@/components/shared/Marque";

interface HomeHeaderProps {
  username: string;
  goldBalance: number;
  /** Dette de pièces d'or : reliquat d'un remboursement Stripe dont l'or avait
   *  déjà été dépensé. Tant qu'elle est non nulle, le joueur ne peut rien
   *  dépenser (cf. gold_spendable). Défaut 0 — les appelants qui ne la
   *  connaissent pas affichent le solde comme avant. */
  goldDebt?: number;
  /** When set, an "← back" link is shown at the far left, taking
   *  precedence over the title. Used by /collection-hub and /heroes. */
  backHref?: string;
  backLabel?: string;
}

// Shared header for the authenticated home + sub-pages. Mirrors the
// landing's navbar pattern (translucent → opaque at scroll, Cinzel
// title in gold) so the visual transition feels continuous. All
// interactive items expose aria-labels for screen readers.
export default function HomeHeader({ username, goldBalance, goldDebt = 0, backHref, backLabel }: HomeHeaderProps) {
  const router = useRouter();
  const supabase = createClient();
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [scrolled, setScrolled] = useState(false);
  const t = useTranslations("home");

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 30);
    window.addEventListener("scroll", onScroll, { passive: true });
    onScroll();
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  async function handleLogout() {
    await supabase.auth.signOut();
    router.push("/login");
    router.refresh();
  }

  return (
    <>
      {/* Skip-link — only visible on keyboard focus */}
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-[200] focus:px-4 focus:py-2 focus:rounded-md focus:bg-[#c8a84e] focus:text-[#0a0a18] focus:font-bold"
      >
        {t('skip_to_content')}
      </a>

      <header
        // Application installée sur iPhone / iPad : décalage sous la barre d'état,
        // réglé dans globals.css (.am-entete).
        // Téléphone : DEUX rangées. La première garde le retour et les commandes
        // (cloche, langue, réglages, déconnexion) ; les soldes passent dessous.
        // Sur une seule rangée, tout débordait de l'écran : le lien de retour se
        // retrouvait écrasé sous le solde d'or, et les commandes hors de vue.
        className="fixed top-0 inset-x-0 z-[100] flex flex-wrap items-center gap-x-2 md:gap-x-3 gap-y-2 px-4 md:px-8 am-entete py-3 md:py-4 transition-all duration-500"
        style={{
          background: scrolled
            ? "linear-gradient(180deg, rgba(15,13,26,0.92), rgba(8,7,15,0.86))"
            : "linear-gradient(180deg, rgba(15,13,26,0.45), rgba(8,7,15,0.1))",
          borderBottom: scrolled
            ? "1px solid var(--am-gild)"
            : "1px solid transparent",
          boxShadow: scrolled ? "0 8px 34px rgba(0,0,0,0.5)" : "none",
          backdropFilter: "blur(12px)",
          WebkitBackdropFilter: "blur(12px)",
        }}
        role="banner"
        data-scrolled={scrolled}
      >
        {/* Gilded hairline that glows in once scrolled */}
        <div
          className="am-header-rule absolute inset-x-0 bottom-0 h-px pointer-events-none transition-opacity duration-500"
          style={{
            opacity: scrolled ? 1 : 0,
            background: "linear-gradient(90deg, transparent, var(--am-gild-strong), transparent)",
          }}
          aria-hidden="true"
        />

        <div className="flex items-center gap-3 md:gap-5 min-w-0 mr-auto">
          {backHref ? (
            <Link
              href={backHref}
              className="group inline-flex items-center gap-2 text-sm md:text-base text-am-ink-soft hover:text-am-gold transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-am-gold focus-visible:ring-offset-2 focus-visible:ring-offset-am-bg-0 rounded px-2 py-1"
              aria-label={backLabel ?? t('collection_back')}
            >
              <span aria-hidden="true" className="transition-transform group-hover:-translate-x-0.5">←</span>
              <span className="hidden lg:inline whitespace-nowrap font-display tracking-wide">{backLabel ?? t('collection_back')}</span>
            </Link>
          ) : (
            <Link
              href="/landing"
              className="group flex items-center gap-2.5 focus:outline-none focus-visible:ring-2 focus-visible:ring-am-gold focus-visible:ring-offset-2 focus-visible:ring-offset-am-bg-0 rounded"
              aria-label="Armies of Legends — Landing page"
            >
              {/* Sigil mark */}
              <span
                className="am-sigil grid place-items-center w-8 h-8 md:w-9 md:h-9 rounded-lg shrink-0 transition-transform group-hover:rotate-[8deg]"
                style={{
                  background: "linear-gradient(135deg, #f4e09a, #d8b25a 50%, #9a7730)",
                  boxShadow: "0 4px 14px rgba(216,178,90,0.35), inset 0 1px 0 rgba(255,255,255,0.4)",
                }}
                aria-hidden="true"
              >
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#1a1408" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M12 2 4 6v6c0 5 3.5 8 8 10 4.5-2 8-5 8-10V6z" />
                </svg>
              </span>
              <span
                className="am-brand-nom am-foil-text font-display text-base md:text-xl font-bold tracking-wider truncate"
                translate="no"
              >
                <Marque />
              </span>
            </Link>
          )}
        </div>

        {/* Soldes. Sous md : seconde rangée, sur toute la largeur. */}
        <div className="order-last md:order-none basis-full md:basis-auto flex items-center justify-between md:justify-end gap-2 md:gap-3">
          {/* À partir de xl seulement : sur un téléphone tenu à l'horizontale (plus
              large que md) le message passait sous le lien de retour. */}
          <span className="hidden xl:inline whitespace-nowrap text-sm text-am-ink-soft mr-1">
            {t('welcome')}{" "}
            <span className="am-foil-text font-display font-semibold">
              {username}
            </span>
          </span>

          {/* Le solde mène à la boutique : c'est là qu'on en rajoute. Une dette
              (reliquat d'un remboursement dont l'or était déjà dépensé) se
              signale ici même — c'est le seul endroit que le joueur regarde
              pour connaître sa bourse, et taire la dette rendrait
              incompréhensible le blocage de ses enchères. */}
          <Link
            href="/boutique"
            className={`px-3 py-1.5 rounded-lg bg-am-bg-0/60 ${goldDebt > 0 ? "border border-red-500/60" : "am-gild-border"}`}
            aria-label={goldDebt > 0 ? `${goldBalance} or, dette de ${goldDebt}` : `${goldBalance} or`}
            title={goldDebt > 0 ? `Dette de ${goldDebt} pièces d'or — enchères bloquées` : undefined}
          >
            <GoldBalance amount={goldBalance} size="sm" />
            {goldDebt > 0 && (
              <span className="ml-1.5 text-xs font-semibold text-red-400">−{goldDebt}</span>
            )}
          </Link>

          <EssenceBadge />

          <CreditBadge />

          <TicketBadge />

          <SubscriptionBadge />
        </div>

        {/* Commandes : toujours sur la première rangée, à droite. */}
        <div className="flex items-center gap-2 md:gap-3">
          <NotificationBell />

          {/* Téléphone : le code de la langue suffit, le nom ne tient pas. */}
          <span className="md:hidden"><LanguageSelector compact /></span>
          <span className="hidden md:block"><LanguageSelector /></span>

          <button
            type="button"
            onClick={() => setSettingsOpen(true)}
            className="grid place-items-center w-9 h-9 text-am-gold am-gild-border bg-am-gold/[0.06] hover:bg-am-gold/15 rounded-lg transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-am-gold"
            aria-label={t('settings')}
            title={t('settings')}
          >
            <span aria-hidden="true" className="text-base">⚙</span>
          </button>

          <button
            type="button"
            onClick={handleLogout}
            className="px-3 md:px-4 py-1.5 text-xs md:text-sm font-display font-semibold text-am-ink-soft hover:text-am-ember am-gild-border bg-am-gold/[0.06] hover:bg-am-ember/10 hover:border-am-ember/40 rounded-lg transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-am-gold"
            aria-label={t('logout')}
          >
            {t('logout')}
          </button>
        </div>
      </header>

      <SettingsModal isOpen={settingsOpen} onClose={() => setSettingsOpen(false)} />
      <RewardGiftModal />
    </>
  );
}
