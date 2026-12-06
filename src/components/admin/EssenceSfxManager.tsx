"use client";

import { useState, useEffect, useCallback, useRef } from "react";
import { EMPLACEMENTS_SON } from "@/lib/essence/sons";

/** Jingles de la révélation de la forge d'essence.
 *
 *  Six emplacements fixes (cf. src/lib/essence/sons.ts) : le type tiré — carte
 *  ou héros — puis un jingle par rareté, commun aux cartes et aux héros. Un
 *  emplacement sans son importé joue le fichier fourni avec le jeu. */

const MAX_SIZE_MB = 5;

const S = {
  card: { background: "#fff", borderRadius: 8, border: "1px solid #e0e0e0", padding: 16, marginBottom: 14 } as React.CSSProperties,
  title: { fontSize: 13, fontFamily: "'Cinzel',serif", fontWeight: 700, color: "#333", marginBottom: 4, letterSpacing: 1 } as React.CSSProperties,
  hint: { fontSize: 10, color: "#888", marginBottom: 12, lineHeight: 1.5 } as React.CSSProperties,
  row: { display: "flex", alignItems: "center", gap: 10, padding: "6px 0", borderBottom: "1px solid #f4f4f4" } as React.CSSProperties,
  label: { fontSize: 11, fontFamily: "'Cinzel',serif" } as React.CSSProperties,
  btn: { fontSize: 9, padding: "3px 10px", borderRadius: 4, border: "1px solid #e0e0e0", background: "#fff", cursor: "pointer", fontFamily: "'Cinzel',serif" } as React.CSSProperties,
};

export default function EssenceSfxManager() {
  const [urls, setUrls] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);

  const lire = useCallback(async (): Promise<Record<string, string> | null> => {
    try {
      const res = await fetch("/api/keyword-sfx", { cache: "no-store" });
      const data = await res.json();
      return data && typeof data === "object" && !Array.isArray(data) ? data : null;
    } catch { return null; }
  }, []);
  const load = useCallback(async () => {
    const data = await lire();
    if (data) setUrls(data);
  }, [lire]);
  useEffect(() => {
    let actif = true;
    lire().then((data) => { if (actif && data) setUrls(data); });
    return () => { actif = false; };
  }, [lire]);

  const upload = async (cle: string, file: File) => {
    if (file.size > MAX_SIZE_MB * 1024 * 1024) {
      setError(`Fichier trop volumineux (max ${MAX_SIZE_MB} Mo)`);
      return;
    }
    setBusy(cle);
    setError(null);
    try {
      const base64 = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result).split(",")[1] ?? "");
        reader.onerror = () => reject(reader.error);
        reader.readAsDataURL(file);
      });
      const res = await fetch("/api/keyword-sfx", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ keyword: cle, audioBase64: base64, mimeType: file.type || "audio/mpeg" }),
      });
      const data = await res.json();
      if (!res.ok) setError(data.error || `Erreur ${res.status}`);
      else await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Erreur réseau");
    }
    setBusy(null);
  };

  const remove = async (cle: string) => {
    if (!confirm("Retirer ce jingle importé ? Le son fourni avec le jeu reprendra sa place.")) return;
    setBusy(cle);
    setError(null);
    try {
      const res = await fetch("/api/keyword-sfx", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ keyword: cle }),
      });
      if (!res.ok) setError(`Erreur ${res.status}`);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Erreur réseau");
    }
    setBusy(null);
  };

  const preview = (url: string) => {
    audioRef.current?.pause();
    const el = new Audio(url);
    el.volume = 0.6;
    el.play().catch(() => {});
    audioRef.current = el;
  };

  return (
    <div style={S.card}>
      <h3 style={S.title}>Jingles de la forge d&apos;essence</h3>
      <p style={S.hint}>
        Le <strong>premier tirage</strong> annonce une carte ou un héros ; la <strong>révélation</strong> joue
        le jingle de la rareté, le même pour une carte et pour un héros.
        <br />
        Sans import, le son fourni avec le jeu est joué.
      </p>

      {error && <div style={{ fontSize: 10, color: "#e74c3c", marginBottom: 8 }}>{error}</div>}

      {EMPLACEMENTS_SON.map((e) => {
        const importe = urls[e.cle];
        return (
          <div key={e.cle} style={S.row}>
            <span style={{ ...S.label, flex: 1 }}>{e.libelle}</span>
            <span style={{ fontSize: 9, color: importe ? "#2e7d32" : "#999", fontStyle: importe ? "normal" : "italic" }}>
              {importe ? "son importé" : "son par défaut"}
            </span>
            <button onClick={() => preview(importe || e.defaut)} style={S.btn}>▶ Écouter</button>
            {importe && (
              <button onClick={() => remove(e.cle)} disabled={busy === e.cle}
                style={{ ...S.btn, borderColor: "#f5a3a3", background: "#fde8e8", color: "#e74c3c" }}>
                Retirer
              </button>
            )}
            <label style={{ ...S.btn, opacity: busy === e.cle ? 0.5 : 1 }}>
              {busy === e.cle ? "…" : importe ? "Remplacer" : "Importer"}
              <input type="file" accept="audio/*" style={{ display: "none" }} disabled={busy === e.cle}
                onChange={async (ev) => {
                  // `currentTarget` est nul après le premier await : on capture
                  // l'input avant.
                  const input = ev.currentTarget;
                  const f = input.files?.[0];
                  input.value = "";
                  if (f) await upload(e.cle, f);
                }} />
            </label>
          </div>
        );
      })}
    </div>
  );
}
