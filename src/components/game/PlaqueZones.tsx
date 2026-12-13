"use client";

// PLAQUE DES ZONES d'un joueur — main · deck · cimetière (· éveil), au tactile.
//
// Remplace les trois emojis (🃏 💀 📚) et leurs chiffres gris : leur dessin
// changeait d'un système à l'autre et les chiffres se perdaient sur un décor
// clair (retour d'auteur du 2026-12-13). Une seule plaque par joueur, dans la
// matière des médaillons du plateau (réglages, attaque groupée) : fond sombre,
// filet doré, pictogrammes DESSINÉS.
//
// La plaque entière est un bouton : elle ouvre le détail du cimetière, où les
// trois compteurs sont repris en grand (cf. `CompteursZones` et
// GraveyardOverlay). Pendant un ciblage de pile (Incinération), elle s'allume
// et l'appui désigne le camp — la décision reste à l'appelant, via `onOuvrir`.
//
// ANCRES : `data-cycle-deck` et `data-graveyard-pile` sont posées sur les
// segments du deck et du cimetière. Les animations (exil, pioche, mort, Cycle
// éternel…) les cherchent par ces attributs : ils doivent rester sur un élément
// VISIBLE à la position de la pile.

import type { CSSProperties, ReactNode } from "react";
import { EVEIL_TEINTE, EVEIL_GLYPHE } from "@/lib/game/eveil-theme";

const OR = "#e8c44a";
const OR_SOMBRE = "#b8923a";

type Zone = "main" | "deck" | "cimetiere";

/** Pictogramme d'une zone, dessiné (jamais un emoji). `taille` en px. */
export function PictoZone({ zone, taille = 16 }: { zone: Zone; taille?: number }) {
  const commun = { width: taille, height: taille, viewBox: "0 0 24 24", "aria-hidden": true } as const;
  const trait = { fill: "none", stroke: `url(#or-zones-${zone})`, strokeWidth: 1.8, strokeLinejoin: "round", strokeLinecap: "round" } as const;
  const degrade = (
    <defs>
      <linearGradient id={`or-zones-${zone}`} x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stopColor="#f6dc7a" />
        <stop offset="100%" stopColor={OR_SOMBRE} />
      </linearGradient>
    </defs>
  );
  if (zone === "main") {
    // Trois cartes en éventail.
    return (
      <svg {...commun}>
        {degrade}
        <g {...trait}>
          <rect x="8.5" y="4" width="9" height="13" rx="1.6" transform="rotate(-18 13 19)" />
          <rect x="8.5" y="4" width="9" height="13" rx="1.6" transform="rotate(18 11 19)" />
          <rect x="7.5" y="3.5" width="9" height="13" rx="1.6" fill="#1a1208" />
        </g>
      </svg>
    );
  }
  if (zone === "deck") {
    // Une pile vue de trois quarts : la carte du dessus et deux tranches.
    return (
      <svg {...commun}>
        {degrade}
        <g {...trait}>
          <rect x="6" y="3" width="11" height="14" rx="1.6" />
          <path d="M8.5 19.2h9.3a1.6 1.6 0 0 0 1.6-1.6V6.2" />
          <path d="M11 21.4h9.2" opacity="0.7" />
        </g>
      </svg>
    );
  }
  // Cimetière : une stèle et sa croix.
  return (
    <svg {...commun}>
      {degrade}
      <g {...trait}>
        <path d="M6.5 20V9.5a5.5 5.5 0 0 1 11 0V20" />
        <path d="M4 20h16" />
        <path d="M12 8.2v6M9.8 10.4h4.4" />
      </g>
    </svg>
  );
}

function Segment({ children, nombre, style, ...ancre }: {
  children: ReactNode;
  nombre: number;
  style?: CSSProperties;
  "data-cycle-deck"?: string;
  "data-graveyard-pile"?: string;
}) {
  return (
    <span
      {...ancre}
      className="flex flex-col items-center justify-center"
      style={{ minWidth: 24, gap: 1, ...style }}
    >
      {children}
      <span style={{
        fontFamily: "'Cinzel', serif", fontSize: 10, fontWeight: 700, lineHeight: 1,
        color: "#f4e6bf", textShadow: "0 1px 2px #000",
        // Chiffres à chasse fixe : la plaque ne tressaute pas quand 9 devient 10.
        fontVariantNumeric: "tabular-nums",
      }}>{nombre}</span>
    </span>
  );
}

