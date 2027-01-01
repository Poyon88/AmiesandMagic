import { requireAdminPage } from "@/lib/admin/requireAdminPage";
import { getAdminClient } from "@/lib/admin/requireAdmin";
import { fetchAllRows } from "@/lib/supabase/fetchAllRows";
import {
  calculerActivite,
  type CompteAuth,
  type PartieLue,
  type ProfilLu,
} from "@/lib/admin/activite";

export const metadata = { title: "Activité — Admin | Armies of Legends" };
export const dynamic = "force-dynamic";

// Tableau d'activité de la bêta. Tout est calculé depuis nos tables, à chaque
// affichage : pas de traceur, pas de table d'événements à entretenir.
// La page lit en service_role, d'où sa propre garde de rôle (cf. requireAdminPage).
export default async function AdminActivitePage() {
  await requireAdminPage();
  const supabase = getAdminClient();

  // Comptes Auth : l'API d'administration est paginée, 1 000 par page au plus.
  const comptes: CompteAuth[] = [];
  for (let page = 1; ; page++) {
    const { data, error } = await supabase.auth.admin.listUsers({ page, perPage: 1000 });
    if (error) throw new Error(`Lecture des comptes : ${error.message}`);
    for (const u of data.users) {
      comptes.push({
        id: u.id,
        created_at: u.created_at,
        email_confirmed_at: u.email_confirmed_at ?? null,
        provider: typeof u.app_metadata?.provider === "string" ? u.app_metadata.provider : null,
      });
    }
    if (data.users.length < 1000) break;
  }

  const [profils, decks, parties] = await Promise.all([
    fetchAllRows<ProfilLu>(
      (from, to) =>
        supabase
          .from("profiles")
          .select("id, role, username_confirmed, starter_alliance")
          .order("id")
          .range(from, to),
      { label: "Lecture des profils" },
    ),
    fetchAllRows<{ user_id: string }>(
      (from, to) => supabase.from("decks").select("user_id").eq("is_random", false).order("id").range(from, to),
      { label: "Lecture des decks" },
    ),
    fetchAllRows<PartieLue>(
      (from, to) =>
        supabase
          .from("matches")
          .select("player1_id, player2_id, status, created_at")
          .order("created_at")
          .order("id")
          .range(from, to),
      { label: "Lecture des parties" },
    ),
  ]);

  const a = calculerActivite({
    comptes,
    profils,
    proprietairesDeDeck: decks.map((d) => d.user_id),
    parties,
    maintenant: new Date(),
  });

  const depart = a.entonnoir[0]?.n ?? 0;
  const maxJour = Math.max(1, ...a.parJour.map((j) => Math.max(j.inscriptions, j.parties, j.joueursActifs)));
  const pct = (n: number, total: number) => (total > 0 ? `${Math.round((n / total) * 100)} %` : "—");

  return (
    <div style={{ height: "100%", overflow: "auto", background: "#f5f5f5", color: "#1a1a2e" }}>
      <div style={{ maxWidth: 1100, margin: "0 auto", padding: "28px 24px 60px" }}>
        <h1 style={{ fontSize: 24, fontWeight: 700, margin: 0 }}>Activité</h1>
        <p style={{ margin: "6px 0 24px", fontSize: 13, color: "#555" }}>
          Joueurs seulement : {a.resume.personnelExclu} compte(s) du personnel (admin, testeur) exclu(s).
          Jours en temps universel (UTC). Les visiteurs non inscrits ne sont pas comptés ici.
        </p>

        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(170px, 1fr))", gap: 12 }}>
          <Tuile titre="Comptes joueurs" valeur={a.resume.comptes} />
          <Tuile titre="Joueurs actifs · 7 j" valeur={a.resume.actifs7} />
          <Tuile titre="Joueurs actifs · 30 j" valeur={a.resume.actifs30} />
          <Tuile titre="Parties · 7 j" valeur={a.resume.parties7} />
          <Tuile titre="Parties · 30 j" valeur={a.resume.parties30} />
          <Tuile
            titre="Abandons · 30 j"
            valeur={a.resume.tauxAbandon30 === null ? "—" : `${Math.round(a.resume.tauxAbandon30 * 100)} %`}
          />
        </div>

        {a.resume.comptesSansProfil > 0 && (
          <p style={{ marginTop: 16, padding: "10px 14px", background: "#fff4e5", border: "1px solid #f0c27a", borderRadius: 8, fontSize: 13 }}>
            {a.resume.comptesSansProfil} compte(s) sans profil : le déclencheur d&apos;inscription n&apos;a pas créé
            la ligne. Elle est recréée au premier passage du joueur sur l&apos;accueil.
          </p>
        )}

        <Section titre="Parcours d'un nouveau joueur">
          <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 14 }}>
            <thead>
              <tr style={{ textAlign: "left", color: "#666", fontSize: 12 }}>
                <th style={th}>Étape</th>
                <th style={{ ...th, textAlign: "right" }}>Joueurs</th>
                <th style={{ ...th, textAlign: "right" }}>Du total</th>
                <th style={{ ...th, textAlign: "right" }}>De l&apos;étape précédente</th>
                <th style={{ ...th, width: "38%" }} />
              </tr>
            </thead>
            <tbody>
              {a.entonnoir.map((e, i) => (
                <tr key={e.cle} style={{ borderTop: "1px solid #eee" }}>
                  <td style={td}>{e.libelle}</td>
                  <td style={{ ...td, textAlign: "right", fontVariantNumeric: "tabular-nums" }}>{e.n}</td>
                  <td style={{ ...td, textAlign: "right", fontVariantNumeric: "tabular-nums" }}>{pct(e.n, depart)}</td>
                  <td style={{ ...td, textAlign: "right", fontVariantNumeric: "tabular-nums" }}>
                    {i === 0 ? "" : pct(e.n, a.entonnoir[i - 1].n)}
                  </td>
                  <td style={td}>
                    <div style={{ height: 10, background: "#eceef4", borderRadius: 5 }}>
                      <div
                        style={{
                          height: 10,
                          width: depart > 0 ? `${(e.n / depart) * 100}%` : 0,
                          background: "#3b5bdb",
                          borderRadius: 5,
                        }}
                      />
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <p style={{ margin: "10px 0 0", fontSize: 12, color: "#666" }}>
            Chaque étape suppose les précédentes. Connexion utilisée :{" "}
            {a.parFournisseur.length === 0
              ? "aucun compte"
              : a.parFournisseur.map((f) => `${f.fournisseur} ${f.n}`).join(" · ")}
            .
          </p>
        </Section>

        <Section titre={`Jour par jour · ${a.parJour.length} derniers jours`}>
          <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13 }}>
            <thead>
              <tr style={{ textAlign: "left", color: "#666", fontSize: 12 }}>
                <th style={th}>Jour</th>
                <th style={th}>Inscriptions</th>
                <th style={th}>Parties</th>
                <th style={th}>Joueurs actifs</th>
              </tr>
            </thead>
            <tbody>
              {[...a.parJour].reverse().map((j) => (
                <tr key={j.jour} style={{ borderTop: "1px solid #eee" }}>
                  <td style={{ ...td, fontVariantNumeric: "tabular-nums", whiteSpace: "nowrap" }}>{j.jour}</td>
                  <Barre n={j.inscriptions} max={maxJour} couleur="#2f9e44" />
                  <Barre n={j.parties} max={maxJour} couleur="#3b5bdb" />
                  <Barre n={j.joueursActifs} max={maxJour} couleur="#e8590c" />
                </tr>
              ))}
            </tbody>
          </table>
        </Section>
      </div>
    </div>
  );
}

