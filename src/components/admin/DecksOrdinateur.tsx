"use client";

// Admin — decks que l'ORDINATEUR peut jouer (mode « contre l'ordinateur »).
// On y coche des decks construits par les comptes admin et testeur ; seuls les
// decks jouables (50 cartes, un héros, aucune carte retirée) sont proposés aux
// joueurs, les autres restent cochés mais n'apparaissent pas.
import { useEffect, useState } from "react";

interface Ligne {
  id: number; name: string; hero: string | null; alliance: string | null; faction: string | null;
  owner: string; marque: boolean; jouable: boolean;
}

export default function DecksOrdinateur() {
  const [decks, setDecks] = useState<Ligne[] | null>(null);
  const [erreur, setErreur] = useState<string | null>(null);
  const [enCours, setEnCours] = useState<number | null>(null);

  useEffect(() => {
    fetch("/api/admin/solo/decks")
      .then(async (r) => { const j = await r.json(); if (!r.ok) throw new Error(j.error ?? `HTTP ${r.status}`); setDecks(j.decks); })
      .catch((e) => setErreur(e instanceof Error ? e.message : String(e)));
  }, []);

  async function basculer(d: Ligne) {
    setEnCours(d.id);
    setErreur(null);
    try {
      const r = await fetch("/api/admin/solo/decks", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ deckId: d.id, marque: !d.marque }),
      });
      const j = await r.json();
      if (!r.ok) throw new Error(j.error ?? `HTTP ${r.status}`);
      setDecks((xs) => xs?.map((x) => (x.id === d.id ? { ...x, marque: !d.marque } : x)) ?? null);
    } catch (e) {
      setErreur(e instanceof Error ? e.message : String(e));
    } finally {
      setEnCours(null);
    }
  }

  const proposes = decks?.filter((d) => d.marque && d.jouable).length ?? 0;
  return (
    <div style={{ padding: 24, maxWidth: 980, margin: "0 auto", color: "#222" }}>
      <h1 style={{ fontSize: 22, fontWeight: 700, marginBottom: 6 }}>Decks de l&apos;ordinateur</h1>
      <p style={{ fontSize: 14, color: "#555", marginBottom: 18 }}>
        Cochez les decks que l&apos;ordinateur peut jouer dans le mode « contre l&apos;ordinateur ».
        {decks && ` ${proposes} deck${proposes > 1 ? "s" : ""} proposé${proposes > 1 ? "s" : ""} aux joueurs.`}
      </p>
      {erreur && <p role="alert" style={{ color: "#b91c1c", marginBottom: 12 }}>{erreur}</p>}
      {!decks && !erreur && <p>Chargement…</p>}
      {decks && decks.length === 0 && <p>Aucun deck sur les comptes admin et testeur.</p>}
      {decks && decks.length > 0 && (
        <table style={{ width: "100%", borderCollapse: "collapse", background: "#fff", fontSize: 14 }}>
          <thead>
            <tr style={{ textAlign: "left", borderBottom: "2px solid #ddd" }}>
              <th style={{ padding: 8, width: 90 }}>Ordinateur</th>
              <th style={{ padding: 8 }}>Deck</th>
              <th style={{ padding: 8 }}>Héros</th>
              <th style={{ padding: 8 }}>Alliance · faction</th>
              <th style={{ padding: 8 }}>Compte</th>
              <th style={{ padding: 8 }}>État</th>
            </tr>
          </thead>
          <tbody>
            {decks.map((d) => (
              <tr key={d.id} style={{ borderBottom: "1px solid #eee", opacity: d.jouable ? 1 : 0.6 }}>
                <td style={{ padding: 8 }}>
                  <input
                    type="checkbox" checked={d.marque} disabled={enCours === d.id}
                    onChange={() => basculer(d)} aria-label={`L'ordinateur peut jouer ${d.name}`}
                    style={{ width: 18, height: 18 }}
                  />
                </td>
                <td style={{ padding: 8, fontWeight: 600 }}>{d.name}</td>
                <td style={{ padding: 8 }}>{d.hero ?? "—"}</td>
                <td style={{ padding: 8 }}>{[d.alliance, d.faction].filter(Boolean).join(" · ") || "—"}</td>
                <td style={{ padding: 8 }}>{d.owner}</td>
                <td style={{ padding: 8, color: d.jouable ? "#15803d" : "#b45309" }}>
                  {d.jouable ? "Jouable" : "Non jouable (50 cartes, héros, cartes disponibles)"}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}
