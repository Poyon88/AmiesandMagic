"use client";

import { useState, useEffect, useCallback, useRef } from "react";
import type { AuctionSettings, AuctionWithDetails } from "@/lib/auction/types";
import { getAllianceDisplayName, getRarityLabel, RARITIES } from "@/lib/card-engine/constants";

import { minStartingBidForLot, isAuctionableRarity } from "@/lib/auction/pricing";
const STATUS_LABELS: Record<string, { label: string; color: string }> = {
  active: { label: "Active", color: "#c8a84e" },
  ended_sold: { label: "Vendue", color: "#2ecc71" },
  ended_unsold: { label: "Invendue", color: "#e74c3c" },
  cancelled: { label: "Annulée", color: "#999" },
};

/** Valeur du filtre « faction » pour les cartes qui n'en ont pas. */
const SANS_FACTION = "__sans_faction__";

/** Statuts que le serveur refuse à la mise en vente (voir /api/auctions) : une
 *  carte exclue ne reviendra pas, un brouillon n'est pas encore public. */
const STATUTS_INVENDABLES: Record<string, string> = {
  excluded: "Exclue du jeu — non vendable",
};

interface CardRow {
  id: number;
  name: string;
  rarity: string;
  alliance: string;
  faction: string | null;
  status: string | null;
  card_type: string;
  mana_cost: number;
}

const DURATION_LABELS: Record<number, string> = {
  1: "1 minute",
  60: "1 heure",
  360: "6 heures",
  720: "12 heures",
  1440: "24 heures",
};

interface PrintInfo {
  print_id: number;
  print_number: number;
  max_prints: number;
}

interface AuctionManagerProps {
  cards: CardRow[];
  firstAvailablePrint: Record<number, PrintInfo>;
}

