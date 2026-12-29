"use client";

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useTranslations } from "next-intl";
import { motion, AnimatePresence } from "framer-motion";
import { useGameStore, type SpellCastEvent } from "@/lib/store/gameStore";
import {
  KEYWORD_SYMBOLS,
  xNumeral,
  parseXValuesFromEffectText,
  cleanEffectText,
  keywordModeColor,
} from "@/lib/game/keyword-labels";
import {
  SPELL_KEYWORD_SYMBOLS,
} from "@/lib/game/spell-keywords";
import { isCreatureKwShadowedBySpell } from "@/lib/game/abilities";
import { buildKeywordDisplayEntries, applyKeywordValueToLabel } from "@/lib/game/keyword-labels";
import { emitImpact, annoncerFamilleSort } from "@/lib/fx/impactFx";
import { familleDuSort, STYLES_FAMILLE } from "@/lib/fx/spellFamilies";
import { OVERLAY, cardRevealInitial, cardRevealAnimate, spellCardRevealTransition, findInstanceEl, curvedPath, overlayRect } from "@/lib/fx/overlayMotion";
import { RadialFlash, HaloBloom, ExpandingRing, OrbitingSparkles } from "@/components/game/OverlayPrimitives";
import KeywordIcon from "@/components/shared/KeywordIcon";
import { useVocab } from "@/i18n/useVocab";
import { useCardText } from "./CardTextProvider";
import CompagnonsNames from "@/components/cards/CompagnonsNames";
import TokenNames from "@/components/cards/TokenNames";
import { tokenCardsForKeyword, tokenCardsForComposed } from "@/lib/game/token-preview";
import ComposedMarker from "@/components/cards/ComposedMarker";
import { composedCapsOf, composedIcon, composedTriggerMode } from "@/lib/game/composed-display";
import { authorSlotCount, composedDisplayOrder, grantedKeywordDisplayOrder, keywordDisplayOrder, spellKeywordDisplayOrder } from "@/lib/game/composed-position";
import { designatedCardIds } from "@/lib/game/tuteur";

interface SpellCastOverlayProps {
  event: SpellCastEvent | null;
  onComplete: () => void;
}

