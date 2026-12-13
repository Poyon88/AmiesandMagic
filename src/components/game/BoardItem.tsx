"use client";

import { memo, useCallback, useEffect, useRef, useState } from "react";
import { motion } from "framer-motion";
import Image from "next/image";
import type { CardInstance } from "@/lib/game/types";
import { getEquipCost } from "@/lib/game/items";
import { OBJET_TEINTE, OBJET_RGB, OBJET_GLYPHE } from "@/lib/game/objet-theme";
import { SPRINGS } from "@/lib/fx/overlayMotion";
import { titleFontScale } from "@/lib/game/card-title";
import useCoarsePointer from "@/hooks/useCoarsePointer";
import useLongPress, { LONG_PRESS_RESET_STYLE } from "@/hooks/useLongPress";
import CardPeek from "./CardPeek";
import { useGameStore } from "@/lib/store/gameStore";

interface BoardItemProps {
  item: CardInstance;
  /** Objet du joueur LOCAL : lui seul peut l'équiper ou le sacrifier. */
  isOwn: boolean;
  /** Vrai quand cet objet attend qu'on lui désigne une créature. */
  isEquipping?: boolean;
  /** Nom de la créature qui le porte, s'il est équipé. */
  bearerName?: string | null;
  /** L'équipement est-il possible maintenant ? (tour du joueur, mana suffisant,
   *  au moins une créature libre) — sinon la vignette reste inerte. */
  canEquip?: boolean;
  /** Le sacrifice est-il possible maintenant ? (tour du joueur) — sinon la
   *  croix ne s'affiche pas plutôt que d'offrir un geste que le moteur
   *  refuserait en silence. */
  canSacrifice?: boolean;
  onEquip?: () => void;
  onSacrifice?: () => void;
  /** Cible valide de l'action en cours de ciblage (Exécution) : le clic
   *  DÉSIGNE l'objet, avant tout geste d'équipement. */
  isTargetable?: boolean;
  onTarget?: () => void;
  /** `libre` (défaut) : l'objet attend un porteur, il tient dans la rangée en
   *  carte étroite. `languette` : il est équipé, rangé sous sa créature. */
  forme?: "libre" | "languette";
  /** Languette AFFINÉE : la créature porte deux objets, empilés. */
  fine?: boolean;
  /** Objet libre à DEMI-HAUTEUR : deux objets libres s'empilent dans une seule
   *  colonne en bout de rangée, pour n'élargir celle-ci que d'un objet. */
  demi?: boolean;
}

/** Carte étroite d'un objet LIBRE, en px avant échelle : la hauteur d'une
 *  créature (168), 60 % de sa largeur. Même `zoom` qu'elle, pour s'aligner. */
export const OBJET_LIBRE_L = 72;
export const OBJET_LIBRE_H = 168;
export const OBJET_ZOOM = 1.41;
/** Écart entre deux objets libres empilés, et hauteur de chacun : les deux
 *  tiennent exactement dans la hauteur d'un seul. */
export const OBJET_PILE_ECART = 4;
export const OBJET_LIBRE_H_DEMI = (OBJET_LIBRE_H - OBJET_PILE_ECART) / 2;
/** Hauteur d'une languette (objet équipé), seule puis empilée par deux. */
export const LANGUETTE_H = 19;
export const LANGUETTE_H_FINE = 15;

