"use client";

import { useState, useEffect, useRef } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { useNotificationStore } from "@/lib/store/notificationStore";
import { EVENEMENT_OUVRIR_MOT } from "@/components/shared/RewardGiftModal";

export default function NotificationBell() {
  const t = useTranslations("common");
  const { notifications, unreadCount, fetchNotifications, markAsRead, markAllRead } =
    useNotificationStore();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const router = useRouter();

  // Fetch on mount and poll every 30s
  useEffect(() => {
    fetchNotifications();
    const interval = setInterval(fetchNotifications, 30000);
    return () => clearInterval(interval);
  }, [fetchNotifications]);

  // Close on outside click
  useEffect(() => {
    function handleClick(e: MouseEvent) {
      if (ref.current && !ref.current.contains(e.target as Node)) {
        setOpen(false);
      }
    }
    if (open) document.addEventListener("mousedown", handleClick);
    return () => document.removeEventListener("mousedown", handleClick);
  }, [open]);

  // ─── Le panneau reste DANS l'écran ────────────────────────────────────────
  //
  // Il est ancré au bord droit de la cloche et s'ouvre vers la gauche. Sur un
  // téléphone, la cloche est près du bord gauche : le panneau (340 px) sortait
  // de l'écran et son texte était illisible, en portrait comme en paysage.
  // On mesure donc la cloche à l'ouverture (et à chaque rotation ou
  // redimensionnement) pour borner la largeur à l'écran et décaler le panneau
  // de ce qui dépasse. Positionnement relatif à la cloche, pas `fixed` : un
  // ancêtre à filtre ou transformation le fausserait sous Safari.
  const MARGE = 8;
  const [cadre, setCadre] = useState({ width: 340, right: 0, maxHeight: 400 });
  function mesurer() {
    const r = ref.current?.getBoundingClientRect();
    if (!r) return;
    const ecran = document.documentElement.clientWidth;
    const width = Math.min(340, ecran - 2 * MARGE);
    // Bord gauche qu'aurait le panneau aligné sur la cloche ; s'il sort à
    // gauche, on le pousse d'autant vers la droite (sans sortir à droite).
    const depasse = Math.max(0, MARGE - (r.right - width));
    const right = -Math.min(depasse, Math.max(0, ecran - MARGE - r.right));
    const maxHeight = Math.max(160, Math.min(400, window.innerHeight - r.bottom - 8 - MARGE));
    setCadre({ width, right, maxHeight });
  }
  useEffect(() => {
    if (!open) return;
    window.addEventListener("resize", mesurer);
    window.addEventListener("orientationchange", mesurer);
    return () => {
      window.removeEventListener("resize", mesurer);
      window.removeEventListener("orientationchange", mesurer);
    };
  }, [open]);

  function handleOpen() {
    if (!open) {
      mesurer();
      fetchNotifications();
    }
    setOpen(!open);
  }

  /** Enchère visée par une notification, ou `null`.
   *
   *  Les cinq types d'enchère enregistrent déjà `auction_id` dans leurs
   *  metadata — aucune migration n'a été nécessaire, l'information dormait là.
   *  On la valide tout de même : une metadata est du JSON libre, et naviguer
   *  vers `/auction/undefined` afficherait une page d'erreur au lieu de ne rien
   *  faire. */
  function auctionIdOf(notif: { metadata?: Record<string, unknown> }): string | null {
    const id = notif.metadata?.auction_id;
    return typeof id === "string" && id.length > 0 ? id : null;
  }

  /** Page vers laquelle mène une notification, ou `null`. */
  function hrefOf(notif: { type?: string; metadata?: Record<string, unknown> }): string | null {
    if (notif.type === "credits_expiring") return "/compte/credits";
    if (notif.type === "subscription_edition_missing") return "/admin/abonnement";
    if (notif.type?.startsWith("subscription_")) return "/abonnement";
    if (notif.type === "feedback_reply" || notif.type === "feedback_shipped") {
      const fil = notif.metadata?.thread_id;
      return typeof fil === "string" && fil.length > 0 ? `/compte/retours/${fil}` : "/compte/retours";
    }
    const auctionId = auctionIdOf(notif);
    return auctionId ? `/auction/${auctionId}` : null;
  }

  /** Envoi visé par une notification « mot de l'équipe », ou `null`. */
  function sendIdOf(notif: { type?: string; metadata?: Record<string, unknown> }): string | null {
    const id = notif.metadata?.send_id;
    return notif.type === "reward_gift" && typeof id === "string" && id.length > 0 ? id : null;
  }

  function handleClickNotif(id: string, isRead: boolean, href: string | null, sendId: string | null = null) {
    if (!isRead) markAsRead([id]);
    if (sendId) {
      // Pas de page à ouvrir : le mot se lit dans sa fenêtre (RewardGiftModal).
      setOpen(false);
      window.dispatchEvent(new CustomEvent(EVENEMENT_OUVRIR_MOT, { detail: sendId }));
      return;
    }
    if (href) {
      // Le panneau se ferme AVANT la navigation : sinon il reste ouvert
      // par-dessus la page d'arrivée, la cloche n'ayant pas été cliquée.
      setOpen(false);
      router.push(href);
    }
  }

  const TYPE_ICONS: Record<string, string> = {
    auction_outbid: "⚠",
    auction_won: "🏆",
    auction_sold: "💰",
    auction_ended_unsold: "📦",
    auction_cancelled: "❌",
    credits_expiring: "⏳",
    feedback_reply: "💬",
    feedback_shipped: "✅",
    reward_gift: "🎁",
  };

  return (
    <div ref={ref} style={{ position: "relative" }}>
      <button
        onClick={handleOpen}
        style={{
          position: "relative",
          padding: "6px 10px",
          background: "transparent",
          border: "1px solid var(--card-border)",
          borderRadius: 8,
          color: "var(--foreground)",
          fontSize: 16,
          cursor: "pointer",
        }}
        title={t('notifications')}
      >
        🔔
        {unreadCount > 0 && (
          <span
            style={{
              position: "absolute",
              top: -4,
              right: -4,
              background: "#e74c3c",
              color: "#fff",
              fontSize: 10,
              fontWeight: 700,
              borderRadius: "50%",
              width: 18,
              height: 18,
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
            }}
          >
            {unreadCount > 9 ? "9+" : unreadCount}
          </span>
        )}
      </button>

      {open && (
        <div
          style={{
            position: "absolute",
            top: "100%",
            right: cadre.right,
            marginTop: 8,
            width: cadre.width,
            maxHeight: cadre.maxHeight,
            overflow: "auto",
            background: "var(--background)",
            border: "1px solid var(--card-border)",
            borderRadius: 12,
            boxShadow: "0 8px 32px rgba(0,0,0,0.4)",
            zIndex: 1000,
          }}
        >
          <div
            style={{
              display: "flex",
              justifyContent: "space-between",
              alignItems: "center",
              padding: "12px 14px",
              borderBottom: "1px solid var(--card-border)",
            }}
          >
            <span style={{ fontSize: 14, fontWeight: 600, color: "var(--foreground)" }}>{t('notifications')}</span>
            {unreadCount > 0 && (
              <button
                onClick={() => markAllRead()}
                style={{
                  background: "none",
                  border: "none",
                  color: "var(--primary)",
                  fontSize: 12,
                  cursor: "pointer",
                }}
              >
                {t('mark_all_read')}
              </button>
            )}
          </div>

          {notifications.length === 0 ? (
            <div style={{ padding: 24, textAlign: "center", color: "#666", fontSize: 13 }}>
              {t('no_notifications')}
            </div>
          ) : (
            <div>
              {notifications.map((notif) => (
                <div
                  key={notif.id}
                  onClick={() => handleClickNotif(notif.id, notif.is_read, hrefOf(notif), sendIdOf(notif))}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" || e.key === " ") {
                      e.preventDefault();
                      handleClickNotif(notif.id, notif.is_read, hrefOf(notif), sendIdOf(notif));
                    }
                  }}
                  role="button"
                  tabIndex={0}
                  style={{
                    padding: "10px 14px",
                    borderBottom: "1px solid #3d3d5c22",
                    background: notif.is_read ? "transparent" : "#c8a84e08",
                    cursor: "pointer",
                  }}
                >
                  <div style={{ display: "flex", gap: 8, alignItems: "start" }}>
                    <span style={{ fontSize: 14 }}>{TYPE_ICONS[notif.type] ?? "📌"}</span>
                    <div style={{ flex: 1 }}>
                      <div
                        style={{
                          fontSize: 13,
                          fontWeight: notif.is_read ? 400 : 600,
                          color: notif.is_read ? "#999" : "var(--foreground)",
                        }}
                      >
                        {notif.type === "reward_gift" ? t('gift_notif_title') : notif.title}
                      </div>
                      <div style={{ fontSize: 12, color: "#666", marginTop: 2 }}>
                        {notif.type === "reward_gift" ? t('gift_notif_body') : notif.message}
                      </div>
                      <div style={{ fontSize: 10, color: "#555", marginTop: 4 }}>
                        {new Date(notif.created_at).toLocaleString("fr-FR")}
                      </div>
                      {/* Affichée SEULEMENT quand la notification mène quelque
                          part : toutes les lignes ont déjà `cursor: pointer`
                          pour se marquer comme lues, et promettre une
                          destination qui n'existe pas serait pire que rien. */}
                      {auctionIdOf(notif) && (
                        <div style={{ fontSize: 11, color: "var(--primary)", marginTop: 4, fontWeight: 600 }}>
                          {t('see_auction')} →
                        </div>
                      )}
                    </div>
                    {!notif.is_read && (
                      <span
                        style={{
                          width: 8,
                          height: 8,
                          borderRadius: "50%",
                          background: "var(--primary)",
                          flexShrink: 0,
                          marginTop: 4,
                        }}
                      />
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
