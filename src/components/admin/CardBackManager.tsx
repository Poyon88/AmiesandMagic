"use client";

import { useState, useEffect, useCallback } from "react";
import Link from "next/link";
import { ALLIANCES, getAllFactionNames, getAllianceDisplayName, getRarityLabel } from "@/lib/card-engine/constants";
import { AIDE_DU_MOIS, DU_MOIS, OptionsMois, nomDuMois, useEditions } from "@/components/admin/editionDuMois";

interface CardBack {
  id: number;
  name: string;
  image_url: string;
  is_active: boolean;
  rarity: string | null;
  max_prints: number | null;
  is_default: boolean;
  alliance: string | null;
  /** Faction du dos : réservé aux decks de cette faction. Sans alliance ni faction = neutre de secours. */
  faction?: string | null;
  created_at: string;
}

const RARITIES = ["Commune", "Peu Commune", "Rare", "Épique", "Légendaire"];
const ALLIANCE_IDS = Object.keys(ALLIANCES);
/** Valeur de filtre « sans alliance » / « sans faction » (dos ouverts à tous). */
const SANS = "__sans__";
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

/** Redimensionne une image importée et la rend en WebP. On monte à 1600 px
 *  pour que le dos reste net en main, même sur un écran à 2× DPR. */
function preparerImage(file: File): Promise<{ base64: string; mimeType: string; dataUrl: string }> {
  return new Promise((resolve, reject) => {
    const img = new window.Image();
    img.onload = () => {
      const MAX_DIM = 1600;
      let { width, height } = img;
      if (width > MAX_DIM || height > MAX_DIM) {
        const ratio = Math.min(MAX_DIM / width, MAX_DIM / height);
        width = Math.round(width * ratio);
        height = Math.round(height * ratio);
      }
      const canvas = document.createElement("canvas");
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext("2d")!;
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = "high";
      ctx.drawImage(img, 0, 0, width, height);
      const dataUrl = canvas.toDataURL("image/webp", 0.95);
      resolve({ base64: dataUrl.split(",")[1], mimeType: "image/webp", dataUrl });
    };
    img.onerror = () => reject(new Error("Image illisible"));
    img.src = URL.createObjectURL(file);
  });
}

