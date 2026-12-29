import { requireAdminPage } from "@/lib/admin/requireAdminPage";
import { getAdminClient } from "@/lib/admin/requireAdmin";
import { ESSENCE_CRAFT_COST } from "@/lib/economy/constants";
import { FORGE_RAPIDE_H, classer, estDuPersonnel, grappes, type CompteForge, type Gravite } from "@/lib/admin/forges-suspectes";

export const metadata = { title: "Forges suspectes — Admin | Armies of Legends" };
export const dynamic = "force-dynamic";

const COULEUR: Record<Gravite, { fond: string; texte: string }> = {
  forte: { fond: "#fde2e2", texte: "#9b1c1c" },
  moyenne: { fond: "#fdf0d5", texte: "#8a5a00" },
  faible: { fond: "#e8eaf0", texte: "#444a5a" },
};
const jour = (iso: string | null) => (iso ? new Date(iso).toLocaleString("fr-FR", { dateStyle: "short", timeStyle: "short", timeZone: "Europe/Paris" }) : "—");
const cellule = { padding: "9px 10px", borderBottom: "1px solid #e6e6ea", verticalAlign: "top" as const, fontSize: 13 };
const entete = { ...cellule, fontSize: 11, textTransform: "uppercase" as const, letterSpacing: 0.4, color: "#666", textAlign: "left" as const, background: "#fafafb" };

