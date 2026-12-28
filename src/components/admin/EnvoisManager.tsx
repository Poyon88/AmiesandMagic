"use client";

// Envois : remettre or, essence, tickets, cartes, héros, plateaux ou dos de
// carte à un ou plusieurs joueurs, avec un mot.
//
// Quatre blocs sur une page — destinataires, récompense, mot, envoi — et un
// historique. Rien n'est décidé ici : la sélection est résolue par le serveur
// (/api/admin/envois/selection), qui renvoie aussi les critères EN CLAIR ; ce
// sont eux qu'il faut lire avant d'envoyer, pas la phrase tapée.
import { Fragment, useCallback, useEffect, useMemo, useState, type CSSProperties } from "react";
import { ALLIANCES } from "@/lib/card-engine/constants";
import { LOCALE_LABELS, type Locale } from "@/i18n/config";
import { DEFINITIONS } from "@/lib/envois/criteres";
import {
  CRITERES, PLAFONDS, RECOMPENSE_VIDE, SELECTION_VIDE,
  type Condition, type CritereId, type ItemKind, type JoueurResume, type Mot, type Periode, type Rewards, type Selection,
} from "@/lib/envois/types";

const MOT_MAX = 1200;
const LANGUES_CIBLES = (Object.keys(LOCALE_LABELS) as Locale[]).filter((l) => l !== "fr");

interface Objet { kind: ItemKind; id: number; mode: "extra" | "print"; name: string; rarity: string | null; image: string | null; libres: number | null }
interface Resolution { libelles: string[]; joueurs: JoueurResume[]; ecartes: number }
interface Enregistree { id: string; name: string; selection: Selection; libelles: string[] }
interface EnvoiResume {
  id: string; status: string; scheduled_for: string | null; sent_at: string | null; created_at: string;
  mot: string; rewards: Rewards; libelles: string[]; ajoutes: number;
  recipient_count: number; remis: number; vus: number; echecs: number; error: string | null;
}
interface Destinataire { id: number; username: string; status: string; seen_at: string | null; error: string | null }

const NATURES: { v: ItemKind; l: string }[] = [
  { v: "card", l: "Carte" }, { v: "hero", l: "Héros" }, { v: "board", l: "Plateau" }, { v: "card_back", l: "Dos de carte" },
];
const NOM_NATURE = Object.fromEntries(NATURES.map((n) => [n.v, n.l])) as Record<ItemKind, string>;

const STATUTS: Record<string, { l: string; c: string }> = {
  draft: { l: "Brouillon", c: "#888" }, scheduled: { l: "Programmé", c: "#2c6fbb" }, sending: { l: "En cours", c: "#b9770e" },
  sent: { l: "Envoyé", c: "#2e7d32" }, cancelled: { l: "Annulé", c: "#888" }, failed: { l: "Échec", c: "#c0392b" },
};