export default function AuctionManager({ cards, firstAvailablePrint }: AuctionManagerProps) {
  const [settings, setSettings] = useState<AuctionSettings | null>(null);
  const [auctions, setAuctions] = useState<AuctionWithDetails[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [statusFilter, setStatusFilter] = useState("");
  // Filtres de la LISTE des enchères (distincts de ceux du formulaire de création).
  const [listeRecherche, setListeRecherche] = useState("");
  const [listeRechercheAppliquee, setListeRechercheAppliquee] = useState("");
  const [listeAlliance, setListeAlliance] = useState("");
  const [listeFaction, setListeFaction] = useState("");
  const [listeRarete, setListeRarete] = useState("");
  const [listeType, setListeType] = useState("");
  const [page, setPage] = useState(1);
  const [message, setMessage] = useState<{ text: string; type: "success" | "error" } | null>(null);
  const [settingsLoading, setSettingsLoading] = useState(false);

  // Settings form state
  const [commissionRate, setCommissionRate] = useState("");
  const [minBidIncrement, setMinBidIncrement] = useState("");
  const [maxItemsPerLot, setMaxItemsPerLot] = useState("");
  const [antiSnipe, setAntiSnipe] = useState("30");
  // La colonne `anti_snipe_seconds` arrive avec une migration. Tant qu'elle
  // n'est pas appliquée, l'envoyer ferait échouer TOUT l'enregistrement des
  // réglages — commission comprise. On ne la transmet donc que si la base l'a
  // effectivement renvoyée, ce qui rend l'ordre code/migration indifférent.
  const [antiSnipeDisponible, setAntiSnipeDisponible] = useState(false);
  const [marketplaceOpen, setMarketplaceOpen] = useState(true);

  // Create auction form state
  const [showCreateForm, setShowCreateForm] = useState(false);
  const [cardSearch, setCardSearch] = useState("");
  const [rarityFilter, setRarityFilter] = useState("");
  const [allianceFilter, setAllianceFilter] = useState("");
  // "" = toutes les factions ; SANS_FACTION = les cartes dont la faction est vide.
  const [factionFilter, setFactionFilter] = useState("");
  const [selectedCardIds, setSelectedCardIds] = useState<Set<number>>(new Set());
  const [createStartingBid, setCreateStartingBid] = useState("10");
  const [createBuyoutPrice, setCreateBuyoutPrice] = useState("");
  const [createDuration, setCreateDuration] = useState(1440);
  const [createLoading, setCreateLoading] = useState(false);
  // Plusieurs cartes cochées : UNE enchère par carte par défaut. Le lot (une
  // seule enchère pour l'ensemble) se demande explicitement — comme dans la
  // fenêtre de vente des joueurs. Avant, cocher six cartes créait toujours un
  // lot de six, dont la liste ne montre que la première.
  const [enLot, setEnLot] = useState(false);

  useEffect(() => {
    fetch("/api/auctions/settings")
      .then((r) => r.json())
      .then((d) => {
        if (d.settings) {
          setSettings(d.settings);
          setCommissionRate(String(d.settings.commission_rate));
          setMinBidIncrement(String(d.settings.min_bid_increment));
          setMaxItemsPerLot(String(d.settings.max_items_per_lot));
          if (d.settings.anti_snipe_seconds !== undefined && d.settings.anti_snipe_seconds !== null) {
            setAntiSnipe(String(d.settings.anti_snipe_seconds));
            setAntiSnipeDisponible(true);
          }
          setMarketplaceOpen(d.settings.is_marketplace_open);
        }
      });
  }, []);

  const fetchAuctions = useCallback(async () => {
    setLoading(true);
    const params = new URLSearchParams();
    if (statusFilter) params.set("status", statusFilter);
    if (listeRechercheAppliquee) params.set("search", listeRechercheAppliquee);
    if (listeAlliance) params.set("alliance", listeAlliance);
    if (listeFaction) params.set("faction", listeFaction);
    if (listeRarete) params.set("rarity", listeRarete);
    if (listeType) params.set("cardType", listeType);
    params.set("page", String(page));
    params.set("limit", "20");

    const res = await fetch(`/api/auctions/admin?${params}`);
    const data = await res.json();
    if (data.auctions) {
      setAuctions(data.auctions);
      setTotal(data.total);
    }
    setLoading(false);
  }, [statusFilter, page, listeRechercheAppliquee, listeAlliance, listeFaction, listeRarete, listeType]);

  useEffect(() => {
    fetchAuctions();
  }, [fetchAuctions]);

  // La recherche par nom attend la fin de la frappe avant d'interroger le serveur.
  const attenteRecherche = useRef<ReturnType<typeof setTimeout> | null>(null);
  const saisirRecherche = (valeur: string) => {
    setListeRecherche(valeur);
    if (attenteRecherche.current) clearTimeout(attenteRecherche.current);
    attenteRecherche.current = setTimeout(() => { setListeRechercheAppliquee(valeur.trim()); setPage(1); }, 350);
  };

  function toggleCard(cardId: number) {
    const next = new Set(selectedCardIds);
    if (next.has(cardId)) next.delete(cardId);
    else if (next.size < (settings?.max_items_per_lot ?? 10)) next.add(cardId);
    setSelectedCardIds(next);
  }

  async function handleCreateAuction() {
    if (selectedCardIds.size === 0) {
      setMessage({ text: "Sélectionnez au moins une carte", type: "error" });
      return;
    }
    const bid = parseInt(createStartingBid);
    if (!bid || bid <= 0) {
      setMessage({ text: "Mise de départ invalide", type: "error" });
      return;
    }
    // Même règle que le serveur, dite plus tôt : le serveur reste l'autorité,
    // mais mieux vaut l'annoncer avant l'envoi que dans un message d'erreur.
    if (plancher !== null && bid < plancher) {
      setMessage({ text: `La mise de départ doit être d'au moins ${plancher} or pour ce lot.`, type: "error" });
      return;
    }
    const buyout = createBuyoutPrice ? parseInt(createBuyoutPrice) : undefined;
    if (buyout !== undefined && buyout <= bid) {
      setMessage({ text: "Le prix d'achat immédiat doit être supérieur à la mise de départ", type: "error" });
      return;
    }

    setCreateLoading(true);
    setMessage(null);
    // Use available prints when possible, fallback to admin source
    const items = Array.from(selectedCardIds).map((card_id) => {
      const print = firstAvailablePrint[card_id];
      if (print) {
        return {
          card_id,
          source_type: "print" as const,
          source_id: print.print_id,
          quantity: 1,
        };
      }
      return {
        card_id,
        source_type: "admin" as const,
        quantity: 1,
      };
    });

    // Un envoi par enchère : le lot entier, ou chaque carte à part.
    const envois = enLot ? [items] : items.map((i) => [i]);
    const echecs: string[] = [];
    const restantes = new Set(selectedCardIds);
    let creees = 0;
    for (const lot of envois) {
      try {
        const res = await fetch("/api/auctions", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ items: lot, starting_bid: bid, buyout_price: buyout, duration_minutes: createDuration }),
        });
        const data = await res.json();
        if (data.error) {
          const nom = cards.find((c) => c.id === lot[0].card_id)?.name ?? `#${lot[0].card_id}`;
          echecs.push(enLot ? data.error : `${nom} : ${data.error}`);
        } else {
          creees += 1;
          for (const i of lot) restantes.delete(i.card_id);
        }
      } catch {
        echecs.push("erreur réseau");
      }
    }
    if (echecs.length === 0) {
      setMessage({ text: creees > 1 ? `${creees} enchères créées avec succès` : "Enchère créée avec succès", type: "success" });
      setSelectedCardIds(new Set());
      setCreateStartingBid("100");
      setCreateBuyoutPrice("");
      setEnLot(false);
      setShowCreateForm(false);
    } else {
      // Les cartes refusées restent cochées, pour corriger et renvoyer.
      setMessage({ text: `${creees} enchère(s) créée(s), ${echecs.length} refusée(s) — ${echecs.join(" ; ")}`, type: "error" });
      setSelectedCardIds(restantes);
    }
    if (creees > 0) fetchAuctions();
    setCreateLoading(false);
  }

  // Les COMMUNES ne sont jamais mises aux enchères (décision de l'auteur) :
  // elles sont retirées de la liste plutôt que refusées après coup, pour qu'on
  // ne puisse pas les sélectionner et découvrir l'interdiction à l'envoi.
  // Les BROUILLONS sont retirés de la même façon : pas encore publics, le
  // serveur les refuse de toute manière.
  const auctionableCards = cards.filter((c) => isAuctionableRarity(c.rarity) && c.status !== "draft");
  // Les trois listes ne proposent que des valeurs réellement présentes parmi
  // les cartes vendables ; celle des factions se resserre sur l'alliance choisie.
  const rarityOptions = RARITIES.filter((r) => auctionableCards.some((c) => c.rarity === r.id));
  const allianceOptions = [...new Set(auctionableCards.map((c) => c.alliance).filter(Boolean))]
    .sort((a, b) => getAllianceDisplayName(a).localeCompare(getAllianceDisplayName(b), "fr"));
  const cartesDeLaAlliance = allianceFilter
    ? auctionableCards.filter((c) => c.alliance === allianceFilter)
    : auctionableCards;
  const factionOptions = [...new Set(cartesDeLaAlliance.map((c) => c.faction).filter((c): c is string => !!c))]
    .sort((a, b) => a.localeCompare(b, "fr"));
  const aDesSansFaction = cartesDeLaAlliance.some((c) => !c.faction);
  // Listes des filtres de la LISTE : toutes les alliances et factions du
  // catalogue, pas seulement celles des cartes vendables aujourd'hui (une
  // ancienne enchère peut porter une carte devenue invendable).
  const listeAlliances = [...new Set(cards.map((c) => c.alliance).filter(Boolean))]
    .sort((a, b) => getAllianceDisplayName(a).localeCompare(getAllianceDisplayName(b), "fr"));
  const listeFactions = [...new Set((listeAlliance ? cards.filter((c) => c.alliance === listeAlliance) : cards).map((c) => c.faction).filter((c): c is string => !!c))]
    .sort((a, b) => a.localeCompare(b, "fr"));
  const filtresListeActifs = !!(listeRecherche || listeAlliance || listeFaction || listeRarete || listeType || statusFilter);
  const recherche = cardSearch.trim().toLowerCase();
  const filteredCards = auctionableCards.filter((c) =>
    (!recherche || c.name.toLowerCase().includes(recherche)) &&
    (!rarityFilter || c.rarity === rarityFilter) &&
    (!allianceFilter || c.alliance === allianceFilter) &&
    (!factionFilter || (factionFilter === SANS_FACTION ? !c.faction : c.faction === factionFilter)),
  );

  // Plancher du lot en cours de composition : la rareté la plus élevée décide.
  const selectedRarities = cards
    .filter((c) => selectedCardIds.has(c.id))
    .map((c) => c.rarity);
  const plancher = minStartingBidForLot(selectedRarities);

  async function handleSaveSettings() {
    setSettingsLoading(true);
    setMessage(null);
    const res = await fetch("/api/auctions/settings", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        commission_rate: parseFloat(commissionRate),
        min_bid_increment: parseInt(minBidIncrement),
        max_items_per_lot: parseInt(maxItemsPerLot),
        ...(antiSnipeDisponible ? { anti_snipe_seconds: parseInt(antiSnipe) } : {}),
        is_marketplace_open: marketplaceOpen,
      }),
    });
    const data = await res.json();
    if (data.error) {
      setMessage({ text: data.error, type: "error" });
    } else {
      setSettings(data.settings);
      setMessage({ text: "Paramètres sauvegardés", type: "success" });
    }
    setSettingsLoading(false);
  }

  async function handleForceCancel(auctionId: string) {
    if (!confirm("Voulez-vous vraiment annuler cette enchère ?")) return;
    setMessage(null);
    const res = await fetch("/api/auctions/admin", {
      method: "DELETE",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ auctionId }),
    });
    const data = await res.json();
    if (data.error) {
      setMessage({ text: data.error, type: "error" });
    } else {
      setMessage({ text: "Enchère annulée", type: "success" });
      fetchAuctions();
    }
  }

  async function handleSettle() {
    setMessage(null);
    const res = await fetch("/api/auctions/settle", { method: "POST" });
    const data = await res.json();
    if (data.error) {
      setMessage({ text: data.error, type: "error" });
    } else {
      setMessage({ text: `${data.settled} enchère(s) clôturée(s) sur ${data.total}`, type: "success" });
      fetchAuctions();
    }
  }

  const totalPages = Math.ceil(total / 20);

  return (
    <div style={{ padding: 24, maxWidth: 1100, margin: "0 auto" }}>
      <h1 style={{ fontSize: 24, fontWeight: 700, color: "#333", marginBottom: 24 }}>
        Gestion des Enchères
      </h1>

      {message && (
        <div
          style={{
            padding: 12,
            marginBottom: 16,
            borderRadius: 8,
            background: message.type === "success" ? "#d4edda" : "#f8d7da",
            color: message.type === "success" ? "#155724" : "#721c24",
            fontSize: 14,
          }}
        >
          {message.text}
        </div>
      )}

      {/* Settings Panel */}
      <div
        style={{
          background: "#fff",
          border: "1px solid #ddd",
          borderRadius: 12,
          padding: 20,
          marginBottom: 24,
        }}
      >
        <h2 style={{ fontSize: 16, fontWeight: 600, color: "#333", marginBottom: 16 }}>
          Paramètres du marché
        </h2>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(190px, 1fr))", gap: 16, marginBottom: 16 }}>
          <div>
            <label style={labelStyle}>Commission (%)</label>
            <input
              type="number"
              value={commissionRate}
              onChange={(e) => setCommissionRate(e.target.value)}
              style={adminInputStyle}
              step="0.5"
              min="0"
              max="50"
            />
          </div>
          <div>
            <label style={labelStyle}>Incrément minimum</label>
            <input
              type="number"
              value={minBidIncrement}
              onChange={(e) => setMinBidIncrement(e.target.value)}
              style={adminInputStyle}
              min="1"
            />
          </div>
          <div>
            <label style={labelStyle}>Max objets par lot</label>
            <input
              type="number"
              value={maxItemsPerLot}
              onChange={(e) => setMaxItemsPerLot(e.target.value)}
              style={adminInputStyle}
              min="1"
              max="50"
            />
          </div>
          {antiSnipeDisponible && (
          <div>
            <label style={labelStyle}>
              Prolongation (s)
              <span style={{ color: "#888", fontWeight: 400 }}> — 0 pour désactiver</span>
            </label>
            <input
              type="number"
              value={antiSnipe}
              onChange={(e) => setAntiSnipe(e.target.value)}
              style={adminInputStyle}
              min="0"
              max="3600"
            />
            <div style={{ fontSize: 10, color: "#888", marginTop: 4, lineHeight: 1.5 }}>
              Une mise déposée alors qu&apos;il reste moins que ce délai repousse la fin d&apos;autant.
              Empêche de remporter une enchère en misant à la dernière seconde.
            </div>
          </div>
          )}
        </div>
        <div style={{ display: "flex", alignItems: "center", gap: 16, marginBottom: 16 }}>
          <label style={{ display: "flex", alignItems: "center", gap: 8, cursor: "pointer" }}>
            <input
              type="checkbox"
              checked={marketplaceOpen}
              onChange={(e) => setMarketplaceOpen(e.target.checked)}
            />
            <span style={{ fontSize: 14, color: "#333" }}>Marché ouvert</span>
          </label>
          <button
            onClick={handleSaveSettings}
            disabled={settingsLoading}
            style={{
              padding: "8px 20px",
              background: settingsLoading ? "#ccc" : "#4caf50",
              border: "none",
              borderRadius: 6,
              color: "#fff",
              fontWeight: 600,
              fontSize: 13,
              cursor: settingsLoading ? "default" : "pointer",
            }}
          >
            {settingsLoading ? "..." : "Sauvegarder"}
          </button>
          <button
            onClick={handleSettle}
            style={{
              padding: "8px 20px",
              background: "#ff9800",
              border: "none",
              borderRadius: 6,
              color: "#fff",
              fontWeight: 600,
              fontSize: 13,
              cursor: "pointer",
              marginLeft: "auto",
            }}
          >
            Clôturer les enchères expirées
          </button>
        </div>
      </div>

      {/* Create Auction Panel */}
      <div
        style={{
          background: "#fff",
          border: "1px solid #ddd",
          borderRadius: 12,
          padding: 20,
          marginBottom: 24,
        }}
      >
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: showCreateForm ? 16 : 0 }}>
          <h2 style={{ fontSize: 16, fontWeight: 600, color: "#333", margin: 0 }}>
            Créer une enchère système
          </h2>
          <button
            onClick={() => setShowCreateForm(!showCreateForm)}
            style={{
              padding: "8px 20px",
              background: showCreateForm ? "#999" : "#2196f3",
              border: "none",
              borderRadius: 6,
              color: "#fff",
              fontWeight: 600,
              fontSize: 13,
              cursor: "pointer",
            }}
          >
            {showCreateForm ? "Fermer" : "Nouvelle enchère"}
          </button>
        </div>

        {showCreateForm && (
          <div>
            {/* Card selection */}
            <div style={{ marginBottom: 16 }}>
              <label style={labelStyle}>
                Sélectionner les cartes ({selectedCardIds.size}/{settings?.max_items_per_lot ?? 10} max)
              </label>
              <input
                type="text"
                placeholder="Rechercher une carte..."
                value={cardSearch}
                onChange={(e) => setCardSearch(e.target.value)}
                style={{ ...adminInputStyle, marginBottom: 8 }}
              />
              <div style={{ display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: 12, marginBottom: 8 }}>
                <select
                  aria-label="Filtrer par rareté"
                  value={rarityFilter}
                  onChange={(e) => setRarityFilter(e.target.value)}
                  style={adminInputStyle}
                >
                  <option value="">Toutes les raretés</option>
                  {rarityOptions.map((r) => (
                    <option key={r.id} value={r.id}>{r.label}</option>
                  ))}
                </select>
                <select
                  aria-label="Filtrer par alliance"
                  value={allianceFilter}
                  onChange={(e) => {
                    // Une faction appartient à une alliance : changer celle-ci
                    // laisserait une faction sans aucune carte.
                    setAllianceFilter(e.target.value);
                    setFactionFilter("");
                  }}
                  style={adminInputStyle}
                >
                  <option value="">Toutes les alliances</option>
                  {allianceOptions.map((f) => (
                    <option key={f} value={f}>{getAllianceDisplayName(f)}</option>
                  ))}
                </select>
                <select
                  aria-label="Filtrer par faction"
                  value={factionFilter}
                  onChange={(e) => setFactionFilter(e.target.value)}
                  style={adminInputStyle}
                >
                  <option value="">Toutes les factions</option>
                  {factionOptions.map((c) => (
                    <option key={c} value={c}>{c}</option>
                  ))}
                  {aDesSansFaction && <option value={SANS_FACTION}>Sans faction</option>}
                </select>
              </div>
              <div style={{ maxHeight: 250, overflow: "auto", border: "1px solid #eee", borderRadius: 6 }}>
                  {filteredCards.slice(0, 100).map((card) => {
                    const isSelected = selectedCardIds.has(card.id);
                    // Refusée par le serveur : on le dit sur la ligne et on
                    // empêche la sélection, plutôt que de laisser tout le lot
                    // échouer à l'envoi sans dire quelle carte bloque.
                    const invendable = STATUTS_INVENDABLES[card.status ?? ""];
                    return (
                      <div
                        key={card.id}
                        onClick={invendable ? undefined : () => toggleCard(card.id)}
                        aria-disabled={invendable ? true : undefined}
                        style={{
                          display: "flex",
                          justifyContent: "space-between",
                          alignItems: "center",
                          padding: "8px 12px",
                          background: isSelected ? "#e3f2fd" : "transparent",
                          borderBottom: "1px solid #f5f5f5",
                          cursor: invendable ? "not-allowed" : "pointer",
                          opacity: invendable ? 0.55 : 1,
                          fontSize: 13,
                        }}
                      >
                        <div>
                          <span style={{ color: "#bbb", fontSize: 11, marginRight: 6 }}>#{card.id}</span>
                          <span style={{ fontWeight: 500, color: "#333" }}>{card.name}</span>
                          <span style={{ color: "#999", marginLeft: 8, fontSize: 11 }}>
                            {getRarityLabel(card.rarity)} — {getAllianceDisplayName(card.alliance)}{card.faction ? ` — ${card.faction}` : ""} — {card.card_type === "creature" ? "Créature" : card.card_type === "item" ? "Objet" : "Action"} — Mana: {card.mana_cost}
                          </span>
                          {invendable ? (
                            <span style={{ color: "#e74c3c", marginLeft: 8, fontSize: 11, fontWeight: 600 }}>
                              {invendable}
                            </span>
                          ) : firstAvailablePrint[card.id] ? (
                            <span style={{ color: "#2196f3", marginLeft: 8, fontSize: 11, fontWeight: 600 }}>
                              Exemplaire #{firstAvailablePrint[card.id].print_number}/{firstAvailablePrint[card.id].max_prints}
                            </span>
                          ) : (
                            <span style={{ color: "#e74c3c", marginLeft: 8, fontSize: 11 }}>
                              Aucun exemplaire disponible
                            </span>
                          )}
                        </div>
                        <div
                          style={{
                            width: 18,
                            height: 18,
                            borderRadius: 3,
                            border: `2px solid ${isSelected ? "#2196f3" : "#ccc"}`,
                            background: isSelected ? "#2196f3" : "transparent",
                            display: "flex",
                            alignItems: "center",
                            justifyContent: "center",
                            color: "#fff",
                            fontSize: 12,
                            fontWeight: 700,
                          }}
                        >
                          {isSelected ? "✓" : ""}
                        </div>
                      </div>
                    );
                  })}
                  {filteredCards.length > 100 && (
                    <div style={{ padding: 8, textAlign: "center", color: "#999", fontSize: 12 }}>
                      {filteredCards.length - 100} cartes supplémentaires — affinez votre recherche
                    </div>
                  )}
                </div>
            </div>

            {/* Pricing & Duration */}
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: 12, marginBottom: 16 }}>
              <div>
                <label style={labelStyle}>
                  Mise de départ (or)
                  {plancher !== null && (
                    <span style={{ color: "#888", fontWeight: 400 }}> — minimum {plancher}</span>
                  )}
                </label>
                <input
                  type="number"
                  value={createStartingBid}
                  onChange={(e) => setCreateStartingBid(e.target.value)}
                  min={plancher ?? 1}
                  style={{
                    ...adminInputStyle,
                    // Bordure rouge dès que la saisie passe sous le plancher :
                    // l'erreur se voit en saisissant, pas au moment d'envoyer.
                    borderColor: plancher !== null && parseInt(createStartingBid) < plancher ? "#e74c3c" : undefined,
                  }}
                />
              </div>
              <div>
                <label style={labelStyle}>Achat immédiat (optionnel)</label>
                <input
                  type="number"
                  value={createBuyoutPrice}
                  onChange={(e) => setCreateBuyoutPrice(e.target.value)}
                  placeholder="Aucun"
                  style={adminInputStyle}
                />
              </div>
              <div>
                <label style={labelStyle}>Durée</label>
                <select
                  value={createDuration}
                  onChange={(e) => setCreateDuration(parseInt(e.target.value))}
                  style={adminInputStyle}
                >
                  {(settings?.allowed_durations ?? [1440]).map((d) => (
                    <option key={d} value={d}>{DURATION_LABELS[d] ?? `${d}min`}</option>
                  ))}
                </select>
              </div>
            </div>

            {selectedCardIds.size > 1 && (
              <label style={{ display: "flex", alignItems: "flex-start", gap: 8, fontSize: 13, color: "#333", marginBottom: 14, cursor: "pointer" }}>
                <input type="checkbox" checked={enLot} onChange={(e) => setEnLot(e.target.checked)} style={{ marginTop: 2 }} />
                <span>
                  Vendre en un seul lot
                  <span style={{ display: "block", fontSize: 12, color: "#777", marginTop: 2 }}>
                    {enLot
                      ? `Une seule enchère pour les ${selectedCardIds.size} cartes : la mise vaut pour l'ensemble, et la liste n'affiche que la première carte du lot.`
                      : `${selectedCardIds.size} enchères séparées : la mise, l'achat immédiat et la durée s'appliquent à chaque carte.`}
                  </span>
                </span>
              </label>
            )}

            <button
              onClick={handleCreateAuction}
              disabled={createLoading || selectedCardIds.size === 0}
              style={{
                padding: "10px 24px",
                background: createLoading || selectedCardIds.size === 0 ? "#ccc" : "#4caf50",
                border: "none",
                borderRadius: 6,
                color: "#fff",
                fontWeight: 600,
                fontSize: 14,
                cursor: createLoading || selectedCardIds.size === 0 ? "default" : "pointer",
              }}
            >
              {createLoading
                ? "Création..."
                : selectedCardIds.size > 1 && !enLot
                  ? `Mettre en vente (${selectedCardIds.size} enchères)`
                  : `Mettre en vente (${selectedCardIds.size} carte${selectedCardIds.size > 1 ? "s" : ""}${selectedCardIds.size > 1 ? ", un lot" : ""})`}
            </button>
          </div>
        )}
      </div>

      {/* Auction list */}
      <div
        style={{
          background: "#fff",
          border: "1px solid #ddd",
          borderRadius: 12,
          padding: 20,
        }}
      >
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 16 }}>
          <h2 style={{ fontSize: 16, fontWeight: 600, color: "#333", margin: 0 }}>
            Enchères ({total})
          </h2>
          <select
            value={statusFilter}
            onChange={(e) => {
              setStatusFilter(e.target.value);
              setPage(1);
            }}
            style={{
              padding: "6px 12px",
              border: "1px solid #ddd",
              borderRadius: 6,
              fontSize: 13,
            }}
          >
            <option value="">Tous les statuts</option>
            <option value="active">Active</option>
            <option value="ended_sold">Vendue</option>
            <option value="ended_unsold">Invendue</option>
            <option value="cancelled">Annulée</option>
          </select>
        </div>

        {/* Filtres par contenu du lot : une enchère est gardée si au moins un
            de ses objets correspond. */}
        <div style={{ display: "grid", gridTemplateColumns: "2fr repeat(4, 1fr) auto", gap: 10, marginBottom: 16 }}>
          <input
            type="text"
            aria-label="Rechercher par nom de carte, de plateau ou de dos"
            placeholder="Nom de la carte, du plateau, du dos…"
            value={listeRecherche}
            onChange={(e) => saisirRecherche(e.target.value)}
            style={adminInputStyle}
          />
          <select aria-label="Filtrer la liste par alliance" value={listeAlliance} style={adminInputStyle}
            onChange={(e) => { setListeAlliance(e.target.value); setListeFaction(""); setPage(1); }}>
            <option value="">Toutes les alliances</option>
            {listeAlliances.map((a) => <option key={a} value={a}>{getAllianceDisplayName(a)}</option>)}
          </select>
          <select aria-label="Filtrer la liste par faction" value={listeFaction} style={adminInputStyle}
            onChange={(e) => { setListeFaction(e.target.value); setPage(1); }}>
            <option value="">Toutes les factions</option>
            {listeFactions.map((f) => <option key={f} value={f}>{f}</option>)}
            <option value={SANS_FACTION}>Sans faction</option>
          </select>
          <select aria-label="Filtrer la liste par rareté" value={listeRarete} style={adminInputStyle}
            onChange={(e) => { setListeRarete(e.target.value); setPage(1); }}>
            <option value="">Toutes les raretés</option>
            {RARITIES.map((r) => <option key={r.id} value={r.id}>{r.label}</option>)}
          </select>
          <select aria-label="Filtrer la liste par type" value={listeType} style={adminInputStyle}
            onChange={(e) => { setListeType(e.target.value); setPage(1); }}>
            <option value="">Tous les types</option>
            <option value="creature">Créature</option>
            <option value="spell">Action</option>
            <option value="item">Objet</option>
          </select>
          <button
            type="button"
            disabled={!filtresListeActifs}
            onClick={() => { saisirRecherche(""); setListeAlliance(""); setListeFaction(""); setListeRarete(""); setListeType(""); setStatusFilter(""); setPage(1); }}
            style={{ padding: "6px 12px", border: "1px solid #ddd", borderRadius: 6, fontSize: 13, background: "#fff", color: filtresListeActifs ? "#333" : "#bbb", cursor: filtresListeActifs ? "pointer" : "default" }}
          >
            Effacer
          </button>
        </div>

        {loading ? (
          <div style={{ textAlign: "center", padding: 30, color: "#999" }}>Chargement...</div>
        ) : auctions.length === 0 ? (
          <div style={{ textAlign: "center", padding: 30, color: "#999" }}>Aucune enchère</div>
        ) : (
          <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13 }}>
            <thead>
              <tr style={{ borderBottom: "2px solid #eee" }}>
                <th style={thStyle}>Cartes</th>
                <th style={thStyle}>Vendeur</th>
                <th style={thStyle}>Prix actuel</th>
                <th style={thStyle}>Enchères</th>
                <th style={thStyle}>Fin</th>
                <th style={thStyle}>Statut</th>
                <th style={thStyle}>Actions</th>
              </tr>
            </thead>
            <tbody>
              {auctions.map((auction) => {
                const mainCard = auction.items?.[0]?.card;
                const statusInfo = STATUS_LABELS[auction.status] ?? { label: auction.status, color: "#999" };
                return (
                  <tr key={auction.id} style={{ borderBottom: "1px solid #f0f0f0" }}>
                    <td style={tdStyle}>
                      {mainCard?.name ?? auction.items?.[0]?.board?.name ?? auction.items?.[0]?.card_back?.name ?? "?"}
                      {(auction.items?.length ?? 0) > 1 && (
                        <span style={{ color: "#999", marginLeft: 4 }}>
                          +{(auction.items?.length ?? 0) - 1}
                        </span>
                      )}
                      {mainCard && (
                        <div style={{ fontSize: 11, color: "#888", marginTop: 2 }}>
                          {[getRarityLabel(mainCard.rarity), getAllianceDisplayName(mainCard.alliance), mainCard.faction].filter(Boolean).join(" · ")}
                        </div>
                      )}
                    </td>
                    <td style={tdStyle}>{auction.seller_username ?? "Système"}</td>
                    <td style={tdStyle}>
                      {(auction.current_bid ?? auction.starting_bid).toLocaleString("fr-FR")} or
                      {auction.leader_max != null && (
                        <div style={{ fontSize: 11, color: "#888", marginTop: 2 }}>
                          budget du meneur : {auction.leader_max.toLocaleString("fr-FR")}
                        </div>
                      )}
                    </td>
                    <td style={tdStyle}>
                      {auction.bid_count}
                      {/* Budgets battus d'emblée, par joueur : un joueur qui en
                          aligne beaucoup sonde le plafond du meneur. */}
                      {(auction.beaten_deposits?.length ?? 0) > 0 && (
                        <div style={{ fontSize: 11, color: "#888", marginTop: 2 }}>
                          battus :{" "}
                          {auction.beaten_deposits!
                            .map((j) => `${j.username ?? "?"} ×${j.count} (jusqu'à ${j.highest.toLocaleString("fr-FR")})`)
                            .join(", ")}
                        </div>
                      )}
                    </td>
                    <td style={tdStyle}>
                      {new Date(auction.ends_at).toLocaleString("fr-FR")}
                    </td>
                    <td style={tdStyle}>
                      <span
                        style={{
                          padding: "2px 8px",
                          borderRadius: 10,
                          fontSize: 11,
                          background: `${statusInfo.color}22`,
                          color: statusInfo.color,
                        }}
                      >
                        {statusInfo.label}
                      </span>
                    </td>
                    <td style={tdStyle}>
                      {auction.status === "active" && (
                        <button
                          onClick={() => handleForceCancel(auction.id)}
                          style={{
                            padding: "4px 10px",
                            background: "#f44336",
                            border: "none",
                            borderRadius: 4,
                            color: "#fff",
                            fontSize: 11,
                            cursor: "pointer",
                          }}
                        >
                          Annuler
                        </button>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}

        {/* Pagination */}
        {totalPages > 1 && (
          <div style={{ display: "flex", justifyContent: "center", gap: 8, marginTop: 16 }}>
            <button
              disabled={page === 1}
              onClick={() => setPage((p) => p - 1)}
              style={adminPaginationStyle(page === 1)}
            >
              Précédent
            </button>
            <span style={{ lineHeight: "32px", fontSize: 13, color: "#666" }}>
              {page} / {totalPages}
            </span>
            <button
              disabled={page === totalPages}
              onClick={() => setPage((p) => p + 1)}
              style={adminPaginationStyle(page === totalPages)}
            >
              Suivant
            </button>
          </div>
        )}
      </div>
    </div>
  );
}

const labelStyle: React.CSSProperties = {
  display: "block",
  fontSize: 12,
  color: "#666",
  marginBottom: 4,
};

const adminInputStyle: React.CSSProperties = {
  width: "100%",
  padding: "8px 10px",
  border: "1px solid #ddd",
  borderRadius: 6,
  fontSize: 14,
  boxSizing: "border-box",
};

const thStyle: React.CSSProperties = {
  textAlign: "left",
  padding: "8px 10px",
  color: "#666",
  fontWeight: 600,
  fontSize: 12,
};

const tdStyle: React.CSSProperties = {
  padding: "10px",
  color: "#333",
};

function adminPaginationStyle(disabled: boolean): React.CSSProperties {
  return {
    padding: "6px 14px",
    background: disabled ? "#f0f0f0" : "#fff",
    border: "1px solid #ddd",
    borderRadius: 6,
    color: disabled ? "#ccc" : "#333",
    cursor: disabled ? "default" : "pointer",
    fontSize: 13,
  };
}