/** UN OBJET SUR LA TABLE.
 *
 *  Deux formes, une seule logique de gestes :
 *   • LIBRE — une carte ÉTROITE dans la rangée, à la hauteur des créatures,
 *     illustration en pleines couleurs. Plus étroite qu'une unité et sans écus
 *     d'ATK / PV : un objet n'est ni attaquable ni destructible, lui donner la
 *     silhouette d'une unité laisserait croire le contraire.
 *   • LANGUETTE — une fois équipé, il quitte la rangée et se range SOUS sa
 *     créature (au-dessus, chez l'adversaire) : le lien porteur ↔ objet se lit
 *     sans survol, et la rangée s'allège au lieu de s'allonger.
 *
 *  La vignette d'origine (52×72 px, illustration à 55 %, nom en 7 px) pesait un
 *  dixième d'une créature : on ne la voyait pas.
 *
 *  Clic gauche pour l'équiper (ou le déplacer). Le SACRIFICE passe par une
 *  croix au survol, en DEUX temps.
 *
 *  Il était sur le clic droit, et c'était une faute : ce geste a déjà deux sens
 *  dans le jeu — annuler un ciblage (`GameBoard`) et afficher le détail d'une
 *  carte (`GameCard`). Un joueur qui armait l'équipement puis se ravisait
 *  faisait clic droit pour annuler, curseur encore sur l'objet qu'il venait de
 *  cliquer… et le détruisait. Une action irréversible, gratuite et sans
 *  confirmation, posée sous le geste que tout le reste du jeu emploie pour
 *  « laisser tomber ». Signalé en partie. */
