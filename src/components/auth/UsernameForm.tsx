"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import AuthShell, { authFieldClass, authLabelClass } from "@/components/auth/AuthShell";
import { USERNAME_MAX, normalizeUsername, validateUsername } from "@/lib/auth/username";

/** Codes renvoyés par POST /api/profile/username, traduits ici. Liste close :
 *  un code inattendu retombe sur le message générique plutôt que d'afficher
 *  une clé i18n brute au joueur. */
const ERROR_KEYS = new Set([
  "too_short", "too_long", "invalid_chars", "reserved", "taken",
]);

export default function UsernameForm({
  initialValue,
  needsCgu,
}: {
  initialValue: string;
  /** Vrai tant que le compte n'a jamais accepté les conditions — le cas de
   *  toute inscription par Google, qui ne passe pas par le formulaire email. */
  needsCgu: boolean;
}) {
  const t = useTranslations("auth");
  const router = useRouter();
  // Vide plutôt que pré-rempli avec le pseudo généré : on demande un choix, pas
  // une validation passive d'un `Player_3f2a9c1d` que personne n'a voulu.
  const [username, setUsername] = useState(initialValue);
  // Jamais précochée : une case cochée par défaut ne vaut pas consentement.
  const [cguAccepted, setCguAccepted] = useState(false);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError("");

    const value = normalizeUsername(username);
    // Même règle que le serveur (module partagé) : retour immédiat, sans
    // aller-retour réseau. Le serveur revalide de toute façon.
    const invalid = validateUsername(value);
    if (invalid) {
      setError(t(`username_${invalid}`));
      return;
    }

    // Doublon volontaire du bouton désactivé : une soumission au clavier ne
    // doit pas contourner la case. Le serveur revérifie de toute façon.
    if (needsCgu && !cguAccepted) {
      setError(t("cgu_required"));
      return;
    }

    setLoading(true);
    try {
      const res = await fetch("/api/profile/username", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ username: value, cguAccepted: needsCgu ? cguAccepted : undefined }),
      });
      if (!res.ok) {
        const { error: code } = (await res.json().catch(() => ({}))) as { error?: string };
        if (code === "cgu_required") setError(t("cgu_required"));
        else setError(code && ERROR_KEYS.has(code) ? t(`username_${code}`) : t("generic_error"));
        return;
      }
      router.push("/");
      router.refresh();
    } catch {
      setError(t("generic_error"));
    } finally {
      setLoading(false);
    }
  }

  return (
    <AuthShell heading={t("onboarding_title")} sub={t("onboarding_sub")}>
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
      <form onSubmit={handleSubmit} className="space-y-4">
        <div>
          <label className={authLabelClass}>{t("username_label")}</label>
          <input
            type="text"
            value={username}
            onChange={(e) => setUsername(e.target.value)}
            autoFocus
            required
            maxLength={USERNAME_MAX}
            className={authFieldClass}
            placeholder={t("username_placeholder")}
          />
          <p className="mt-1.5 text-xs text-am-ink-faint font-[family-name:var(--font-crimson),serif]">
            {t("username_rules")}
          </p>
        </div>
        {needsCgu && (
          <div>
            <label className="flex items-start gap-2.5 cursor-pointer">
              <input
                type="checkbox"
                checked={cguAccepted}
                onChange={(e) => setCguAccepted(e.target.checked)}
                className="mt-0.5 h-4 w-4 shrink-0 accent-[color:var(--am-gold)] cursor-pointer"
              />
              <span className="text-sm text-am-ink-soft font-[family-name:var(--font-crimson),serif]">
                {t("cgu_accept")}
              </span>
            </label>
            <div className="mt-1.5 ml-[26px] flex flex-wrap gap-x-4 gap-y-1">
              {[
                { href: "/legal/cgu", label: t("cgu_link") },
                { href: "/legal/confidentialite", label: t("privacy_link") },
              ].map(({ href, label }) => (
                <Link
                  key={href}
                  href={href}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-xs text-am-gold hover:underline font-[family-name:var(--font-crimson),serif]"
                >
                  {label} ↗
                </Link>
              ))}
            </div>
          </div>
        )}
        <button
          type="submit"
          disabled={loading || (needsCgu && !cguAccepted)}
          className="am-btn am-btn-gold am-btn-sheen w-full py-3 text-base disabled:opacity-50"
        >
          {loading ? t("loading") : t("onboarding_submit")}
        </button>
      </form>
    </AuthShell>
  );
}
