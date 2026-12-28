"use client";

import { useState, useEffect } from "react";
import { useTranslations } from "next-intl";
import type { AuctionSettings } from "@/lib/auction/types";
import { getAllianceDisplayName } from "@/lib/card-engine/constants";
import { useVocab } from "@/i18n/useVocab";

import { minStartingBidForLot, isAuctionableRarity } from "@/lib/auction/pricing";
interface CardOption {
  kind: "card" | "board" | "card_back";
  id: number; // card_id | board_id | card_back_id
  name: string;
  rarity: string;
  alliance: string | null;
  card_type: string | null;
  mana_cost: number | null;
  source_type: "collection" | "print" | "board_print" | "card_back_print";
  source_id?: number;
  print_number?: number;
  max_prints?: number;
}

interface CreateAuctionModalProps {
  userId: string;
  settings: AuctionSettings;
  onClose: () => void;
  onCreated: () => void;
}

const DURATION_LABEL_KEYS: Record<number, string> = {
  1: "duration_1min",
  60: "duration_1h",
  360: "duration_6h",
  720: "duration_12h",
  1440: "duration_24h",
};

export default function CreateAuctionModal({ userId, settings, onClose, onCreated }: CreateAuctionModalProps) {
  const t = useTranslations("auction");
  const vocab = useVocab();
  const [cards, setCards] = useState<CardOption[]>([]);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [startingBid, setStartingBid] = useState("10");
  const [buyoutPrice, setBuyoutPrice] = useState("");
  const [duration, setDuration] = useState(settings.allowed_durations[0] ?? 1440);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");
  const [search, setSearch] = useState("");
  // Plusieurs cartes cochées : UNE ENCHÈRE PAR CARTE par défaut. Le lot (une
  // seule enchère, un seul prix pour l'ensemble) reste possible, mais il faut
  // le demander : coché par défaut, il masquait les cartes derrière la
  // première du lot dans l'hôtel des ventes (« +4 objets »).
  const [enLot, setEnLot] = useState(false);

  // Fetch user's sellable cards
  useEffect(() => {
    async function load() {
      const res = await fetch("/api/auctions/my-cards");
      const data = await res.json();

      const items: CardOption[] = (data.items ?? []).map((item: Record<string, unknown>) => {
        const isBoard = item.kind === "board" || item.source_type === "board_print";
        const isCardBack = item.kind === "card_back" || item.source_type === "card_back_print";
        const kind: CardOption["kind"] = isCardBack ? "card_back" : isBoard ? "board" : "card";
        const id = (isCardBack ? item.card_back_id : isBoard ? item.board_id : item.card_id) as number;
        return {
          kind,
          id,
          name: item.name as string,
          rarity: item.rarity as string,
          alliance: (item.alliance as string | null) ?? null,
          card_type: (item.card_type as string | null) ?? null,
          mana_cost: (item.mana_cost as number | null) ?? null,
          source_type: item.source_type as CardOption["source_type"],
          source_id: item.source_id as number | undefined,
          print_number: item.print_number as number | undefined,
          max_prints: item.max_prints as number | undefined,
        };
      });

      setCards(items);
      setLoading(false);
    }
    load();
  }, [userId]);

  function toggleCard(key: string) {
    const next = new Set(selected);
    if (next.has(key)) next.delete(key);
    else if (next.size < settings.max_items_per_lot) next.add(key);
    setSelected(next);
  }

  function cardKey(c: CardOption) {
    if (c.source_type === "print") return `print-${c.source_id}`;
    if (c.source_type === "board_print") return `bprint-${c.source_id}`;
    if (c.source_type === "card_back_print") return `cbprint-${c.source_id}`;
    return `coll-${c.id}`;
  }

  async function handleSubmit() {
    setError("");
    if (selected.size === 0) {
      setError(t("error_select_card"));
      return;
    }

    const bid = parseInt(startingBid);
    if (!bid || bid <= 0) {
      setError(t("error_invalid_bid"));
      return;
    }
    // Message en français littéral et non traduit : le plancher est une règle
    // récente, les 8 locales seront alimentées quand le vocabulaire sera figé.
    if (plancher !== null && bid < plancher) {
      setError(
        enLot || selected.size === 1
          ? `La mise de départ doit être d'au moins ${plancher} or pour ce lot.`
          : `La mise de départ doit être d'au moins ${plancher} or : elle s'applique à chaque carte, et la plus rare décide.`,
      );
      return;
    }

    const buyout = buyoutPrice ? parseInt(buyoutPrice) : undefined;
    if (buyout !== undefined && buyout <= bid) {
      setError(t("error_buyout_too_low"));
      return;
    }

    const selectedCards = cards.filter((c) => selected.has(cardKey(c)));
    const items = selectedCards.map((c) => ({
      card_id: c.kind === "card" ? c.id : null,
      board_id: c.kind === "board" ? c.id : null,
      card_back_id: c.kind === "card_back" ? c.id : null,
      source_type: c.source_type,
      source_id: c.source_id,
      quantity: 1,
    }));

    // Un lot = une requête portant tous les objets ; sinon une requête par
    // objet, chacune avec la même mise, le même achat immédiat et la même durée.
    const envois = enLot ? [items] : items.map((i) => [i]);

    setSubmitting(true);
    let creees = 0;
    for (const envoi of envois) {
      let erreur: string | null = null;
      try {
        const res = await fetch("/api/auctions", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            items: envoi,
            starting_bid: bid,
            buyout_price: buyout,
            duration_minutes: duration,
          }),
        });
        const data = await res.json();
        if (data.error) erreur = data.error;
      } catch {
        erreur = "Connexion interrompue.";
      }
      if (erreur) {
        // On s'arrête au premier refus. Les enchères déjà créées existent :
        // on retire leurs cartes de la sélection pour qu'un nouvel essai ne
        // les remette pas en vente une seconde fois.
        if (creees > 0) {
          const faites = new Set(selectedCards.slice(0, creees).map(cardKey));
          setSelected(new Set([...selected].filter((k) => !faites.has(k))));
          setCards(cards.filter((c) => !faites.has(cardKey(c))));
          setError(`${creees} enchère(s) créée(s), puis : ${erreur}`);
        } else {
          setError(erreur);
        }
        setSubmitting(false);
        return;
      }
      creees++;
    }
    onCreated();
  }

  // Les communes ne sont jamais mises aux enchères : on ne les propose pas,
  // plutôt que de laisser le joueur les choisir et se voir refuser à l'envoi.
  const sellable = cards.filter((c) => isAuctionableRarity(c.rarity));
  const filteredCards = search
    ? sellable.filter((c) => c.name.toLowerCase().includes(search.toLowerCase()))
    : sellable;

  // Plancher du lot : la rareté la plus élevée décide (cf. pricing.ts).
  const plancher = minStartingBidForLot(
    cards.filter((c) => selected.has(cardKey(c))).map((c) => c.rarity),
  );

  return (
    <div
      style={{
        position: "fixed",
        inset: 0,
        background: "rgba(0,0,0,0.7)",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        zIndex: 1000,
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        style={{
          background: "#1a1a2e",
          border: "1px solid #3d3d5c",
          borderRadius: 16,
          padding: 24,
          width: "90%",
          maxWidth: 700,
          maxHeight: "85vh",
          overflow: "auto",
        }}
      >
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 20 }}>
          <h2 style={{ fontSize: 20, fontWeight: 700, color: "#c8a84e", margin: 0, fontFamily: "var(--font-cinzel), serif" }}>
            {t("create_title")}
          </h2>
          <button
            onClick={onClose}
            style={{ background: "none", border: "none", color: "#999", fontSize: 20, cursor: "pointer" }}
          >
            x
          </button>
        </div>

        {/* Card selection */}
        <div style={{ marginBottom: 20 }}>
          <div style={{ fontSize: 13, color: "#999", marginBottom: 8 }}>
            {t("select_cards", { selected: selected.size, max: settings.max_items_per_lot })}
          </div>
          <input
            type="text"
            placeholder={t("search_card_placeholder")}
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            style={{
              width: "100%",
              padding: "8px 12px",
              background: "#2a2a45",
              border: "1px solid #3d3d5c",
              borderRadius: 6,
              color: "#e0e0e0",
              fontSize: 13,
              marginBottom: 8,
              boxSizing: "border-box",
            }}
          />

          {loading ? (
            <div style={{ color: "#999", padding: 20, textAlign: "center" }}>{t("loading")}</div>
          ) : (
            <div style={{ maxHeight: 250, overflow: "auto", display: "flex", flexDirection: "column", gap: 4 }}>
              {filteredCards.length === 0 ? (
                <div style={{ color: "#666", padding: 10, textAlign: "center" }}>{t("no_cards_available")}</div>
              ) : (
                filteredCards.map((card) => {
                  const key = cardKey(card);
                  const isSelected = selected.has(key);
                  return (
                    <div
                      key={key}
                      onClick={() => toggleCard(key)}
                      style={{
                        display: "flex",
                        justifyContent: "space-between",
                        alignItems: "center",
                        padding: "8px 12px",
                        background: isSelected ? "#c8a84e22" : "#2a2a45",
                        border: `1px solid ${isSelected ? "#c8a84e" : "#3d3d5c"}`,
                        borderRadius: 6,
                        cursor: "pointer",
                        fontSize: 13,
                      }}
                    >
                      <div>
                        <span style={{ color: "#e0e0e0", fontWeight: 500 }}>{card.name}</span>
                        <span style={{ color: "#999", marginLeft: 8, fontSize: 11 }}>
                          {vocab.rarityLabel(card.rarity)}
                          {card.kind === "board" ? ` · ${t("board")}`
                            : card.kind === "card_back" ? ` · ${t("card_back")}`
                            : card.alliance ? ` — ${getAllianceDisplayName(card.alliance)}` : ""}
                        </span>
                        {(card.source_type === "print" || card.source_type === "board_print" || card.source_type === "card_back_print") && (
                          <span style={{ color: "#c8a84e", marginLeft: 6, fontSize: 11 }}>
                            #{card.print_number}/{card.max_prints}
                          </span>
                        )}
                      </div>
                      <div
                        style={{
                          width: 20,
                          height: 20,
                          borderRadius: 4,
                          border: `2px solid ${isSelected ? "#c8a84e" : "#3d3d5c"}`,
                          background: isSelected ? "#c8a84e" : "transparent",
                          display: "flex",
                          alignItems: "center",
                          justifyContent: "center",
                          color: "#1a1a2e",
                          fontWeight: 700,
                          fontSize: 14,
                        }}
                      >
                        {isSelected ? "✓" : ""}
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          )}
        </div>

        {/* Pricing */}
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12, marginBottom: 16 }}>
          <div>
            <label style={{ fontSize: 12, color: "#999", display: "block", marginBottom: 4 }}>
              {t("starting_bid_label")}
              {plancher !== null && <span style={{ color: "#777" }}> — min. {plancher}</span>}
            </label>
            <input
              type="number"
              value={startingBid}
              onChange={(e) => setStartingBid(e.target.value)}
              min={plancher ?? 1}
              style={inputStyle}
            />
          </div>
          <div>
            <label style={{ fontSize: 12, color: "#999", display: "block", marginBottom: 4 }}>
              {t("buyout_optional")}
            </label>
            <input
              type="number"
              value={buyoutPrice}
              onChange={(e) => setBuyoutPrice(e.target.value)}
              placeholder={t("none")}
              style={inputStyle}
            />
          </div>
        </div>

        {/* Duration */}
        <div style={{ marginBottom: 20 }}>
          <label style={{ fontSize: 12, color: "#999", display: "block", marginBottom: 6 }}>{t("duration")}</label>
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            {settings.allowed_durations.map((d) => (
              <button
                key={d}
                onClick={() => setDuration(d)}
                style={{
                  padding: "8px 16px",
                  background: duration === d ? "#c8a84e" : "#2a2a45",
                  border: `1px solid ${duration === d ? "#c8a84e" : "#3d3d5c"}`,
                  borderRadius: 6,
                  color: duration === d ? "#1a1a2e" : "#e0e0e0",
                  fontWeight: duration === d ? 600 : 400,
                  fontSize: 13,
                  cursor: "pointer",
                }}
              >
                {DURATION_LABEL_KEYS[d] ? t(DURATION_LABEL_KEYS[d]) : t("duration_generic", { n: d })}
              </button>
            ))}
          </div>
        </div>

        {/* Vente séparée ou en lot — n'a de sens qu'à partir de deux cartes */}
        {selected.size > 1 && (
          <label style={{ display: "flex", alignItems: "flex-start", gap: 8, fontSize: 13, color: "#e0e0e0", marginBottom: 16, cursor: "pointer" }}>
            <input
              type="checkbox"
              checked={enLot}
              onChange={(e) => setEnLot(e.target.checked)}
              style={{ marginTop: 2 }}
            />
            <span>
              Vendre en un seul lot
              <span style={{ display: "block", fontSize: 12, color: "#999", marginTop: 2 }}>
                {enLot
                  ? `Une seule enchère pour les ${selected.size} cartes : la mise vaut pour l'ensemble.`
                  : `${selected.size} enchères séparées : la mise et la durée s'appliquent à chaque carte.`}
              </span>
            </span>
          </label>
        )}

        {/* Commission info */}
        <div style={{ fontSize: 12, color: "#999", marginBottom: 16 }}>
          {t("commission_info", { rate: settings.commission_rate })}
        </div>

        {error && (
          <div style={{ padding: 10, background: "#e74c3c22", border: "1px solid #e74c3c44", borderRadius: 6, color: "#e74c3c", fontSize: 13, marginBottom: 12 }}>
            {error}
          </div>
        )}

        {/* Submit */}
        <div style={{ display: "flex", gap: 8 }}>
          <button
            onClick={onClose}
            style={{
              flex: 1,
              padding: "12px",
              background: "#2a2a45",
              border: "1px solid #3d3d5c",
              borderRadius: 8,
              color: "#e0e0e0",
              fontSize: 14,
              cursor: "pointer",
            }}
          >
            {t("cancel")}
          </button>
          <button
            onClick={handleSubmit}
            disabled={submitting || selected.size === 0}
            style={{
              flex: 2,
              padding: "12px",
              background: submitting || selected.size === 0 ? "#666" : "#c8a84e",
              border: "none",
              borderRadius: 8,
              color: "#1a1a2e",
              fontWeight: 600,
              fontSize: 14,
              cursor: submitting || selected.size === 0 ? "default" : "pointer",
            }}
          >
            {submitting ? t("creating") : t("submit_sell", { count: selected.size })}
          </button>
        </div>
      </div>
    </div>
  );
}

const inputStyle: React.CSSProperties = {
  width: "100%",
  padding: "10px 12px",
  background: "#2a2a45",
  border: "1px solid #3d3d5c",
  borderRadius: 6,
  color: "#e0e0e0",
  fontSize: 14,
  boxSizing: "border-box",
};
