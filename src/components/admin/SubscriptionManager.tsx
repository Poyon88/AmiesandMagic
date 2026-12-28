"use client";

// Abonnement — composition et publication des éditions du mois.
//
// Une édition = un héros Peu Commun, un plateau et un dos de l'alliance du
// mois. Les retenir ici les RÉSERVE à l'abonnement. Publier livre l'édition à
// ceux qui l'attendent ; une édition publiée ne se modifie plus.
import { useCallback, useEffect, useMemo, useState } from "react";
import { ALLIANCES, estAllianceTransverse, getAllianceDisplayName } from "@/lib/card-engine/constants";
import { SUBSCRIPTION, subscriptionGoldFor } from "@/lib/payments/config";
import { editionMonth, nextEditionMonth } from "@/lib/payments/subscription";

interface Edition {
  month: string;
  alliance: string | null;
  hero_id: number | null;
  board_id: number | null;
  card_back_id: number | null;
  published_at: string | null;
}
interface Candidate { id: number; name: string; alliance: string | null; rarity: string; subscription_only: boolean }
interface Payload {
  editions: Edition[];
  candidates: { heroes: Candidate[]; boards: Candidate[]; card_backs: Candidate[] };
  stats: { abonnes: number; impayes: number; editionsDues: Record<string, number> };
}

const S = {
  card: { background: "#fff", borderRadius: 8, border: "1px solid #e0e0e0", padding: 16, marginBottom: 14 } as React.CSSProperties,
  label: { display: "block", fontSize: 10, fontWeight: 700, color: "#666", marginBottom: 4, letterSpacing: 0.5 } as React.CSSProperties,
  select: { width: "100%", padding: "6px 8px", fontSize: 12, border: "1px solid #ccc", borderRadius: 4, background: "#fff", color: "#222" } as React.CSSProperties,
  btn: { padding: "6px 14px", fontSize: 12, fontWeight: 700, borderRadius: 4, border: "1px solid #999", background: "#fff", color: "#222", cursor: "pointer" } as React.CSSProperties,
};

const ALLIANCE_NAMES = Object.keys(ALLIANCES).filter((f) => !estAllianceTransverse(f));
const nomDuMois = (month: string) =>
  new Date(`${month}T12:00:00Z`).toLocaleDateString("fr-FR", { month: "long", year: "numeric", timeZone: "UTC" });

/** Le mois en cours et les cinq suivants : ce qu'il faut tenir prêt. */
function moisAVenir(): string[] {
  const mois = [editionMonth()];
  while (mois.length < 6) mois.push(nextEditionMonth(mois[mois.length - 1]));
  return mois;
}

async function lire(): Promise<{ payload?: Payload; error?: string }> {
  const res = await fetch("/api/admin/subscription");
  const json = await res.json().catch(() => null);
  return res.ok && json ? { payload: json as Payload } : { error: json?.error };
}

