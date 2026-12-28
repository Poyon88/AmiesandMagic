"use client";

// Présentation d'une alliance par ses FACTIONS.
//
// Mise en page retenue : une seule page, un bloc par faction à la suite, chacun
// ancrable. Les factions sont très inégalement fournis — de 1 à 31 communes — et
// une section courte se lit bien, là où une page entière consacrée à une faction
// d'une seule carte sonnerait creux.
//
// Le portrait d'une faction est DÉRIVÉ du moteur (cf. faction-profile.ts) : races,
// capacités emblématiques, penchant offensif/défensif. Aucune prose à écrire,
// donc rien qui se désaccorde au premier rééquilibrage.

import { useRef } from "react";
import { createPortal } from "react-dom";
import Link from "next/link";
import { useMessages } from "next-intl";
import { useVocab } from "@/i18n/useVocab";
import { getClansForFaction } from "@/lib/card-engine/clans";
import { useHeroText } from "@/i18n/useHeroText";
import { pvDeDepart } from "@/lib/game/hero-hp";
import { useTranslations } from "next-intl";
import AllianceActionBar from "./AllianceActionBar";
import { bricolage } from "@/components/vitrine/font";
import "@/components/vitrine/vitrine.css";
import GameCard from "@/components/cards/GameCard";
import KeywordIcon from "@/components/shared/KeywordIcon";
import { ALLIANCES } from "@/lib/card-engine/constants";
import { KEYWORD_SYMBOLS } from "@/lib/game/keyword-labels";
import { SPELL_KEYWORD_SYMBOLS } from "@/lib/game/spell-keywords";
import type { SpellKeywordId, KeywordMode } from "@/lib/game/types";
import type { Keyword } from "@/lib/game/types";
import type { FactionProfile } from "@/lib/game/faction-profile";
import type { SignatureEntry } from "@/lib/game/faction-signature";
import type { AdditionalCost, CoutKind } from "@/lib/game/faction-costs";
import { jaugeDilatee, type StatProfile } from "@/lib/game/faction-stat-profile";
import { REPLI_TEINTE, REPLI_GLYPHE, RETRAITE_TEINTE, RETRAITE_GLYPHE } from "@/lib/game/repli-theme";
import ExileGlyph from "@/components/cards/ExileGlyph";
import type { Card } from "@/lib/game/types";
import { useEncartSurvol } from "./useEncartSurvol";
import Marque from "@/components/shared/Marque";

// Teinte des filets et des libellés. En hexadécimal plein : le code lui
// accole des suffixes d'opacité (`${OR}55`).
const OR = "#f3f2ee";

/** Au-delà, la liste de races déborde : Le Pacte des Griffes en accueille onze. */
const RACES_AFFICHEES = 4;

/** Le héros qui représente une faction, tel que la page l'affiche. */
export interface HeroDeFaction {
  id: number;
  name: string;
  thumbnail_url: string | null;
  power_name: string | null;
  power_cost: number | null;
  power_description: string | null;
  /** Effets du pouvoir : son texte en est généré. */
  power_effect?: unknown;
  /** Coûts additionnels du pouvoir : annoncés en tête de son texte. */
  power_extra_costs?: unknown;
  /** Illustration du pouvoir — celle que le jeu peint à l'activation. */
  power_image_url: string | null;
  /** Activations autorisées par partie. `null` = illimité. */
  power_usage_limit: number | null;
  /** PV de départ — la contrepartie d'un pouvoir plus ou moins fort. */
  starting_hp?: number | null;
}

interface Section {
  profil: FactionProfile;
  cartes: Card[];
  /** Capacités les plus portées par les cartes de la faction, toutes raretés. */
  signature: SignatureEntry[];
  /** Coûts additionnels assez répandus pour caractériser la faction. Vide le plus
   *  souvent : la section n'apparaît alors pas. */
  couts: AdditionalCost[];
  /** Penchant offensif / défensif MESURÉ sur les créatures de la faction. `null`
   *  quand il y en a trop peu pour que le partage veuille dire quelque chose. */
  stats: StatProfile | null;
  /** Visage de la faction. `null` tant qu'aucun héros ne lui est rattaché. */
  hero: HeroDeFaction | null;
}

