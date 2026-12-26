"use client";

import { useState, useEffect, useCallback, useRef } from "react";
import Link from "next/link";

interface MusicTrack {
  id: number;
  name: string;
  category: string;
  file_url: string;
  created_at: string;
}

const CATEGORIES = [
  { value: "menu", label: "Menu" },
  { value: "board", label: "Plateau" },
  { value: "tense", label: "Tension" },
  { value: "victory", label: "Victoire" },
  { value: "defeat", label: "Défaite" },
];

const STYLE = {
  card: { background: "#fff", borderRadius: 8, border: "1px solid #e0e0e0", padding: 16, marginBottom: 14 } as React.CSSProperties,
  title: { fontSize: 13, fontFamily: "'Cinzel',serif", fontWeight: 700, color: "#333", marginBottom: 12, letterSpacing: 1 } as React.CSSProperties,
  label: { fontSize: 10, color: "#888", fontFamily: "'Cinzel',serif", letterSpacing: 0.5 } as React.CSSProperties,
  badge: { fontSize: 9, padding: "2px 8px", borderRadius: 4, fontFamily: "'Cinzel',serif", fontWeight: 700 } as React.CSSProperties,
  button: { padding: "6px 20px", borderRadius: 6, border: "none", background: "#333", color: "#fff", fontSize: 10, fontFamily: "'Cinzel',serif", fontWeight: 700, cursor: "pointer" } as React.CSSProperties,
};

const MAX_FILE_SIZE = 10 * 1024 * 1024; // 10MB

