"use client";

import { useEffect } from "react";
import { useTranslations } from "next-intl";
import type { HeroDefinition } from "@/lib/game/types";
import { useHeroText } from "@/i18n/useHeroText";
import { effetsDuPouvoir } from "@/lib/game/hero-power";

interface HeroPowerDescriptionOverlayProps {
  heroDef: HeroDefinition;
  // Number of times the power has been activated this game. Combined with
  // heroDef.powerUsageLimit to show a "used / max" line. Optional — when
  // omitted, only the limit (or "Illimité") is shown.
  activationsUsed?: number;
  onClose: () => void;
}

export default function HeroPowerDescriptionOverlay({
  heroDef,
  activationsUsed,
  onClose,
}: HeroPowerDescriptionOverlayProps) {
  const t = useTranslations("game");
  const heroText = useHeroText();
  const heroName = heroText.heroName({ id: heroDef.id, name: heroDef.name });
  const powerName =
    heroText.powerName({ id: heroDef.id, power_name: heroDef.powerName }) ?? heroDef.powerName;
  const powerDescription =
    heroText.powerDesc({ id: heroDef.id, power_description: heroDef.powerDescription, power_effect: heroDef.powerEffect, power_extra_costs: heroDef.powerExtraCosts }) ??
    heroDef.powerDescription;
  // Close on Escape
  useEffect(() => {
    function handleKey(e: KeyboardEvent) {
      if (e.key === "Escape") onClose();
    }
    window.addEventListener("keydown", handleKey);
    return () => window.removeEventListener("keydown", handleKey);
  }, [onClose]);

  return (
    <div
      className="fixed inset-0 bg-black/80 z-50 flex items-center justify-center"
      onClick={onClose}
      onContextMenu={(e) => { e.preventDefault(); onClose(); }}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        onContextMenu={(e) => e.stopPropagation()}
        style={{
          background: "linear-gradient(160deg, #1a1a2e, #0d0d1a)",
          borderRadius: 12,
          padding: "24px 28px",
          border: "1px solid rgba(200, 168, 78, 0.4)",
          boxShadow: "0 10px 60px rgba(0,0,0,0.6), 0 0 40px rgba(200, 168, 78, 0.15)",
          maxWidth: 420,
          width: "90%",
          display: "flex",
          flexDirection: "column",
          gap: 14,
        }}
      >
        <div style={{ textAlign: "center" }}>
          <div
            style={{
              fontSize: 18,
              fontWeight: 700,
              color: "#e8e0c8",
              fontFamily: "'Cinzel', serif",
              letterSpacing: 0.5,
              marginBottom: 10,
            }}
          >
            {heroName || "—"}
          </div>
          <div
            style={{
              fontSize: 11,
              letterSpacing: 2,
              color: "rgba(200, 168, 78, 0.6)",
              fontFamily: "'Cinzel', serif",
              textTransform: "uppercase",
              marginBottom: 6,
            }}
          >
            {t('power_hero_label')}
          </div>
          <h3
            style={{
              fontSize: 22,
              fontWeight: 700,
              color: "#c8a84e",
              fontFamily: "'Cinzel', serif",
              textShadow: "0 0 20px rgba(200, 168, 78, 0.3)",
              margin: 0,
            }}
          >
            {powerName || "—"}
          </h3>
          <div
            style={{
              height: 1,
              width: 80,
              margin: "10px auto 0",
              background: "linear-gradient(90deg, transparent, #c8a84e, transparent)",
            }}
          />
        </div>

        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            gap: 16,
            fontSize: 12,
            color: "#bbb",
            fontFamily: "'Cinzel', serif",
          }}
        >
          <span>
            <span style={{ color: "#888", letterSpacing: 1 }}>{t('power_cost_label')} </span>
            <strong style={{ color: "#4a90d9" }}>{heroDef.powerCost ?? 0}</strong> {t('power_mana_unit')}
          </span>
          <span
            style={{
              padding: "2px 8px",
              borderRadius: 10,
              background: "rgba(255,255,255,0.05)",
              border: "1px solid rgba(200, 168, 78, 0.25)",
              fontSize: 10,
              letterSpacing: 1,
            }}
          >
            {(() => {
              // Plusieurs effets : le badge générique « actif ».
              const effets = effetsDuPouvoir(heroDef);
              const m = effets.length === 1 ? effets[0].mode : undefined;
              if (m === "grant_keyword") return t('power_mode_grant_keyword');
              if (m === "spell_trigger") return t('power_mode_spell_trigger');
              if (m === "aura") return t('power_mode_aura');
              return t('power_mode_active');
            })()}
          </span>
        </div>

        <p
          style={{
            fontSize: 14,
            lineHeight: 1.6,
            color: "#e0e0e0",
            fontFamily: "'Crimson Text', serif",
            textAlign: "center",
            margin: 0,
            padding: "8px 0",
          }}
        >
          {powerDescription || <em style={{ color: "#777" }}>{t('power_no_description')}</em>}
        </p>

        <div
          style={{
            display: "flex",
            justifyContent: "center",
            gap: 12,
            fontSize: 11,
            color: "#c8a84e",
            fontFamily: "'Cinzel', serif",
            letterSpacing: 0.5,
          }}
        >
          {(() => {
            const limit = heroDef.powerUsageLimit;
            if (limit == null) return <span>{t('power_activations_unlimited')}</span>;
            if (activationsUsed != null) {
              return <span>{t('power_activations_used', { used: activationsUsed, limit })}</span>;
            }
            return <span>{t('power_usage_limit', { limit })}</span>;
          })()}
        </div>

        <button
          onClick={onClose}
          style={{
            padding: "8px 20px",
            borderRadius: 8,
            background: "rgba(200, 168, 78, 0.1)",
            border: "1px solid rgba(200, 168, 78, 0.4)",
            color: "#c8a84e",
            fontSize: 12,
            fontFamily: "'Cinzel', serif",
            cursor: "pointer",
            alignSelf: "center",
            letterSpacing: 1,
          }}
        >
          {t('action_close')}
        </button>

        <div
          style={{
            fontSize: 9,
            color: "rgba(200, 168, 78, 0.35)",
            fontFamily: "'Cinzel', serif",
            letterSpacing: 1,
            textAlign: "center",
            marginTop: 2,
          }}
        >
          {t('power_close_hint')}
        </div>
      </div>
    </div>
  );
}