function SpellTargetArrows({
  sourceRef,
  targetIds,
  hexColor,
}: {
  sourceRef: React.RefObject<HTMLDivElement | null>;
  targetIds: string[];
  hexColor: string;
}) {
  const pathsRef = useRef<(SVGPathElement | null)[]>([]);
  const headsRef = useRef<(SVGPolygonElement | null)[]>([]);
  const svgRef = useRef<SVGSVGElement>(null);

  useEffect(() => {
    let raf = 0;
    const loop = (t: number) => {
      // Dashes flow toward the target — the arrow reads as energy streaming to
      // the victim rather than a frozen line. Period matches strokeDasharray "14 7".
      const dashOffset = String(-((t * 0.05) % 21));
      const src = sourceRef.current?.getBoundingClientRect();
      if (src) {
        // The SVG is position:fixed; on iPad (viewport-fit=cover + Safari UI) its
        // own origin is NOT necessarily viewport (0,0) in getBoundingClientRect
        // space, which offsets every arrow beside its target. Measure the SVG's
        // own box and express all points relative to it — a strict no-op on
        // desktop (origin 0,0), self-correcting on iPad whatever the cause.
        const o = svgRef.current?.getBoundingClientRect();
        const ox = o?.left ?? 0;
        const oy = o?.top ?? 0;
        // Anchor the arrow on the right edge of the spell card (cards are on the left).
        const sx = src.right - 10 - ox;
        const sy = src.top + src.height / 2 - oy;
        targetIds.forEach((id, i) => {
          const el = findInstanceEl(id);
          const path = pathsRef.current[i];
          const head = headsRef.current[i];
          if (!el || !path || !head) return;
          const r = overlayRect(el);
          const tx = r.left + r.width / 2 - ox;
          const ty = r.top + r.height / 2 - oy;
          const { d, cx, cy } = curvedPath(sx, sy, tx, ty);
          path.setAttribute("d", d);
          path.style.strokeDashoffset = dashOffset;
          const angle = (Math.atan2(ty - cy, tx - cx) * 180) / Math.PI;
          head.setAttribute("transform", `translate(${tx}, ${ty}) rotate(${angle})`);
        });
      }
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [sourceRef, targetIds]);

  if (targetIds.length === 0) return null;

  return (
    <motion.svg
      ref={svgRef}
      style={{
        position: "fixed",
        top: 0,
        left: 0,
        width: "100%",
        height: "100%",
        pointerEvents: "none",
        zIndex: 91,
        overflow: "visible",
      }}
      initial={{ opacity: 0 }}
      animate={{ opacity: [0, 1, 1, 0] }}
      // Mêmes temps absolus qu'avant (apparition en ~400ms, sortie sur le
      // dernier tiers) reportés sur la fenêtre allongée du sort — sinon les
      // flèches mettraient 800ms à apparaître.
      transition={{ duration: OVERLAY.spell.displayMs / 1000, times: [0, 0.1, 0.62, 1] }}
    >
      {targetIds.map((_, i) => (
        <g key={i}>
          <path
            ref={(el) => { pathsRef.current[i] = el; }}
            fill="none"
            stroke={hexColor}
            strokeWidth={6}
            strokeOpacity={0.95}
            strokeLinecap="round"
            strokeDasharray="14 7"
            style={{ filter: `drop-shadow(0 0 6px ${hexColor})` }}
          />
          <polygon
            ref={(el) => { headsRef.current[i] = el; }}
            points="0,-12 26,0 0,12"
            fill={hexColor}
            style={{ filter: `drop-shadow(0 0 4px ${hexColor})` }}
          />
        </g>
      ))}
    </motion.svg>
  );
}

export default function SpellCastOverlay({ event, onComplete }: SpellCastOverlayProps) {
  const t = useTranslations("game");
  const vocab = useVocab();
  const { localizeName } = useCardText();
  const [mounted, setMounted] = useState(false);
  const cardRef = useRef<HTMLDivElement | null>(null);
  const tokenTemplates = useGameStore((s) => s.tokenTemplates);
  useEffect(() => setMounted(true), []);

  useEffect(() => {
    if (!event) return;
    const timer = setTimeout(onComplete, OVERLAY.spell.displayMs);
    return () => clearTimeout(timer);
  }, [event, onComplete]);

  // Canvas FX: a release burst radiating from the spell card, then a gather of
  // arcane energy on each target right as the arrows arrive — landing just
  // before the impact popups at OVERLAY.spell.preImpactMs. Visual-only, fires
  // deterministically with the overlay on both clients.
  useEffect(() => {
    if (!event) return;
    // Famille du sort : sa palette, son geste sur les cibles, et la teinte des
    // dégâts qu'il inflige ensuite (annoncée pour toute sa résolution). Une
    // simple révélation (pioche, Faveur, Dévoration) ne lance rien : elle garde
    // la signature neutre et n'annonce aucune famille.
    const lance = !event.countered && !event.drawTrigger && !event.handGift && !event.devoured;
    const famille = lance ? familleDuSort(event.card) : "arcane";
    const paletteKey = event.countered ? "spell_red" : `sort_${famille}`;
    if (lance) annoncerFamilleSort(famille, OVERLAY.spell.preImpactMs + 1600);
    const release = setTimeout(() => {
      const r = cardRef.current?.getBoundingClientRect();
      if (r) {
        emitImpact({
          x: r.left + r.width / 2, y: r.top + r.height / 2,
          amount: 0, type: "cast", dirX: 0, dirY: 0, big: false, paletteKey,
        });
      }
    }, 150);
    const targets = event.countered ? null : setTimeout(() => {
      for (const id of event.targetIds ?? []) {
        const el = findInstanceEl(id);
        if (!el) continue;
        const r = overlayRect(el);
        emitImpact({
          x: r.left + r.width / 2, y: r.top + r.height / 2,
          amount: 0, type: "cast_hit", dirX: 0, dirY: 0, big: false, paletteKey, famille,
        });
      }
    }, OVERLAY.spell.targetGatherMs);
    return () => {
      clearTimeout(release);
      if (targets) clearTimeout(targets);
    };
  }, [event]);

  if (!mounted) return null;

  const countered = event?.countered ?? false;
  const card = event?.card ?? null;
  // Habillage de l'overlay (halo, anneau, étincelles, bordure, flèches) à la
  // couleur de la FAMILLE du sort ; rouge s'il est contré.
  const estRevelation = !!(event?.drawTrigger || event?.handGift || event?.devoured);
  const style = STYLES_FAMILLE[estRevelation ? "arcane" : familleDuSort(card)];
  const color = countered ? "239, 68, 68" : style.rgb;
  const hexColor = countered ? "#ef4444" : style.hex;
  const lightColor = countered ? "#fca5a5" : style.clair;
  const accentColor = countered ? "#fca5a5" : style.clair;

  const xVals = card ? parseXValuesFromEffectText(card.effect_text) : {};
  const cleaned = card ? cleanEffectText(card.effect_text, card.spell_keywords) : "";
  // Le store compose `spellName` avec le nom FRANÇAIS de la carte (l'état de
  // partie reste canonique), parfois précédé d'un marqueur (« ♻️ » pour une
  // relance). On y substitue le nom traduit en gardant le marqueur.
  const titre = !event ? "" : card?.name && event.spellName.includes(card.name)
    ? event.spellName.replace(card.name, localizeName(card))
    : event.spellName;

  return createPortal(
    <AnimatePresence>
      {event && (
        <motion.div
          key={event.timestamp}
          style={{
            position: "fixed",
            inset: 0,
            display: "flex",
            alignItems: "center",
            justifyContent: "flex-start",
            paddingLeft: "6%",
            pointerEvents: "none",
            zIndex: 90,
          }}
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.25 }}
        >
          {/* Background flash · halo · shockwave ring · orbiting sparkles —
              shared overlay chrome (see OverlayPrimitives). Le flash et le halo
              sont l'ambiance de fond : étirés sur toute la fenêtre allongée,
              sinon ils s'éteignent à 3s et la carte finit de se lire dans le
              noir. L'onde et les étincelles, elles, sont l'à-coup du lancement
              et restent calées sur le pop de la carte. */}
          <RadialFlash color={color} duration={4.0} />
          <HaloBloom color={color} size={460} duration={4.2} peakTime={0.12} />
          <ExpandingRing color={color} size={260} duration={1.6} />
          <OrbitingSparkles
            count={14}
            lightColor={lightColor}
            hexColor={hexColor}
            baseRadius={200}
            spread={70}
            durBase={1.6}
            durSpread={0.5}
            stagger={0.04}
          />

          {/* Card-shaped panel with art background + description overlay */}
          <motion.div
            ref={cardRef}
            style={{
              position: "relative",
              width: 266,
              height: 378,
              maxWidth: "90vw",
              borderRadius: 14,
              overflow: "hidden",
              border: `2px solid rgba(${color}, 0.7)`,
              boxShadow: `0 0 40px 6px rgba(${color}, 0.55), 0 12px 40px rgba(0,0,0,0.7)`,
              background: card?.image_url
                ? `url('${card.image_url}') center/cover no-repeat, linear-gradient(160deg, #1a0a2a, #0d0d1a)`
                : "linear-gradient(160deg, #1a0a2a, #0d0d1a)",
            }}
            initial={cardRevealInitial}
            animate={cardRevealAnimate}
            transition={spellCardRevealTransition}
          >
            {/* Description overlay (less opaque so the art shows through) */}
            <div style={{
              position: "absolute",
              inset: 0,
              background: "linear-gradient(180deg, rgba(6,6,18,0.55) 0%, rgba(6,6,18,0.15) 45%, rgba(6,6,18,0.7) 100%)",
              padding: "16px 18px",
              overflowY: "auto",
              display: "flex",
              flexDirection: "column",
              gap: 8,
            }}>
            {/* Spell name */}
            <div style={{
              fontSize: "1.15rem",
              color: countered ? "#fecaca" : style.clair,
              fontWeight: 700,
              textAlign: "center",
              fontFamily: "'Cinzel', serif",
              borderBottom: `1px solid rgba(${color}, 0.45)`,
              paddingBottom: 6,
              textShadow: `0 0 10px rgba(${color}, 0.9), 0 2px 3px rgba(0,0,0,0.95)`,
              letterSpacing: "0.03em",
              textDecoration: countered ? "line-through" : "none",
            }}>
              {titre}
            </div>

            {/* Bannière « à la pioche » : la carte n'est pas jouée, elle rejoint
                la main. Sans elle, la révélation se lirait comme un sort lancé —
                exactement le contresens à éviter. Cyan = couleur du mode "draw"
                (keywordModeColor), la même que partout ailleurs dans le jeu. */}
            {event.drawTrigger && (
              <div style={{
                fontSize: "0.72rem",
                color: keywordModeColor("draw") ?? "#17b6c4",
                fontWeight: 700,
                textAlign: "center",
                letterSpacing: "0.04em",
                textShadow: "0 1px 3px rgba(0,0,0,0.95)",
                marginTop: -2,
              }}>
                {event.drawTrigger === "self" ? t('draw_trigger_self') : t('draw_trigger_opponent')}
              </div>
            )}

            {/* Bannière « Faveur » : même besoin que ci-dessus — la carte n'est
                pas jouée — mais un message distinct, car elle ne sort pas du
                deck et n'a déclenché aucun effet. Doré, la couleur du cadeau,
                pour ne pas se confondre avec le cyan de la pioche. */}
            {event.handGift && (
              <div style={{
                fontSize: "0.72rem",
                color: "#d4a800",
                fontWeight: 700,
                textAlign: "center",
                letterSpacing: "0.04em",
                textShadow: "0 1px 3px rgba(0,0,0,0.95)",
                marginTop: -2,
              }}>
                {event.handGift === "self" ? t('faveur_self') : t('faveur_opponent')}
              </div>
            )}

            {/* Bannière « Dévorée » : l'unité n'est ni jouée ni offerte, elle
                vient d'être mangée dans une main, un deck ou un cimetière.
                Rouge sombre, la couleur de la mort. */}
            {event.devoured && (
              <div style={{
                fontSize: "0.72rem",
                color: "#ff6b5e",
                fontWeight: 700,
                textAlign: "center",
                letterSpacing: "0.04em",
                textShadow: "0 1px 3px rgba(0,0,0,0.95)",
                marginTop: -2,
              }}>
                {t(`devoured_${event.devoured.zone}_${event.devoured.side}`)}
              </div>
            )}

            {card && (
              <>
                {/* Mana + Alliance */}
                <div style={{ display: "flex", justifyContent: "center", gap: 10, fontSize: "0.7rem", color: "#ccc", textShadow: "0 1px 2px rgba(0,0,0,0.9)" }}>
                  {card.alliance && <span style={{ color: accentColor, fontWeight: 600 }}>{vocab.allianceName(card.alliance)}</span>}
                  <span style={{ color: "#74b9ff", fontWeight: 700 }}>💧 {card.mana_cost}</span>
                  {card.rarity && <span style={{ color: "#bbb", fontStyle: "italic" }}>{vocab.rarityLabel(card.rarity)}</span>}
                </div>

                {/* Spacer pushes the text description toward the bottom so the middle of the card stays visible */}
                <div style={{ flex: 1 }} />

                {/* Les trois listes (capacités, capacités d'action, effets
                    composés) partagent UN conteneur en colonne, chaque ligne
                    à son rang d'auteur — comme au verso de la carte. Sans la
                    troisième, une action ne montrait qu'une partie de ses
                    effets. */}
                <div style={{ display: "flex", flexDirection: "column", gap: 5 }}>
                {/* Keyword details */}
                {card.keywords && card.keywords.length > 0 && (() => {
                  // Passe par buildKeywordDisplayEntries (comme les autres surfaces)
                  // pour récupérer l'instance : les descriptions en ont besoin
                  // pour nommer la race/la faction ciblés.
                  const entries = buildKeywordDisplayEntries(card)
                    .filter((e) => !isCreatureKwShadowedBySpell(e.kw, card.spell_keywords, card.keyword_instances));
                  if (entries.length === 0) return null;
                  return (
                  <div style={{ display: "contents" }}>
                    {entries.map((entry, idx) => {
                      const { kw, instance } = entry;
                      const x = entry.x ?? (xVals as Record<string, number>)[kw];
                      const ctx = { card, instance, x, tokens: tokenTemplates };
                      const label = vocab.keywordLabelFor(kw, ctx);
                      const displayLabel = applyKeywordValueToLabel(kw, label, x, instance);
                      const desc = vocab.keywordDesc(kw, ctx);
                      // Conferred keyword scope shown via the label note + colour;
                      // the icon itself is left intact (no destructive recolour).
                      const grantScope = instance?.grantScope ?? "target";
                      const grantNote = grantScope === "all_allies" ? t('spell_grant_all_allies') : t('spell_grant_target');
                      return (
                        <div key={`${kw}-${entry.instanceIdx ?? `legacy-${idx}`}`} style={{ order: card.card_type === "creature" ? keywordDisplayOrder(card, kw) : grantedKeywordDisplayOrder(card, kw), display: "flex", alignItems: "flex-start", gap: 6 }}>
                          <span style={{ flexShrink: 0 }}>
                            <KeywordIcon symbol={KEYWORD_SYMBOLS[kw] || "✦"} size={16} keyword={kw} singulier={entry.singulier} />
                          </span>
                          <div>
                            <div style={{ fontSize: "0.8rem", color: grantScope === "all_allies" ? "#2ecc71" : accentColor, fontWeight: 700, textShadow: "0 1px 2px rgba(0,0,0,0.9)" }}>{displayLabel}{(() => { const d = vocab.keywordTrigger(kw, instance); return d ? <span style={{ color: d.color }}> ({d.label})</span> : null; })()}<span style={{ fontSize: "0.65rem", opacity: 0.85 }}>{grantNote}</span></div>
                            {desc && (
                              <div style={{ fontSize: "0.7rem", color: "#eee", lineHeight: 1.35, fontFamily: "'Crimson Text', serif", textShadow: "0 1px 2px rgba(0,0,0,0.9)" }}>
                                {desc}
                              </div>
                            )}
                            {/* Compagnons : cartes liées nommées, verso au survol. */}
                            {(kw === "compagnons" || kw === "tuteur") && <CompagnonsNames ids={entry.instance?.linkedCardIds} scale={0.95} icon={kw === "tuteur" ? "🎓" : undefined} />}
                  {/* Tokens créés : leur nom seul dans la phrase, leur VERSO au survol. */}
                  <TokenNames cards={tokenCardsForKeyword(kw, card, tokenTemplates, x)} scale={0.95} />
                          </div>
                        </div>
                      );
                    })}
                  </div>
                  );
                })()}

                {/* Spell keyword details */}
                {card.spell_keywords && card.spell_keywords.length > 0 && (
                  <div style={{ display: "contents" }}>
                    {card.spell_keywords.map((spellKw, i) => {
                      const label = vocab.spellKeywordLabel(spellKw);
                      const desc = vocab.spellKeywordDesc(spellKw, card, tokenTemplates);
                      return (
                        <div key={`sk_${i}`} style={{ order: spellKeywordDisplayOrder(i), display: "flex", alignItems: "flex-start", gap: 6 }}>
                          <span style={{ flexShrink: 0 }}>
                            <KeywordIcon symbol={SPELL_KEYWORD_SYMBOLS[spellKw.id] || "✦"} size={16} keyword={`spell_${spellKw.id}`} mode={spellKw.delay ? "delay" : "spell"} singulier={spellKw.singulier} />
                          </span>
                          <div>
                            <div style={{ fontSize: "0.8rem", color: keywordModeColor(spellKw.delay ? "delay" : "spell") ?? accentColor, fontWeight: 700, textShadow: "0 1px 2px rgba(0,0,0,0.9)" }}>{label}</div>
                            <div style={{ fontSize: "0.7rem", color: "#eee", lineHeight: 1.35, fontFamily: "'Crimson Text', serif", textShadow: "0 1px 2px rgba(0,0,0,0.9)" }}>
                              {desc}
                            </div>
                            {/* Compagnons (sort) : les cartes liées, nommées. */}
                            {(spellKw.id === "compagnons" || spellKw.id === "tuteur") && <CompagnonsNames ids={spellKw.linkedCardIds} scale={0.95} icon={spellKw.id === "tuteur" ? "🎓" : undefined} />}
                  <TokenNames cards={tokenCardsForKeyword(spellKw.id, card, tokenTemplates)} scale={0.95} />
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}

                {/* Effets composés */}
                {composedCapsOf(card.capabilities).length > 0 && (
                  <div style={{ display: "contents" }}>
                    {composedCapsOf(card.capabilities).map((cap, i) => {
                      const ic = composedIcon(cap);
                      const cmode = composedTriggerMode(cap);
                      const nm = vocab.composedName(cap);
                      const badge = vocab.composedBadge(cap);
                      return (
                        <div key={`cx_${i}`} style={{ order: composedDisplayOrder(cap, authorSlotCount(card)), display: "flex", alignItems: "flex-start", gap: 6 }}>
                          <span style={{ position: "relative", flexShrink: 0, display: "inline-flex", lineHeight: 0 }}>
                            <KeywordIcon symbol={ic.symbol} size={16} keyword={ic.keyword} mode={cmode} singulier={cap.singulier} />
                            <ComposedMarker cap={cap} mode={cmode} size={8} />
                          </span>
                          <div>
                            {nm && <div style={{ fontSize: "0.8rem", color: keywordModeColor(cmode) ?? accentColor, fontWeight: 700, textShadow: "0 1px 2px rgba(0,0,0,0.9)" }}>{nm}{badge ? <span style={{ color: badge.color }}> ({badge.label})</span> : null}</div>}
                            <div style={{ fontSize: "0.7rem", color: "#eee", lineHeight: 1.35, fontFamily: "'Crimson Text', serif", textShadow: "0 1px 2px rgba(0,0,0,0.9)" }}>
                              {vocab.composedDesc(cap, tokenTemplates)}
                            </div>
                            <TokenNames cards={tokenCardsForComposed(cap.composed, tokenTemplates)} scale={0.95} />
                            {designatedCardIds(cap.composed).length > 0 && <CompagnonsNames ids={designatedCardIds(cap.composed)} icon={cap.composed?.content === "tuteur" ? "🎓" : cap.composed?.content === "transformation" ? "🦋" : "📣"} scale={0.95} />}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
                </div>

                {/* Effect text */}
                {cleaned && (
                  <div style={{
                    padding: "6px 9px",
                    background: `rgba(${color}, 0.18)`,
                    borderRadius: 6,
                    border: `1px solid rgba(${color}, 0.4)`,
                  }}>
                    <p style={{
                      margin: 0,
                      fontSize: "0.72rem",
                      color: "#f5f5f5",
                      lineHeight: 1.4,
                      fontFamily: "'Crimson Text', serif",
                      textShadow: "0 1px 2px rgba(0,0,0,0.9)",
                    }}>{cleaned}</p>
                  </div>
                )}
              </>
            )}

            {/* Fallback when card is missing — keep the old behavior for recast/legacy events */}
            {!card && event.effectText && (
              <p style={{
                margin: 0,
                fontSize: "0.95rem",
                color: "#eee",
                lineHeight: 1.5,
                fontFamily: "'Crimson Text', serif",
                textAlign: "center",
              }}>{event.effectText}</p>
            )}

            {countered && (
              <div style={{
                marginTop: 6,
                textAlign: "center",
                fontSize: "1.05rem",
                fontWeight: 700,
                color: hexColor,
                textShadow: `0 0 10px ${hexColor}, 0 2px 4px rgba(0,0,0,0.9)`,
              }}>
                {t('spell_countered')}
              </div>
            )}
            </div>
          </motion.div>

          {/* Targeting arrows from the card to each target */}
          {!countered && event.targetIds && event.targetIds.length > 0 && (
            <SpellTargetArrows
              sourceRef={cardRef}
              targetIds={event.targetIds}
              hexColor={hexColor}
            />
          )}
        </motion.div>
      )}
    </AnimatePresence>,
    document.body
  );
}