/** Glyphe d'un coût additionnel — les mêmes qu'en haut à gauche des cartes,
 *  pour qu'on les reconnaisse sans légende. */
function GlypheCout({ kind }: { kind: CoutKind }) {
  const teintes: Record<CoutKind, string> = {
    life: "#e74c3c", discard: "#bbbbbb", sacrifice: "#a060a0", exile: "#7f8fa6",
    topdeck: REPLI_TEINTE,
    retreat: RETRAITE_TEINTE,
  };
  const couleur = teintes[kind];
  // Même gabarit que `KeywordIcon` dans la liste des capacités (15 px) : les
  // deux listes se lisent l'une sous l'autre, un décalage de taille se voit.
  const TAILLE = 15;
  if (kind === "exile") {
    return <span style={{ display: "inline-flex", lineHeight: 0 }}><ExileGlyph size={TAILLE} color={couleur} /></span>;
  }
  const glyphe = kind === "life" ? "♥" : kind === "discard" ? "🃏" : kind === "topdeck" ? REPLI_GLYPHE : kind === "retreat" ? RETRAITE_GLYPHE : "☠";
  return (
    <span
      aria-hidden="true"
      style={{
        color: couleur, fontSize: TAILLE, lineHeight: 1,
        display: "inline-flex", alignItems: "center", justifyContent: "center",
        width: TAILLE, height: TAILLE,
      }}
    >
      {glyphe}
    </span>
  );
}

/** Teinte d'une entrée : seul un vrai déclencheur en porte une. */
const modeDe = (e: SignatureEntry): KeywordMode | undefined =>
  e.dominant && e.dominant !== "permanent" ? e.dominant : undefined;

/** Clé stable d'une capacité, les deux registres confondus. */
const cle = (e: SignatureEntry) => `${e.spell ? "s" : "c"}:${e.id}`;

/** L'icône d'une capacité, prise dans le bon registre et teintée par le
 *  déclencheur DOMINANT de la faction.
 *
 *  Une capacité n'a pas de couleur en soi : un Renforcement à l'attaque n'est
 *  pas un Renforcement à l'entrée, et c'est l'usage de la faction qui tranche. En cas
 *  d'égalité, `mode` est absent et l'icône reste blanche. */
function Icone({ entree, size }: { entree: SignatureEntry; size: number }) {
  const symbole = entree.spell
    ? SPELL_KEYWORD_SYMBOLS[entree.id as SpellKeywordId]
    : KEYWORD_SYMBOLS[entree.id as Keyword];
  return (
    <KeywordIcon
      symbol={symbole || "✦"}
      size={size}
      // Les surcharges d'icône en base préfixent les sorts — même convention
      // que le verso des cartes.
      keyword={entree.spell ? `spell_${entree.id}` : entree.id}
      mode={modeDe(entree)}
    />
  );
}

/** Ancre d'une section, dérivée du nom canonique de la faction. */
const ancre = (nom: string) =>
  nom.normalize("NFD").replace(/[̀-ͯ]/g, "")
    .toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");

/** Ancre de la section « sans faction » — hors du jeu de noms de factions. */
const ANCRE_SANS_FACTION = "toutes-factions";