export interface PlaqueZonesProps {
  camp: "my" | "opponent";
  main: number;
  deck: number;
  cimetiere: number;
  /** Cartes en éveil ; 0 ou absent ⇒ pas de segment. */
  eveil?: number;
  /** La pile est une CIBLE en ce moment (Incinération) : la plaque s'allume. */
  ciblable?: boolean;
  onOuvrir: () => void;
  onEveil?: () => void;
  titre: string;
  titreEveil?: string;
  /** Sans le segment de la main (plaque du joueur, qui voit ses cartes). */
  sansMain?: boolean;
}

export default function PlaqueZones({
  camp, main, deck, cimetiere, eveil = 0, ciblable = false, onOuvrir, onEveil, titre, titreEveil, sansMain = false,
}: PlaqueZonesProps) {
  const cadre: CSSProperties = {
    borderRadius: 9,
    background: "linear-gradient(180deg, rgba(42,32,16,0.92) 0%, rgba(18,13,7,0.94) 100%)",
    boxShadow: ciblable
      ? `0 0 0 1.5px ${OR}, 0 0 12px rgba(232,196,74,0.75), 0 2px 6px rgba(0,0,0,0.55)`
      : "0 0 0 1px rgba(232,196,74,0.45), 0 2px 6px rgba(0,0,0,0.55), inset 0 1px 0 rgba(255,255,255,0.06)",
  };
  return (
    <div className="flex items-stretch" style={{ gap: 4 }}>
      <button
        type="button"
        onClick={onOuvrir}
        title={titre}
        aria-label={`${titre} — ${sansMain ? "" : `${main} / `}${deck} / ${cimetiere}`}
        className="flex items-center cursor-pointer active:scale-95 transition-transform"
        style={{ ...cadre, padding: "4px 6px", gap: 5 }}
      >
        {!sansMain && (
          <>
            <Segment nombre={main}><PictoZone zone="main" /></Segment>
            <span aria-hidden="true" style={{ width: 1, alignSelf: "stretch", background: "rgba(232,196,74,0.22)" }} />
          </>
        )}
        <Segment nombre={deck} data-cycle-deck={camp}><PictoZone zone="deck" /></Segment>
        <span aria-hidden="true" style={{ width: 1, alignSelf: "stretch", background: "rgba(232,196,74,0.22)" }} />
        <Segment nombre={cimetiere} data-graveyard-pile={camp}><PictoZone zone="cimetiere" /></Segment>
      </button>
      {/* ÉVEIL — un bouton à part : il ouvre SA zone, pas le cimetière. Sans
          lui, une carte mise en éveil serait injoignable. */}
      {eveil > 0 && (
        <button
          type="button"
          onClick={onEveil}
          title={titreEveil}
          aria-label={titreEveil}
          className="flex items-center cursor-pointer active:scale-95 transition-transform"
          style={{ ...cadre, padding: "4px 6px" }}
        >
          <Segment nombre={eveil}>
            <span style={{ fontSize: 14, lineHeight: "16px", color: EVEIL_TEINTE }}>{EVEIL_GLYPHE}</span>
          </Segment>
        </button>
      )}
    </div>
  );
}

/** Les trois compteurs EN GRAND, pour l'en-tête du détail du cimetière. */
export function CompteursZones({ main, deck, cimetiere }: { main: number; deck: number; cimetiere: number }) {
  const entrees: [Zone, number][] = [["main", main], ["deck", deck], ["cimetiere", cimetiere]];
  return (
    <div className="flex items-center" style={{ gap: 14 }}>
      {entrees.map(([zone, n]) => (
        <span key={zone} className="flex items-center" style={{ gap: 5 }}>
          <PictoZone zone={zone} taille={22} />
          <span style={{
            fontFamily: "'Cinzel', serif", fontSize: 18, fontWeight: 700, color: "#f4e6bf",
            fontVariantNumeric: "tabular-nums",
          }}>{n}</span>
        </span>
      ))}
    </div>
  );
}