function BoardItem({
  item, isOwn, isEquipping, bearerName, canEquip, canSacrifice, onEquip, onSacrifice,
  isTargetable, onTarget, forme = "libre", fine = false, demi = false,
}: BoardItemProps) {
  // Sacrifice EN DEUX TEMPS : la croix demande d'abord « Sûr ? ». L'armement
  // se désarme seul au bout de trois secondes — sans quoi une question oubliée
  // resterait en embuscade, et le clic suivant détruirait l'objet.
  const [arme, setArme] = useState(false);
  const minuteur = useRef<ReturnType<typeof setTimeout> | null>(null);
  const grossierPointeur = useCoarsePointer();
  // LECTURE AU DOIGT : le texte de l'objet ne vivait que dans `title`, donc au
  // survol — jamais sur un écran tactile. Un appui long l'ouvre en grand.
  const [lecture, setLecture] = useState(false);
  const appuiLong = useLongPress(() => setLecture(true));
  // Un ciblage est en cours : le clic droit y veut dire « annuler » (GameBoard),
  // il ne doit pas ouvrir en plus le descriptif.
  const ciblageEnCours = useGameStore((s) => s.targetingMode !== "none");
  useEffect(() => () => { if (minuteur.current) clearTimeout(minuteur.current); }, []);

  const cliquerCroix = useCallback((e: React.MouseEvent) => {
    // Sans quoi le clic remonterait à la vignette et armerait l'équipement.
    e.stopPropagation();
    if (minuteur.current) clearTimeout(minuteur.current);
    if (arme) { setArme(false); onSacrifice?.(); return; }
    setArme(true);
    minuteur.current = setTimeout(() => setArme(false), 3000);
  }, [arme, onSacrifice]);

  const card = item.card;
  const cout = getEquipCost(card);
  const atk = card.attack ?? 0;
  const pv = card.health ?? 0;
  const equipe = !!item.equippedToInstanceId;
  const ciblable = !!isTargetable && !!onTarget;
  const cliquable = ciblable || (isOwn && canEquip && !!onEquip);

  const titre = ciblable ? `${card.name}\nClic : cibler cet objet`
    : isOwn
      ? `${card.name}${bearerName ? ` — porté par ${bearerName}` : ""} · +${atk}/+${pv}\n`
        + `Clic : ${equipe ? "déplacer" : "équiper"} (${cout} mana)\n`
        + `Croix : sacrifier (gratuit, libère la place)\n`
        + `Clic droit : descriptif`
      : `${card.name}${bearerName ? ` — porté par ${bearerName}` : ""} · +${atk}/+${pv}\nClic : descriptif`;
  const halo = ciblable
    // Même rouge que le halo de cible d'une créature.
    ? "0 0 0 2px #e74c3c, 0 0 14px rgba(231,76,60,0.8)"
    : isEquipping
      ? `0 0 0 2px ${OBJET_TEINTE}, 0 0 14px rgba(${OBJET_RGB},0.8)`
      : `0 2px 8px rgba(0,0,0,0.55)`;
  const gestes = {
    ...appuiLong.handlers,
    onClick: (e: React.MouseEvent) => {
      // Une languette vit sur la créature : son clic ne doit pas aussi
      // sélectionner ou faire attaquer le porteur.
      e.stopPropagation();
      // Le tap synthétisé après un appui long ne doit ni cibler ni équiper.
      if (appuiLong.consume()) return;
      if (ciblable) onTarget?.();
      else if (cliquable) onEquip?.();
      // Rien à faire de ce clic (objet adverse, tour de l'autre, mana court) :
      // il ouvre le descriptif plutôt que de rester muet.
      else if (!ciblageEnCours) setLecture(true);
    },
    // DESCRIPTIF au clic droit, comme pour une unité. Ce geste ne fait QUE
    // lire : la destruction de l'objet reste derrière la croix à confirmer.
    onContextMenu: (e: React.MouseEvent) => {
      if (ciblageEnCours) return;
      e.preventDefault();
      e.stopPropagation();
      setLecture(true);
    },
    onMouseLeave: () => { if (arme) { setArme(false); if (minuteur.current) clearTimeout(minuteur.current); } },
  };
  // SACRIFICE — croix au survol, en deux temps. Visible d'office sur un
  // pointeur GROSSIER : un écran tactile n'a pas de survol, et une commande qui
  // ne se révèle qu'au survol y serait purement et simplement absente.
  const croix = isOwn && canSacrifice && onSacrifice ? (
    <button
      onClick={cliquerCroix}
      title={arme ? "Confirmer le sacrifice" : "Sacrifier cet objet (gratuit, libère la place)"}
      className={grossierPointeur || arme ? "" : "opacity-0 group-hover:opacity-100"}
      style={{
        position: "absolute", top: 0, right: 0, zIndex: 4,
        padding: arme ? "0 4px" : "0 4px",
        height: forme === "languette" ? "100%" : 16, lineHeight: forme === "languette" ? undefined : "16px",
        border: "none", borderBottomLeftRadius: forme === "languette" ? 0 : 5, cursor: "pointer",
        background: arme ? "#b03030" : "rgba(0,0,0,0.78)",
        color: arme ? "#fff" : "#e8dcc8",
        fontSize: arme ? 8 : 11,
        fontFamily: "'Cinzel',serif", fontWeight: 700,
        transition: "opacity 0.12s",
      }}
    >
      {arme ? "Sûr ?" : "×"}
    </button>
  ) : null;
  const lectureEnGrand = lecture ? (
    <CardPeek
      card={card}
      caption={bearerName ? `Porté par ${bearerName}` : undefined}
      onClose={() => setLecture(false)}
    />
  ) : null;

  // ── LANGUETTE : objet équipé, rangé contre sa créature ─────────────────────
  if (forme === "languette") {
    const h = fine ? LANGUETTE_H_FINE : LANGUETTE_H;
    return (
      <motion.div
        data-instance-id={item.instanceId}
        initial={{ opacity: 0, scaleY: 0.4 }}
        animate={{ opacity: 1, scaleY: 1 }}
        exit={{ opacity: 0, scaleY: 0.4 }}
        transition={SPRINGS.boardSettle}
        {...gestes}
        title={titre}
        className="relative overflow-hidden select-none group"
        style={{
          ...LONG_PRESS_RESET_STYLE,
          width: "100%", height: h, borderRadius: 4,
          display: "flex", alignItems: "center", gap: 3,
          cursor: cliquable ? "pointer" : "default",
          border: `1px solid ${OBJET_TEINTE}`,
          boxShadow: halo,
          background: `linear-gradient(180deg, #2a1d0e, #15100a)`,
          pointerEvents: "auto",
        }}
      >
        {/* Vignette de l'illustration : ce qui fait reconnaître l'objet. */}
        <div style={{ position: "relative", width: h + 4, height: "100%", flex: "none", borderRight: `1px solid rgba(${OBJET_RGB},0.6)` }}>
          {card.image_url
            ? <Image src={card.image_url} alt="" fill sizes="40px" className="object-cover" />
            : <span style={{ position: "absolute", inset: 0, display: "flex", alignItems: "center", justifyContent: "center", color: OBJET_TEINTE, fontSize: h * 0.6 }}>{OBJET_GLYPHE}</span>}
        </div>
        <span style={{
          flex: 1, minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap",
          // Un nom long gagne quelques lettres avant la troncature.
          fontFamily: "'Cinzel',serif", fontWeight: 700, lineHeight: 1,
          fontSize: (fine ? 7 : 8) - (card.name.length > 15 ? 1 : 0),
          color: "#f1e4cc", textShadow: "0 1px 2px rgba(0,0,0,0.9)",
        }}>
          {card.name}
        </span>
        <span style={{
          flex: "none", paddingRight: 4,
          fontFamily: "'Cinzel',serif", fontWeight: 700, fontSize: fine ? 7 : 8, lineHeight: 1,
          // Bronze éclairci : la teinte pleine manquait de contraste sur le fond sombre.
          color: "#f3c98a",
        }}>
          +{atk}/+{pv}
        </span>
        {croix}
        {lectureEnGrand}
      </motion.div>
    );
  }

  // ── LIBRE : carte étroite dans la rangée ──────────────────────────────────
  return (
    <motion.div
      layout
      data-instance-id={item.instanceId}
      initial={{ opacity: 0, scale: 0.8 }}
      animate={{ opacity: 1, scale: isEquipping ? 1.05 : 1 }}
      exit={{ opacity: 0, scale: 0.8 }}
      transition={SPRINGS.boardSettle}
      {...gestes}
      title={titre}
      className="relative shrink-0 overflow-hidden select-none group"
      style={{
        ...LONG_PRESS_RESET_STYLE,
        width: OBJET_LIBRE_L, height: demi ? OBJET_LIBRE_H_DEMI : OBJET_LIBRE_H, zoom: OBJET_ZOOM, borderRadius: 8,
        cursor: cliquable ? "pointer" : "default",
        border: `2px solid ${OBJET_TEINTE}`,
        boxShadow: halo,
        background: "#12100c",
      }}
    >
      {card.image_url && (
        <Image src={card.image_url} alt={card.name} fill sizes="110px" className="object-cover" />
      )}

      {/* Coût d'ÉQUIPEMENT, en haut à gauche. Ce n'est PAS le coût de mana de la
          carte (déjà payé pour la poser) : c'est ce que coûtera de l'attacher,
          et il se repaie à chaque déplacement — la seule valeur encore utile
          une fois l'objet sur la table. */}
      <div
        className="absolute top-0 left-0 flex items-center justify-center font-bold"
        style={{
          minWidth: 22, height: 18, padding: "0 4px",
          background: OBJET_TEINTE, color: "#1a1208",
          fontSize: 11, borderBottomRightRadius: 6,
          fontFamily: "'Cinzel',serif",
        }}
      >
        {OBJET_GLYPHE}{cout}
      </div>

      {/* Pied : nom puis bonus, sur un dégradé pour rester lisibles sur
          l'illustration. Bonus TOUJOURS affiché, zéros compris : « +0/+1 » dit
          ce que l'objet donne. */}
      <div
        className="absolute inset-x-0 bottom-0 text-center"
        style={{
          padding: demi ? "8px 3px 2px" : "14px 3px 4px",
          background: "linear-gradient(0deg, rgba(10,8,5,0.95) 0%, rgba(10,8,5,0.8) 55%, transparent 100%)",
          fontFamily: "'Cinzel',serif",
        }}
      >
        <div style={{
          fontSize: 9 * titleFontScale(card.name, { charsPerLine: 11, maxLines: 2 }),
          lineHeight: 1.1, color: "#f1e4cc", fontWeight: 700,
          textShadow: "0 1px 3px rgba(0,0,0,0.95)",
        }}>
          {card.name}
        </div>
        <div style={{ marginTop: 2, fontSize: 11, fontWeight: 700, color: OBJET_TEINTE }}>
          +{atk}/+{pv}
        </div>
      </div>

      {croix}
      {lectureEnGrand}
    </motion.div>
  );
}

export default memo(BoardItem);
