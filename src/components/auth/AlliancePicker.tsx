"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { useTranslations } from "next-intl";
import AuthShell from "@/components/auth/AuthShell";
import { ALLIANCES, getAllianceDisplayName } from "@/lib/card-engine/constants";
import { STARTER_ALLIANCE_IDS } from "@/lib/auth/starterAlliance";
import { allianceSlug } from "@/lib/game/alliance-slug";

/** Codes renvoyés par POST /api/profile/alliance. Liste close : un code inconnu
 *  retombe sur le message générique plutôt que d'afficher une clé i18n brute. */
const ERROR_KEYS = new Set(["invalid_alliance", "already_chosen"]);

export default function AlliancePicker() {
  const t = useTranslations("auth");
  const router = useRouter();
  const [selected, setSelected] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  async function handleSubmit() {
    setError("");
    if (!selected) {
      setError(t("alliance_required"));
      return;
    }
    setLoading(true);
    try {
      const res = await fetch("/api/profile/alliance", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ alliance: selected }),
      });
      if (!res.ok) {
        const { error: code } = (await res.json().catch(() => ({}))) as { error?: string };
        // « Déjà choisie » n'est pas un échec pour le joueur : son alliance est
        // enregistrée, on le laisse entrer plutôt que de le bloquer sur un
        // message qu'il ne peut pas résoudre.
        if (code === "already_chosen") {
          router.push("/");
          router.refresh();
          return;
        }
        setError(code && ERROR_KEYS.has(code) ? t(`alliance_${code}`) : t("generic_error"));
        return;
      }
      // Alliance choisie : son héros propose la première leçon du tutoriel.
      router.push("/tutoriel/bienvenue");
      router.refresh();
    } catch {
      setError(t("generic_error"));
    } finally {
      setLoading(false);
    }
  }

  return (
    <AuthShell heading={t("alliance_title")} sub={t("alliance_sub")}>
      {error && (
        <div
          className="mb-4 p-3 rounded-[var(--am-r-md)] text-sm"
          style={{
            background: "rgba(224,83,60,0.14)",
            border: "1px solid rgba(224,83,60,0.4)",
            color: "var(--am-ember)",
          }}
        >
          {error}
        </div>
      )}

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 mb-5">
        {STARTER_ALLIANCE_IDS.map((id) => {
          const alliance = ALLIANCES[id];
          const active = selected === id;
          return (
            <button
              key={id}
              type="button"
              onClick={() => setSelected(id)}
              aria-pressed={active}
              className="flex items-center gap-2.5 p-3 rounded-[var(--am-r-md)] text-left transition-all"
              style={{
                background: active ? `${alliance.accent}1f` : "var(--am-bg-1)",
                border: `1px solid ${active ? alliance.accent : "var(--am-line-strong)"}`,
                boxShadow: active ? `0 4px 18px ${alliance.accent}33` : "none",
              }}
            >
              <span className="text-xl shrink-0" aria-hidden>{alliance.emoji}</span>
              <span className="min-w-0">
                <span
                  className="block text-sm font-bold font-[family-name:var(--font-cinzel),serif] truncate"
                  style={{ color: active ? alliance.accent : "var(--am-ink)" }}
                >
                  {getAllianceDisplayName(id)}
                </span>
                <span className="block text-xs text-am-ink-faint truncate font-[family-name:var(--font-crimson),serif]">
                  {id}
                </span>
              </span>
            </button>
          );
        })}
      </div>

      {/* Le choix est définitif, et cette grille ne montre que des noms. Le
          joueur doit pouvoir aller VOIR les cartes avant de trancher — la page
          d'une alliance lui permet d'ailleurs de choisir directement depuis
          là, sans revenir ici. */}
      <p className="mb-4 text-center text-xs font-[family-name:var(--font-crimson),serif]">
        {selected ? (
          <Link
            href={`/alliances/${allianceSlug(selected)}`}
            className="underline underline-offset-2 transition-opacity hover:opacity-80"
            style={{ color: "var(--am-gold)" }}
          >
            {t("alliance_see_cards", { alliance: getAllianceDisplayName(selected) })}
          </Link>
        ) : (
          <Link
            href="/landing#alliances"
            className="underline underline-offset-2 transition-opacity hover:opacity-80"
            style={{ color: "var(--am-gold)" }}
          >
            {t("alliance_browse")}
          </Link>
        )}
      </p>

      <p className="mb-4 text-xs text-am-ember font-[family-name:var(--font-crimson),serif]">
        {t("alliance_warning")}
      </p>

      <button
        type="button"
        onClick={handleSubmit}
        disabled={loading || !selected}
        className="am-btn am-btn-gold am-btn-sheen w-full py-3 text-base disabled:opacity-50"
      >
        {loading ? t("loading") : t("alliance_submit")}
      </button>
    </AuthShell>
  );
}