export default function CardBackManager() {
  const [cardBacks, setCardBacks] = useState<CardBack[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [newName, setNewName] = useState("");
  const [newImage, setNewImage] = useState<{ base64: string; mimeType: string } | null>(null);
  const [newImagePreview, setNewImagePreview] = useState<string | null>(null);
  const [newRarity, setNewRarity] = useState<string>("Commune");
  const [newAlliance, setNewAlliance] = useState<string>("");
  const [newFaction, setNewFaction] = useState<string>("");
  const [replacingId, setReplacingId] = useState<number | null>(null);
  const [newMaxPrints, setNewMaxPrints] = useState<number | null>(null);
  const [newIsDefault, setNewIsDefault] = useState(false);
  // « Du mois » (abonnement) : mois de l'édition, ou "" pour un élément normal.
  const [newMois, setNewMois] = useState<string>("");
  const { editions, reload: loadEditions, editionDe, moisLibres } = useEditions("card_back_id");
  const [error, setError] = useState<string | null>(null);
  const [generatingId, setGeneratingId] = useState<number | null>(null);
  const [genMessage, setGenMessage] = useState<string | null>(null);
  // Filtres de la liste ("" = tout).
  const [filtreAlliance, setFiltreAlliance] = useState<string>("");
  const [filtreFaction, setFiltreFaction] = useState<string>("");
  const [filtreRarete, setFiltreRarete] = useState<string>("");

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/card-backs");
      const data = await res.json();
      setCardBacks(Array.isArray(data) ? data : []);
    } catch (err) {
      console.error("Erreur chargement dos:", err);
    }
    setLoading(false);
  }, []);

  useEffect(() => { load(); }, [load]);

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const image = await preparerImage(file);
    setNewImage({ base64: image.base64, mimeType: image.mimeType });
    setNewImagePreview(image.dataUrl);
  };

  /** Remplace l'image d'un dos existant. */
  const handleReplaceImage = async (cb: CardBack, file: File | undefined) => {
    if (!file) return;
    setReplacingId(cb.id);
    try {
      const image = await preparerImage(file);
      await handleUpdateField(cb, { imageBase64: image.base64, imageMimeType: image.mimeType });
    } finally {
      setReplacingId(null);
    }
  };

  /** Enregistre le nom saisi, s'il a changé et n'est pas vide. */
  const handleRename = (cb: CardBack, valeur: string) => {
    const nom = valeur.trim();
    if (nom && nom !== cb.name) handleUpdateField(cb, { name: nom });
  };

  const handleAdd = async () => {
    if (!newName.trim() || !newImage) return;
    // UNE FACTION, ET ELLE SEULE : sans alliance ni faction, c'est le dos
    // neutre de secours ; avec une alliance, la faction est obligatoire.
    if (newAlliance && !newFaction) {
      setError("Un dos doit appartenir à une faction. Laissez l'alliance vide pour un dos neutre de secours.");
      return;
    }
    if (newMois && !newFaction) {
      setError("Un dos du mois doit avoir une faction : il est réservé aux decks de cette faction.");
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const effectiveMaxPrints = newRarity === "Commune"
        ? null
        : (newMaxPrints ?? DEFAULT_MAX_PRINTS[newRarity] ?? null);
      const res = await fetch("/api/card-backs", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: newName.trim(),
          imageBase64: newImage.base64,
          imageMimeType: newImage.mimeType,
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
      setNewRarity("Commune");
      setNewAlliance("");
      setNewFaction("");
      setNewMaxPrints(null);
      setNewIsDefault(false);
      setNewMois("");
      await Promise.all([load(), loadEditions()]);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Erreur réseau");
    }
    setSaving(false);
  };

  const handleUpdateField = async (cb: CardBack, updates: Record<string, unknown>) => {
    try {
      const res = await fetch("/api/card-backs", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: cb.id, ...updates }),
      });
      // Un refus (édition publiée, alliance différente…) doit se voir : sans
      // cela le sélecteur reviendrait à sa valeur sans explication.
      setError(res.ok ? null : ((await res.json().catch(() => null))?.error ?? `Erreur ${res.status}`));
      await Promise.all([load(), loadEditions()]);
    } catch (err) {
      console.error("Erreur update:", err);
    }
  };

  const handleToggleActive = (cb: CardBack) => handleUpdateField(cb, { is_active: !cb.is_active });

  const handleDelete = async (cb: CardBack) => {
    if (!confirm(`Supprimer le dos "${cb.name}" ?`)) return;
    try {
      await fetch("/api/card-backs", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: cb.id }),
      });
      await load();
    } catch (err) {
      console.error("Erreur suppression:", err);
    }
  };

  const handleGeneratePrints = async (cb: CardBack) => {
    if (!cb.rarity || cb.rarity === "Commune") return;
    if (!confirm(`Générer les exemplaires manquants pour "${cb.name}" ?`)) return;
    setGeneratingId(cb.id);
    setGenMessage(null);
    try {
      const res = await fetch("/api/card-back-prints/generate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ cardBackId: cb.id }),
      });
      const data = await res.json();
      if (!res.ok) {
        setGenMessage(`Erreur: ${data.error ?? res.status}`);
      } else {
        setGenMessage(`${data.generated}/${data.total} exemplaire(s) créé(s) pour "${cb.name}"`);
      }
    } catch (err) {
      setGenMessage(err instanceof Error ? err.message : "Erreur réseau");
    }
    setGeneratingId(null);
  };

  if (loading) {
    return (
      <div style={{ padding: 40, textAlign: "center", color: "#888", fontFamily: "'Cinzel',serif" }}>
        Chargement...
      </div>
    );
  }

  // Factions proposés au filtre : ceux de l'alliance filtrée, sinon tous, plus
  // ceux portés par un dos mais sortis des listes.
  const alliancesDuFiltre = filtreAlliance && filtreAlliance !== SANS ? [filtreAlliance] : ALLIANCE_IDS;
  const factionsDuFiltre = filtreAlliance === SANS ? [] : [...new Set([
    ...alliancesDuFiltre.flatMap((f) => getAllFactionNames(f)),
    ...cardBacks.filter((cb) => cb.faction && (!filtreAlliance || cb.alliance === filtreAlliance)).map((cb) => cb.faction!),
  ])].sort((a, b) => a.localeCompare(b, "fr"));

  const dosFiltres = cardBacks.filter((cb) => {
    if (filtreAlliance && (filtreAlliance === SANS ? !!cb.alliance : cb.alliance !== filtreAlliance)) return false;
    if (filtreFaction && (filtreFaction === SANS ? !!cb.faction : cb.faction !== filtreFaction)) return false;
    if (filtreRarete) {
      const duMois = !!editionDe(cb.id);
      if (filtreRarete === DU_MOIS ? !duMois : (duMois || (cb.rarity ?? "Commune") !== filtreRarete)) return false;
    }
    return true;
  });
  const filtreActif = !!(filtreAlliance || filtreFaction || filtreRarete);
  const styleFiltre: React.CSSProperties = { width: "100%", padding: "6px 10px", borderRadius: 5, border: "1px solid #e0e0e0", fontSize: 12, marginTop: 4 };

  return (
    <div style={{ maxWidth: 700, margin: "0 auto", padding: "30px 20px" }}>
      <div style={{ display: "flex", alignItems: "center", gap: 16, marginBottom: 24 }}>
        <Link href="/" style={{
          padding: "5px 12px", borderRadius: 6, cursor: "pointer",
          background: "transparent", border: "1px solid #ddd", color: "#888",
          fontFamily: "'Cinzel',serif", fontSize: 9, fontWeight: 700, letterSpacing: 0.8,
          textDecoration: "none", display: "flex", alignItems: "center", gap: 4,
        }}>← Menu</Link>
        <h1 style={{ fontSize: 18, fontFamily: "'Cinzel',serif", fontWeight: 700, color: "#333", letterSpacing: 1, margin: 0 }}>
          Gestion des Dos de cartes
        </h1>
      </div>

      {/* Add new card back */}
      <div style={{ ...STYLE.card, marginBottom: 24 }}>
        <h2 style={STYLE.title}>Ajouter un dos</h2>
        <div style={{ display: "flex", gap: 12, alignItems: "flex-start", flexWrap: "wrap" }}>
          <div style={{ flex: 1, minWidth: 200 }}>
            <label style={STYLE.label}>Nom</label>
            <input
              type="text"
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              placeholder="Ex: Dos royal"
              style={{ width: "100%", padding: "6px 10px", borderRadius: 5, border: "1px solid #e0e0e0", fontSize: 12, marginTop: 4 }}
            />
          </div>
          <div style={{ flex: 1, minWidth: 200 }}>
            <label style={STYLE.label}>Image (ratio carte recommandé)</label>
            <input
              type="file"
              accept="image/*"
              onChange={handleFileChange}
              style={{ width: "100%", fontSize: 10, marginTop: 4 }}
            />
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
              <option value={DU_MOIS}>Dos du mois (abonnement)</option>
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
              title="Un dos de faction n'est utilisable que dans un deck de cette faction."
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
                <OptionsMois mois={moisLibres} editions={editions} cle="card_back_id" moisCourant={newMois} />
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
          <div style={{ marginTop: 12, display: "flex", justifyContent: "center" }}>
            <img src={newImagePreview} alt="Aperçu" style={{ maxWidth: 140, maxHeight: 200, objectFit: "cover", borderRadius: 6, border: "1px solid #e0e0e0" }} />
          </div>
        )}
      </div>

      {genMessage && (
        <div style={{ marginBottom: 14, padding: "8px 12px", borderRadius: 6, background: "#e8f4fd", border: "1px solid #b6daf5", color: "#1e5581", fontSize: 11 }}>
          {genMessage}
        </div>
      )}

      {/* Filtres de la liste */}
      {cardBacks.length > 0 && (
        <div style={STYLE.card}>
          <div style={{ display: "flex", gap: 12, alignItems: "flex-end", flexWrap: "wrap" }}>
            <div style={{ flex: 1, minWidth: 150 }}>
              <label style={STYLE.label}>Filtrer par alliance</label>
              <select
                value={filtreAlliance}
                onChange={(e) => { setFiltreAlliance(e.target.value); setFiltreFaction(""); }}
                style={styleFiltre}
              >
                <option value="">Toutes</option>
                <option value={SANS}>— Sans alliance —</option>
                {ALLIANCE_IDS.map((f) => <option key={f} value={f} title={f}>{getAllianceDisplayName(f)}</option>)}
              </select>
            </div>
            <div style={{ flex: 1, minWidth: 150 }}>
              <label style={STYLE.label}>Faction</label>
              <select
                value={filtreFaction}
                onChange={(e) => setFiltreFaction(e.target.value)}
                disabled={filtreAlliance === SANS}
                style={styleFiltre}
              >
                <option value="">Tous</option>
                <option value={SANS}>— Sans faction —</option>
                {factionsDuFiltre.map((c) => <option key={c} value={c}>{c}</option>)}
              </select>
            </div>
            <div style={{ flex: 1, minWidth: 150 }}>
              <label style={STYLE.label}>Rareté</label>
              <select
                value={filtreRarete}
                onChange={(e) => setFiltreRarete(e.target.value)}
                style={styleFiltre}
              >
                <option value="">Toutes</option>
                {RARITIES.map((r) => <option key={r} value={r}>{getRarityLabel(r)}</option>)}
                <option value={DU_MOIS}>Dos du mois (abonnement)</option>
              </select>
            </div>
            <div style={{ display: "flex", alignItems: "center", gap: 10, paddingBottom: 4 }}>
              <span style={{ fontSize: 11, color: "#666" }}>
                {filtreActif ? `${dosFiltres.length} / ${cardBacks.length} dos` : `${cardBacks.length} dos`}
              </span>
              {filtreActif && (
                <button
                  onClick={() => { setFiltreAlliance(""); setFiltreFaction(""); setFiltreRarete(""); }}
                  style={{ ...STYLE.button, background: "transparent", color: "#555", border: "1px solid #ccc", padding: "5px 12px" }}
                >
                  Réinitialiser
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Card back list */}
      {dosFiltres.map((cb) => (
        <div key={cb.id} style={STYLE.card}>
          <div style={{ display: "flex", gap: 14, alignItems: "flex-start" }}>
            <div style={{ flexShrink: 0, width: 90 }}>
              <img
                src={cb.image_url}
                alt={cb.name}
                style={{ width: 90, height: 126, objectFit: "cover", borderRadius: 6, border: "1px solid #e0e0e0", opacity: replacingId === cb.id ? 0.4 : 1 }}
              />
              <label style={{ display: "block", marginTop: 4, fontSize: 10, textAlign: "center", color: "#555", cursor: "pointer", textDecoration: "underline" }}>
                {replacingId === cb.id ? "Envoi…" : "Changer l'image"}
                <input
                  type="file"
                  accept="image/*"
                  disabled={replacingId === cb.id}
                  onChange={(e) => { handleReplaceImage(cb, e.target.files?.[0]); e.target.value = ""; }}
                  style={{ display: "none" }}
                />
              </label>
            </div>
            <div style={{ flex: 1 }}>
              <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 8 }}>
                {/* Nom modifiable : enregistré en quittant le champ ou sur Entrée.
                    La clé le réinitialise quand le nom change en base. */}
                <input
                  key={cb.name}
                  defaultValue={cb.name}
                  aria-label="Nom du dos"
                  title="Cliquez pour renommer"
                  onBlur={(e) => { handleRename(cb, e.target.value); if (!e.target.value.trim()) e.target.value = cb.name; }}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") e.currentTarget.blur();
                    if (e.key === "Escape") { e.currentTarget.value = cb.name; e.currentTarget.blur(); }
                  }}
                  style={{ ...STYLE.title, margin: 0, flex: 1, minWidth: 120, padding: "2px 6px", border: "1px solid transparent", borderRadius: 4, background: "transparent" }}
                  onFocus={(e) => { e.currentTarget.style.borderColor = "#ccc"; e.currentTarget.style.background = "#fff"; }}
                  onBlurCapture={(e) => { e.currentTarget.style.borderColor = "transparent"; e.currentTarget.style.background = "transparent"; }}
                />
                <span style={{
                  ...STYLE.badge,
                  background: cb.is_active ? "#e8f5e9" : "#fde8e8",
                  color: cb.is_active ? "#2e7d32" : "#e74c3c",
                  border: `1px solid ${cb.is_active ? "#a5d6a7" : "#f5a3a3"}`,
                }}>
                  {cb.is_active ? "Actif" : "Inactif"}
                </span>
              </div>
              <p style={{ fontSize: 9, color: "#aaa", marginBottom: 6 }}>
                Ajouté le {new Date(cb.created_at).toLocaleDateString("fr-FR")}
              </p>

              {/* Rarity + default + prints */}
              <div style={{ display: "flex", gap: 12, alignItems: "center", flexWrap: "wrap", marginBottom: 10, paddingBottom: 10, borderBottom: "1px solid #eee" }}>
                <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                  <span style={STYLE.label}>Rareté :</span>
                  <select
                    value={editionDe(cb.id) ? DU_MOIS : (cb.rarity ?? "Commune")}
                    disabled={!!editionDe(cb.id)?.published_at}
                    title={editionDe(cb.id)?.published_at ? "Édition publiée : elle ne se modifie plus" : undefined}
                    onChange={(e) => {
                      const newR = e.target.value;
                      if (newR === DU_MOIS) {
                        handleUpdateField(cb, { subscription_month: moisLibres[0] ?? null });
                        return;
                      }
                      const mp = newR === "Commune" ? null : (cb.max_prints ?? DEFAULT_MAX_PRINTS[newR] ?? null);
                      handleUpdateField(cb, {
                        rarity: newR, max_prints: mp,
                        ...(newR !== "Commune" && cb.is_default ? { is_default: false } : {}),
                        // Il quitte son édition en reprenant une rareté normale.
                        ...(editionDe(cb.id) ? { subscription_month: null } : {}),
                      });
                    }}
                    style={{ padding: "3px 8px", borderRadius: 4, border: "1px solid #e0e0e0", fontSize: 11 }}
                  >
                    {RARITIES.map((r) => <option key={r} value={r}>{getRarityLabel(r)}</option>)}
                    <option value={DU_MOIS}>Dos du mois (abonnement)</option>
                  </select>
                </div>
                {editionDe(cb.id) && (
                  <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                    <span style={STYLE.label}>Mois :</span>
                    {editionDe(cb.id)!.published_at ? (
                      <span style={{ fontSize: 11, fontWeight: 700, color: "#6b3fa0" }}>
                        {nomDuMois(editionDe(cb.id)!.month)} (édition publiée)
                      </span>
                    ) : (
                      <select
                        value={editionDe(cb.id)!.month}
                        onChange={(e) => handleUpdateField(cb, { subscription_month: e.target.value })}
                        title={AIDE_DU_MOIS}
                        style={{ padding: "3px 8px", borderRadius: 4, border: "1px solid #e0e0e0", fontSize: 11 }}
                      >
                        <OptionsMois
                          mois={moisLibres} editions={editions} cle="card_back_id"
                          idCourant={cb.id} moisCourant={editionDe(cb.id)!.month}
                        />
                      </select>
                    )}
                  </div>
                )}
                <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                  <span style={STYLE.label}>Alliance :</span>
                  <select
                    value={cb.alliance ?? ""}
                    // La faction est obligatoire dès qu'il y a une alliance : en
                    // changer pose d'office la première faction de la nouvelle,
                    // à corriger dans la liste voisine. « Aucune » = neutre.
                    onChange={(e) => handleUpdateField(cb, { alliance: e.target.value || null, faction: e.target.value ? getAllFactionNames(e.target.value)[0] ?? null : null })}
                    style={{ padding: "3px 8px", borderRadius: 4, border: "1px solid #e0e0e0", fontSize: 11 }}
                  >
                    <option value="">— Aucune (neutre) —</option>
                    {/* Nom réel de l'alliance (l'id technique reste en infobulle
                        pour l'admin) — le formulaire d'ajout plus haut le fait
                        déjà, seule cette liste affichait encore l'id brut. */}
                    {ALLIANCE_IDS.map((f) => (
                      <option key={f} value={f} title={f}>{getAllianceDisplayName(f)}</option>
                    ))}
                  </select>
                </div>
                {cb.alliance && (
                  <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                    <span style={STYLE.label}>Faction :</span>
                    <select
                      value={cb.faction ?? ""}
                      onChange={(e) => { if (e.target.value) handleUpdateField(cb, { faction: e.target.value }); }}
                      title="Un dos de faction n'est utilisable que dans un deck de cette faction."
                      style={{ padding: "3px 8px", borderRadius: 4, border: "1px solid #e0e0e0", fontSize: 11 }}
                    >
                      <option value="" disabled>— À rattacher —</option>
                      {/* La faction en base reste proposé même s'il a quitté la liste. */}
                      {[...new Set([...getAllFactionNames(cb.alliance), ...(cb.faction ? [cb.faction] : [])])].map((c) => (
                        <option key={c} value={c}>{c}</option>
                      ))}
                    </select>
                  </div>
                )}
                {(cb.rarity ?? "Commune") !== "Commune" && !editionDe(cb.id) && (
                  <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                    <span style={STYLE.label}>Exemplaires :</span>
                    <input
                      type="number"
                      min={1}
                      value={cb.max_prints ?? ""}
                      onChange={(e) => handleUpdateField(cb, { max_prints: e.target.value ? Number(e.target.value) : null })}
                      style={{ width: 70, padding: "3px 8px", borderRadius: 4, border: "1px solid #e0e0e0", fontSize: 11 }}
                    />
                    <button
                      onClick={() => handleGeneratePrints(cb)}
                      disabled={generatingId === cb.id}
                      style={{ ...STYLE.button, background: "#1e88e5", padding: "3px 10px", opacity: generatingId === cb.id ? 0.5 : 1 }}
                    >
                      {generatingId === cb.id ? "..." : "Générer les exemplaires"}
                    </button>
                  </div>
                )}
                {(cb.rarity ?? "Commune") === "Commune" && (
                  <label style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 10, color: "#333", cursor: "pointer" }}>
                    <input
                      type="checkbox"
                      checked={cb.is_default}
                      onChange={(e) => handleUpdateField(cb, { is_default: e.target.checked })}
                    />
                    Dos par défaut
                  </label>
                )}
              </div>

              <div style={{ display: "flex", gap: 8 }}>
                <button
                  onClick={() => handleToggleActive(cb)}
                  style={{
                    ...STYLE.button,
                    background: cb.is_active ? "#fde8e8" : "#e8f5e9",
                    color: cb.is_active ? "#e74c3c" : "#2e7d32",
                  }}
                >
                  {cb.is_active ? "Désactiver" : "Activer"}
                </button>
                <button
                  onClick={() => handleDelete(cb)}
                  style={{ ...STYLE.button, background: "#e74c3c" }}
                >
                  Supprimer
                </button>
              </div>
            </div>
          </div>
        </div>
      ))}

      {cardBacks.length > 0 && dosFiltres.length === 0 && (
        <div style={STYLE.card}>
          <p style={{ fontSize: 11, color: "#aaa", textAlign: "center" }}>
            Aucun dos ne correspond à ces filtres.
          </p>
        </div>
      )}

      {cardBacks.length === 0 && (
        <div style={STYLE.card}>
          <p style={{ fontSize: 11, color: "#aaa", textAlign: "center" }}>
            Aucun dos. Ajoutez-en un ci-dessus.
          </p>
        </div>
      )}
    </div>
  );
}