const th: React.CSSProperties = { padding: "6px 10px", fontWeight: 600 };
const td: React.CSSProperties = { padding: "7px 10px" };

function Tuile({ titre, valeur }: { titre: string; valeur: number | string }) {
  return (
    <div style={{ background: "#fff", border: "1px solid #e3e3ea", borderRadius: 10, padding: "14px 16px" }}>
      <div style={{ fontSize: 12, color: "#666" }}>{titre}</div>
      <div style={{ fontSize: 28, fontWeight: 700, marginTop: 4, fontVariantNumeric: "tabular-nums" }}>{valeur}</div>
    </div>
  );
}

function Section({ titre, children }: { titre: string; children: React.ReactNode }) {
  return (
    <section style={{ marginTop: 28, background: "#fff", border: "1px solid #e3e3ea", borderRadius: 10, padding: "18px 18px 16px" }}>
      <h2 style={{ fontSize: 16, fontWeight: 700, margin: "0 0 12px" }}>{titre}</h2>
      {children}
    </section>
  );
}

function Barre({ n, max, couleur }: { n: number; max: number; couleur: string }) {
  return (
    <td style={td}>
      <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
        <span style={{ width: 28, textAlign: "right", fontVariantNumeric: "tabular-nums", color: n === 0 ? "#bbb" : undefined }}>{n}</span>
        <div style={{ flex: 1, height: 8, background: "#f0f1f5", borderRadius: 4 }}>
          <div style={{ height: 8, width: `${(n / max) * 100}%`, background: couleur, borderRadius: 4 }} />
        </div>
      </div>
    </td>
  );
}