export default function AllianceFactionsPage({
  allianceId,
  sections,
  sansFaction,
}: {
  allianceId: string;
  sections: Section[];
  /** Communes de l'alliance n'appartenant à aucune faction. Le constructeur ne les
   *  compte pas dans la limite d'une faction par deck : elles vont partout. */
  sansFaction: Card[];
}) {
  const t = useTranslations("alliances_page");
  // Le catalogue partagé nomme alliances, factions, races et capacités dans la
  // langue active — la page n'a aucun nom propre à traduire.
  const vocab = useMessages() as unknown as {
    vocab?: {
      alliances?: Record<string, { displayName?: string; description?: string }>;
      factions?: Record<string, string>;
      races?: Record<string, string>;
      keywords?: Record<string, { label?: string; desc?: string }>;
      spell_keywords?: Record<string, { label?: string; desc?: string }>;
    };
  };

  const alliance = ALLIANCES[allianceId];
  const nomAlliance = vocab.vocab?.alliances?.[allianceId]?.displayName ?? alliance.displayName;
  const descAlliance = vocab.vocab?.alliances?.[allianceId]?.description ?? alliance.description;
  const nomFaction = (n: string) => vocab.vocab?.factions?.[n] ?? n;
  const nomRace = (r: string) => vocab.vocab?.races?.[r] ?? r;
  // Deux registres, deux espaces de traduction : `incineration` existe des
  // deux côtés et n'y désigne pas la même chose.
  const nomCap = (e: SignatureEntry) =>
    (e.spell ? vocab.vocab?.spell_keywords?.[e.id]?.label : vocab.vocab?.keywords?.[e.id]?.label) ?? e.id;
  const descCap = (e: SignatureEntry) =>
    (e.spell ? vocab.vocab?.spell_keywords?.[e.id]?.desc : vocab.vocab?.keywords?.[e.id]?.desc) ?? "";

  const total = sections.reduce((n, s) => n + s.cartes.length, 0) + sansFaction.length;

  return (
    <main className={`vt ${bricolage.variable}`}>
      <div className="vt-entete">
        <Link href="/landing" className="vt-brand" translate="no"><Marque /></Link>
        <Link href="/landing#alliances" className="vt-link">{t("other_alliances")}</Link>
      </div>

      {/* ── Bandeau d'alliance ─────────────────────────────────────── */}
      <header className="vt-alliance-tete">
        <div className="vt-alliance-tete-texte">
        <h1 className="vt-lecture-titre">{nomAlliance}</h1>
        <p className="vt-lecture-chapo">{descAlliance}</p>
        <p className="vt-lecture-date">{t("commons_count", { count: total, factions: sections.length })}</p>
        </div>

        {/* Sur grand écran, la décision et le sommaire passent à droite du
            titre : la page occupe toute la largeur au lieu d'une colonne. */}
        <div className="vt-alliance-tete-cote">

        {/* La décision se prend ICI, sous les cartes qu'elle engage. La bande
            sait seule ce qu'elle doit proposer — choix gratuit, achat, ou
            rien — et reste muette tant qu'elle l'ignore. */}
        <div className="vt-alliance-action">
          <AllianceActionBar
            allianceId={allianceId}
            nomAlliance={nomAlliance}
            accent={alliance.accent}
          />
        </div>

        {/* Sommaire des factions — la page est longue, on doit pouvoir sauter. */}
        {sections.length > 1 && (
          <nav className="vt-alliance-sommaire">
            {sections.map((s) => (
              <a
                key={s.profil.nom}
                href={`#${ancre(s.profil.nom)}`}
                className="transition-colors"
                style={{
                  padding: "11px 16px",
                  borderRadius: 999,
                  border: `1px solid ${OR}33`,
                  background: "#ffffff08",
                  fontSize: 14,
                  fontWeight: 600,
                  color: "#e0e0e0",
                }}
              >
                {nomFaction(s.profil.nom)}
              </a>
            ))}
            {sansFaction.length > 0 && (
              <a
                href={`#${ANCRE_SANS_FACTION}`}
                style={{
                  padding: "11px 16px",
                  borderRadius: 999,
                  border: `1px solid ${OR}55`,
                  background: `${OR}14`,
                  fontSize: 14,
                  fontWeight: 600,
                  color: `${OR}ee`,
                }}
              >
                {t("no_faction_title")}
              </a>
            )}
          </nav>
        )}
        </div>
      </header>

      {/* ── Un bloc par faction ───────────────────────────────────────── */}
      {sections.map((s, i) => (
        <FactionSection
          key={s.profil.nom}
          section={s}
          index={i}
          couleur={alliance.color}
          accent={alliance.accent}
          nomFaction={nomFaction}
          nomRace={nomRace}
          nomCap={nomCap}
          descCap={descCap}
          t={t}
        />
      ))}

      {/* Après le dernier faction : ce qui n'appartient à aucun d'eux. */}
      {sansFaction.length > 0 && (
        <SansFactionSection
          cartes={sansFaction}
          index={sections.length}
          couleur={alliance.color}
          accent={alliance.accent}
          t={t}
        />
      )}

      <footer className="vt-faction flex flex-wrap items-center gap-3 md:gap-4">
        <BoutonPied href="/landing">{t("back")}</BoutonPied>
        {/* On sort d'une alliance : la suite naturelle est d'en voir une autre,
            pas de remonter à l'accueil. */}
        <BoutonPied href="/landing#alliances">{t("other_alliances")}</BoutonPied>
      </footer>
    </main>
  );
}

