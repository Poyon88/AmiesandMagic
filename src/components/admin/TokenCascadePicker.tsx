"use client";

import { useMemo } from "react";
import type { TokenTemplate } from "@/lib/game/types";
import { getAllianceForRace, ALLIANCES } from "@/lib/card-engine/constants";

interface TokenCascadePickerProps {
  /** Currently selected token id (null = nothing picked yet). */
  value: number | null;
  onChange: (tokenId: number | null) => void;
  /** Full registry of saved tokens (load once via /api/token-templates). */
  tokens: TokenTemplate[];
  /** Compact size hint — used by tightly packed forms (e.g. multi-summon rows). */
  compact?: boolean;
  disabled?: boolean;
}

const NO_FACTION_KEY = "__no_faction__";

// Three cascading <select>s : Race → Faction → Token.
// Each next select is filtered by the previous one's value. Selecting a
// token sets the parent state via onChange. Switching race/faction upstream
// resets the downstream value if it no longer matches.
export default function TokenCascadePicker({
  value,
  onChange,
  tokens,
  compact = false,
  disabled = false,
}: TokenCascadePickerProps) {
  // Resolve current selection back into (race, faction, token_id) for the UI.
  const selected = useMemo(
    () => tokens.find((t) => t.id === value) ?? null,
    [tokens, value],
  );
  const currentRace = selected?.race ?? "";
  const currentFactionKey = selected ? (selected.faction ?? NO_FACTION_KEY) : "";

  // Distinct races that have at least one token, paired with the count of
  // templates for that race. Used to flag races with multiple variants in
  // the dropdown so the admin notices they need to pick down to the name.
  const races = useMemo(() => {
    const counts = new Map<string, number>();
    for (const t of tokens) counts.set(t.race, (counts.get(t.race) ?? 0) + 1);
    return Array.from(counts.entries())
      .map(([name, count]) => ({ name, count }))
      .sort((a, b) => a.name.localeCompare(b.name));
  }, [tokens]);

  // Distinct faction keys (NULL faction represented by a sentinel) for the picked race.
  const factions = useMemo(() => {
    if (!currentRace) return [] as { key: string; label: string }[];
    const out = new Map<string, string>();
    for (const t of tokens) {
      if (t.race !== currentRace) continue;
      const key = t.faction ?? NO_FACTION_KEY;
      const label = t.faction ?? "Sans faction";
      if (!out.has(key)) out.set(key, label);
    }
    return Array.from(out.entries()).map(([key, label]) => ({ key, label }));
  }, [tokens, currentRace]);

  // Tokens matching race + faction.
  const matchingTokens = useMemo(() => {
    if (!currentRace || !currentFactionKey) return [] as TokenTemplate[];
    return tokens.filter(
      (t) => t.race === currentRace && (t.faction ?? NO_FACTION_KEY) === currentFactionKey,
    );
  }, [tokens, currentRace, currentFactionKey]);

  function handleRace(race: string) {
    if (!race) {
      onChange(null);
      return;
    }
    // Pick the first matching token (any faction) when race changes — the user
    // can refine via the faction select afterwards.
    const candidates = tokens.filter((t) => t.race === race);
    onChange(candidates[0]?.id ?? null);
  }

  function handleFaction(factionKey: string) {
    if (!currentRace) return;
    if (!factionKey) {
      onChange(null);
      return;
    }
    const candidates = tokens.filter(
      (t) => t.race === currentRace && (t.faction ?? NO_FACTION_KEY) === factionKey,
    );
    onChange(candidates[0]?.id ?? null);
  }

  function handleToken(tokenId: string) {
    if (!tokenId) {
      onChange(null);
      return;
    }
    onChange(parseInt(tokenId, 10));
  }

  const fieldStyle: React.CSSProperties = {
    width: "100%",
    padding: compact ? "3px 6px" : "6px 8px",
    borderRadius: 6,
    border: "1px solid #ddd",
    fontSize: compact ? 10 : 11,
    fontFamily: "'Cinzel',serif",
    marginTop: 2,
    background: disabled ? "#f5f5f5" : "#fff",
    color: disabled ? "#999" : "#333",
    cursor: disabled ? "not-allowed" : "pointer",
  };
  const labelStyle: React.CSSProperties = {
    fontSize: 8,
    color: "#888",
    letterSpacing: 1,
    fontFamily: "'Cinzel',serif",
  };

  // Alliance : explicite sur le token si renseignée (choix libre race↔alliance),
  // sinon déduite de la race. Surface read-only pour montrer la bannière sous
  // laquelle le token invoqué apparaîtra.
  const allianceId = selected?.alliance ?? getAllianceForRace(currentRace);
  const allianceDef = allianceId ? ALLIANCES[allianceId] : null;

  return (
    <div>
    <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1.4fr", gap: 6 }}>
      <div>
        <label style={labelStyle}>RACE</label>
        <select
          value={currentRace}
          onChange={(e) => handleRace(e.target.value)}
          style={fieldStyle}
          disabled={disabled || races.length === 0}
        >
          <option value="">{races.length === 0 ? "Aucun token" : "-- Choisir --"}</option>
          {races.map((r) => (
            <option key={r.name} value={r.name}>
              {r.count > 1 ? `${r.name} (${r.count})` : r.name}
            </option>
          ))}
        </select>
      </div>
      <div>
        <label style={labelStyle}>FACTION</label>
        <select
          value={currentFactionKey}
          onChange={(e) => handleFaction(e.target.value)}
          style={fieldStyle}
          disabled={disabled || !currentRace || factions.length === 0}
        >
          <option value="">{!currentRace ? "—" : factions.length === 0 ? "Aucune faction" : "-- Choisir --"}</option>
          {factions.map((c) => (
            <option key={c.key} value={c.key}>{c.label}</option>
          ))}
        </select>
      </div>
      <div>
        <label style={labelStyle}>TOKEN</label>
        <select
          value={value ?? ""}
          onChange={(e) => handleToken(e.target.value)}
          style={fieldStyle}
          disabled={disabled || matchingTokens.length === 0}
        >
          <option value="">{matchingTokens.length === 0 ? "—" : "-- Choisir --"}</option>
          {matchingTokens.map((t) => (
            <option key={t.id} value={t.id}>
              {t.name} — {t.attack}/{t.health}
            </option>
          ))}
        </select>
      </div>
    </div>
    {currentRace && (
      <div style={{
        marginTop: 4, fontSize: 9, fontFamily: "'Crimson Text', serif",
        color: allianceDef ? allianceDef.accent : "#999",
        display: "flex", alignItems: "center", gap: 4,
      }}>
        <span style={{ ...labelStyle }}>ALLIANCE :</span>
        {allianceDef ? (
          <>
            <span>{allianceDef.emoji}</span>
            <strong style={{ fontFamily: "'Cinzel', serif", letterSpacing: 0.5 }}>{allianceDef.displayName}</strong>
          </>
        ) : (
          <em>aucune (race hors registre — héritera de l'alliance du lanceur)</em>
        )}
      </div>
    )}
    </div>
  );
}
