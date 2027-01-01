"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { useRouter } from "next/navigation";
import Image from "next/image";
import { useVocab } from "@/i18n/useVocab";
import { DECK_SIZE } from "@/lib/game/constants";
import { FEATURED_FORMAT_CODE } from "@/lib/game/format-order";
import AmAtmosphere from "@/components/ui/AmAtmosphere";
import { AmButton } from "@/components/ui/AmButton";

interface DeckWithCount {
  id: number;
  name: string;
  cardCount: number;
  updated_at: string;
  heroThumbnail?: string | null;
  formatId?: number | null;
  formatCode?: string | null;
  formatName?: string | null;
  /** Format fermé : le deck se modifie, mais ne se joue pas pour l'instant. */
  formatFerme?: boolean;
  /** Alliances à racheter pour rendre le deck jouable. Vide = rien à faire.
   *  Non vide seulement après une reprise d'alliance (remboursement Stripe). */
  missingAlliances?: string[];
  /** Cartes du deck que le joueur ne possède plus. */
  missingCount?: number;
  /** Exemplaires d'objets encore dans le deck (enregistré avant la règle) :
   *  le deck ne se lance pas tant qu'ils n'ont pas été retirés. */
  itemCount?: number;
  /** Exemplaires de cartes passées Retirée/Exclue depuis : le deck ne se lance
   *  pas tant qu'elles n'ont pas été remplacées (ou que la carte revient). */
  unavailableCount?: number;
  /** Héros d'une autre faction que les cartes du deck : à corriger avant de jouer. */
  heroOffFaction?: boolean;
}

const NONE = "__none__";