const S: Record<string, CSSProperties> = {
  page: { maxWidth: 980, margin: "0 auto", padding: "28px 24px 60px", fontFamily: "system-ui, sans-serif", color: "#222" },
  h1: { fontSize: 22, fontWeight: 700, margin: 0 },
  intro: { fontSize: 13, color: "#666", margin: "6px 0 18px", lineHeight: 1.5 },
  bloc: { background: "#fff", border: "1px solid #e2e2e2", borderRadius: 10, padding: 18, marginBottom: 16 },
  titre: { fontSize: 15, fontWeight: 700, margin: "0 0 12px" },
  label: { fontSize: 11, fontWeight: 700, letterSpacing: 0.4, color: "#777", textTransform: "uppercase", display: "block", marginBottom: 4 },
  input: { padding: "7px 9px", border: "1px solid #ccc", borderRadius: 6, fontSize: 13, background: "#fff", color: "#222" },
  zone: { width: "100%", padding: "8px 10px", border: "1px solid #ccc", borderRadius: 6, fontSize: 13, fontFamily: "inherit", resize: "vertical", boxSizing: "border-box", color: "#222", background: "#fff" },
  btn: { padding: "7px 14px", borderRadius: 6, border: "1px solid #bbb", background: "#fff", color: "#222", cursor: "pointer", fontSize: 13, fontWeight: 600 },
  primaire: { padding: "9px 18px", borderRadius: 6, border: "1px solid #2e7d32", background: "#2e7d32", color: "#fff", cursor: "pointer", fontSize: 14, fontWeight: 700 },
  puce: { display: "inline-flex", alignItems: "center", gap: 6, padding: "3px 8px", borderRadius: 14, background: "#eef2f7", fontSize: 12, margin: "0 6px 6px 0" },
  croix: { border: "none", background: "none", cursor: "pointer", color: "#999", fontSize: 14, padding: 0, lineHeight: 1 },
  aide: { fontSize: 12, color: "#777", margin: "6px 0 0", lineHeight: 1.45 },
  alerte: { fontSize: 12.5, color: "#8a5a00", background: "#fff6e0", border: "1px solid #f0d58a", borderRadius: 6, padding: "8px 10px", margin: "8px 0 0" },
  erreur: { fontSize: 13, color: "#c0392b", margin: "8px 0 0" },
  ok: { fontSize: 13, color: "#2e7d32", margin: "8px 0 0" },
  ligne: { display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" },
  onglets: { display: "flex", gap: 6, marginBottom: 16 },
};

async function appel<T>(url: string, body?: unknown): Promise<{ data?: T; error?: string }> {
  try {
    const res = await fetch(url, body === undefined ? undefined : {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
    });
    const json = await res.json().catch(() => null);
    return res.ok && json ? { data: json as T } : { error: json?.error ?? `Erreur ${res.status}` };
  } catch {
    return { error: "Le serveur ne répond pas." };
  }
}

const CONDITION_NEUVE: Condition = { critere: "matchs_joues", periode: { type: "derniers_jours", jours: 7 }, min: null, max: null, valeur: null, inverse: false };

/** Éditeur d'UNE condition, pour en ajouter une à la main. */
function EditeurCondition({ onAjouter }: { onAjouter: (c: Condition) => void }) {
  const [c, setC] = useState<Condition>(CONDITION_NEUVE);
  const def = DEFINITIONS[c.critere];
  const nombre = (v: string) => (v === "" ? null : Math.max(0, Math.floor(Number(v)) || 0));
  const periode = (type: Periode["type"]): Periode =>
    type === "derniers_jours" ? { type, jours: 7 }
      : type === "absolue" ? { type, debut: new Date().toISOString().slice(0, 10), fin: new Date().toISOString().slice(0, 10) }
        : { type };
  return (
    <div style={{ ...S.ligne, marginTop: 10, paddingTop: 10, borderTop: "1px dashed #ddd" }}>
      <select style={S.input} value={c.critere}
        onChange={(e) => setC({ ...CONDITION_NEUVE, critere: e.target.value as CritereId, valeur: e.target.value === "alliance_depart" ? Object.keys(ALLIANCES)[0] : null })}>
        {CRITERES.map((id) => <option key={id} value={id}>{DEFINITIONS[id].quantite}</option>)}
      </select>
      {c.critere === "alliance_depart" && (
        <select style={S.input} value={c.valeur ?? ""} onChange={(e) => setC({ ...c, valeur: e.target.value })}>
          {Object.entries(ALLIANCES).map(([id, f]) => <option key={id} value={id}>{f.displayName}</option>)}
        </select>
      )}
      {def.bornes && (
        <>
          <input style={{ ...S.input, width: 70 }} type="number" min={0} placeholder="min" value={c.min ?? ""} onChange={(e) => setC({ ...c, min: nombre(e.target.value) })} />
          <input style={{ ...S.input, width: 70 }} type="number" min={0} placeholder="max" value={c.max ?? ""} onChange={(e) => setC({ ...c, max: nombre(e.target.value) })} />
        </>
      )}
      {def.periode && (
        <>
          <select style={S.input} value={c.periode.type} onChange={(e) => setC({ ...c, periode: periode(e.target.value as Periode["type"]) })}>
            <option value="toujours">depuis toujours</option>
            <option value="derniers_jours">N derniers jours</option>
            <option value="semaine_en_cours">cette semaine</option>
            <option value="mois_en_cours">ce mois-ci</option>
            <option value="mois_precedent">le mois dernier</option>
            <option value="absolue">entre deux dates</option>
          </select>
          {c.periode.type === "derniers_jours" && (
            <input style={{ ...S.input, width: 70 }} type="number" min={1} value={c.periode.jours}
              onChange={(e) => setC({ ...c, periode: { type: "derniers_jours", jours: Math.max(1, Math.floor(Number(e.target.value)) || 1) } })} />
          )}
          {c.periode.type === "absolue" && (
            <>
              <input style={S.input} type="date" value={c.periode.debut} onChange={(e) => setC({ ...c, periode: { ...(c.periode as Extract<Periode, { type: "absolue" }>), debut: e.target.value } })} />
              <input style={S.input} type="date" value={c.periode.fin} onChange={(e) => setC({ ...c, periode: { ...(c.periode as Extract<Periode, { type: "absolue" }>), fin: e.target.value } })} />
            </>
          )}
        </>
      )}
      <label style={{ fontSize: 12, display: "flex", gap: 4, alignItems: "center" }}>
        <input type="checkbox" checked={c.inverse} onChange={(e) => setC({ ...c, inverse: e.target.checked })} /> inverser (« n&apos;a pas… »)
      </label>
      <button style={S.btn} onClick={() => onAjouter(c)}>Ajouter la condition</button>
    </div>
  );
}

export default function EnvoisManager() {
  const [onglet, setOnglet] = useState<"nouveau" | "historique">("nouveau");

  // 1. Destinataires
  const [selection, setSelection] = useState<Selection>(SELECTION_VIDE);
  const [resolution, setResolution] = useState<Resolution>({ libelles: [], joueurs: [], ecartes: 0 });
  const [phrase, setPhrase] = useState("");
  const [retourIa, setRetourIa] = useState<{ texte: string; ok: boolean } | null>(null);
  const [rechercheJoueur, setRechercheJoueur] = useState("");
  const [trouves, setTrouves] = useState<JoueurResume[]>([]);
  const [ajoutesConnus, setAjoutesConnus] = useState<Record<string, string>>({});
  const [enregistrees, setEnregistrees] = useState<Enregistree[]>([]);
  const [nomSelection, setNomSelection] = useState("");
  const [editeurOuvert, setEditeurOuvert] = useState(false);

  // 2. Récompense
  const [rewards, setRewards] = useState<Rewards>(RECOMPENSE_VIDE);
  const [objets, setObjets] = useState<Objet[]>([]);
  const [nature, setNature] = useState<ItemKind>("card");
  const [rechercheObjet, setRechercheObjet] = useState("");
  const [objetsTrouves, setObjetsTrouves] = useState<Objet[]>([]);

  // 3. Mot
  const [motFr, setMotFr] = useState("");
  const [traductions, setTraductions] = useState<Mot>({});
  const [indications, setIndications] = useState("");
  const [voirTraductions, setVoirTraductions] = useState(false);

  // 4. Envoi
  const [date, setDate] = useState("");
  const [aConfirmer, setAConfirmer] = useState(false);
  const [occupe, setOccupe] = useState<string | null>(null);
  const [erreur, setErreur] = useState<{ ou: string; texte: string } | null>(null);
  const [bilan, setBilan] = useState("");

  // Historique
  const [envois, setEnvois] = useState<EnvoiResume[] | null>(null);
  const [detail, setDetail] = useState<{ id: string; destinataires: Destinataire[] } | null>(null);

  const dire = (ou: string, texte?: string) => setErreur(texte ? { ou, texte } : null);

  const resoudre = useCallback(async (s: Selection) => {
    setSelection(s);
    setAConfirmer(false);
    if (s.conditions.length === 0 && s.ajoutes.length === 0) { setResolution({ libelles: [], joueurs: [], ecartes: 0 }); return; }
    setOccupe("selection");
    const r = await appel<Resolution & { selection: Selection }>("/api/admin/envois/selection", { action: "resoudre", selection: s });
    setOccupe(null);
    if (!r.data) { setErreur({ ou: "selection", texte: r.error ?? "Sélection impossible" }); return; }
    setErreur(null);
    setSelection(r.data.selection);
    setResolution({ libelles: r.data.libelles, joueurs: r.data.joueurs, ecartes: r.data.ecartes });
  }, []);

  const chargerEnregistrees = useCallback(async () => {
    const r = await appel<{ selections: Enregistree[] }>("/api/admin/envois/selection");
    if (r.data) setEnregistrees(r.data.selections);
  }, []);
  const chargerHistorique = useCallback(async () => {
    const r = await appel<{ envois: EnvoiResume[] }>("/api/admin/envois");
    setEnvois(r.data?.envois ?? []);
    if (!r.data) setErreur({ ou: "historique", texte: r.error ?? "Chargement impossible. La migration des envois est-elle appliquée ?" });
  }, []);

  useEffect(() => {
    let actif = true;
    appel<{ selections: Enregistree[] }>("/api/admin/envois/selection").then((r) => { if (actif && r.data) setEnregistrees(r.data.selections); });
    return () => { actif = false; };
  }, []);

  async function demanderIa() {
    if (!phrase.trim()) return;
    setOccupe("ia"); setRetourIa(null); dire("selection");
    const r = await appel<{ comprise: boolean; horsCatalogue?: string; explication?: string; selection?: Selection } & Partial<Resolution>>(
      "/api/admin/envois/selection", { action: "interpreter", phrase });
    setOccupe(null);
    if (!r.data) { dire("selection", r.error); return; }
    if (!r.data.comprise || !r.data.selection) {
      setRetourIa({ ok: false, texte: r.data.horsCatalogue ?? "Demande non comprise." });
      return;
    }
    // Les joueurs ajoutés ou retirés à la main survivent à une nouvelle phrase.
    const fusion = { ...r.data.selection, ajoutes: selection.ajoutes, retires: [], inclurePersonnel: selection.inclurePersonnel };
    setRetourIa({ ok: true, texte: r.data.explication ?? "" });
    await resoudre(fusion);
  }

  async function chercherJoueur(q: string) {
    setRechercheJoueur(q);
    if (q.trim().length < 2) { setTrouves([]); return; }
    const r = await appel<{ resultats: JoueurResume[] }>(`/api/admin/envois/recherche?type=joueur&q=${encodeURIComponent(q)}`);
    setTrouves(r.data?.resultats ?? []);
  }

  async function chercherObjet(k: ItemKind, q: string) {
    setNature(k); setRechercheObjet(q);
    const r = await appel<{ resultats: Objet[] }>(`/api/admin/envois/recherche?type=${k}&q=${encodeURIComponent(q)}`);
    setObjetsTrouves(r.data?.resultats ?? []);
  }

  const ajouterObjet = (o: Objet) => {
    if (objets.some((x) => x.kind === o.kind && x.id === o.id) || objets.length >= PLAFONDS.items) return;
    setObjets([...objets, { ...o, mode: "extra" }]);
    setAConfirmer(false);
  };

  const montant = (cle: "gold" | "essence" | "tickets", v: string) => {
    setRewards({ ...rewards, [cle]: Math.min(PLAFONDS[cle], Math.max(0, Math.floor(Number(v)) || 0)) });
    setAConfirmer(false);
  };

  const recompense: Rewards = useMemo(
    () => ({ ...rewards, items: objets.map(({ kind, id, mode }) => ({ kind, id, mode })) }), [rewards, objets]);
  const resume = useMemo(() => [
    rewards.gold ? `${rewards.gold} or` : "", rewards.essence ? `${rewards.essence} essence` : "",
    rewards.tickets ? `${rewards.tickets} ticket(s)` : "", ...objets.map((o) => `${NOM_NATURE[o.kind].toLowerCase()} « ${o.name} »`),
  ].filter(Boolean).join(" + "), [rewards, objets]);

  async function rediger() {
    setOccupe("rediger"); dire("mot");
    const r = await appel<{ texte: string }>("/api/admin/envois/message", { action: "rediger", indications, brouillon: motFr, recompense: resume });
    setOccupe(null);
    if (!r.data) { dire("mot", r.error); return; }
    setMotFr(r.data.texte); setTraductions({});
  }

  async function traduire() {
    setOccupe("traduire"); dire("mot");
    const r = await appel<{ mot: Mot; manquantes: string[] }>("/api/admin/envois/message", { action: "traduire", texte: motFr });
    setOccupe(null);
    if (!r.data) { dire("mot", r.error); return; }
    const { fr: _fr, ...autres } = r.data.mot;
    void _fr;
    setTraductions(autres); setVoirTraductions(true);
    if (r.data.manquantes.length > 0) dire("mot", `Traduction écartée ({pseudo} abîmé) : ${r.data.manquantes.join(", ")}. Ces joueurs liront l'anglais ou le français.`);
  }

  const nb = resolution.joueurs.length;
  const vide = !motFr.trim() && !resume;
  const traduit = Object.keys(traductions).length > 0;
  const tirageCourt = objets.filter((o) => o.mode === "print" && (o.libres ?? 0) < nb);
  const pret = nb > 0 && !vide && tirageCourt.length === 0 && !occupe;

  async function envoyer() {
    setOccupe("envoi"); dire("envoi"); setBilan("");
    const message: Mot = motFr.trim() ? { fr: motFr.trim(), ...traductions } : {};
    const r = await appel<{ status: string; destinataires?: number; remis?: number; echecs?: number; erreur?: string }>(
      "/api/admin/envois", { action: "creer", selection, rewards: recompense, message, scheduledFor: date || null });
    setOccupe(null); setAConfirmer(false);
    if (!r.data) { dire("envoi", r.error); return; }
    if (r.data.status === "scheduled") setBilan(`Envoi programmé pour le ${date.split("-").reverse().join("/")}.`);
    else if (r.data.status === "sent") setBilan(`Envoyé : ${r.data.remis} joueur(s) servi(s)${r.data.echecs ? `, ${r.data.echecs} échec(s) — voir l'historique` : ""}.`);
    else { dire("envoi", r.data.erreur ?? "L'envoi n'est pas parti."); return; }
    setSelection(SELECTION_VIDE); setResolution({ libelles: [], joueurs: [], ecartes: 0 }); setPhrase(""); setRetourIa(null);
    setRewards(RECOMPENSE_VIDE); setObjets([]); setMotFr(""); setTraductions({}); setIndications(""); setDate("");
    setEnvois(null);
  }

  async function ouvrirDetail(id: string) {
    if (detail?.id === id) { setDetail(null); return; }
    const r = await appel<{ destinataires: Destinataire[] }>(`/api/admin/envois?id=${id}`);
    if (r.data) setDetail({ id, destinataires: r.data.destinataires });
  }

  async function agir(action: "annuler" | "relancer", id: string) {
    setOccupe(`${action}:${id}`); dire("historique");
    const r = await appel("/api/admin/envois", { action, id });
    setOccupe(null);
    if (!r.data) dire("historique", r.error);
    setDetail(null);
    await chargerHistorique();
  }

  const [demain] = useState(() => new Date(Date.now() + 86_400_000).toISOString().slice(0, 10));
  const err = (ou: string) => erreur?.ou === ou && <p style={S.erreur} role="alert">{erreur.texte}</p>;

  return (
    <div style={S.page}>
      <h1 style={S.h1}>Envois</h1>
      <p style={S.intro}>
        Remettre de l&apos;or, de l&apos;essence, des tickets, des cartes, un héros, un plateau ou un dos de carte à un ou plusieurs
        joueurs, avec un mot. La récompense est créditée à l&apos;envoi ; le joueur découvre le mot dans une fenêtre à sa prochaine visite.
      </p>

      <div style={S.onglets}>
        {(["nouveau", "historique"] as const).map((o) => (
          <button key={o} style={{ ...S.btn, background: onglet === o ? "#222" : "#fff", color: onglet === o ? "#fff" : "#222" }}
            onClick={() => { setOnglet(o); if (o === "historique") void chargerHistorique(); }}>
            {o === "nouveau" ? "Nouvel envoi" : "Historique"}
          </button>
        ))}
      </div>

      {onglet === "nouveau" && (
        <>
          {bilan && <p style={{ ...S.ok, margin: "0 0 14px", fontWeight: 600 }} role="status">{bilan}</p>}

          <section style={S.bloc}>
            <h2 style={S.titre}>1. Destinataires</h2>
            <label style={S.label} htmlFor="phrase">Décrire les joueurs à l&apos;IA</label>
            <textarea id="phrase" style={S.zone} rows={2} value={phrase} onChange={(e) => setPhrase(e.target.value)}
              placeholder="Ex. : les joueurs qui ont acheté de l'or ce mois-ci · ceux qui ont joué au moins un match cette semaine" />
            <div style={{ ...S.ligne, marginTop: 8 }}>
              <button style={S.btn} disabled={occupe === "ia" || !phrase.trim()} onClick={demanderIa}>
                {occupe === "ia" ? "Lecture de la demande…" : "Traduire en critères"}
              </button>
              {enregistrees.length > 0 && (
                <select style={S.input} value="" onChange={(e) => {
                  const s = enregistrees.find((x) => x.id === e.target.value);
                  if (s) { setPhrase(s.selection.phrase ?? ""); setRetourIa(null); void resoudre(s.selection); }
                }}>
                  <option value="">Sélections enregistrées…</option>
                  {enregistrees.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                </select>
              )}
              <button style={S.btn} onClick={() => setEditeurOuvert(!editeurOuvert)}>{editeurOuvert ? "Fermer l'éditeur" : "Ajouter une condition à la main"}</button>
            </div>
            <p style={S.aide}>
              L&apos;IA ne voit que cette phrase, jamais les données des joueurs. Elle la traduit en critères, affichés ci-dessous :
              ce sont eux qui sont appliqués. Une demande que le catalogue ne sait pas mesurer est refusée plutôt qu&apos;approchée.
            </p>
            {retourIa && <p style={retourIa.ok ? S.ok : S.alerte}>{retourIa.ok ? `Compris : ${retourIa.texte}` : `Hors catalogue — ${retourIa.texte}`}</p>}
            {editeurOuvert && <EditeurCondition onAjouter={(c) => void resoudre({ ...selection, conditions: [...selection.conditions, c] })} />}

            {selection.conditions.length > 0 && (
              <div style={{ marginTop: 14 }}>
                <span style={S.label}>Critères appliqués</span>
                {selection.conditions.length > 1 && (
                  <div style={{ ...S.ligne, marginBottom: 8, fontSize: 13 }}>
                    <label><input type="radio" checked={selection.mode === "tous"} onChange={() => void resoudre({ ...selection, mode: "tous" })} /> toutes les conditions</label>
                    <label><input type="radio" checked={selection.mode === "au_moins_un"} onChange={() => void resoudre({ ...selection, mode: "au_moins_un" })} /> au moins une</label>
                  </div>
                )}
                <ul style={{ margin: 0, paddingLeft: 18, fontSize: 13.5, lineHeight: 1.7 }}>
                  {resolution.libelles.map((l, i) => (
                    <li key={i}>
                      {l}{" "}
                      <button style={S.croix} title="Retirer cette condition"
                        onClick={() => void resoudre({ ...selection, conditions: selection.conditions.filter((_, n) => n !== i) })}>×</button>
                    </li>
                  ))}
                </ul>
              </div>
            )}

            <div style={{ marginTop: 14 }}>
              <label style={S.label} htmlFor="joueur">Ajouter un joueur à la main</label>
              <input id="joueur" style={{ ...S.input, width: 260 }} value={rechercheJoueur} placeholder="Pseudo (2 lettres au moins)"
                onChange={(e) => void chercherJoueur(e.target.value)} />
              {trouves.length > 0 && (
                <div style={{ marginTop: 6 }}>
                  {trouves.filter((j) => !selection.ajoutes.includes(j.id)).map((j) => (
                    <button key={j.id} style={{ ...S.puce, border: "1px solid #c9d3e0", cursor: "pointer" }}
                      onClick={() => {
                        setAjoutesConnus({ ...ajoutesConnus, [j.id]: j.username });
                        void resoudre({ ...selection, ajoutes: [...selection.ajoutes, j.id], retires: selection.retires.filter((x) => x !== j.id) });
                        setRechercheJoueur(""); setTrouves([]);
                      }}>+ {j.username}{j.role !== "player" ? ` (${j.role})` : ""}</button>
                  ))}
                </div>
              )}
            </div>

            <label style={{ fontSize: 13, display: "flex", gap: 6, alignItems: "center", marginTop: 12 }}>
              <input type="checkbox" checked={selection.inclurePersonnel} onChange={(e) => void resoudre({ ...selection, inclurePersonnel: e.target.checked })} />
              Inclure les admins et testeurs dans les critères (les comptes suspendus sont toujours écartés)
            </label>

            {err("selection")}

            <div style={{ marginTop: 14 }}>
              <span style={S.label}>
                {occupe === "selection" ? "Calcul…" : `${nb} joueur${nb > 1 ? "s" : ""} retenu${nb > 1 ? "s" : ""}`}
                {selection.retires.length > 0 && ` · ${selection.retires.length} retiré(s) à la main`}
              </span>
              {nb > 0 && (
                <div style={{ maxHeight: 150, overflow: "auto", border: "1px solid #eee", borderRadius: 6, padding: 8 }}>
                  {resolution.joueurs.map((j) => (
                    <span key={j.id} style={{ ...S.puce, background: selection.ajoutes.includes(j.id) ? "#e6f4e7" : "#eef2f7" }}>
                      {j.username}{j.role !== "player" ? ` (${j.role})` : ""}
                      <button style={S.croix} title="Retirer ce joueur" onClick={() => void resoudre({
                        ...selection, ajoutes: selection.ajoutes.filter((x) => x !== j.id),
                        retires: selection.ajoutes.includes(j.id) ? selection.retires : [...selection.retires, j.id],
                      })}>×</button>
                    </span>
                  ))}
                </div>
              )}
              {resolution.ecartes > 0 && <p style={S.alerte}>{resolution.ecartes} joueur(s) ajouté(s) à la main écarté(s) : compte suspendu ou supprimé.</p>}
            </div>

            {(selection.conditions.length > 0 || selection.ajoutes.length > 0) && (
              <div style={{ ...S.ligne, marginTop: 12 }}>
                <input style={{ ...S.input, width: 220 }} value={nomSelection} placeholder="Nom de la sélection" onChange={(e) => setNomSelection(e.target.value)} />
                <button style={S.btn} disabled={!nomSelection.trim()} onClick={async () => {
                  const r = await appel("/api/admin/envois/selection", { action: "enregistrer", name: nomSelection, selection: { ...selection, phrase: phrase || selection.phrase } });
                  if (!r.data) { dire("selection", r.error); return; }
                  setNomSelection(""); await chargerEnregistrees();
                }}>Enregistrer cette sélection</button>
                {enregistrees.map((s) => (
                  <span key={s.id} style={S.puce}>{s.name}
                    <button style={S.croix} title="Supprimer cette sélection enregistrée" onClick={async () => {
                      await appel("/api/admin/envois/selection", { action: "supprimer", id: s.id }); await chargerEnregistrees();
                    }}>×</button>
                  </span>
                ))}
              </div>
            )}
          </section>

          <section style={S.bloc}>
            <h2 style={S.titre}>2. Récompense <span style={{ fontWeight: 400, color: "#888", fontSize: 12 }}>— par joueur ; facultative</span></h2>
            <div style={S.ligne}>
              {([["gold", "Or"], ["essence", "Essence"], ["tickets", "Tickets"]] as const).map(([cle, nom]) => (
                <label key={cle} style={{ fontSize: 13 }}>
                  <span style={S.label}>{nom}</span>
                  <input style={{ ...S.input, width: 110 }} type="number" min={0} max={PLAFONDS[cle]} value={rewards[cle] || ""} placeholder="0"
                    onChange={(e) => montant(cle, e.target.value)} />
                </label>
              ))}
            </div>
            {rewards.tickets > 0 && (
              <p style={S.alerte}>
                Les tickets partent sans contrôle de pays : un joueur d&apos;un pays où les tickets sont fermés les recevra quand même, sans pouvoir s&apos;en servir là-bas.
              </p>
            )}

            <div style={{ marginTop: 14 }}>
              <span style={S.label}>Offrir un objet</span>
              <div style={S.ligne}>
                <select style={S.input} value={nature} onChange={(e) => void chercherObjet(e.target.value as ItemKind, rechercheObjet)}>
                  {NATURES.map((n) => <option key={n.v} value={n.v}>{n.l}</option>)}
                </select>
                <input style={{ ...S.input, width: 240 }} value={rechercheObjet} placeholder="Nom…" onChange={(e) => void chercherObjet(nature, e.target.value)}
                  onFocus={() => { if (objetsTrouves.length === 0) void chercherObjet(nature, rechercheObjet); }} />
              </div>
              {objetsTrouves.length > 0 && (
                <div style={{ marginTop: 6, maxHeight: 110, overflow: "auto" }}>
                  {objetsTrouves.filter((o) => !objets.some((x) => x.kind === o.kind && x.id === o.id)).map((o) => (
                    <button key={`${o.kind}:${o.id}`} style={{ ...S.puce, border: "1px solid #c9d3e0", cursor: "pointer" }} onClick={() => ajouterObjet(o)}>
                      + {o.name}{o.rarity ? ` · ${o.rarity}` : ""}
                    </button>
                  ))}
                </div>
              )}
              {nature !== "card" && <p style={S.aide}>Les héros, plateaux et dos Communs n&apos;apparaissent pas : tous les joueurs les ont déjà.</p>}
            </div>

            {objets.length > 0 && (
              <table style={{ width: "100%", marginTop: 12, fontSize: 13, borderCollapse: "collapse" }}>
                <tbody>
                  {objets.map((o) => (
                    <tr key={`${o.kind}:${o.id}`} style={{ borderTop: "1px solid #eee" }}>
                      <td style={{ padding: "6px 4px", color: "#777", width: 100 }}>{NOM_NATURE[o.kind]}</td>
                      <td style={{ padding: "6px 4px", fontWeight: 600 }}>{o.name}{o.rarity ? <span style={{ fontWeight: 400, color: "#888" }}> · {o.rarity}</span> : null}</td>
                      <td style={{ padding: "6px 4px" }}>
                        {o.kind === "card" ? <span style={{ color: "#888" }}>ajoutée à la collection</span> : (
                          <select style={S.input} value={o.mode} onChange={(e) => {
                            setObjets(objets.map((x) => (x === o ? { ...x, mode: e.target.value as "extra" | "print" } : x))); setAConfirmer(false);
                          }}>
                            <option value="extra">Exemplaire hors série (non revendable)</option>
                            <option value="print">Exemplaire libre du tirage ({o.libres ?? 0} libre{(o.libres ?? 0) > 1 ? "s" : ""})</option>
                          </select>
                        )}
                      </td>
                      <td style={{ padding: "6px 4px", textAlign: "right" }}>
                        <button style={S.croix} title="Retirer" onClick={() => { setObjets(objets.filter((x) => x !== o)); setAConfirmer(false); }}>×</button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
            {objets.length > 0 && <p style={S.aide}>Un joueur qui possède déjà un objet ne le reçoit pas une seconde fois ; le reste de la récompense lui est remis.</p>}
          </section>

          <section style={S.bloc}>
            <h2 style={S.titre}>3. Le mot <span style={{ fontWeight: 400, color: "#888", fontSize: 12 }}>— en français ; facultatif</span></h2>
            <textarea style={S.zone} rows={4} maxLength={MOT_MAX} value={motFr}
              onChange={(e) => { setMotFr(e.target.value); if (traduit) setTraductions({}); setAConfirmer(false); }}
              placeholder="Merci {pseudo} pour votre soutien…" />
            <div style={{ ...S.ligne, marginTop: 8 }}>
              <button style={S.btn} onClick={() => { setMotFr(`${motFr}{pseudo}`); setTraductions({}); }}>Insérer {"{pseudo}"}</button>
              <span style={{ fontSize: 12, color: "#888" }}>{motFr.length} / {MOT_MAX} — {"{pseudo}"} est remplacé par le pseudo de chaque joueur.</span>
            </div>
            <div style={{ ...S.ligne, marginTop: 10 }}>
              <input style={{ ...S.input, flex: 1, minWidth: 240 }} value={indications} onChange={(e) => setIndications(e.target.value)}
                placeholder="Indications pour l'IA (ex. : remercie-les pour leur soutien pendant la bêta)" />
              <button style={S.btn} disabled={occupe === "rediger" || (!indications.trim() && !motFr.trim())} onClick={rediger}>
                {occupe === "rediger" ? "Rédaction…" : motFr.trim() ? "Améliorer le mot" : "Proposer un mot"}
              </button>
              <button style={S.btn} disabled={occupe === "traduire" || !motFr.trim()} onClick={traduire}>
                {occupe === "traduire" ? "Traduction…" : traduit ? "Retraduire" : "Traduire dans les 13 langues"}
              </button>
            </div>
            {motFr.trim() && !traduit && <p style={S.alerte}>Mot non traduit : tous les joueurs le liront en français.</p>}
            {err("mot")}
            {traduit && (
              <div style={{ marginTop: 10 }}>
                <button style={S.btn} onClick={() => setVoirTraductions(!voirTraductions)}>
                  {voirTraductions ? "Masquer" : "Relire"} les {Object.keys(traductions).length} traductions
                </button>
                {voirTraductions && LANGUES_CIBLES.filter((l) => traductions[l] !== undefined).map((l) => (
                  <label key={l} style={{ display: "block", marginTop: 8 }}>
                    <span style={S.label}>{LOCALE_LABELS[l]}</span>
                    <textarea style={S.zone} rows={3} maxLength={MOT_MAX} dir="auto" value={traductions[l]}
                      onChange={(e) => setTraductions({ ...traductions, [l]: e.target.value })} />
                  </label>
                ))}
              </div>
            )}
          </section>

          <section style={S.bloc}>
            <h2 style={S.titre}>4. Envoi</h2>
            <p style={{ fontSize: 13.5, margin: 0, lineHeight: 1.6 }}>
              <strong>{nb} joueur{nb > 1 ? "s" : ""}</strong>
              {resume ? <> recevr{nb > 1 ? "ont" : "a"} chacun : <strong>{resume}</strong>.</> : <> — aucun crédit, le mot seul.</>}
              {nb > 0 && (rewards.gold > 0 || rewards.essence > 0 || rewards.tickets > 0) && (
                <> Total distribué : {[rewards.gold ? `${rewards.gold * nb} or` : "", rewards.essence ? `${rewards.essence * nb} essence` : "",
                  rewards.tickets ? `${rewards.tickets * nb} tickets` : ""].filter(Boolean).join(", ")}.</>
              )}
            </p>
            {tirageCourt.map((o) => (
              <p key={`${o.kind}:${o.id}`} style={S.alerte}>
                « {o.name} » : {o.libres ?? 0} exemplaire(s) libre(s) pour {nb} joueur(s). Passe-le en hors série ou réduis la sélection.
              </p>
            ))}
            <div style={{ ...S.ligne, marginTop: 12 }}>
              <label style={{ fontSize: 13 }}>
                <span style={S.label}>Programmer pour le (facultatif)</span>
                <input style={S.input} type="date" min={demain} value={date} onChange={(e) => { setDate(e.target.value); setAConfirmer(false); }} />
              </label>
              {date && <button style={{ ...S.btn, alignSelf: "flex-end" }} onClick={() => setDate("")}>Envoyer tout de suite</button>}
            </div>
            {date && (
              <p style={S.aide}>
                L&apos;envoi partira au passage quotidien de ce jour-là (tôt le matin). Les critères seront recalculés à ce moment :
                la liste ci-dessus n&apos;est qu&apos;une estimation d&apos;aujourd&apos;hui.
              </p>
            )}
            <div style={{ ...S.ligne, marginTop: 14 }}>
              {!aConfirmer ? (
                <button style={{ ...S.primaire, opacity: pret ? 1 : 0.5 }} disabled={!pret} onClick={() => setAConfirmer(true)}>
                  {date ? "Programmer l'envoi" : `Envoyer à ${nb} joueur${nb > 1 ? "s" : ""}`}
                </button>
              ) : (
                <>
                  <button style={{ ...S.primaire, background: "#b3261e", border: "1px solid #b3261e" }} disabled={occupe === "envoi"} onClick={envoyer}>
                    {occupe === "envoi" ? "Envoi en cours…" : date ? "Confirmer la programmation" : `Confirmer : créditer ${nb} joueur${nb > 1 ? "s" : ""} maintenant`}
                  </button>
                  <button style={S.btn} disabled={occupe === "envoi"} onClick={() => setAConfirmer(false)}>Annuler</button>
                  {!date && <span style={{ fontSize: 12, color: "#888" }}>Un envoi parti ne se reprend pas.</span>}
                </>
              )}
            </div>
            {nb === 0 && <p style={S.aide}>Choisis au moins un destinataire.</p>}
            {nb > 0 && vide && <p style={S.aide}>Ajoute une récompense ou un mot.</p>}
            {err("envoi")}
          </section>
        </>
      )}

      {onglet === "historique" && (
        <section style={S.bloc}>
          {err("historique")}
          {envois === null ? <p style={{ fontSize: 13, color: "#888" }}>Chargement…</p>
            : envois.length === 0 ? <p style={{ fontSize: 13, color: "#888" }}>Aucun envoi pour l&apos;instant.</p> : (
              <table style={{ width: "100%", fontSize: 13, borderCollapse: "collapse" }}>
                <thead>
                  <tr style={{ textAlign: "left", color: "#777", fontSize: 11, textTransform: "uppercase" }}>
                    <th style={{ padding: 6 }}>Date</th><th style={{ padding: 6 }}>Statut</th><th style={{ padding: 6 }}>Destinataires</th>
                    <th style={{ padding: 6 }}>Récompense et mot</th><th style={{ padding: 6 }} />
                  </tr>
                </thead>
                <tbody>
                  {envois.map((e) => {
                    const st = STATUTS[e.status] ?? { l: e.status, c: "#888" };
                    const quand = e.status === "scheduled" && e.scheduled_for ? e.scheduled_for.split("-").reverse().join("/")
                      : new Date(e.sent_at ?? e.created_at).toLocaleDateString("fr-FR", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" });
                    const r = e.rewards;
                    const lot = [r.gold ? `${r.gold} or` : "", r.essence ? `${r.essence} essence` : "", r.tickets ? `${r.tickets} ticket(s)` : "",
                      r.items.length ? `${r.items.length} objet(s)` : ""].filter(Boolean).join(" + ") || "mot seul";
                    return (
                      <Fragment key={e.id}>
                        <tr style={{ borderTop: "1px solid #eee", verticalAlign: "top" }}>
                          <td style={{ padding: 6, whiteSpace: "nowrap" }}>{quand}</td>
                          <td style={{ padding: 6, color: st.c, fontWeight: 700 }}>{st.l}{e.error ? <div style={{ fontWeight: 400, fontSize: 12 }}>{e.error}</div> : null}</td>
                          <td style={{ padding: 6 }}>
                            {e.status === "scheduled" ? "à calculer le jour de l'envoi" : `${e.remis} / ${e.recipient_count} servis`}
                            {e.vus > 0 && <div style={{ color: "#777", fontSize: 12 }}>{e.vus} ont lu le mot</div>}
                            {e.echecs > 0 && <div style={{ color: "#c0392b", fontSize: 12 }}>{e.echecs} non servi(s)</div>}
                            <div style={{ color: "#777", fontSize: 12 }}>
                              {e.libelles.join(" · ")}{e.ajoutes ? `${e.libelles.length ? " · " : ""}${e.ajoutes} ajouté(s) à la main` : ""}
                            </div>
                          </td>
                          <td style={{ padding: 6 }}>
                            <strong>{lot}</strong>
                            {e.mot && <div style={{ color: "#555", fontSize: 12.5, marginTop: 2 }}>« {e.mot.length > 140 ? `${e.mot.slice(0, 140)}…` : e.mot} »</div>}
                          </td>
                          <td style={{ padding: 6, whiteSpace: "nowrap", textAlign: "right" }}>
                            {(e.status === "sent" || e.status === "sending") && <button style={S.btn} onClick={() => void ouvrirDetail(e.id)}>{detail?.id === e.id ? "Fermer" : "Détail"}</button>}{" "}
                            {e.status === "scheduled" && <button style={S.btn} disabled={occupe === `annuler:${e.id}`} onClick={() => void agir("annuler", e.id)}>Annuler</button>}
                            {e.echecs > 0 && <button style={S.btn} disabled={occupe === `relancer:${e.id}`} onClick={() => void agir("relancer", e.id)}>Relancer les échecs</button>}
                          </td>
                        </tr>
                        {detail?.id === e.id && (
                          <tr>
                            <td colSpan={5} style={{ padding: "4px 6px 12px", background: "#fafafa" }}>
                              {detail.destinataires.map((d) => (
                                <span key={d.id} title={d.error ?? undefined}
                                  style={{ ...S.puce, background: d.status === "delivered" ? (d.seen_at ? "#e6f4e7" : "#eef2f7") : "#fde8e6" }}>
                                  {d.username}{d.status !== "delivered" ? ` — ${d.error ?? "non servi"}` : d.seen_at ? " ✓ lu" : ""}
                                </span>
                              ))}
                            </td>
                          </tr>
                        )}
                      </Fragment>
                    );
                  })}
                </tbody>
              </table>
            )}
        </section>
      )}
    </div>
  );
}

