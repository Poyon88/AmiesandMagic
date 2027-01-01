"use client";

import { useState, useEffect, useCallback } from "react";
import Link from "next/link";
import { ALLIANCES, getAllFactionNames, getAllianceDisplayName, getRarityLabel } from "@/lib/card-engine/constants";
import { AIDE_DU_MOIS, DU_MOIS, OptionsMois, nomDuMois, useEditions } from "@/components/admin/editionDuMois";

const ALLIANCE_IDS = Object.keys(ALLIANCES);
/** Valeur de filtre « plateaux sans alliance / sans faction ». */
const SANS = "__sans";

interface MusicTrack {
  id: number;
  name: string;
  category: string;
  file_url: string;
}

interface GameBoard {
  id: number;
  name: string;
  image_url: string;
  /** Version 21:9 validée (centre identique à `image_url`), ou null. */
  image_url_wide?: string | null;
  /** Version 4:3 validée (bande centrale identique à `image_url`), ou null. */
  image_url_tall?: string | null;
  is_active: boolean;
  music_track_id: number | null;
  tense_track_id: number | null;
  victory_track_id: number | null;
  defeat_track_id: number | null;
  rarity: string | null;
  max_prints: number | null;
  is_default: boolean;
  alliance: string | null;
  /** Faction du plateau : réservé aux decks de cette faction. Sans alliance ni faction = neutre de secours. */
  faction: string | null;
  created_at: string;
  game_board_music_tracks?: { track_id: number }[] | null;
}

const RARITIES = ["Commune", "Peu Commune", "Rare", "Épique", "Légendaire"];
const DEFAULT_MAX_PRINTS: Record<string, number> = {
  "Légendaire": 1,
  "Épique": 10,
  "Rare": 100,
  "Peu Commune": 1000,
};

const STYLE = {
  card: { background: "#fff", borderRadius: 8, border: "1px solid #e0e0e0", padding: 16, marginBottom: 14 } as React.CSSProperties,
  title: { fontSize: 13, fontFamily: "'Cinzel',serif", fontWeight: 700, color: "#333", marginBottom: 12, letterSpacing: 1 } as React.CSSProperties,
  label: { fontSize: 10, color: "#888", fontFamily: "'Cinzel',serif", letterSpacing: 0.5 } as React.CSSProperties,
  badge: { fontSize: 9, padding: "2px 8px", borderRadius: 4, fontFamily: "'Cinzel',serif", fontWeight: 700 } as React.CSSProperties,
  button: { padding: "6px 20px", borderRadius: 6, border: "none", background: "#333", color: "#fff", fontSize: 10, fontFamily: "'Cinzel',serif", fontWeight: 700, cursor: "pointer" } as React.CSSProperties,
};

/** Redimensionne une image importée (1920 × 1080 au plus) et la rend en WebP. */
function preparerImage(file: File): Promise<{ base64: string; mimeType: string; dataUrl: string }> {
  return new Promise((resolve, reject) => {
    const img = new window.Image();
    img.onload = () => {
      const MAX_WIDTH = 1920;
      const MAX_HEIGHT = 1080;
      let { width, height } = img;
      if (width > MAX_WIDTH || height > MAX_HEIGHT) {
        const ratio = Math.min(MAX_WIDTH / width, MAX_HEIGHT / height);
        width = Math.round(width * ratio);
        height = Math.round(height * ratio);
      }
      const canvas = document.createElement("canvas");
      canvas.width = width;
      canvas.height = height;
      canvas.getContext("2d")!.drawImage(img, 0, 0, width, height);
      const dataUrl = canvas.toDataURL("image/webp", 0.85);
      resolve({ base64: dataUrl.split(",")[1], mimeType: "image/webp", dataUrl });
    };
    img.onerror = () => reject(new Error("Image illisible"));
    img.src = URL.createObjectURL(file);
  });
}

