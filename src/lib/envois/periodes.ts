// Bornes d'une période, en temps universel. Fin EXCLUE.
import type { Periode } from "./types";

const JOUR = 86_400_000;

function minuit(d: Date): Date {
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
}

const DATE = /^\d{4}-\d{2}-\d{2}$/;

/** Date AAAA-MM-JJ valide (le 31 février ne l'est pas). */
export function dateValide(s: unknown): s is string {
  if (typeof s !== "string" || !DATE.test(s)) return false;
  const d = new Date(`${s}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
}

/** [début, fin[ — `null` = sans borne. */
export function bornes(p: Periode, maintenant: Date): { debut: Date | null; fin: Date | null } {
  switch (p.type) {
    case "toujours":
      return { debut: null, fin: null };
    case "derniers_jours":
      return { debut: new Date(maintenant.getTime() - p.jours * JOUR), fin: null };
    case "semaine_en_cours": {
      // Semaine du lundi au dimanche.
      const j = minuit(maintenant);
      const depuisLundi = (j.getUTCDay() + 6) % 7;
      return { debut: new Date(j.getTime() - depuisLundi * JOUR), fin: null };
    }
    case "mois_en_cours":
      return { debut: new Date(Date.UTC(maintenant.getUTCFullYear(), maintenant.getUTCMonth(), 1)), fin: null };
    case "mois_precedent":
      return {
        debut: new Date(Date.UTC(maintenant.getUTCFullYear(), maintenant.getUTCMonth() - 1, 1)),
        fin: new Date(Date.UTC(maintenant.getUTCFullYear(), maintenant.getUTCMonth(), 1)),
      };
    case "absolue":
      return {
        debut: new Date(`${p.debut}T00:00:00Z`),
        fin: new Date(new Date(`${p.fin}T00:00:00Z`).getTime() + JOUR),
      };
  }
}

export function dansLaPeriode(instant: string | null | undefined, p: Periode, maintenant: Date): boolean {
  if (!instant) return false;
  const t = new Date(instant).getTime();
  if (Number.isNaN(t)) return false;
  const { debut, fin } = bornes(p, maintenant);
  return (!debut || t >= debut.getTime()) && (!fin || t < fin.getTime());
}

const jj = (s: string) => `${s.slice(8, 10)}/${s.slice(5, 7)}/${s.slice(0, 4)}`;

export function libellePeriode(p: Periode): string {
  switch (p.type) {
    case "toujours": return "depuis toujours";
    case "derniers_jours": return p.jours === 1 ? "depuis 24 heures" : `sur les ${p.jours} derniers jours`;
    case "semaine_en_cours": return "cette semaine (depuis lundi)";
    case "mois_en_cours": return "ce mois-ci";
    case "mois_precedent": return "le mois dernier";
    case "absolue": return p.debut === p.fin ? `le ${jj(p.debut)}` : `du ${jj(p.debut)} au ${jj(p.fin)}`;
  }
}