export default function DeckList({ decks }: { decks: DeckWithCount[] }) {
  const router = useRouter();
  const t = useTranslations("deck");
  const tStatus = useTranslations("cardStatus");
  const vocab = useVocab();
  const [deletingId, setDeletingId] = useState<number | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<number | null>(null);
  // Refus de suppression renvoyé par l'API (deck engagé dans une partie en
  // cours…) : affiché sur la carte du deck, sinon le deck « reste là » sans
  // explication.
  const [deleteError, setDeleteError] = useState<{ id: number; message: string } | null>(null);
  const [choixFormat, setChoixFormat] = useState<string | null>(null);

  // Formats dans lesquels le joueur A des decks — et seulement ceux-là : un
  // format sans deck n'a pas de bouton. Le format du jeu (Expert · Standard)
  // vient en tête, les autres dans l'ordre de la base, « Sans format » en
  // dernier.
  const formatOptions = (() => {
    const byId = new Map<number, { label: string; featured: boolean }>();
    let hasNone = false;
    for (const d of decks) {
      if (d.formatId != null) {
        byId.set(d.formatId, {
          label: vocab.formatName(d.formatCode, d.formatName ?? t("format_number", { id: d.formatId })),
          featured: d.formatCode === FEATURED_FORMAT_CODE,
        });
      } else hasNone = true;
    }
    const opts = [...byId.entries()]
      .sort((a, b) => Number(b[1].featured) - Number(a[1].featured) || a[0] - b[0])
      .map(([id, f]) => ({ value: String(id), label: f.label }));
    if (hasNone) opts.push({ value: NONE, label: t("no_format") });
    return opts;
  })();

  // Pas de « Tous » : on regarde un format à la fois, celui du jeu par défaut.
  // Un choix devenu sans objet (dernier deck du format supprimé) retombe sur
  // le défaut au lieu d'afficher une liste vide.
  const plusieursFormats = formatOptions.length > 1;
  const selectedFormat =
    formatOptions.find((o) => o.value === choixFormat)?.value ?? formatOptions[0]?.value ?? null;

  const filteredDecks = !plusieursFormats
    ? decks
    : selectedFormat === NONE
      ? decks.filter((d) => d.formatId == null)
      : decks.filter((d) => String(d.formatId) === selectedFormat);

  async function handleDelete(deckId: number) {
    setDeletingId(deckId);
    setDeleteError(null);
    try {
      const res = await fetch("/api/decks", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: deckId }),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => null);
        console.error("Delete failed:", data?.error);
        setDeleteError({ id: deckId, message: data?.error || `Suppression impossible (${res.status})` });
      }
    } catch (err) {
      console.error("Delete error:", err);
      setDeleteError({ id: deckId, message: "Suppression impossible : erreur réseau." });
    }
    setConfirmDeleteId(null);
    setDeletingId(null);
    router.refresh();
  }

  return (
    <div className="am-page-haut relative min-h-screen bg-am-bg-0 px-5 py-8 sm:px-8 sm:py-10">
      <AmAtmosphere />

      <div className="mx-auto">
        {/* Header */}
        <div className="am-animate-rise flex flex-col gap-5 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <p className="font-[family-name:var(--font-cinzel),serif] text-xs font-bold uppercase tracking-[0.32em] text-am-arcane-bright">
              {t("compose_your_army")}
            </p>
            <h1 className="am-foil-text mt-2 font-[family-name:var(--font-cinzel),serif] text-4xl font-bold sm:text-5xl">
              {t("my_decks")}
            </h1>
            <p className="mt-2 font-[family-name:var(--font-crimson),serif] text-sm italic text-am-ink-soft">
              {plusieursFormats
                ? t("decks_in_format", { count: filteredDecks.length })
                : t("decks_in_armory", { count: filteredDecks.length })}
            </p>
          </div>
          <div className="flex gap-3">
            <AmButton
              variant="gold"
              size="sm"
              onClick={() => router.push("/decks/builder")}
            >
              + {t("new_deck")}
            </AmButton>
            <AmButton
              variant="ghost"
              size="sm"
              onClick={() => router.push("/")}
            >
              {t("back_to_menu")}
            </AmButton>
          </div>
        </div>

        <div className="am-rule-diamond am-animate-fade my-8" style={{ animationDelay: "0.1s" }} />

        {/* Format filter — only when decks span more than one format bucket */}
        {plusieursFormats && (
          <div className="am-animate-fade mb-8 flex flex-wrap items-center justify-center gap-2" style={{ animationDelay: "0.12s" }}>
            <span className="font-[family-name:var(--font-cinzel),serif] mr-1 text-xs uppercase tracking-[0.18em] text-am-ink-soft">
              {t("format")}
            </span>
            {formatOptions.map((opt) => {
              const active = selectedFormat === opt.value;
              return (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => setChoixFormat(opt.value)}
                  aria-pressed={active}
                  className={`font-[family-name:var(--font-cinzel),serif] rounded-full border px-4 py-1.5 text-sm tracking-wide transition-all focus:outline-none focus-visible:ring-2 focus-visible:ring-am-gold focus-visible:ring-offset-2 focus-visible:ring-offset-am-bg-0 ${
                    active
                      ? "border-am-gold bg-am-gold/20 text-am-gold-bright shadow-[0_0_18px_-4px_rgba(216,178,90,0.5)]"
                      : "border-am-gold/25 bg-am-gold/5 text-am-ink-soft hover:border-am-gold/60 hover:text-am-gold"
                  }`}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>
        )}

        {/* Deck Grid */}
        {decks.length === 0 ? (
          <div className="am-glass am-animate-rise flex flex-col items-center gap-6 px-6 py-20 text-center">
            <p className="font-[family-name:var(--font-crimson),serif] text-xl italic text-am-ink-soft">
              {t("no_decks_yet")}
            </p>
            <AmButton
              variant="gold"
              size="md"
              onClick={() => router.push("/decks/builder")}
            >
              {t("create_first_deck")}
            </AmButton>
          </div>
        ) : (
          <div className="grid grid-cols-[repeat(auto-fill,minmax(250px,1fr))] gap-5">
            {filteredDecks.map((deck, i) => {
              const objets = deck.itemCount ?? 0;
              const indisponibles = deck.unavailableCount ?? 0;
              const herosHorsFaction = deck.heroOffFaction === true;
              const isValid = deck.cardCount === DECK_SIZE && objets === 0 && indisponibles === 0 && !herosHorsFaction;
              // Un deck peut être complet ET injouable : la taille et la
              // possession sont deux conditions distinctes, et les confondre
              // afficherait un deck « valide » que le joueur ne peut pas lancer.
              const missing = deck.missingCount ?? 0;
              const aRacheter = deck.missingAlliances ?? [];
              return (
                <div
                  key={deck.id}
                  className="am-glass am-animate-rise group flex flex-col p-5 transition-all duration-300 hover:-translate-y-1 hover:border-am-gold/40"
                  style={{ animationDelay: `${0.06 * i + 0.12}s` }}
                >
                  <div className="flex items-start justify-between gap-3">
                    <h3 className="am-foil-text font-[family-name:var(--font-cinzel),serif] text-xl font-bold leading-tight min-w-0 flex-1">
                      {deck.name}
                    </h3>
                    {deck.heroThumbnail && (
                      <Image
                        src={deck.heroThumbnail}
                        alt=""
                        width={72}
                        height={72}
                        unoptimized
                        aria-hidden="true"
                        className="h-[72px] w-[72px] shrink-0 rounded-full border border-am-gold/40 object-cover bg-am-bg-2 shadow-[0_4px_14px_rgba(0,0,0,0.5)]"
                      />
                    )}
                  </div>

                  <div className="mt-3 mb-5 flex flex-wrap items-center gap-2">
                    <span
                      className={`am-gild-border inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-semibold ${
                        isValid ? "text-am-jade" : "text-am-gold"
                      }`}
                    >
                      <span
                        className={`h-1.5 w-1.5 rounded-full ${
                          isValid ? "bg-am-jade" : "bg-am-gold"
                        }`}
                      />
                      {t("cards_count_label", { count: deck.cardCount, size: DECK_SIZE })}
                      {isValid && t("valid_suffix")}
                    </span>
                    {/* Tous les decks du même format : le nommer sur chacun n'apprend rien. */}
                    {deck.formatName && plusieursFormats && (
                      <span className="inline-flex items-center rounded-full border border-am-arcane/40 bg-am-arcane/10 px-3 py-1 text-xs font-medium text-am-arcane-bright">
                        {vocab.formatName(deck.formatCode, deck.formatName)}
                      </span>
                    )}
                    {deck.formatFerme && (
                      <span className="inline-flex items-center gap-1.5 rounded-full border border-am-gold/40 bg-am-bg-2 px-3 py-1 text-xs font-semibold text-am-ink-soft">
                        {t("format_unavailable")}
                      </span>
                    )}
                    {missing > 0 && (
                      <span className="inline-flex items-center gap-1.5 rounded-full border border-red-500/50 bg-red-500/10 px-3 py-1 text-xs font-semibold text-red-300">
                        <span className="h-1.5 w-1.5 rounded-full bg-red-400" />
                        {t("unplayable_badge", { count: missing })}
                      </span>
                    )}
                    {objets > 0 && (
                      <span className="inline-flex items-center gap-1.5 rounded-full border border-red-500/50 bg-red-500/10 px-3 py-1 text-xs font-semibold text-red-300">
                        <span className="h-1.5 w-1.5 rounded-full bg-red-400" />
                        {t("items_badge", { count: objets })}
                      </span>
                    )}
                    {indisponibles > 0 && (
                      <span className="inline-flex items-center gap-1.5 rounded-full border border-red-500/50 bg-red-500/10 px-3 py-1 text-xs font-semibold text-red-300">
                        <span className="h-1.5 w-1.5 rounded-full bg-red-400" />
                        {tStatus("deck_unavailable", { count: indisponibles })}
                      </span>
                    )}
                    {herosHorsFaction && (
                      <span className="inline-flex items-center gap-1.5 rounded-full border border-red-500/50 bg-red-500/10 px-3 py-1 text-xs font-semibold text-red-300">
                        <span className="h-1.5 w-1.5 rounded-full bg-red-400" />
                        {t("hero_off_faction_badge")}
                      </span>
                    )}
                  </div>

                  {aRacheter.length > 0 && (
                    <div className="mb-4 rounded-lg border border-red-500/30 bg-red-500/5 p-3">
                      <p className="text-xs text-am-ink-2">
                        {t("unplayable_reason", { alliances: aRacheter.join(", ") })}
                      </p>
                      <button
                        onClick={() => router.push("/boutique")}
                        className="mt-2 w-full rounded-lg bg-am-gold/15 py-1.5 text-xs font-medium text-am-gold transition-colors hover:bg-am-gold/25 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-am-gold focus-visible:ring-offset-2 focus-visible:ring-offset-am-bg-0"
                      >
                        {t("unplayable_rebuy")}
                      </button>
                    </div>
                  )}

                  <div className="am-rule mb-4 opacity-60" />

                  <div className="mt-auto flex gap-2">
                    <button
                      onClick={() =>
                        router.push(`/decks/builder?id=${deck.id}`)
                      }
                      className="flex-1 rounded-lg bg-am-azure/15 py-2 text-sm font-medium text-am-azure transition-colors hover:bg-am-azure/25 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-am-azure focus-visible:ring-offset-2 focus-visible:ring-offset-am-bg-0"
                    >
                      {t("edit")}
                    </button>

                    {confirmDeleteId === deck.id ? (
                      <div className="flex gap-1">
                        <button
                          onClick={() => handleDelete(deck.id)}
                          disabled={deletingId === deck.id}
                          className="rounded-lg bg-am-ember px-3 py-2 text-sm font-medium text-white transition-colors hover:bg-am-ember/80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-am-ember focus-visible:ring-offset-2 focus-visible:ring-offset-am-bg-0 disabled:opacity-50"
                        >
                          {deletingId === deck.id ? "..." : t("confirm")}
                        </button>
                        <button
                          onClick={() => setConfirmDeleteId(null)}
                          className="rounded-lg border border-am-gold/30 bg-am-bg-2 px-3 py-2 text-sm text-am-ink-soft transition-colors hover:text-am-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-am-gold focus-visible:ring-offset-2 focus-visible:ring-offset-am-bg-0"
                        >
                          {t("cancel")}
                        </button>
                      </div>
                    ) : (
                      <button
                        onClick={() => setConfirmDeleteId(deck.id)}
                        className="rounded-lg bg-am-ember/15 px-3 py-2 text-sm font-medium text-am-ember transition-colors hover:bg-am-ember/25 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-am-ember focus-visible:ring-offset-2 focus-visible:ring-offset-am-bg-0"
                      >
                        {t("delete")}
                      </button>
                    )}
                  </div>
                  {deleteError?.id === deck.id && (
                    <p role="alert" className="mt-2 text-sm text-am-ember">
                      {deleteError.message}
                    </p>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
