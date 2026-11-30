"use client";

import { useState, useEffect } from "react";
import { useTranslations } from "next-intl";
import type { AuctionWithDetails } from "@/lib/auction/types";
import { isPlayerSellingEnabled } from "@/lib/auction/flags";

import AuctionCard from "./AuctionCard";
interface MyAuctionsProps {
  userId: string;
}

export default function MyAuctions({ userId }: MyAuctionsProps) {
  const t = useTranslations("auction");
  const sellingEnabled = isPlayerSellingEnabled();
  const [tab, setTab] = useState<"selling" | "bidding">(
    sellingEnabled ? "selling" : "bidding",
  );
  const [sellerAuctions, setSellerAuctions] = useState<AuctionWithDetails[]>([]);
  const [bidderAuctions, setBidderAuctions] = useState<AuctionWithDetails[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    async function load() {
      setLoading(true);

      // Fetch all auctions where user is seller
      await fetch("/api/auctions/admin");
      // Since the admin endpoint requires admin role, we'll use the main endpoint
      // and filter client-side, or create a dedicated endpoint
      // For now, fetch active + ended and filter
      const statuses = ["active", "ended_sold", "ended_unsold", "cancelled"];
      const allAuctions: AuctionWithDetails[] = [];

      for (const status of statuses) {
        const res = await fetch(`/api/auctions?status=${status}&limit=50`);
        const data = await res.json();
        if (data.auctions) allAuctions.push(...data.auctions);
      }

      setSellerAuctions(allAuctions.filter((a) => a.seller_id === userId));
      setBidderAuctions(allAuctions.filter((a) => a.current_bidder_id === userId));
      setLoading(false);
    }
    load();
  }, [userId]);

  const currentList = tab === "selling" ? sellerAuctions : bidderAuctions;

  return (
    <div>
      {/* Sub tabs */}
      <div style={{ display: "flex", gap: 8, marginBottom: 16 }}>
        {sellingEnabled && (
        <button
          onClick={() => setTab("selling")}
          style={{
            padding: "8px 16px",
            background: tab === "selling" ? "#c8a84e" : "#2a2a45",
            border: `1px solid ${tab === "selling" ? "#c8a84e" : "#3d3d5c"}`,
            borderRadius: 6,
            color: tab === "selling" ? "#1a1a2e" : "#e0e0e0",
            fontWeight: tab === "selling" ? 600 : 400,
            fontSize: 13,
            cursor: "pointer",
          }}
        >
          {t("my_sales", { count: sellerAuctions.length })}
        </button>
        )}
        <button
          onClick={() => setTab("bidding")}
          style={{
            padding: "8px 16px",
            background: tab === "bidding" ? "#c8a84e" : "#2a2a45",
            border: `1px solid ${tab === "bidding" ? "#c8a84e" : "#3d3d5c"}`,
            borderRadius: 6,
            color: tab === "bidding" ? "#1a1a2e" : "#e0e0e0",
            fontWeight: tab === "bidding" ? 600 : 400,
            fontSize: 13,
            cursor: "pointer",
          }}
        >
          {t("my_bids", { count: bidderAuctions.length })}
        </button>
      </div>

      {loading ? (
        <div style={{ textAlign: "center", padding: 40, color: "#999" }}>{t("loading")}</div>
      ) : currentList.length === 0 ? (
        <div style={{ textAlign: "center", padding: 40, color: "#999" }}>
          {tab === "selling" ? t("no_sales") : t("no_bids_placed")}
        </div>
      ) : (
        // Même grille de vignettes que l'onglet « Parcourir » : la liste de
        // lignes de texte ne montrait pas les cartes. Les plus récentes d'abord.
        <div style={{ display: "grid", gap: 16, gridTemplateColumns: "repeat(auto-fill, minmax(220px, 1fr))" }}>
          {[...currentList]
            .sort((a, b) => new Date(b.ends_at).getTime() - new Date(a.ends_at).getTime())
            .map((auction) => (
              <div key={auction.id} className="am-hover-lift h-full">
                <AuctionCard auction={auction} />
              </div>
            ))}
        </div>
      )}
    </div>
  );
}
