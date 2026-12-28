// Tableau d'activité de la bêta, calculé depuis NOS propres tables : aucun
// traceur, donc rien à déclarer ni à faire consentir. Fonction pure — la page
// /admin/activite lit la base et lui passe les lignes.
//
// Deux choix à connaître avant de lire un chiffre :
//   - le personnel (rôles `admin` et `testeur`) est EXCLU de tout : sur une
//     bêta de quelques dizaines de joueurs, nos propres parties fausseraient
//     tous les taux ;
//   - les jours sont des jours UTC, comme la « première victoire du jour ».

export interface CompteAuth {
  id: string;
  created_at: string;
  email_confirmed_at: string | null;
  /** `app_metadata.provider` : "email", "google"… */
  provider: string | null;
}

export interface ProfilLu {
  id: string;
  role: string | null;
  username_confirmed: boolean | null;
  starter_alliance: string | null;
}

export interface PartieLue {
  player1_id: string | null;
  player2_id: string | null;
  status: string;
  created_at: string;
}

export interface EtapeEntonnoir {
  cle: string;
  libelle: string;
  n: number;
}

export interface JourActivite {
  /** AAAA-MM-JJ (UTC). */
  jour: string;
  inscriptions: number;
  parties: number;
  joueursActifs: number;
}

export interface Activite {
  entonnoir: EtapeEntonnoir[];
  parJour: JourActivite[];
  resume: {
    comptes: number;
    personnelExclu: number;
    comptesSansProfil: number;
    actifs7: number;
    actifs30: number;
    parties7: number;
    parties30: number;
    /** Part des parties closes des 30 derniers jours qui ont été abandonnées, ou null sans partie close. */
    tauxAbandon30: number | null;
  };
  parFournisseur: { fournisseur: string; n: number }[];
}

const JOUR_MS = 86_400_000;
const ROLES_PERSONNEL = new Set(["admin", "testeur"]);

const jourUTC = (iso: string | number | Date) => new Date(iso).toISOString().slice(0, 10);

export function calculerActivite(entree: {
  comptes: CompteAuth[];
  profils: ProfilLu[];
  /** `user_id` de chaque deck (doublons admis). */
  proprietairesDeDeck: string[];
  parties: PartieLue[];
  maintenant: Date;
  jours?: number;
}): Activite {
  const { comptes, profils, proprietairesDeDeck, parties, maintenant } = entree;
  const jours = entree.jours ?? 30;

  const profilParId = new Map(profils.map((p) => [p.id, p]));
  const personnel = new Set(
    profils.filter((p) => ROLES_PERSONNEL.has(p.role ?? "")).map((p) => p.id),
  );
  const joueurs = comptes.filter((c) => !personnel.has(c.id));
  const avecDeck = new Set(proprietairesDeDeck);

  // Une partie ne compte que par ses joueurs hors personnel ; une partie entre
  // deux membres du personnel disparaît donc entièrement.
  const partiesJoueurs = parties
    .map((p) => ({
      ...p,
      joueurs: [p.player1_id, p.player2_id].filter(
        (id): id is string => !!id && !personnel.has(id),
      ),
    }))
    .filter((p) => p.joueurs.length > 0);
  const aJoue = new Set(partiesJoueurs.flatMap((p) => p.joueurs));

  // Entonnoir CUMULATIF : chaque étape suppose les précédentes, sinon un compte
  // réparé à la main ferait remonter une étape au-dessus de celle d'avant.
  const etapes: { cle: string; libelle: string; garde: (c: CompteAuth) => boolean }[] = [
    { cle: "compte", libelle: "Compte créé", garde: () => true },
    { cle: "email", libelle: "Email confirmé", garde: (c) => !!c.email_confirmed_at },
    { cle: "profil", libelle: "Profil créé", garde: (c) => profilParId.has(c.id) },
    {
      cle: "pseudo",
      libelle: "Pseudo choisi",
      garde: (c) => profilParId.get(c.id)?.username_confirmed === true,
    },
    {
      cle: "alliance",
      libelle: "Alliance choisie",
      garde: (c) => !!profilParId.get(c.id)?.starter_alliance,
    },
    { cle: "deck", libelle: "Deck créé", garde: (c) => avecDeck.has(c.id) },
    { cle: "partie", libelle: "Au moins une partie", garde: (c) => aJoue.has(c.id) },
  ];
  let restants = joueurs;
  const entonnoir = etapes.map((e) => {
    restants = restants.filter(e.garde);
    return { cle: e.cle, libelle: e.libelle, n: restants.length };
  });

  // Fenêtre glissante : `jours` jours UTC, aujourd'hui compris.
  const finJour = Date.parse(`${jourUTC(maintenant)}T00:00:00Z`);
  const parJour: JourActivite[] = [];
  const index = new Map<string, JourActivite & { actifs: Set<string> }>();
  for (let i = jours - 1; i >= 0; i--) {
    const ligne = {
      jour: jourUTC(finJour - i * JOUR_MS),
      inscriptions: 0,
      parties: 0,
      joueursActifs: 0,
      actifs: new Set<string>(),
    };
    index.set(ligne.jour, ligne);
  }
  for (const c of joueurs) {
    const l = index.get(jourUTC(c.created_at));
    if (l) l.inscriptions++;
  }
  for (const p of partiesJoueurs) {
    const l = index.get(jourUTC(p.created_at));
    if (!l) continue;
    l.parties++;
    for (const id of p.joueurs) l.actifs.add(id);
  }
  for (const l of index.values()) {
    parJour.push({
      jour: l.jour,
      inscriptions: l.inscriptions,
      parties: l.parties,
      joueursActifs: l.actifs.size,
    });
  }

  const depuis = (n: number) => maintenant.getTime() - n * JOUR_MS;
  const fenetre = (n: number) =>
    partiesJoueurs.filter((p) => Date.parse(p.created_at) >= depuis(n));
  const actifs = (n: number) => new Set(fenetre(n).flatMap((p) => p.joueurs)).size;
  const closes30 = fenetre(30).filter((p) => p.status === "finished" || p.status === "abandoned");
  const abandonnees30 = closes30.filter((p) => p.status === "abandoned").length;

  const fournisseurs = new Map<string, number>();
  for (const c of joueurs) {
    const f = c.provider ?? "inconnu";
    fournisseurs.set(f, (fournisseurs.get(f) ?? 0) + 1);
  }

  return {
    entonnoir,
    parJour,
    resume: {
      comptes: joueurs.length,
      personnelExclu: comptes.length - joueurs.length,
      comptesSansProfil: joueurs.filter((c) => !profilParId.has(c.id)).length,
      actifs7: actifs(7),
      actifs30: actifs(30),
      parties7: fenetre(7).length,
      parties30: fenetre(30).length,
      tauxAbandon30: closes30.length > 0 ? abandonnees30 / closes30.length : null,
    },
    parFournisseur: [...fournisseurs.entries()]
      .map(([fournisseur, n]) => ({ fournisseur, n }))
      .sort((a, b) => b.n - a.n || a.fournisseur.localeCompare(b.fournisseur)),
  };
}
