"use client";

import { POSITIONS, type Position } from "@/lib/game/position";
import { POSITION_GLYPHE } from "@/lib/game/keyword-labels";

const LIBELLE: Record<Position, string> = { gauche: "Gauche", centre: "Centre", droite: "Droite" };

/** Place exigée par Positionnement : gauche, centre ou droite. Partagé par la
 *  forge et l'éditeur de cartes. */
export default function PositionButtons({ value, onChange }: {
  value: Position;
  onChange: (v: Position) => void;
}) {
  return (
    <span style={{ display: "inline-flex", gap: 4, flexWrap: "wrap", maxWidth: "100%" }} data-position-exigee>
      {POSITIONS.map((p) => {
        const actif = value === p;
        return (
          <button key={p} type="button" onClick={() => onChange(p)}
            style={{
              fontSize: 10, padding: "2px 6px", borderRadius: 4, cursor: "pointer", whiteSpace: "nowrap",
              border: `1px solid ${actif ? "#2f7d6b" : "#ccc"}`,
              background: actif ? "#2f7d6b" : "#fff", color: actif ? "#fff" : "#555",
              fontWeight: actif ? 700 : 400,
            }}>
            {POSITION_GLYPHE[p]} {LIBELLE[p]}
          </button>
        );
      })}
    </span>
  );
}