// Surveillance des forges d'essence. Lecture seule : la page ne fait que
// MONTRER ; reprendre un exemplaire ou fermer un compte reste une décision
// humaine, prise ailleurs. Lit en service_role, d'où sa propre garde de rôle.
export default async function AdminForgesPage() {
  await requireAdminPage();
  const { data, error } = await getAdminClient().rpc("admin_forges_suspectes");
  const tous = (data ?? []) as CompteForge[];
  const juges = classer(tous);
  const suspects = juges.filter((c) => c.score > 0);
  const sains = juges.filter((c) => c.score === 0);
  const lots = grappes(juges).filter((g) => g.comptes >= 3);
  const forgesSuspectes = suspects.reduce((n, c) => n + c.forges, 0);

  return (
    <div style={{ height: "100%", overflow: "auto", background: "#f5f5f5", color: "#1a1a2e" }}>
      <div style={{ maxWidth: 1200, margin: "0 auto", padding: "28px 24px 60px" }}>
        <h1 style={{ fontSize: 24, fontWeight: 700, margin: 0 }}>Forges suspectes</h1>
        <p style={{ margin: "6px 0 20px", fontSize: 13, color: "#555", maxWidth: 820, lineHeight: 1.5 }}>
          Comptes de joueurs qui ont forgé, ou qui partagent leur connexion avec au moins deux autres. Ce sont des indices, pas des
          preuves : une famille partage une connexion, et une forge peut venir d&apos;essence offerte par l&apos;équipe.
          Une forge coûte {ESSENCE_CRAFT_COST} essence. Le personnel (admin, testeur) est exclu : {tous.filter(estDuPersonnel).length} compte(s).
        </p>

        {error && (
          <div style={{ padding: 14, borderRadius: 8, background: "#fde2e2", color: "#9b1c1c", fontSize: 13, marginBottom: 20 }}>
            Lecture impossible : {error.message}. La migration <code>supabase-migration-forges-suspectes.sql</code> est-elle appliquée ?
          </div>
        )}

        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(190px, 1fr))", gap: 12, marginBottom: 24 }}>
          {[
            { n: suspects.length, l: "comptes avec au moins un indice" },
            { n: forgesSuspectes, l: "forges faites par ces comptes" },
            { n: lots.length, l: "connexions partagées par 3 comptes ou plus" },
            { n: sains.length, l: "comptes ayant forgé sans indice" },
          ].map((k) => (
            <div key={k.l} style={{ background: "#fff", border: "1px solid #e6e6ea", borderRadius: 10, padding: "14px 16px" }}>
              <div style={{ fontSize: 26, fontWeight: 700 }}>{k.n}</div>
              <div style={{ fontSize: 12, color: "#666" }}>{k.l}</div>
            </div>
          ))}
        </div>

        <h2 style={{ fontSize: 16, fontWeight: 700, margin: "0 0 8px" }}>À regarder d&apos;abord</h2>
        {suspects.length === 0 ? (
          <p style={{ fontSize: 13, color: "#555", background: "#fff", border: "1px solid #e6e6ea", borderRadius: 10, padding: 16 }}>Aucun compte ne lève d&apos;indice.</p>
        ) : (
          <div style={{ background: "#fff", border: "1px solid #e6e6ea", borderRadius: 10, overflowX: "auto" }}>
            <table style={{ width: "100%", borderCollapse: "collapse" }}>
              <thead>
                <tr>
                  {["Compte", "Inscrit le", "Forges", "Parties", "Essence gagnée", "Connexion", "Indices"].map((t) => <th key={t} style={entete}>{t}</th>)}
                </tr>
              </thead>
              <tbody>
                {suspects.map((c) => (
                  <tr key={c.user_id}>
                    <td style={cellule}>
                      <div style={{ fontWeight: 600 }}>{c.username ?? "(sans pseudo)"}</div>
                      <div style={{ fontSize: 11, color: "#888", fontFamily: "monospace" }}>{c.user_id.slice(0, 8)}</div>
                    </td>
                    <td style={cellule}>{jour(c.cree_le)}</td>
                    <td style={cellule}>
                      <div style={{ fontWeight: 600 }}>{c.forges}</div>
                      <div style={{ fontSize: 11, color: "#666" }}>{Object.entries(c.forges_par_rarete).map(([r, n]) => `${n} ${r}`).join(", ")}</div>
                      {c.premiere_forge && <div style={{ fontSize: 11, color: "#888" }}>1re : {jour(c.premiere_forge)}</div>}
                    </td>
                    <td style={cellule}>
                      {c.parties_finies} finie(s)
                      <div style={{ fontSize: 11, color: "#666" }}>{c.victoires} victoire(s), dont {c.victoires_verifiees} vérifiée(s)</div>
                      <div style={{ fontSize: 11, color: "#666" }}>{c.adversaires_distincts} adversaire(s) différent(s)</div>
                    </td>
                    <td style={cellule}>
                      <div style={{ fontSize: 12 }}>Tutoriel : {c.essence_tutoriel}</div>
                      <div style={{ fontSize: 12 }}>Victoires du jour : {c.essence_victoires}</div>
                      <div style={{ fontSize: 12 }}>Offerte : {c.essence_offerte}</div>
                    </td>
                    <td style={cellule}>
                      {c.grappe ? <><code style={{ fontSize: 12 }}>{c.grappe}</code><div style={{ fontSize: 11, color: "#666" }}>+ {c.comptes_meme_connexion} autre(s)</div></> : "—"}
                    </td>
                    <td style={cellule}>
                      <div style={{ display: "flex", flexDirection: "column", gap: 4, alignItems: "flex-start" }}>
                        {c.signaux.map((s) => (
                          <span key={s.cle} style={{ background: COULEUR[s.gravite].fond, color: COULEUR[s.gravite].texte, borderRadius: 6, padding: "3px 8px", fontSize: 12 }}>{s.texte}</span>
                        ))}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {lots.length > 0 && (
          <>
            <h2 style={{ fontSize: 16, fontWeight: 700, margin: "28px 0 8px" }}>Connexions partagées</h2>
            <div style={{ background: "#fff", border: "1px solid #e6e6ea", borderRadius: 10, overflowX: "auto" }}>
              <table style={{ width: "100%", borderCollapse: "collapse" }}>
                <thead><tr>{["Connexion", "Comptes", "Forges"].map((t) => <th key={t} style={entete}>{t}</th>)}</tr></thead>
                <tbody>
                  {lots.map((g) => (
                    <tr key={g.grappe}><td style={cellule}><code>{g.grappe}</code></td><td style={cellule}>{g.comptes}</td><td style={cellule}>{g.forges}</td></tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}

        <h2 style={{ fontSize: 16, fontWeight: 700, margin: "28px 0 8px" }}>Comment lire les indices</h2>
        <ul style={{ fontSize: 13, color: "#444", lineHeight: 1.7, margin: 0, paddingLeft: 18 }}>
          <li><b>Forge sans partie</b> : le compte a forgé sans avoir terminé une seule partie contre un joueur. L&apos;essence du tutoriel suffit à une forge.</li>
          <li><b>Forge sans victoire vérifiée</b> : des parties, mais aucune victoire confirmée par le rejeu du serveur.</li>
          <li><b>Forge rapide</b> : première forge moins de {FORGE_RAPIDE_H} h après l&apos;inscription.</li>
          <li><b>Adversaire unique</b> : trois parties ou plus, toutes contre le même compte.</li>
          <li><b>Connexion partagée</b> : comptes vus depuis la même adresse (IPv4, ou bloc /64 en IPv6). Lue dans les sessions encore ouvertes : un compte déconnecté n&apos;y figure plus. L&apos;adresse elle-même n&apos;est pas affichée, seulement une étiquette.</li>
          <li>Une forge couverte par de l&apos;essence offerte par l&apos;équipe ne lève aucun des trois premiers indices.</li>
        </ul>
      </div>
    </div>
  );
}