export default function BoardManager() {
  const [boards, setBoards] = useState<GameBoard[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [newName, setNewName] = useState("");
  const [newImage, setNewImage] = useState<{ base64: string; mimeType: string } | null>(null);
  const [newImagePreview, setNewImagePreview] = useState<string | null>(null);
  const [newMusicTrackId, setNewMusicTrackId] = useState<number | null>(null);
  const [newRarity, setNewRarity] = useState<string>("Commune");
  const [newAlliance, setNewAlliance] = useState<string>("");
  const [newFaction, setNewFaction] = useState<string>("");
  const [replacingId, setReplacingId] = useState<number | null>(null);
  const [newMaxPrints, setNewMaxPrints] = useState<number | null>(null);
  const [newIsDefault, setNewIsDefault] = useState(false);
  // « Du mois » (abonnement) : mois de l'édition, ou "" pour un élément normal.
  const [newMois, setNewMois] = useState<string>("");
  const { editions, reload: loadEditions, editionDe, moisLibres } = useEditions("board_id");
  const [musicTracks, setMusicTracks] = useState<MusicTrack[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [generatingId, setGeneratingId] = useState<number | null>(null);
  const [genMessage, setGenMessage] = useState<string | null>(null);
  // Version large (21:9) : brouillons en attente de validation, par plateau.
  const [wideDrafts, setWideDrafts] = useState<Record<number, string>>({});
  const [wideBusy, setWideBusy] = useState<number | null>(null);
  const [wideMessage, setWideMessage] = useState<{ id: number; text: string } | null>(null);
  const [onlyWithoutWide, setOnlyWithoutWide] = useState(false);
  // Version iPad (4:3) : même circuit brouillon → validation que la version large.
  const [tallDrafts, setTallDrafts] = useState<Record<number, string>>({});
  const [tallBusy, setTallBusy] = useState<number | null>(null);
  const [tallMessage, setTallMessage] = useState<{ id: number; text: string } | null>(null);
  const [onlyWithoutTall, setOnlyWithoutTall] = useState(false);
  // Filtres de la liste : "" = tout, SANS = plateaux sans alliance / sans faction.
  const [filterAlliance, setFilterAlliance] = useState<string>("");
  const [filterFaction, setFilterFaction] = useState<string>("");
  const [filterRarity, setFilterRarity] = useState<string>("");
  const visible = (b: GameBoard) =>
    (!onlyWithoutWide || !b.image_url_wide) && (!onlyWithoutTall || !b.image_url_tall)
    && (!filterAlliance || (filterAlliance === SANS ? !b.alliance : b.alliance === filterAlliance))
    && (!filterFaction || (filterFaction === SANS ? !b.faction : b.faction === filterFaction))
    // Un plateau du mois ne répond qu'à « du mois », comme dans son sélecteur.
    && (!filterRarity || (filterRarity === DU_MOIS
      ? !!editionDe(b.id)
      : !editionDe(b.id) && (b.rarity ?? "Commune") === filterRarity));

  const loadBoards = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/boards");
      const data = await res.json();
      setBoards(Array.isArray(data) ? data : []);
    } catch (err) {
      console.error("Erreur chargement plateaux:", err);
    }
    setLoading(false);
  }, []);

  const loadMusicTracks = useCallback(async () => {
    try {
      const res = await fetch("/api/music");
      const data = await res.json();
      setMusicTracks(Array.isArray(data) ? data : []);
    } catch (err) {
      console.error("Erreur chargement musiques:", err);
    }
  }, []);

  useEffect(() => { loadBoards(); loadMusicTracks(); }, [loadBoards, loadMusicTracks]);

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const image = await preparerImage(file);
    setNewImage({ base64: image.base64, mimeType: image.mimeType });
    setNewImagePreview(image.dataUrl);
  };

  /** Remplace l'image d'un plateau existant. Sa version large, dérivée de
   *  l'ancienne image, est retirée par le serveur : elle est à refaire. */
  const handleReplaceImage = async (board: GameBoard, file: File | undefined) => {
    if (!file) return;
    if ((board.image_url_wide || board.image_url_tall) && !confirm("Ce plateau a une version large ou iPad, tirée de l'image actuelle : elle sera retirée et devra être refaite. Continuer ?")) return;
    setReplacingId(board.id);
    try {
      const image = await preparerImage(file);
      await handleUpdateField(board, { imageBase64: image.base64, imageMimeType: image.mimeType });
    } finally {
      setReplacingId(null);
    }
  };

  /** Enregistre le nom saisi, s'il a changé et n'est pas vide. */
  const handleRename = (board: GameBoard, valeur: string) => {
    const nom = valeur.trim();
    if (nom && nom !== board.name) handleUpdateField(board, { name: nom });
  };

  const handleAdd = async () => {
    if (!newName.trim() || !newImage) return;
    // UNE FACTION, ET ELLE SEULE : sans alliance ni faction, c'est le plateau
    // neutre de secours ; avec une alliance, la faction est obligatoire.
    if (newAlliance && !newFaction) {
      setError("Un plateau doit appartenir à une faction. Laissez l'alliance vide pour un plateau neutre de secours.");
      return;
    }
    if (newMois && !newFaction) {
      setError("Un plateau du mois doit avoir une faction : il est réservé aux decks de cette faction.");
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const effectiveMaxPrints = newRarity === "Commune"
        ? null
        : (newMaxPrints ?? DEFAULT_MAX_PRINTS[newRarity] ?? null);
      const res = await fetch("/api/boards", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: newName.trim(),
          imageBase64: newImage.base64,
          imageMimeType: newImage.mimeType,
          music_track_id: newMusicTrackId,
          rarity: newRarity,
          alliance: newAlliance || null,
          faction: newFaction || null,
          max_prints: effectiveMaxPrints,
          is_default: newIsDefault,
          // Le serveur le passe alors Peu Commun, sans tirage, et le rattache.
          ...(newMois ? { subscription_month: newMois } : {}),
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || `Erreur ${res.status}`);
        setSaving(false);
        return;
      }
      setNewName("");
      setNewImage(null);
      setNewImagePreview(null);
      setNewMusicTrackId(null);
      setNewRarity("Commune");
      setNewAlliance("");
      setNewFaction("");
      setNewMaxPrints(null);
      setNewIsDefault(false);
      setNewMois("");
      await Promise.all([loadBoards(), loadEditions()]);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Erreur réseau");
      console.error("Erreur ajout:", err);
    }
    setSaving(false);
  };

  const handleUpdateField = async (board: GameBoard, updates: Record<string, unknown>) => {
    try {
      const res = await fetch("/api/boards", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: board.id, ...updates }),
      });
      // Un refus (édition publiée, alliance différente…) doit se voir : sans
      // cela le sélecteur reviendrait à sa valeur sans explication.
      setError(res.ok ? null : ((await res.json().catch(() => null))?.error ?? `Erreur ${res.status}`));
      await Promise.all([loadBoards(), loadEditions()]);
    } catch (err) {
      console.error("Erreur update:", err);
    }
  };

  const handleGeneratePrints = async (board: GameBoard) => {
    if (!board.rarity || board.rarity === "Commune") return;
    if (!confirm(`Générer les exemplaires manquants pour "${board.name}" ?`)) return;
    setGeneratingId(board.id);
    setGenMessage(null);
    try {
      const res = await fetch("/api/board-prints/generate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ boardId: board.id }),
      });
      const data = await res.json();
      if (!res.ok) {
        setGenMessage(`Erreur: ${data.error ?? res.status}`);
      } else {
        setGenMessage(`${data.generated}/${data.total} exemplaire(s) créé(s) pour "${board.name}"`);
      }
    } catch (err) {
      setGenMessage(err instanceof Error ? err.message : "Erreur réseau");
    }
    setGeneratingId(null);
  };

  // ─── Version large (21:9) ────────────────────────────────────────────────
  // Étendre : le serveur invente les côtés et recolle l'original au centre,
  // puis rend un BROUILLON. Rien n'est utilisé en partie avant « Valider ».
  const wideCall = async (board: GameBoard, method: "POST" | "PUT" | "DELETE", body?: unknown) => {
    setWideBusy(board.id);
    setWideMessage(null);
    try {
      const res = await fetch(`/api/boards/${board.id}/wide`, {
        method,
        ...(body ? { headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) } : {}),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error ?? `Erreur ${res.status}`);
      return data as { url?: string };
    } catch (err) {
      setWideMessage({ id: board.id, text: err instanceof Error ? err.message : "Erreur" });
      return null;
    } finally {
      setWideBusy(null);
    }
  };

  const handleExtendWide = async (board: GameBoard, mode: "etendre" | "redessiner" = "etendre") => {
    const data = await wideCall(board, "POST", { mode });
    if (data?.url) setWideDrafts((d) => ({ ...d, [board.id]: data.url! }));
  };

  const handleValidateWide = async (board: GameBoard) => {
    const url = wideDrafts[board.id];
    if (!url) return;
    const data = await wideCall(board, "PUT", { url });
    if (!data) return;
    setWideDrafts((d) => { const { [board.id]: _valide, ...reste } = d; void _valide; return reste; });
    setBoards((list) => list.map((b) => (b.id === board.id ? { ...b, image_url_wide: url } : b)));
  };

  const handleRemoveWide = async (board: GameBoard) => {
    const data = await wideCall(board, "DELETE");
    if (data) setBoards((list) => list.map((b) => (b.id === board.id ? { ...b, image_url_wide: null } : b)));
  };

  // ─── Version iPad (4:3) ──────────────────────────────────────────────────
  // Le serveur invente le haut et le bas et recolle l'original au milieu, puis
  // rend un BROUILLON. Rien n'est utilisé en partie avant « Valider ».
  const tallCall = async (board: GameBoard, method: "POST" | "PUT" | "DELETE", body?: unknown) => {
    setTallBusy(board.id);
    setTallMessage(null);
    try {
      const res = await fetch(`/api/boards/${board.id}/tall`, {
        method,
        ...(body ? { headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) } : {}),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error ?? `Erreur ${res.status}`);
      return data as { url?: string };
    } catch (err) {
      setTallMessage({ id: board.id, text: err instanceof Error ? err.message : "Erreur" });
      return null;
    } finally {
      setTallBusy(null);
    }
  };

  const handleGenerateTall = async (board: GameBoard) => {
    const data = await tallCall(board, "POST");
    if (data?.url) setTallDrafts((d) => ({ ...d, [board.id]: data.url! }));
  };

  const handleValidateTall = async (board: GameBoard) => {
    const url = tallDrafts[board.id];
    if (!url) return;
    const data = await tallCall(board, "PUT", { url });
    if (!data) return;
    setTallDrafts((d) => { const { [board.id]: _valide, ...reste } = d; void _valide; return reste; });
    setBoards((list) => list.map((b) => (b.id === board.id ? { ...b, image_url_tall: url } : b)));
  };

  const handleRemoveTall = async (board: GameBoard) => {
    const data = await tallCall(board, "DELETE");
    if (data) setBoards((list) => list.map((b) => (b.id === board.id ? { ...b, image_url_tall: null } : b)));
  };

  const handleToggleActive = async (board: GameBoard) => {
    try {
      await fetch("/api/boards", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: board.id, is_active: !board.is_active }),
      });
      await loadBoards();
    } catch (err) {
      console.error("Erreur toggle:", err);
    }
  };

  const handleDelete = async (board: GameBoard) => {
    if (!confirm(`Supprimer le plateau "${board.name}" ?`)) return;
    try {
      await fetch("/api/boards", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: board.id }),
      });
      await loadBoards();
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
          Gestion des Plateaux
        </h1>
      </div>

      {/* Add new board */}
      <div style={{ ...STYLE.card, marginBottom: 24 }}>
        <h2 style={STYLE.title}>Ajouter un plateau</h2>
        <div style={{ display: "flex", gap: 12, alignItems: "flex-start", flexWrap: "wrap" }}>
          <div style={{ flex: 1, minWidth: 200 }}>
            <label style={STYLE.label}>Nom</label>
            <input
              type="text"
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              placeholder="Ex: Forêt enchantée"
              style={{ width: "100%", padding: "6px 10px", borderRadius: 5, border: "1px solid #e0e0e0", fontSize: 12, marginTop: 4 }}
            />
          </div>
          <div style={{ flex: 1, minWidth: 200 }}>
            <label style={STYLE.label}>Image (16:9 recommandé)</label>
            <input
              type="file"
              accept="image/*"
              onChange={handleFileChange}
              style={{ width: "100%", fontSize: 10, marginTop: 4 }}
            />
          </div>
          <div style={{ minWidth: 140 }}>
            <label style={STYLE.label}>Musique</label>
            <select
              value={newMusicTrackId ?? ""}
              onChange={(e) => setNewMusicTrackId(e.target.value ? Number(e.target.value) : null)}
              style={{ width: "100%", padding: "6px 10px", borderRadius: 5, border: "1px solid #e0e0e0", fontSize: 12, marginTop: 4 }}
            >
              <option value="">Aucune</option>
              {musicTracks.map((t) => (
                <option key={t.id} value={t.id}>{t.name}</option>
              ))}
            </select>
          </div>
          <div style={{ minWidth: 120 }}>
            <label style={STYLE.label}>Rareté</label>
            <select
              value={newMois ? DU_MOIS : newRarity}
              onChange={(e) => {
                const duMois = e.target.value === DU_MOIS;
                const r = duMois ? "Peu Commune" : e.target.value;
                setNewRarity(r);
                setNewMois(duMois ? (moisLibres[0] ?? "") : "");
                setNewMaxPrints(duMois || r === "Commune" ? null : (DEFAULT_MAX_PRINTS[r] ?? null));
                if (duMois) setNewIsDefault(false);
              }}
              style={{ width: "100%", padding: "6px 10px", borderRadius: 5, border: "1px solid #e0e0e0", fontSize: 12, marginTop: 4 }}
            >
              {RARITIES.map((r) => <option key={r} value={r}>{getRarityLabel(r)}</option>)}
              <option value={DU_MOIS}>Plateau du mois (abonnement)</option>
            </select>
          </div>
          <div style={{ minWidth: 140 }}>
            <label style={STYLE.label}>Alliance</label>
            <select
              value={newAlliance}
              onChange={(e) => { setNewAlliance(e.target.value); setNewFaction(""); }}
              style={{ width: "100%", padding: "6px 10px", borderRadius: 5, border: "1px solid #e0e0e0", fontSize: 12, marginTop: 4 }}
            >
              <option value="">— Aucune (neutre) —</option>
              {ALLIANCE_IDS.map((f) => <option key={f} value={f}>{getAllianceDisplayName(f)} — {f}</option>)}
            </select>
          </div>
          <div style={{ minWidth: 140 }}>
            <label style={STYLE.label}>Faction</label>
            <select
              value={newFaction}
              onChange={(e) => setNewFaction(e.target.value)}
              disabled={!newAlliance}
              title="Un plateau de faction n'est utilisable que dans un deck de cette faction."
              style={{ width: "100%", padding: "6px 10px", borderRadius: 5, border: "1px solid #e0e0e0", fontSize: 12, marginTop: 4 }}
            >
              <option value="">{newAlliance ? "— Choisir une faction —" : "— Neutre (secours) —"}</option>
              {getAllFactionNames(newAlliance).map((c) => <option key={c} value={c}>{c}</option>)}
            </select>
          </div>
          {newMois && (
            <div style={{ minWidth: 220 }}>
              <label style={STYLE.label}>Mois de l&apos;édition</label>
              <select
                value={newMois}
                onChange={(e) => setNewMois(e.target.value)}
                title={AIDE_DU_MOIS}
                style={{ width: "100%", padding: "6px 10px", borderRadius: 5, border: "1px solid #e0e0e0", fontSize: 12, marginTop: 4 }}
              >
                <OptionsMois mois={moisLibres} editions={editions} cle="board_id" moisCourant={newMois} />
              </select>
            </div>
          )}
          {!newMois && newRarity !== "Commune" && (
            <div style={{ minWidth: 90 }}>
              <label style={STYLE.label}>Exemplaires</label>
              <input
                type="number"
                min={1}
                value={newMaxPrints ?? ""}
                onChange={(e) => setNewMaxPrints(e.target.value ? Number(e.target.value) : null)}
                style={{ width: "100%", padding: "6px 10px", borderRadius: 5, border: "1px solid #e0e0e0", fontSize: 12, marginTop: 4 }}
              />
            </div>
          )}
          {newRarity === "Commune" && (
            <div style={{ minWidth: 90, display: "flex", alignItems: "center", paddingTop: 18 }}>
              <label style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 10, color: "#333", cursor: "pointer" }}>
                <input
                  type="checkbox"
                  checked={newIsDefault}
                  onChange={(e) => setNewIsDefault(e.target.checked)}
                />
                Par défaut
              </label>
            </div>
          )}
          <button
            onClick={handleAdd}
            disabled={saving || !newName.trim() || !newImage}
            style={{ ...STYLE.button, marginTop: 18, opacity: saving || !newName.trim() || !newImage ? 0.5 : 1 }}
          >
            {saving ? "Envoi..." : "Ajouter"}
          </button>
        </div>
        {error && (
          <div style={{ marginTop: 12, padding: "8px 12px", borderRadius: 6, background: "#fde8e8", border: "1px solid #f5a3a3", color: "#e74c3c", fontSize: 11 }}>
            {error}
          </div>
        )}
        {newImagePreview && (
          <div style={{ marginTop: 12 }}>
            <img src={newImagePreview} alt="Aperçu" style={{ width: "100%", maxHeight: 200, objectFit: "cover", borderRadius: 6, border: "1px solid #e0e0e0" }} />
          </div>
        )}
      </div>

      {genMessage && (
        <div style={{ marginBottom: 14, padding: "8px 12px", borderRadius: 6, background: "#e8f4fd", border: "1px solid #b6daf5", color: "#1e5581", fontSize: 11 }}>
          {genMessage}
        </div>
      )}

      {/* Board list */}
      {(() => {
        // Factions proposés : ceux de l'alliance choisie, sinon ceux que portent
        // les plateaux (une faction en base reste proposé même sorti de la liste).
        const portes = boards.filter((x) => !filterAlliance || filterAlliance === SANS || x.alliance === filterAlliance).map((x) => x.faction).filter((c): c is string => !!c);
        const factions = [...new Set([...(filterAlliance && filterAlliance !== SANS ? getAllFactionNames(filterAlliance) : []), ...portes])].sort((x, y) => x.localeCompare(y, "fr"));
        const champ = { padding: "6px 10px", borderRadius: 5, border: "1px solid #e0e0e0", fontSize: 12 } as const;
        return (
          <div style={{ display: "flex", alignItems: "center", gap: 12, flexWrap: "wrap", margin: "0 0 12px" }}>
            <label style={{ display: "flex", alignItems: "center", gap: 6 }}>
              <span style={STYLE.label}>Alliance</span>
              <select value={filterAlliance} onChange={(e) => { setFilterAlliance(e.target.value); setFilterFaction(""); }} style={champ}>
                <option value="">Toutes</option>
                <option value={SANS}>— Sans alliance —</option>
                {ALLIANCE_IDS.map((f) => <option key={f} value={f} title={f}>{getAllianceDisplayName(f)}</option>)}
              </select>
            </label>
            <label style={{ display: "flex", alignItems: "center", gap: 6 }}>
              <span style={STYLE.label}>Faction</span>
              <select value={filterFaction} onChange={(e) => setFilterFaction(e.target.value)} disabled={filterAlliance === SANS} style={champ}>
                <option value="">Tous</option>
                <option value={SANS}>— Sans faction (à rattacher) —</option>
                {factions.map((c) => <option key={c} value={c}>{c}</option>)}
              </select>
            </label>
            <label style={{ display: "flex", alignItems: "center", gap: 6 }}>
              <span style={STYLE.label}>Rareté</span>
              <select value={filterRarity} onChange={(e) => setFilterRarity(e.target.value)} style={champ}>
                <option value="">Toutes</option>
                {RARITIES.map((r) => <option key={r} value={r}>{getRarityLabel(r)}</option>)}
                <option value={DU_MOIS}>Plateau du mois (abonnement)</option>
              </select>
            </label>
            <span style={{ fontSize: 12, color: "#666" }}>{boards.filter(visible).length} plateau(x) sur {boards.length}</span>
            {(filterAlliance || filterFaction || filterRarity) && (
              <button type="button" onClick={() => { setFilterAlliance(""); setFilterFaction(""); setFilterRarity(""); }} style={{ ...champ, background: "#fff", cursor: "pointer" }}>Effacer</button>
            )}
          </div>
        );
      })()}
      <label style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 12, color: "#333", margin: "0 0 12px" }}>
        <input type="checkbox" checked={onlyWithoutWide} onChange={(e) => setOnlyWithoutWide(e.target.checked)} />
        Seulement les plateaux sans version large ({boards.filter((b) => !b.image_url_wide).length} sur {boards.length})
      </label>
      <label style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 12, color: "#333", margin: "0 0 12px" }}>
        <input type="checkbox" checked={onlyWithoutTall} onChange={(e) => setOnlyWithoutTall(e.target.checked)} />
        Seulement les plateaux sans version iPad ({boards.filter((b) => !b.image_url_tall).length} sur {boards.length})
      </label>
      {boards.filter(visible).map((board) => (
        <div key={board.id} style={STYLE.card}>
          <div style={{ display: "flex", gap: 14, alignItems: "flex-start" }}>
            <div style={{ flexShrink: 0, width: 180 }}>
              <img
                src={board.image_url}
                alt={board.name}
                style={{ width: 180, height: 100, objectFit: "cover", borderRadius: 6, border: "1px solid #e0e0e0", opacity: replacingId === board.id ? 0.4 : 1 }}
              />
              <label style={{ display: "block", marginTop: 4, fontSize: 10, textAlign: "center", color: "#555", cursor: "pointer", textDecoration: "underline" }}>
                {replacingId === board.id ? "Envoi…" : "Changer l'image"}
                <input
                  type="file"
                  accept="image/*"
                  disabled={replacingId === board.id}
                  onChange={(e) => { handleReplaceImage(board, e.target.files?.[0]); e.target.value = ""; }}
                  style={{ display: "none" }}
                />
              </label>
            </div>
            <div style={{ flex: 1 }}>
              <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 8 }}>
                {/* Nom modifiable : enregistré en quittant le champ ou sur Entrée.
                    La clé le réinitialise quand le nom change en base. */}
                <input
                  key={board.name}
                  defaultValue={board.name}
                  aria-label="Nom du plateau"
                  title="Cliquez pour renommer"
                  onBlur={(e) => { handleRename(board, e.target.value); if (!e.target.value.trim()) e.target.value = board.name; }}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") e.currentTarget.blur();
                    if (e.key === "Escape") { e.currentTarget.value = board.name; e.currentTarget.blur(); }
                  }}
                  style={{ ...STYLE.title, margin: 0, flex: 1, minWidth: 120, padding: "2px 6px", border: "1px solid transparent", borderRadius: 4, background: "transparent" }}
                  onFocus={(e) => { e.currentTarget.style.borderColor = "#ccc"; e.currentTarget.style.background = "#fff"; }}
                  onBlurCapture={(e) => { e.currentTarget.style.borderColor = "transparent"; e.currentTarget.style.background = "transparent"; }}
                />
                <span style={{
                  ...STYLE.badge,
                  background: board.is_active ? "#e8f5e9" : "#fde8e8",
                  color: board.is_active ? "#2e7d32" : "#e74c3c",
                  border: `1px solid ${board.is_active ? "#a5d6a7" : "#f5a3a3"}`,
                }}>
                  {board.is_active ? "Actif" : "Inactif"}
                </span>
              </div>
              <p style={{ fontSize: 9, color: "#aaa", marginBottom: 6 }}>
                Ajouté le {new Date(board.created_at).toLocaleDateString("fr-FR")}
              </p>

              {/* Rarity + default + prints */}
              <div style={{ display: "flex", gap: 12, alignItems: "center", flexWrap: "wrap", marginBottom: 10, paddingBottom: 10, borderBottom: "1px solid #eee" }}>
                <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                  <span style={STYLE.label}>Rareté :</span>
                  <select
                    value={editionDe(board.id) ? DU_MOIS : (board.rarity ?? "Commune")}
                    disabled={!!editionDe(board.id)?.published_at}
                    title={editionDe(board.id)?.published_at ? "Édition publiée : elle ne se modifie plus" : undefined}
                    onChange={(e) => {
                      const newR = e.target.value;
                      if (newR === DU_MOIS) {
                        handleUpdateField(board, { subscription_month: moisLibres[0] ?? null });
                        return;
                      }
                      const mp = newR === "Commune" ? null : (board.max_prints ?? DEFAULT_MAX_PRINTS[newR] ?? null);
                      handleUpdateField(board, {
                        rarity: newR, max_prints: mp,
                        ...(newR !== "Commune" && board.is_default ? { is_default: false } : {}),
                        // Il quitte son édition en reprenant une rareté normale.
                        ...(editionDe(board.id) ? { subscription_month: null } : {}),
                      });
                    }}
                    style={{ padding: "3px 8px", borderRadius: 4, border: "1px solid #e0e0e0", fontSize: 11 }}
                  >
                    {RARITIES.map((r) => <option key={r} value={r}>{getRarityLabel(r)}</option>)}
                    <option value={DU_MOIS}>Plateau du mois (abonnement)</option>
                  </select>
                </div>
                {editionDe(board.id) && (
                  <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                    <span style={STYLE.label}>Mois :</span>
                    {editionDe(board.id)!.published_at ? (
                      <span style={{ fontSize: 11, fontWeight: 700, color: "#6b3fa0" }}>
                        {nomDuMois(editionDe(board.id)!.month)} (édition publiée)
                      </span>
                    ) : (
                      <select
                        value={editionDe(board.id)!.month}
                        onChange={(e) => handleUpdateField(board, { subscription_month: e.target.value })}
                        title={AIDE_DU_MOIS}
                        style={{ padding: "3px 8px", borderRadius: 4, border: "1px solid #e0e0e0", fontSize: 11 }}
                      >
                        <OptionsMois
                          mois={moisLibres} editions={editions} cle="board_id"
                          idCourant={board.id} moisCourant={editionDe(board.id)!.month}
                        />
                      </select>
                    )}
                  </div>
                )}
                <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                  <span style={STYLE.label}>Alliance :</span>
                  <select
                    value={board.alliance ?? ""}
                    // La faction est obligatoire dès qu'il y a une alliance : en
                    // changer pose d'office la première faction de la nouvelle,
                    // à corriger dans la liste voisine. « Aucune » = neutre.
                    onChange={(e) => handleUpdateField(board, { alliance: e.target.value || null, faction: e.target.value ? getAllFactionNames(e.target.value)[0] ?? null : null })}
                    style={{ padding: "3px 8px", borderRadius: 4, border: "1px solid #e0e0e0", fontSize: 11 }}
                  >
                    <option value="">— Aucune (neutre) —</option>
                    {/* Nom réel de l'alliance (id technique en infobulle). */}
                    {ALLIANCE_IDS.map((f) => (
                      <option key={f} value={f} title={f}>{getAllianceDisplayName(f)}</option>
                    ))}
                  </select>
                </div>
                {board.alliance && (
                  <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                    <span style={STYLE.label}>Faction :</span>
                    <select
                      value={board.faction ?? ""}
                      onChange={(e) => { if (e.target.value) handleUpdateField(board, { faction: e.target.value }); }}
                      title="Un plateau de faction n'est utilisable que dans un deck de cette faction."
                      style={{ padding: "3px 8px", borderRadius: 4, border: "1px solid #e0e0e0", fontSize: 11 }}
                    >
                      <option value="" disabled>— À rattacher —</option>
                      {/* La faction en base reste proposé même s'il a quitté la liste. */}
                      {[...new Set([...getAllFactionNames(board.alliance), ...(board.faction ? [board.faction] : [])])].map((c) => (
                        <option key={c} value={c}>{c}</option>
                      ))}
                    </select>
                  </div>
                )}
                {(board.rarity ?? "Commune") !== "Commune" && !editionDe(board.id) && (
                  <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                    <span style={STYLE.label}>Exemplaires :</span>
                    <input
                      type="number"
                      min={1}
                      value={board.max_prints ?? ""}
                      onChange={(e) => handleUpdateField(board, { max_prints: e.target.value ? Number(e.target.value) : null })}
                      style={{ width: 70, padding: "3px 8px", borderRadius: 4, border: "1px solid #e0e0e0", fontSize: 11 }}
                    />
                    <button
                      onClick={() => handleGeneratePrints(board)}
                      disabled={generatingId === board.id}
                      style={{ ...STYLE.button, background: "#1e88e5", padding: "3px 10px", opacity: generatingId === board.id ? 0.5 : 1 }}
                    >
                      {generatingId === board.id ? "..." : "Générer les exemplaires"}
                    </button>
                  </div>
                )}
                {(board.rarity ?? "Commune") === "Commune" && (
                  <label style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 10, color: "#333", cursor: "pointer" }}>
                    <input
                      type="checkbox"
                      checked={board.is_default}
                      onChange={(e) => handleUpdateField(board, { is_default: e.target.checked })}
                    />
                    Plateau par défaut
                  </label>
                )}
              </div>
              {(() => {
                const selectedPlaylistIds = (board.game_board_music_tracks ?? []).map((r) => r.track_id);
                const boardTracks = musicTracks.filter((t) => t.category === "board");
                const unselected = boardTracks.filter((t) => !selectedPlaylistIds.includes(t.id));
                const updatePlaylist = async (ids: number[]) => {
                  await fetch("/api/boards", {
                    method: "PUT",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({ id: board.id, music_track_ids: ids }),
                  });
                  await loadBoards();
                };
                return (
                  <div style={{ marginBottom: 10 }}>
                    <div style={{ display: "flex", alignItems: "flex-start", gap: 6, marginBottom: 6 }}>
                      <span style={{ ...STYLE.label, marginTop: 4, minWidth: 54 }}>Plateau :</span>
                      <div style={{ flex: 1, display: "flex", flexWrap: "wrap", gap: 4, alignItems: "center" }}>
                        {selectedPlaylistIds.length === 0 && (
                          <span style={{ fontSize: 10, color: "#bbb", fontStyle: "italic" }}>Aucune musique</span>
                        )}
                        {selectedPlaylistIds.map((tid) => {
                          const track = musicTracks.find((t) => t.id === tid);
                          return (
                            <span
                              key={tid}
                              style={{
                                display: "inline-flex", alignItems: "center", gap: 4,
                                padding: "2px 4px 2px 8px", borderRadius: 10,
                                background: "#eef4ff", border: "1px solid #c7dbff", fontSize: 10,
                              }}
                            >
                              {track?.name ?? `#${tid}`}
                              <button
                                onClick={() => updatePlaylist(selectedPlaylistIds.filter((x) => x !== tid))}
                                title="Retirer"
                                style={{ border: "none", background: "transparent", color: "#6b89c2", cursor: "pointer", fontSize: 11, lineHeight: 1, padding: "0 2px" }}
                              >×</button>
                            </span>
                          );
                        })}
                        {unselected.length > 0 && (
                          <select
                            value=""
                            onChange={(e) => {
                              if (!e.target.value) return;
                              updatePlaylist([...selectedPlaylistIds, Number(e.target.value)]);
                            }}
                            style={{ padding: "2px 6px", borderRadius: 4, border: "1px dashed #c0c0c0", fontSize: 10, background: "#fafafa" }}
                          >
                            <option value="">+ Ajouter…</option>
                            {unselected.map((t) => (
                              <option key={t.id} value={t.id}>{t.name}</option>
                            ))}
                          </select>
                        )}
                      </div>
                    </div>
                    <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: "6px 12px" }}>
                      {([
                        { key: "tense_track_id", label: "Tension", category: "tense" },
                        { key: "victory_track_id", label: "Victoire", category: "victory" },
                        { key: "defeat_track_id", label: "Défaite", category: "defeat" },
                      ] as const).map(({ key, label, category }) => (
                        <div key={key} style={{ display: "flex", alignItems: "center", gap: 6 }}>
                          <span style={{ ...STYLE.label, marginTop: 0, minWidth: 50 }}>{label} :</span>
                          <select
                            value={board[key] ?? ""}
                            onChange={async (e) => {
                              const value = e.target.value ? Number(e.target.value) : null;
                              await fetch("/api/boards", {
                                method: "PUT",
                                headers: { "Content-Type": "application/json" },
                                body: JSON.stringify({ id: board.id, [key]: value }),
                              });
                              await loadBoards();
                            }}
                            style={{ flex: 1, padding: "3px 8px", borderRadius: 4, border: "1px solid #e0e0e0", fontSize: 11 }}
                          >
                            <option value="">Aucune</option>
                            {musicTracks.filter((t) => t.category === category).map((t) => (
                              <option key={t.id} value={t.id}>{t.name}</option>
                            ))}
                          </select>
                        </div>
                      ))}
                    </div>
                  </div>
                );
              })()}
              <div style={{ display: "flex", gap: 8 }}>
                <button
                  onClick={() => handleToggleActive(board)}
                  style={{
                    ...STYLE.button,
                    background: board.is_active ? "#fde8e8" : "#e8f5e9",
                    color: board.is_active ? "#e74c3c" : "#2e7d32",
                  }}
                >
                  {board.is_active ? "Désactiver" : "Activer"}
                </button>
                <button
                  onClick={() => handleDelete(board)}
                  style={{ ...STYLE.button, background: "#e74c3c" }}
                >
                  Supprimer
                </button>
              </div>
            </div>
          </div>

          {/* Version large (21:9) : couvre le terrain élargi des écrans
              ultra-larges, et c'est elle que le jeu affiche dès qu'elle existe.
              « Étendre » : le centre est l'illustration d'origine, intacte,
              seuls les côtés sont générés — la définition reste celle de
              l'original. « Redessiner en 4K » : tout est repeint en haute
              définition. À valider à l'œil avant usage. */}
          <div style={{ marginTop: 14, paddingTop: 12, borderTop: "1px solid #eee" }}>
            <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap", marginBottom: 8 }}>
              <span style={STYLE.title as React.CSSProperties}>Version large (21:9)</span>
              <span style={{
                ...STYLE.badge,
                background: board.image_url_wide ? "#e8f5e9" : "#f3f3f3",
                color: board.image_url_wide ? "#2e7d32" : "#777",
                border: `1px solid ${board.image_url_wide ? "#a5d6a7" : "#ddd"}`,
              }}>
                {board.image_url_wide ? "Validée" : "Aucune"}
              </span>
              <button
                onClick={() => handleExtendWide(board)}
                disabled={wideBusy !== null}
                style={{ ...STYLE.button, opacity: wideBusy !== null ? 0.5 : 1 }}
              >
                {wideBusy === board.id ? "Génération… (jusqu'à deux minutes)" : wideDrafts[board.id] ? "Refaire" : board.image_url_wide ? "Régénérer" : "Étendre"}
              </button>
              <button
                onClick={() => handleExtendWide(board, "redessiner")}
                disabled={wideBusy !== null}
                title="Tout est repeint en haute définition, centre compris : plus net qu'un petit original, mais ce n'est plus exactement le même dessin."
                style={{ ...STYLE.button, background: "#6c3483", opacity: wideBusy !== null ? 0.5 : 1 }}
              >
                Redessiner en 4K
              </button>
              {wideDrafts[board.id] && (
                <button onClick={() => handleValidateWide(board)} disabled={wideBusy !== null} style={{ ...STYLE.button, background: "#2e7d32" }}>
                  Valider ce brouillon
                </button>
              )}
              {wideDrafts[board.id] && (
                <button
                  onClick={() => setWideDrafts((d) => { const { [board.id]: _jete, ...reste } = d; void _jete; return reste; })}
                  disabled={wideBusy !== null}
                  style={{ ...STYLE.button, background: "#888" }}
                >
                  Jeter le brouillon
                </button>
              )}
              {board.image_url_wide && (
                <button onClick={() => handleRemoveWide(board)} disabled={wideBusy !== null} style={{ ...STYLE.button, background: "#e74c3c" }}>
                  Retirer
                </button>
              )}
            </div>
            {wideMessage?.id === board.id && (
              <p role="alert" style={{ fontSize: 12, color: "#c0392b", margin: "0 0 8px" }}>{wideMessage.text}</p>
            )}
            {(wideDrafts[board.id] || board.image_url_wide) && (
              <div style={{ display: "grid", gap: 8 }}>
                {wideDrafts[board.id] && (
                  <figure style={{ margin: 0 }}>
                    <figcaption style={{ fontSize: 11, color: "#b7950b", marginBottom: 4 }}>
                      Brouillon — non utilisé en partie. Regardez les deux raccords, à gauche et à droite du centre.
                    </figcaption>
                    <a href={wideDrafts[board.id]} target="_blank" rel="noreferrer" title="Ouvrir en grand">
                      <img src={wideDrafts[board.id]} alt={`Brouillon large de ${board.name}`} style={{ width: "100%", maxWidth: 900, aspectRatio: "21 / 9", objectFit: "cover", borderRadius: 6, border: "2px dashed #d4ac0d" }} />
                    </a>
                    <a
                      href={`/card-lab/plateau?image=${encodeURIComponent(board.image_url)}&large=${encodeURIComponent(wideDrafts[board.id])}`}
                      target="_blank" rel="noreferrer" style={{ fontSize: 11, color: "#2471a3" }}
                    >
                      Voir sur le plateau (banc d&apos;essai, en local)
                    </a>
                  </figure>
                )}
                {board.image_url_wide && (
                  <figure style={{ margin: 0 }}>
                    <figcaption style={{ fontSize: 11, color: "#2e7d32", marginBottom: 4 }}>Version validée, utilisée en partie.</figcaption>
                    <a href={board.image_url_wide} target="_blank" rel="noreferrer" title="Ouvrir en grand">
                      <img src={board.image_url_wide} alt={`Version large de ${board.name}`} style={{ width: "100%", maxWidth: 900, aspectRatio: "21 / 9", objectFit: "cover", borderRadius: 6, border: "1px solid #a5d6a7" }} />
                    </a>
                  </figure>
                )}
              </div>
            )}
          </div>

          {/* Version iPad (4:3) : couvre les bandes du haut et du bas sur un
              écran plus haut que le 16:9. La bande centrale est l'illustration
              d'origine, intacte ; seuls le haut et le bas sont générés. Les
              plateaux créés par la forge la reçoivent d'office. */}
          <div style={{ marginTop: 14, paddingTop: 12, borderTop: "1px solid #eee" }}>
            <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap", marginBottom: 8 }}>
              <span style={STYLE.title as React.CSSProperties}>Version iPad (4:3)</span>
              <span style={{
                ...STYLE.badge,
                background: board.image_url_tall ? "#e8f5e9" : "#f3f3f3",
                color: board.image_url_tall ? "#2e7d32" : "#777",
                border: `1px solid ${board.image_url_tall ? "#a5d6a7" : "#ddd"}`,
              }}>
                {board.image_url_tall ? "Validée" : "Aucune"}
              </span>
              <button
                onClick={() => handleGenerateTall(board)}
                disabled={tallBusy !== null}
                style={{ ...STYLE.button, opacity: tallBusy !== null ? 0.5 : 1 }}
              >
                {tallBusy === board.id ? "Génération… (jusqu'à deux minutes)" : tallDrafts[board.id] ? "Refaire" : board.image_url_tall ? "Régénérer" : "Générer"}
              </button>
              {tallDrafts[board.id] && (
                <button onClick={() => handleValidateTall(board)} disabled={tallBusy !== null} style={{ ...STYLE.button, background: "#2e7d32" }}>
                  Valider ce brouillon
                </button>
              )}
              {tallDrafts[board.id] && (
                <button
                  onClick={() => setTallDrafts((d) => { const { [board.id]: _jete, ...reste } = d; void _jete; return reste; })}
                  disabled={tallBusy !== null}
                  style={{ ...STYLE.button, background: "#888" }}
                >
                  Jeter le brouillon
                </button>
              )}
              {board.image_url_tall && (
                <button onClick={() => handleRemoveTall(board)} disabled={tallBusy !== null} style={{ ...STYLE.button, background: "#e74c3c" }}>
                  Retirer
                </button>
              )}
            </div>
            {tallMessage?.id === board.id && (
              <p role="alert" style={{ fontSize: 12, color: "#c0392b", margin: "0 0 8px" }}>{tallMessage.text}</p>
            )}
            {(tallDrafts[board.id] || board.image_url_tall) && (
              <div style={{ display: "flex", gap: 12, flexWrap: "wrap", alignItems: "flex-start" }}>
                {tallDrafts[board.id] && (
                  <figure style={{ margin: 0 }}>
                    <figcaption style={{ fontSize: 11, color: "#b7950b", marginBottom: 4 }}>
                      Brouillon — non utilisé en partie. Regardez les deux raccords, au-dessus et au-dessous du centre.
                    </figcaption>
                    <a href={tallDrafts[board.id]} target="_blank" rel="noreferrer" title="Ouvrir en grand">
                      <img src={tallDrafts[board.id]} alt={`Brouillon iPad de ${board.name}`} style={{ width: "100%", maxWidth: 440, aspectRatio: "4 / 3", objectFit: "cover", borderRadius: 6, border: "2px dashed #d4ac0d" }} />
                    </a>
                    <a
                      href={`/card-lab/plateau?image=${encodeURIComponent(board.image_url)}&haute=${encodeURIComponent(tallDrafts[board.id])}`}
                      target="_blank" rel="noreferrer" style={{ fontSize: 11, color: "#2471a3", display: "block" }}
                    >
                      Voir sur le plateau (banc d&apos;essai, en local)
                    </a>
                  </figure>
                )}
                {board.image_url_tall && (
                  <figure style={{ margin: 0 }}>
                    <figcaption style={{ fontSize: 11, color: "#2e7d32", marginBottom: 4 }}>Version validée, utilisée en partie.</figcaption>
                    <a href={board.image_url_tall} target="_blank" rel="noreferrer" title="Ouvrir en grand">
                      <img src={board.image_url_tall} alt={`Version iPad de ${board.name}`} style={{ width: "100%", maxWidth: 440, aspectRatio: "4 / 3", objectFit: "cover", borderRadius: 6, border: "1px solid #a5d6a7" }} />
                    </a>
                  </figure>
                )}
              </div>
            )}
          </div>
        </div>
      ))}

      {boards.length === 0 && (
        <div style={STYLE.card}>
          <p style={{ fontSize: 11, color: "#aaa", textAlign: "center" }}>
            Aucun plateau. Ajoutez-en un ci-dessus.
          </p>
        </div>
      )}
    </div>
  );
}
