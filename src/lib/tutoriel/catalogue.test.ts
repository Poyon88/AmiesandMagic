import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { catalogueTutoriel } from "./catalogue";

describe("catalogue des textes du tutoriel", () => {
  it("messages/fr.json est à jour — sinon : npm run tutoriel:textes, puis le pipeline de traduction", () => {
    const fr = JSON.parse(readFileSync("messages/fr.json", "utf8")) as { lecons?: unknown };
    expect(fr.lecons).toEqual(catalogueTutoriel());
  });
  it("aucun texte vide, aucune clé à point", () => {
    const visiter = (n: unknown, chemin: string) => {
      if (typeof n === "string") { expect(n.trim(), chemin).not.toBe(""); return; }
      for (const [k, v] of Object.entries(n as Record<string, unknown>)) {
        expect(k, chemin).not.toContain(".");
        visiter(v, `${chemin}.${k}`);
      }
    };
    visiter(catalogueTutoriel(), "lecons");
  });
});