export default function MusicManager() {
  const [tracks, setTracks] = useState<MusicTrack[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [newName, setNewName] = useState("");
  const [newCategory, setNewCategory] = useState("board");
  const [newAudio, setNewAudio] = useState<File | null>(null);
  const [newFileName, setNewFileName] = useState<string | null>(null);
  // Filtre de la liste : texte cherché dans le nom, et catégorie ("" = toutes).
  const [recherche, setRecherche] = useState("");
  const [filtreCategorie, setFiltreCategorie] = useState("");
  const previewRef = useRef<HTMLAudioElement>(null);

  const loadTracks = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/music");
      const data = await res.json();
      setTracks(Array.isArray(data) ? data : []);
    } catch (err) {
      console.error("Erreur chargement musiques:", err);
    }
    setLoading(false);
  }, []);

  useEffect(() => { loadTracks(); }, [loadTracks]);

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    if (file.size > MAX_FILE_SIZE) {
      setError("Fichier trop volumineux (max 10 Mo)");
      return;
    }

    setNewAudio(file);
    setNewFileName(file.name);
    setError(null);
  };

  const handleAdd = async () => {
    if (!newName.trim() || !newAudio) return;
    setSaving(true);
    setError(null);
    try {
      // Le fichier part DIRECTEMENT vers le stockage, par une URL signée : passé
      // par la route, il dépassait la limite de corps du serveur (4,5 Mo).
      const lire = async (res: Response) => {
        const data = await res.json().catch(() => null);
        if (!res.ok) throw new Error(data?.error || `Erreur ${res.status}`);
        return data;
      };
      const poster = (corps: Record<string, string>) =>
        fetch("/api/music", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(corps) }).then(lire);
      const base = { name: newName.trim(), category: newCategory };
      const cible = await poster({ ...base, audioMimeType: newAudio.type || "audio/mpeg" });
      const envoi = await fetch(cible.signedUrl, {
        method: "PUT",
        headers: { "Content-Type": cible.contentType, "cache-control": "max-age=31536000" },
        body: newAudio,
      });
      if (!envoi.ok) throw new Error(`Envoi du fichier échoué (${envoi.status})`);
      await poster({ ...base, path: cible.path });
      setNewName("");
      setNewAudio(null);
      setNewFileName(null);
      await loadTracks();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Erreur réseau");
    }
    setSaving(false);
  };

  const handleCategoryChange = async (track: MusicTrack, category: string) => {
    if (category === track.category) return;
    try {
      const res = await fetch("/api/music", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: track.id, category }),
      });
      if (!res.ok) {
        const data = await res.json();
        console.error("Erreur changement catégorie:", data.error);
      }
      await loadTracks();
    } catch (err) {
      console.error("Erreur changement catégorie:", err);
    }
  };

  const handleDelete = async (track: MusicTrack) => {
    if (!confirm(`Supprimer la piste "${track.name}" ?`)) return;
    try {
      await fetch("/api/music", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: track.id }),
      });
      await loadTracks();
    } catch (err) {
      console.error("Erreur suppression:", err);
    }
  };

  if (loading) {
    return (
      <div style={{ padding: 40, textAlign: "center", color: "#888", fontFamily: "'Cinzel',serif" }}>
        Chargement...
      </div>
    );
  }

  // Recherche insensible à la casse et aux accents (« foret » trouve « Forêt »).
  const sansAccent = (v: string) => v.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
  const cherche = sansAccent(recherche.trim());
  const visibles = tracks.filter((t) =>
    (!filtreCategorie || t.category === filtreCategorie) && (!cherche || sansAccent(t.name).includes(cherche)));

  return (
    <div style={{ maxWidth: 700, margin: "0 auto", padding: "30px 20px" }}>
      <div style={{ display: "flex", alignItems: "center", gap: 16, marginBottom: 24 }}>
        <Link href="/" style={{
          padding: "5px 12px", borderRadius: 6, cursor: "pointer",
          background: "transparent", border: "1px solid #ddd", color: "#888",
          fontFamily: "'Cinzel',serif", fontSize: 9, fontWeight: 700, letterSpacing: 0.8,
          textDecoration: "none", display: "flex", alignItems: "center", gap: 4,
          transition: "all 0.2s",
        }}>← Menu</Link>
        <h1 style={{ fontSize: 18, fontFamily: "'Cinzel',serif", fontWeight: 700, color: "#333", letterSpacing: 1, margin: 0 }}>
          Gestion des Musiques
        </h1>
      </div>

      {/* Add new track */}
      <div style={{ ...STYLE.card, marginBottom: 24 }}>
        <h2 style={STYLE.title}>Ajouter une piste</h2>
        <div style={{ display: "flex", gap: 12, alignItems: "flex-start", flexWrap: "wrap" }}>
          <div style={{ flex: 1, minWidth: 150 }}>
            <label style={STYLE.label}>Nom</label>
            <input
              type="text"
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              placeholder="Ex: Forêt mystique"
              style={{ width: "100%", padding: "6px 10px", borderRadius: 5, border: "1px solid #e0e0e0", fontSize: 12, marginTop: 4 }}
            />
          </div>
          <div style={{ minWidth: 120 }}>
            <label style={STYLE.label}>Catégorie</label>
            <select
              value={newCategory}
              onChange={(e) => setNewCategory(e.target.value)}
              style={{ width: "100%", padding: "6px 10px", borderRadius: 5, border: "1px solid #e0e0e0", fontSize: 12, marginTop: 4 }}
            >
              {CATEGORIES.map((c) => (
                <option key={c.value} value={c.value}>{c.label}</option>
              ))}
            </select>
          </div>
          <div style={{ flex: 1, minWidth: 150 }}>
            <label style={STYLE.label}>Fichier audio (max 10 Mo)</label>
            <input
              type="file"
              accept="audio/*"
              onChange={handleFileChange}
              style={{ width: "100%", fontSize: 10, marginTop: 4 }}
            />
            {newFileName && (
              <div style={{ fontSize: 9, color: "#888", marginTop: 2 }}>{newFileName}</div>
            )}
          </div>
          <button
            onClick={handleAdd}
            disabled={saving || !newName.trim() || !newAudio}
            style={{ ...STYLE.button, marginTop: 18, opacity: saving || !newName.trim() || !newAudio ? 0.5 : 1 }}
          >
            {saving ? "Envoi..." : "Ajouter"}
          </button>
        </div>
        {error && (
          <div style={{ marginTop: 12, padding: "8px 12px", borderRadius: 6, background: "#fde8e8", border: "1px solid #f5a3a3", color: "#e74c3c", fontSize: 11 }}>
            {error}
          </div>
        )}
      </div>

      {/* Filtre de la liste */}
      <div style={{ ...STYLE.card, display: "flex", gap: 12, alignItems: "flex-end", flexWrap: "wrap" }}>
        <div style={{ flex: 1, minWidth: 180 }}>
          <label htmlFor="musique-recherche" style={STYLE.label}>Rechercher par nom</label>
          <input
            id="musique-recherche"
            type="search"
            value={recherche}
            onChange={(e) => setRecherche(e.target.value)}
            placeholder="Ex: forêt"
            style={{ width: "100%", padding: "6px 10px", borderRadius: 5, border: "1px solid #e0e0e0", fontSize: 12, marginTop: 4 }}
          />
        </div>
        <div style={{ minWidth: 160 }}>
          <label htmlFor="musique-categorie" style={STYLE.label}>Catégorie</label>
          <select
            id="musique-categorie"
            value={filtreCategorie}
            onChange={(e) => setFiltreCategorie(e.target.value)}
            style={{ width: "100%", padding: "6px 10px", borderRadius: 5, border: "1px solid #e0e0e0", fontSize: 12, marginTop: 4 }}
          >
            <option value="">Toutes ({tracks.length})</option>
            {CATEGORIES.map((c) => (
              <option key={c.value} value={c.value}>{c.label} ({tracks.filter((t) => t.category === c.value).length})</option>
            ))}
          </select>
        </div>
        {(recherche || filtreCategorie) && (
          <button onClick={() => { setRecherche(""); setFiltreCategorie(""); }} style={{ ...STYLE.button, background: "#888" }}>
            Effacer
          </button>
        )}
        <div style={{ fontSize: 11, color: "#666", marginLeft: "auto", paddingBottom: 6 }}>
          {visibles.length} piste{visibles.length > 1 ? "s" : ""} sur {tracks.length}
        </div>
      </div>

      {/* Track list */}
      {visibles.map((track) => {
        return (
          <div key={track.id} style={STYLE.card}>
            <div style={{ display: "flex", gap: 14, alignItems: "center" }}>
              <div style={{ flex: 1 }}>
                <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 6 }}>
                  <h3 style={{ ...STYLE.title, margin: 0 }}>{track.name}</h3>
                  <select
                    value={track.category}
                    onChange={(e) => handleCategoryChange(track, e.target.value)}
                    title="Changer la catégorie"
                    style={{
                      ...STYLE.badge,
                      background: "#e8f0fe",
                      color: "#1a73e8",
                      border: "1px solid #a8c7fa",
                      cursor: "pointer",
                    }}
                  >
                    {CATEGORIES.map((c) => (
                      <option key={c.value} value={c.value}>{c.label}</option>
                    ))}
                  </select>
                </div>
                <p style={{ fontSize: 9, color: "#aaa", marginBottom: 8 }}>
                  Ajouté le {new Date(track.created_at).toLocaleDateString("fr-FR")}
                </p>
                <audio
                  ref={previewRef}
                  src={track.file_url}
                  controls
                  style={{ width: "100%", height: 32 }}
                  preload="none"
                />
              </div>
              <button
                onClick={() => handleDelete(track)}
                style={{ ...STYLE.button, background: "#e74c3c", flexShrink: 0 }}
              >
                Supprimer
              </button>
            </div>
          </div>
        );
      })}

      {tracks.length > 0 && visibles.length === 0 && (
        <div style={STYLE.card}>
          <p style={{ fontSize: 11, color: "#aaa", textAlign: "center" }}>
            Aucune piste ne correspond à ce filtre.
          </p>
        </div>
      )}

      {tracks.length === 0 && (
        <div style={STYLE.card}>
          <p style={{ fontSize: 11, color: "#aaa", textAlign: "center" }}>
            Aucune piste. Ajoutez-en une ci-dessus.
          </p>
        </div>
      )}
    </div>
  );
}