function FactionSection({
  section, index, couleur, accent, nomFaction, nomRace, nomCap, descCap, t,
}: {
  section: Section;
  index: number;
  couleur: string;
  accent: string;
  nomFaction: (n: string) => string;
  nomRace: (r: string) => string;
  nomCap: (e: SignatureEntry) => string;
  descCap: (e: SignatureEntry) => string;
  t: ReturnType<typeof useTranslations>;
}) {
  const { profil, cartes } = section;
  const vocabClans = useVocab();
  // Les unités sont rangées par clan (troisième niveau, narratif) ; les actions
  // et ce qui n'a pas de clan suivent, d'un seul tenant.
  const clansDeLaFaction = getClansForFaction(profil.nom);
  const parClan = clansDeLaFaction
    .map((clan) => ({ clan, cartes: cartes.filter((c) => c.clan === clan) }))
    .filter((g) => g.cartes.length > 0);
  const horsClan = cartes.filter((c) => !c.clan || !clansDeLaFaction.includes(c.clan));

  const racesVisibles = profil.races.slice(0, RACES_AFFICHEES);
  const racesEnPlus = profil.races.length - racesVisibles.length;

  return (
    <section
      id={ancre(profil.nom)}
      className="vt-faction"
      // Alternance discrète : les blocs se distinguent sans bordure lourde.
      data-alterne={index % 2 === 1 || undefined}
    >
      <div className="vt-faction-corps">
        <div>
          {/* Titre de la faction + décompte, précédés du visage de la faction */}
          <div className="flex items-center gap-4 flex-wrap">
            {section.hero && <PortraitHero hero={section.hero} couleur={accent} />}
            <h2
              className="vt-faction-titre"
            >
              {nomFaction(profil.nom)}
            </h2>
            <span className="vt-faction-compte">
              {t("commons", { count: cartes.length })}
            </span>
          </div>
          <div
            className="mt-3 mb-7 h-px"
            style={{ background: "#2a2c31" }}
          />

          {/* Le portrait de la faction : races, signature, penchant */}
          <div className="vt-faction-portrait grid gap-6 md:gap-10 md:grid-cols-3 mb-9">
            <Bloc titre={t("races")}>
              <div className="flex flex-wrap gap-1.5">
                {racesVisibles.map((r) => (
                  <Pastille key={r} couleur={couleur}>{nomRace(r)}</Pastille>
                ))}
                {racesEnPlus > 0 && (
                  <Pastille couleur={couleur}>{t("more_races", { count: racesEnPlus })}</Pastille>
                )}
              </div>
            </Bloc>

            <div>
              <Bloc titre={t("signature")}>
                <Signature entrees={section.signature} nomCap={nomCap} descCap={descCap} couleur={couleur} />
              </Bloc>
              {/* Sous les capacités, et seulement quand la faction en a vraiment
                  l'habitude : un coût isolé n'est pas une identité. */}
              {section.couts.length > 0 && (
                <div style={{ marginTop: 18 }}>
                  <Bloc titre={t("costs")}>
                    <ListeSurvolable
                      couleur={couleur}
                      elements={section.couts.map((c) => ({
                        cle: c.kind,
                        icone: <GlypheCout kind={c.kind} />,
                        // Pas de montant dans la liste : il varie d'une carte à
                        // l'autre, et « 2–3 » alourdit sans rien apprendre. Ce
                        // qui compte est QUE la faction paie ainsi.
                        libelle: t(`cost_${c.kind}`),
                        compte: c.count,
                        titre: t(`cost_${c.kind}`),
                        desc: t(`cost_${c.kind}_desc`),
                      }))}
                    />
                  </Bloc>
                </div>
              )}
            </div>

            {/* Rien à montrer quand la faction n'a pas assez de créatures : un
                partage tiré d'une ou deux cartes ne dit rien. */}
            {section.stats && (
              <Bloc titre={t("profile")}>
                <Jauge libelle={t("offense")} part={section.stats.offensif} couleur="#e07a5f" />
                <Jauge libelle={t("defense")} part={section.stats.defensif} couleur="#5f9ee0" />
              </Bloc>
            )}
          </div>

          {/* Les unités, clan par clan : c'est ici que le joueur apprend ce
              qu'est « Tianheng » quand il le lit dans un nom de carte. */}
          {parClan.length > 0 && (
            <div className="mb-8">
              <div style={{ fontSize: 15, fontWeight: 800, color: OR, marginBottom: 14 }}>{t("clans")}</div>
              <div className="flex flex-col gap-7">
                {parClan.map((g) => (
                  <div key={g.clan} data-clan={g.clan}>
                    <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1 mb-3">
                      <span style={{ fontSize: 17, fontWeight: 800, color: "#f3efe6" }}>{vocabClans.clanName(g.clan)}</span>
                      <span style={{ fontSize: 14, color: "#a9a59b" }}>{vocabClans.clanPresentation(g.clan)}</span>
                    </div>
                    <div className="flex flex-wrap gap-3 md:gap-4 justify-center sm:justify-start">
                      {g.cartes.map((c) => (
                        <GameCard key={c.id} card={c} size="sm" />
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Le reste des communes de la faction (actions, objets) */}
          {horsClan.length > 0 && (
            <div>
              {parClan.length > 0 && (
                <div style={{ fontSize: 15, fontWeight: 800, color: OR, marginBottom: 14 }}>{t("clans_other")}</div>
              )}
              <div className="flex flex-wrap gap-3 md:gap-4 justify-center sm:justify-start">
                {horsClan.map((c) => (
                  <GameCard key={c.id} card={c} size="sm" />
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    </section>
  );
}

/** Les communes de l'alliance qui n'ont pas de faction.
 *
 *  Elles ne sont pas un reliquat : elles représentent souvent un tiers à la
 *  moitié du commun d'une alliance, et ce sont les seules que TOUS ses decks
 *  peuvent jouer. D'où une section à part entière, en clôture — pas une note
 *  de bas de page.
 *
 *  Pas de races, pas de signature, pas de jauges : ces repères décrivent un
 *  faction, et il n'y en a pas ici. Une phrase suffit, et elle dit la règle. */
function SansFactionSection({
  cartes, index, couleur: _couleur, accent: _accent, t,
}: {
  cartes: Card[];
  index: number;
  couleur: string;
  accent: string;
  t: ReturnType<typeof useTranslations>;
}) {

  return (
    <section
      id={ANCRE_SANS_FACTION}
      className="vt-faction"
      data-alterne={index % 2 === 1 || undefined}
    >
      <div className="vt-faction-corps">
        <div>
          <div className="flex items-baseline gap-4 flex-wrap">
            <h2
              className="vt-faction-titre"
            >
              {t("no_faction_title")}
            </h2>
            <span className="vt-faction-compte">
              {t("commons", { count: cartes.length })}
            </span>
          </div>
          <div
            className="mt-3 mb-6 h-px"
            style={{ background: "#2a2c31" }}
          />

          <p
            className="mb-9"
            style={{ fontSize: 17, color: "#cfcdc6", maxWidth: "44rem", lineHeight: 1.55 }}
          >
            {t("no_faction_desc")}
          </p>

          <div className="flex flex-wrap gap-3 md:gap-4 justify-center sm:justify-start">
            {cartes.map((c) => (
              <GameCard key={c.id} card={c} size="sm" />
            ))}
          </div>
        </div>
      </div>
    </section>
  );
}

/** Bouton de pied de page. Les deux sont STRICTEMENT identiques : aucun des
 *  deux chemins n'est plus recommandé que l'autre, et une mise en avant se
 *  lisait comme une hiérarchie qui n'existe pas. */
function BoutonPied({ href, children }: { href: string; children: React.ReactNode }) {
  return (
    <Link href={href} className="vt-btn vt-btn--ghost">
      {children}
    </Link>
  );
}

function Bloc({ titre, children }: { titre: string; children: React.ReactNode }) {
  return (
    <div>
      <div
        style={{
          fontSize: 15,
          fontWeight: 800,
          color: OR,
          marginBottom: 10,
        }}
      >
        {titre}
      </div>
      {children}
    </div>
  );
}

function Pastille({ children }: { children: React.ReactNode; couleur?: string }) {
  return (
    <span
      style={{
        padding: "4px 11px",
        borderRadius: 999,
        border: "1px solid #2a2c31",
        background: "#17181c",
        fontSize: 13.5,
        color: "#cfcdc6",
        whiteSpace: "nowrap",
      }}
    >
      {children}
    </span>
  );
}

/** Le VISAGE d'une faction : son héros, et son pouvoir au survol.
 *
 *  L'encart montre l'illustration du pouvoir — celle que le jeu peint à
 *  l'activation — parce qu'un nom de pouvoir seul ne dit rien à qui découvre la
 *  alliance, et que c'est cette image qu'il reverra en partie.
 *
 *  Portail, comme le reste de la page : la section est peinte dans un flux qui
 *  rognerait un encart débordant vers le haut. */
function PortraitHero({ hero }: { hero: HeroDeFaction; couleur?: string }) {
  const { heroName, powerName, powerDesc } = useHeroText();
  const tJeu = useTranslations("game");
  // Marge haute plus large que pour les pastilles : cet encart porte une
  // illustration, il est donc bien plus haut et sortirait de l'écran plus tôt.
  const encart = useEncartSurvol<true>(340);
  const ref = useRef<HTMLButtonElement>(null);
  const montrer = () => encart.montrer(true, ref.current);
  const ouvert = encart.ouverte !== null;

  const nom = heroName(hero);
  const pouvoir = powerName(hero);
  const desc = powerDesc(hero);

  return (
    <>
      <button
        ref={ref}
        type="button"
        onMouseEnter={montrer}
        onMouseLeave={encart.fermer}
        onFocus={montrer}
        onBlur={encart.fermer}
        onClick={() => (ouvert ? encart.fermer() : montrer())}
        aria-label={nom}
        className="transition-transform"
        style={{
          width: 54, height: 54, borderRadius: "50%", flexShrink: 0,
          border: "1px solid #3a3d44",
          background: "#17181c",
          padding: 0, cursor: "help", overflow: "hidden",
          transform: ouvert ? "scale(1.06)" : undefined,
        }}
      >
        {hero.thumbnail_url ? (
          // Portraits servis depuis Supabase Storage : `next/image` refuserait
          // l'hôte sans configuration, et l'optimisation n'apporte rien sur une
          // vignette déjà taillée.
          // eslint-disable-next-line @next/next/no-img-element
          <img src={hero.thumbnail_url} alt="" style={{ width: "100%", height: "100%", objectFit: "cover" }} />
        ) : (
          <span style={{ fontSize: 20, fontWeight: 800, color: OR }} aria-hidden="true">{nom.charAt(0)}</span>
        )}
      </button>

      {ouvert && typeof document !== "undefined" && createPortal(
        <div
          role="tooltip"
          style={{
            ...encart.stylePosition(320),
            borderRadius: 12,
            background: "#17181c",
            border: "1px solid #3a3d44",
            boxShadow: "0 28px 70px rgba(0,0,0,0.7)",
            overflow: "hidden",
          }}
        >
          {hero.power_image_url && (
            // Hauteur LIBRE : `cover` sur 128 px rognait l'illustration haut et
            // bas. Elle est ici pour être vue en entier — c'est la même image
            // que le jeu peint à l'activation du pouvoir.
            // eslint-disable-next-line @next/next/no-img-element
            <img src={hero.power_image_url} alt="" style={{ width: "100%", height: "auto", display: "block" }} />
          )}
          <div style={{ padding: "11px 13px" }}>
            <div style={{ fontSize: 16, color: OR, fontWeight: 800 }}>
              {nom}
            </div>
            {pouvoir && (
              <div style={{ fontSize: 13.5, color: OR, fontWeight: 600, marginTop: 6 }}>
                {pouvoir}
                {typeof hero.power_cost === "number" && (
                  <span style={{ color: "#a3a5ad" }}> · {hero.power_cost} mana</span>
                )}
                {/* Une limite d'activations change tout à la lecture d'un
                    pouvoir : « une fois par partie » n'est pas « à volonté ».
                    Libellé repris du jeu, pour que le joueur lise la même
                    phrase ici et en partie. */}
                {typeof hero.power_usage_limit === "number" && (
                  <span style={{ color: "#a3a5ad" }}>
                    {" · "}{tJeu("power_usage_limit", { limit: hero.power_usage_limit })}
                  </span>
                )}
                <span style={{ color: "#a3a5ad" }}>
                  {" · "}{tJeu("hero_starting_hp", { hp: pvDeDepart({ startingHp: hero.starting_hp }) })}
                </span>
              </div>
            )}
            {desc && (
              <div
                style={{ fontSize: 14, lineHeight: 1.5, color: "#cfcdc6", marginTop: 6 }}
              >
                {desc}
              </div>
            )}
          </div>
        </div>,
        document.body,
      )}
    </>
  );
}

/** Une part du profil de jeu.
 *
 *  La BARRE est dilatée : les partages réels de toutes les factions tiennent entre
 *  39,6 % et 55,8 %, et des barres proportionnelles se ressembleraient toutes.
 *  Le POURCENTAGE EXACT est écrit à côté — c'est lui qui empêche la barre
 *  d'exagérer l'écart qu'elle rend lisible. */
function Jauge({ libelle, part }: { libelle: string; part: number; couleur?: string }) {
  return (
    <div className="flex items-center gap-3" style={{ marginBottom: 7 }}>
      <span style={{ fontSize: 13.5, color: "#cfcdc6", width: 74, flexShrink: 0 }}>{libelle}</span>
      <div style={{ flex: 1, height: 5, borderRadius: 3, background: "#ffffff12", overflow: "hidden", maxWidth: 150 }}>
        <div
          style={{
            height: "100%",
            width: `${Math.round(jaugeDilatee(part) * 100)}%`,
            background: OR,
            borderRadius: 3,
          }}
        />
      </div>
      <span style={{ fontSize: 13, color: "#a3a5ad", width: 42, flexShrink: 0, textAlign: "right", fontVariantNumeric: "tabular-nums" }}>
        {Math.round(part * 100)}&nbsp;%
      </span>
    </div>
  );
}

/** Les capacités emblématiques d'une faction, chacune dépliant son descriptif.
 *
 *  Nommer une capacité ne suffit pas à qui découvre le jeu : « Persécution X »
 *  ou « Sang mêlé » ne disent rien hors contexte. Le texte vient de
 *  `vocab.keywords`, celui-là même que le jeu affiche au dos des cartes — donc
 *  traduit, et jamais un second texte à tenir à jour.
 *
 *  L'encart est monté en PORTAIL : les blocs de portrait vivent dans une grille,
 *  et un survol en bord de colonne se ferait rogner par le débordement. */
/** Un élément d'une liste survolable : ce qu'on voit, et ce que dit l'encart. */
interface ElementSurvolable {
  cle: string;
  icone: React.ReactNode;
  libelle: string;
  /** Couleur du libellé dans la liste. Blanc cassé par défaut. */
  couleur?: string;
  compte: number;
  /** Titre de l'encart — peut porter une précision que la liste n'affiche pas. */
  titre: string;
  desc: string;
}

/** Liste de pastilles dont chacune déplie son descriptif au survol.
 *
 *  PARTAGÉE par les capacités emblématiques et les coûts additionnels. Les deux
 *  se lisent pareil et méritent le même encart ; en écrire deux, c'était
 *  garantir qu'ils divergeraient — la logique de placement du portail à elle
 *  seule (bascule au-dessus/en dessous, recadrage horizontal) n'a aucune raison
 *  d'exister en double.
 *
 *  L'encart est monté en PORTAIL : les blocs vivent dans une grille, et un
 *  survol en bord de colonne se ferait rogner par le débordement. */
function ListeSurvolable({
  elements,
}: {
  elements: ElementSurvolable[];
  /** Conservé pour les appels existants ; la liste n'est plus teintée. */
  couleur?: string;
}) {
  const encart = useEncartSurvol<ElementSurvolable>();
  const refs = useRef(new Map<string, HTMLElement>());

  return (
    <div className="flex flex-wrap gap-x-4 gap-y-2">
      {elements.map((e) => (
        <button
          key={e.cle}
          type="button"
          ref={(el) => { if (el) refs.current.set(e.cle, el); }}
          onMouseEnter={() => encart.montrer(e, refs.current.get(e.cle) ?? null)}
          onMouseLeave={encart.fermer}
          // Clavier et tactile : sans ça, l'encart n'existerait qu'à la souris.
          onFocus={() => encart.montrer(e, refs.current.get(e.cle) ?? null)}
          onBlur={encart.fermer}
          onClick={() => (encart.estOuvert((o) => o.cle === e.cle)
            ? encart.fermer()
            : encart.montrer(e, refs.current.get(e.cle) ?? null))}
          className="inline-flex items-center gap-1.5 transition-colors"
          style={{
            fontSize: 14,
            color: e.couleur ?? "#cfcdc6",
            background: "none",
            border: "none",
            padding: "3px 0",
            cursor: "help",
            borderBottom: "1px dotted #5a5d66",
          }}
        >
          {e.icone}
          {/* Pas de mot du déclencheur dans la LISTE : elle doit rester
              parcourable d'un coup d'œil. La couleur suffit à le signaler ;
              le mot, lui, attend l'encart. */}
          {e.libelle}
          {/* Le décompte rend le classement vérifiable : le visiteur voit
              combien de cartes sont concernées, plutôt qu'un palmarès qu'il
              devrait croire sur parole. */}
          <span style={{ fontSize: 12.5, color: "#a3a5ad" }}>×{e.compte}</span>
        </button>
      ))}

      {encart.ouverte && typeof document !== "undefined" && createPortal(
        <div
          role="tooltip"
          style={{
            ...encart.stylePosition(280),
            padding: "13px 15px",
            borderRadius: 12,
            background: "#17181c",
            border: "1px solid #3a3d44",
            boxShadow: "0 28px 70px rgba(0,0,0,0.7)",
          }}
        >
          <div className="flex items-center gap-2" style={{ marginBottom: 6 }}>
            {encart.ouverte.icone}
            <span style={{ fontSize: 15, color: encart.ouverte.couleur ?? "#fff", fontWeight: 800 }}>
              {encart.ouverte.titre}
            </span>
          </div>
          <div
            style={{ fontSize: 14, lineHeight: 1.5, color: "#cfcdc6" }}
          >
            {encart.ouverte.desc}
          </div>
        </div>,
        document.body,
      )}
    </div>
  );
}

/** Les capacités emblématiques d'une faction, chacune dépliant son descriptif.
 *
 *  Nommer une capacité ne suffit pas à qui découvre le jeu : « Persécution X »
 *  ou « Sang mêlé » ne disent rien hors contexte. Le texte vient de
 *  `vocab.keywords`, celui-là même que le jeu affiche au dos des cartes — donc
 *  traduit, et jamais un second texte à tenir à jour. */
function Signature({
  entrees, nomCap, descCap, couleur,
}: {
  entrees: SignatureEntry[];
  nomCap: (e: SignatureEntry) => string;
  descCap: (e: SignatureEntry) => string;
  couleur: string;
}) {
  const vocab = useVocab();
  // Le mot du déclencheur — sauf en cas d'ÉGALITÉ, où il n'y a rien à affirmer.
  //
  // Ici, et ICI SEULEMENT, « Permanent » s'affiche encore : le dos des cartes ne
  // le dit plus (il s'y confondait avec la permanence d'un emblème), mais cette
  // vitrine en a besoin pour séparer un profil dominant permanent d'une égalité
  // entre déclencheurs. Les deux sont blancs — le mot est le seul écart.
  const badge = (e: SignatureEntry) =>
    e.dominant === null ? null : vocab.triggerBadge(modeDe(e));

  return (
    <ListeSurvolable
      couleur={couleur}
      elements={entrees.map((e) => {
        const d = badge(e);
        return {
          cle: cle(e),
          icone: <Icone entree={e} size={15} />,
          // Pas de mot du déclencheur dans la LISTE : elle doit rester
          // parcourable d'un coup d'œil. La couleur suffit à le signaler ;
          // le mot, lui, attend l'encart.
          libelle: nomCap(e),
          couleur: d?.color ?? "#fff",
          compte: e.count,
          titre: d ? `${nomCap(e)} (${d.label})` : nomCap(e),
          desc: descCap(e),
        };
      })}
    />
  );
}
