// Le guide « Comment jouer » est rendu par `tt.rich` : une balise perdue ou
// renommée dans une traduction fait planter le rendu de la section, et une
// apostrophe droite devant une balise ou un repère est lue comme un
// échappement. Ce test compare chaque langue au français.
import { describe, expect, it } from "vitest";
import fs from "node:fs";

const LANGUES = ["en", "es", "de", "it", "pt", "ja", "zh", "ru", "ar", "ko", "zh-TW", "tr", "pl"];
type Arbre = { [cle: string]: string | Arbre };
const lire = (l: string) => (JSON.parse(fs.readFileSync(`messages/${l}.json`, "utf8")) as { tutorial: Arbre }).tutorial;
const aplatir = (a: Arbre, p = ""): Record<string, string> =>
  Object.entries(a).reduce<Record<string, string>>((o, [k, v]) =>
    typeof v === "string" ? { ...o, [p + k]: v } : { ...o, ...aplatir(v, `${p}${k}.`) }, {});
/** Noms des balises employées. Une langue peut découper autrement ce qu'elle met
 *  en valeur (deux <hi> là où le français en a un) : ce qui compte, c'est de
 *  n'employer que des balises que la page sait rendre, et de les refermer. */
const noms = (s: string) => [...new Set([...s.matchAll(/<\/?([a-z]+)>/g)].map((m) => m[1]))].sort();
const equilibre = (s: string) => noms(s).every((n) => (s.match(new RegExp(`<${n}>`, "g")) ?? []).length === (s.match(new RegExp(`</${n}>`, "g")) ?? []).length);
const reperes = (s: string) => [...new Set([...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]))].sort();

const FR = aplatir(lire("fr"));

describe("guide « Comment jouer » — messages traduits", () => {
  it.each(LANGUES)("%s : mêmes clés, balises connues et refermées, mêmes repères que le français", (langue) => {
    const cible = aplatir(lire(langue));
    const fautes: string[] = [];
    for (const [cle, fr] of Object.entries(FR)) {
      const t = cible[cle];
      if (t === undefined) { fautes.push(`${cle} : absente`); continue; }
      if (noms(t).join() !== noms(fr).join()) fautes.push(`${cle} : balises <${noms(t)}> ≠ <${noms(fr)}>`);
      if (!equilibre(t)) fautes.push(`${cle} : balise non refermée`);
      if (reperes(t).join() !== reperes(fr).join()) fautes.push(`${cle} : repères {${reperes(t)}} ≠ {${reperes(fr)}}`);
      if (/'[<{]/.test(t)) fautes.push(`${cle} : apostrophe droite devant une balise ou un repère`);
    }
    expect(fautes).toEqual([]);
  });

  it("le français lui-même n'a pas d'apostrophe droite devant une balise ou un repère", () => {
    expect(Object.entries(FR).filter(([, v]) => /'[<{]/.test(v)).map(([k]) => k)).toEqual([]);
  });
});
