// MENTORS — le héros qui guide le joueur, un par alliance de départ. C'est le
// héros par défaut de l'alliance (`heroes.is_default_alliance`) ; le joueur
// l'incarne aussi pendant les leçons. Proposition à valider par Fab.
//
// Les explications de règles sont communes à tous ; seule la salutation change.
export const MENTORS: Record<string, { heroId: number; salut: string }> = {
  "Élémentaires": { heroId: 43, salut: "Les éléments t'écoutent." },
  "Elfes": { heroId: 40, salut: "Que la forêt te garde." },
  "EmpireDuMilieu": { heroId: 53, salut: "Avance sans bruit, et regarde bien." },
  "Hommes-Bêtes": { heroId: 47, salut: "La jungle t'observe, montre-lui tes griffes." },
  "Humains": { heroId: 33, salut: "L'aube se lève sur ton armée." },
  "LegionsDechues": { heroId: 28, salut: "Écoute bien, recrue : je ne répéterai pas." },
  "Morts-Vivants": { heroId: 31, salut: "Approche. Les morts ont beaucoup à t'apprendre." },
  "Nains": { heroId: 35, salut: "Par ma barbe, te voilà enfin !" },
  "RoyaumesDuSoleil": { heroId: 45, salut: "Le soleil se lève pour toi." },
};

/** Alliance jouée par l'ordinateur face à chaque alliance du joueur. */
export const ADVERSAIRE: Record<string, string> = {
  "Élémentaires": "LegionsDechues",
  "Elfes": "LegionsDechues",
  "EmpireDuMilieu": "Morts-Vivants",
  "Hommes-Bêtes": "Humains",
  "Humains": "LegionsDechues",
  "LegionsDechues": "Humains",
  "Morts-Vivants": "Humains",
  "Nains": "LegionsDechues",
  "RoyaumesDuSoleil": "Morts-Vivants",
};

export function estAllianceDeLecon(a: unknown): a is string {
  return typeof a === "string" && a in MENTORS;
}