export default function SubscriptionManager() {
  const [data, setData] = useState<Payload | null>(null);
  const [drafts, setDrafts] = useState<Record<string, Edition>>({});
  const [busy, setBusy] = useState<string | null>(null);
  const [message, setMessage] = useState<{ month: string; text: string; ok: boolean } | null>(null);
  const [loadError, setLoadError] = useState("");

  const appliquer = useCallback((r: { payload?: Payload; error?: string }) => {
    if (!r.payload) {
      setLoadError(r.error ?? "Chargement impossible. La migration de l'abonnement est-elle appliquée ?");
      return;
    }
    setLoadError("");
    setData(r.payload);
    setDrafts({});
  }, []);

  const load = useCallback(async () => appliquer(await lire()), [appliquer]);

  useEffect(() => {
    let actif = true;
    lire().then((r) => { if (actif) appliquer(r); });
    return () => { actif = false; };
  }, [appliquer]);

  const months = useMemo(() => {
    const prevus = moisAVenir();
    const passes = (data?.editions ?? []).map((e) => e.month).filter((m) => !prevus.includes(m));
    return [...prevus, ...passes.sort().reverse()];
  }, [data]);

  if (loadError) return <p style={{ padding: 30, color: "#c0392b", fontSize: 13 }}>{loadError}</p>;
  if (!data) return <p style={{ padding: 30, color: "#888", fontSize: 13 }}>Chargement…</p>;

  const editionDe = (month: string): Edition =>
    drafts[month] ?? data.editions.find((e) => e.month === month)
    ?? { month, alliance: null, hero_id: null, board_id: null, card_back_id: null, published_at: null };

  const modifier = (month: string, patch: Partial<Edition>) =>
    setDrafts((d) => ({ ...d, [month]: { ...editionDe(month), ...patch } }));

  async function appeler(month: string, method: "PUT" | "POST", body: unknown, succes: (json: Record<string, unknown>) => string) {
    setBusy(month);
    setMessage(null);
    const res = await fetch("/api/admin/subscription", {
      method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
    });
    const json = await res.json().catch(() => ({}));
    setBusy(null);
    if (!res.ok) {
      setMessage({ month, text: json.error ?? "Échec", ok: false });
      return;
    }
    await load();
    setMessage({ month, text: succes(json), ok: true });
  }

  const courant = editionMonth();

  return (
    <div style={{ maxWidth: 860, margin: "0 auto", padding: "30px 20px" }}>
      <h1 style={{ fontSize: 18, fontFamily: "'Cinzel',serif", fontWeight: 700, color: "#333", marginBottom: 8, letterSpacing: 1 }}>
        Abonnement
      </h1>
      <p style={{ fontSize: 11, color: "#666", lineHeight: 1.6, marginBottom: 18 }}>
        Chaque paiement d&apos;un abonné livre {SUBSCRIPTION.tickets} tickets, de l&apos;or
        ({subscriptionGoldFor(1)} pièces, puis +{SUBSCRIPTION.goldStep} par trimestre ininterrompu) et l&apos;édition
        du mois du paiement. Composer une édition <strong>réserve</strong> ses trois éléments à l&apos;abonnement.
        Tant que l&apos;édition du mois en cours n&apos;est pas publiée, l&apos;abonnement n&apos;est pas proposé à la
        vente et les abonnés prélevés l&apos;attendent.
      </p>

      <div style={{ ...S.card, display: "flex", gap: 30, fontSize: 12, color: "#333" }}>
        <span><strong>{data.stats.abonnes}</strong> abonné{data.stats.abonnes > 1 ? "s" : ""} en cours</span>
        <span><strong>{data.stats.impayes}</strong> en relance de paiement</span>
        <span>
          <strong>{Object.values(data.stats.editionsDues).reduce((a, b) => a + b, 0)}</strong> édition(s) due(s)
        </span>
      </div>

      {months.map((month) => {
        const e = editionDe(month);
        const publiee = !!e.published_at;
        const modifiee = !!drafts[month];
        const complete = e.hero_id != null && e.board_id != null && e.card_back_id != null;
        const dues = data.stats.editionsDues[month] ?? 0;
        const options = (list: Candidate[], actuel: number | null) =>
          list.filter((c) => c.id === actuel || (c.alliance === e.alliance && (!c.subscription_only || c.id === actuel)));
        const urgent = !publiee && month === courant;

        return (
          <div key={month} style={{ ...S.card, borderColor: urgent ? "#e74c3c" : "#e0e0e0" }}>
            <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 12 }}>
              <h2 style={{ fontSize: 13, fontFamily: "'Cinzel',serif", fontWeight: 700, color: "#333", margin: 0, textTransform: "capitalize" }}>
                {nomDuMois(month)}
              </h2>
              <span style={{
                fontSize: 9, padding: "2px 8px", borderRadius: 4, fontWeight: 700,
                background: publiee ? "#e8f5e9" : "#fff4e0", color: publiee ? "#2e7d32" : "#b9770e",
                border: `1px solid ${publiee ? "#a5d6a7" : "#f0c36d"}`,
              }}>
                {publiee ? "Publiée" : "À publier"}
              </span>
              {urgent && <span style={{ fontSize: 11, color: "#c0392b", fontWeight: 700 }}>Mois en cours : l&apos;abonnement n&apos;est pas en vente</span>}
              {dues > 0 && <span style={{ fontSize: 11, color: "#c0392b" }}>{dues} abonné(s) l&apos;attendent</span>}
            </div>

            <div style={{ display: "grid", gridTemplateColumns: "repeat(4, 1fr)", gap: 10 }}>
              <div>
                <label style={S.label}>ALLIANCE</label>
                <select
                  style={S.select} disabled={publiee} value={e.alliance ?? ""}
                  onChange={(ev) => modifier(month, { alliance: ev.target.value || null, hero_id: null, board_id: null, card_back_id: null })}
                >
                  <option value="">—</option>
                  {ALLIANCE_NAMES.map((f) => <option key={f} value={f}>{getAllianceDisplayName(f)}</option>)}
                </select>
              </div>
              {([
                ["HÉROS (PEU COMMUN)", "hero_id", data.candidates.heroes.filter((h) => h.rarity === "Peu Commune")],
                ["PLATEAU", "board_id", data.candidates.boards],
                ["DOS DE CARTE", "card_back_id", data.candidates.card_backs],
              ] as const).map(([label, key, list]) => (
                <div key={key}>
                  <label style={S.label}>{label}</label>
                  <select
                    style={S.select} disabled={publiee || !e.alliance} value={e[key] ?? ""}
                    onChange={(ev) => modifier(month, { [key]: ev.target.value ? Number(ev.target.value) : null })}
                  >
                    <option value="">—</option>
                    {options(list, e[key]).map((c) => <option key={c.id} value={c.id}>{c.name} ({c.rarity})</option>)}
                  </select>
                </div>
              ))}
            </div>

            {!publiee && (
              <div style={{ display: "flex", alignItems: "center", gap: 10, marginTop: 12 }}>
                <button
                  style={{ ...S.btn, opacity: !modifiee || !e.alliance || busy === month ? 0.5 : 1 }}
                  disabled={!modifiee || !e.alliance || busy === month}
                  onClick={() => appeler(month, "PUT",
                    { month, alliance: e.alliance, hero_id: e.hero_id, board_id: e.board_id, card_back_id: e.card_back_id },
                    () => "Édition enregistrée, ses éléments sont réservés à l'abonnement.")}
                >
                  Enregistrer
                </button>
                <button
                  style={{ ...S.btn, background: "#2e7d32", borderColor: "#2e7d32", color: "#fff", opacity: !complete || modifiee || busy === month ? 0.5 : 1 }}
                  disabled={!complete || modifiee || busy === month}
                  title={modifiee ? "Enregistrez d'abord" : complete ? "Publication définitive" : "Il faut un héros, un plateau et un dos"}
                  onClick={() => {
                    if (!window.confirm(`Publier l'édition de ${nomDuMois(month)} ? Elle ne pourra plus être modifiée.`)) return;
                    appeler(month, "POST", { month }, (json) => `Édition publiée, livrée à ${json.delivered ?? 0} abonné(s) qui l'attendaient.`);
                  }}
                >
                  Publier
                </button>
              </div>
            )}

            {message?.month === month && (
              <p style={{ fontSize: 11, marginTop: 10, color: message.ok ? "#2e7d32" : "#c0392b" }}>{message.text}</p>
            )}
          </div>
        );
      })}
    </div>
  );
}
