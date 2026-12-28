"use client";

/** Durée, en tours, de l'emblème que pose un effet d'action (Fierté de la faction X).
 *  Champ VIDABLE : vide = permanent, le défaut — même contrat que la durée des
 *  emblèmes composés. Partagé par la forge, l'éditeur de carte et l'éditeur
 *  d'effets, pour que les trois écrivent la même valeur. */
export default function DureeEmblemeInput({ value, onChange }: {
  value: number | undefined;
  onChange: (n: number | undefined) => void;
}) {
  return (
    <div>
      <label style={{ fontSize: 7, color: "#8a6d3b" }}>Durée</label>
      <input
        type="number" min={1} max={20} placeholder="∞"
        value={value ?? ""}
        title="Durée de l'emblème, en tours du joueur qui le porte. Vide = permanent."
        onChange={(e) => {
          const n = parseInt(e.target.value, 10);
          onChange(Number.isFinite(n) && n > 0 ? n : undefined);
        }}
        style={{ width: 40, padding: "2px 4px", borderRadius: 4, border: "1px solid #8a6d3b66", fontSize: 11, textAlign: "center", fontFamily: "'Cinzel',serif", color: "#8a6d3b" }}
      />
    </div>
  );
}
