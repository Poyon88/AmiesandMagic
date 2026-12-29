"use client";

// Toute la prose du guide vit dans les messages (`tutorial.*`) et se lit par
// `useRiche` : rien n'est écrit en français ici, sans quoi la page resterait à
// moitié traduite dans les autres langues.

import { useMemo, useState } from "react";
import { cinzel, crimson, GoalSection, Hi, P, Section, Stat } from "@/components/tutorial/TutorialParts";
import HomeHeader from "@/components/home/HomeHeader";
import KeywordIcon from "@/components/shared/KeywordIcon";
import AmAtmosphere from "@/components/ui/AmAtmosphere";
import AmHeading from "@/components/ui/AmHeading";
import AmPanel from "@/components/ui/AmPanel";
import SommaireLecons from "@/components/tutoriel/SommaireLecons";
import { useHabillage } from "@/components/tutoriel/useHabillage";
import { useTranslations } from "next-intl";
import Image from "next/image";
import { ABILITIES, CREATURE_ABILITIES, SPELL_ABILITIES } from "@/lib/game/abilities";
import { ALLIANCES, getAllFactionNames } from "@/lib/card-engine/constants";
import { useSafeT, useVocab } from "@/i18n/useVocab";
import { getClansForFaction } from "@/lib/card-engine/clans";
import {
  HERO_MAX_HP,
  DECK_SIZE,
  STARTING_HAND_SIZE,
  FIRST_PLAYER_HAND_SIZE,
  MAX_HAND_SIZE,
  MAX_BOARD_SIZE,
  MAX_MANA,
  STARTING_MANA,
  MAX_SAME_CAPABILITY,
  CAPABILITY_LIMIT_OVERRIDES,
  MAX_EPARGNE,
  MAX_FOI,
  MAX_CONQUETE,
  MAX_INVENTIONS_MACHINE,
  EXPLORATION_PALIER,
  MAX_EVEIL,
  CHOICE_TIMER_SECONDS,
  TURN_TIMER_SECONDS,
  TURN_TIMER_OPENING_SECONDS,
  TOURS_CHRONO_COURT,
  TOURS_INACTIFS_FORFAIT,
} from "@/lib/game/constants";
import { HERO_HP_MIN, HERO_HP_MAX } from "@/lib/game/hero-hp";
import { MAX_OBJETS_PAR_UNITE } from "@/lib/game/items";
import { MAX_OBJETS_EN_JEU } from "@/lib/game/constants";
import { regleDecouverteActivee, varianteDecouverte } from "@/lib/game/decouverte";
import { keywordModeColor } from "@/lib/game/keyword-labels";
import type { Emblem, KeywordMode } from "@/lib/game/types";
import { CostShield, EquipToken, StatShields } from "@/components/card/CardCounters";
import { RightSlots, type CostType } from "@/components/card/CardTokens";
import ComposedMarker from "@/components/cards/ComposedMarker";
import AllAlliesMarker from "@/components/cards/AllAlliesMarker";
import CounterMedallion, { MachineGear } from "@/components/game/orbite/CounterMedallion";
import CounterIcon, { type CounterKind } from "@/components/game/orbite/counter-icons";
import EmblemDiamond from "@/components/game/orbite/EmblemDiamond";

// ── Design tokens (Arcane War-Codex design system) ────────────────────────────

/** Carte « vitrine » illustrant une faction ou une alliance, choisie côté serveur. */
export interface FactionVisual {
  id: number;
  name: string;
  imageUrl: string;
  rarity?: string | null;
}

interface TutorialViewProps {
  username: string;
  goldBalance: number;
  factionVisuals?: Record<string, FactionVisual>;
  allianceVisuals?: Record<string, FactionVisual[]>;
  /** Étapes du tutoriel jouable déjà franchies par le joueur. */
  leconsFaites?: string[];
}

type Track = "lecons" | "beginner" | "tcg" | "alliances";

/** « Chant : 24 » — liste lisible des capacités qui dérogent au plafond commun.
 *  DÉRIVÉE de CAPABILITY_LIMIT_OVERRIDES, jamais recopiée : une dérogation
 *  ajoutée au moteur sans être annoncée ici ferait mentir les règles du jeu. */
const DEROGATIONS_PLAFOND = [...CAPABILITY_LIMIT_OVERRIDES]
  .map(([id, max]) => `${ABILITIES[id]?.creature?.label ?? ABILITIES[id]?.label ?? id} : ${max}`)
  .join(", ");

export default function TutorialView({
  username, goldBalance, factionVisuals = {}, allianceVisuals = {}, leconsFaites = [],
}: TutorialViewProps) {
  const habillage = useHabillage();
  const t = useTranslations("home");
  const tt = useTranslations("tutorial");
  const [track, setTrack] = useState<Track>("lecons");

  return (
    <div className="min-h-screen bg-am-bg-0 text-am-ink">
      <AmAtmosphere />

      <HomeHeader
        username={username}
        goldBalance={goldBalance}
        backHref="/"
        backLabel={t('tutorial_back')}
      />

      <main
        id="main-content"
        className="relative px-4 md:px-10 pt-28 md:pt-32 pb-20 min-h-screen"
      >
        {/* Title */}
        <div className="am-animate-rise mb-10 md:mb-12">
          <AmHeading
            as="h1"
            eyebrow={tt('page_eyebrow')}
            subtitle={tt('page_subtitle')}
          >
            {tt('page_title')}
          </AmHeading>
        </div>

        {/* Track switch */}
        <div className="flex flex-wrap justify-center gap-3 mb-10 am-animate-fade" style={{ animationDelay: "120ms" }}>
          <TrackButton active={track === "lecons"} onClick={() => setTrack("lecons")} label={habillage.ongletLecons} />
          <TrackButton active={track === "beginner"} onClick={() => setTrack("beginner")} label={tt('track_beginner')} />
          <TrackButton active={track === "tcg"} onClick={() => setTrack("tcg")} label={tt('track_tcg')} />
          <TrackButton active={track === "alliances"} onClick={() => setTrack("alliances")} label={tt('track_alliances')} />
        </div>

        <div className="max-w-4xl mx-auto">
          {track === "lecons" && <SommaireLecons faites={leconsFaites} />}
          {track === "beginner" && <BeginnerGuide />}
          {track === "tcg" && <TcgGuide />}
          {track === "alliances" && (
            <AlliancesGuide factionVisuals={factionVisuals} allianceVisuals={allianceVisuals} />
          )}

          {/* Keyword reference — auto-generated from the ability registry. Hors
              de l'onglet Alliances, qui décrit des camps et non des mots-clés. */}
          {track !== "alliances" && track !== "lecons" && <KeywordReference />}
        </div>
      </main>
    </div>
  );
}

// ── Track toggle button ───────────────────────────────────────────────────────
function TrackButton({ active, onClick, label }: { active: boolean; onClick: () => void; label: string }) {
  return (
    <button
      onClick={onClick}
      aria-pressed={active}
      className={`${cinzel} am-btn ${active ? "am-btn-gold am-btn-sheen" : "am-btn-ghost"} px-4 py-2 text-sm md:text-base`}
    >
      {label}
    </button>
  );
}

// ── Shared layout primitives ──────────────────────────────────────────────────
function Bullets({ items }: { items: React.ReactNode[] }) {
  return (
    <ul className="space-y-3">
      {items.map((it, i) => (
        <li key={i} className={`${crimson} text-am-ink/90 leading-[1.8] flex gap-3`} style={{ fontSize: 16 }}>
          <span className="text-am-gold-bright shrink-0 mt-0.5" aria-hidden="true">◆</span>
          <span>{it}</span>
        </li>
      ))}
    </ul>
  );
}

// ── Visuels de démonstration ──────────────────────────────────────────────────
// Les écus, jetons, médaillons et losanges ci-dessous sont les COMPOSANTS DU JEU,
// pas des images : la page suit d'elle-même toute retouche de leur dessin.

/** Gabarit de carte vide (proportions d'une GameCard) : conteneur de taille pour
 *  les écus, dimensionnés en cqw comme sur une vraie carte. */
function Demo({ legende, children, pointe = false, petite = false }: {
  legende: string; children: React.ReactNode; pointe?: boolean; petite?: boolean;
}) {
  const w = petite ? 96 : 124;
  return (
    <figure className="m-0 flex flex-col items-center" style={{ width: w + 24 }}>
      <div style={{
        position: "relative", width: w, height: Math.round(w * 1.4), containerType: "inline-size",
        background: "linear-gradient(160deg, #24243c, #0d0d1a)",
        border: pointe ? "none" : "2px solid #3d3d5c", borderRadius: pointe ? 0 : 8,
        clipPath: pointe ? "polygon(0 0, 100% 0, 100% 92%, 50% 100%, 0 92%)" : undefined,
      }}>
        {children}
      </div>
      <figcaption className={`${crimson} italic text-am-ink-soft mt-2 text-center leading-tight`} style={{ fontSize: 13 }}>
        {legende}
      </figcaption>
    </figure>
  );
}

/** Élément d'orbite isolé, avec sa légende. */
function Pastille({ legende, children }: { legende: string; children: React.ReactNode }) {
  return (
    <figure className="m-0 flex flex-col items-center" style={{ width: 96 }}>
      <div className="flex items-center justify-center" style={{ height: 56 }}>{children}</div>
      <figcaption className={`${crimson} italic text-am-ink-soft mt-1 text-center leading-tight`} style={{ fontSize: 13 }}>
        {legende}
      </figcaption>
    </figure>
  );
}

/** Une même icône de capacité, déclinée par déclencheur et par marqueur. */
function IconeDemo({ mode, compose = false, toutes = false, soi = false, singulier = false, barree = false }: {
  mode?: KeywordMode; compose?: boolean; toutes?: boolean; soi?: boolean; singulier?: boolean; barree?: boolean;
}) {
  const libelleSoi = useTranslations("tutorial")("mark_self_label");
  return (
    <span className="shrink-0 inline-flex items-center justify-center rounded-[var(--am-r-sm)] bg-am-bg-0 border border-am-gold/30"
      style={{ width: 40, height: 40 }}>
      <span style={{ position: "relative", display: "inline-flex", lineHeight: 0 }}>
        <KeywordIcon symbol="💥" keyword="impact" size={26} mode={mode} singulier={singulier} barred={barree} />
        {compose && <ComposedMarker mode={mode} size={9} />}
        {toutes && <AllAlliesMarker size={11} color={keywordModeColor(mode)} />}
        {soi && <AllAlliesMarker letter="S" size={11} color={keywordModeColor(mode)} label={libelleSoi} />}
      </span>
    </span>
  );
}

function Marqueur({ icone, nom, children }: { icone: React.ReactNode; nom: string; children: React.ReactNode }) {
  return (
    <div className="flex items-start gap-3 am-gild-border rounded-[var(--am-r-md)] bg-am-bg-1 px-3 py-2.5">
      {icone}
      <div className="min-w-0">
        <div className={`${cinzel} text-am-gold-bright font-semibold`} style={{ fontSize: 14 }}>{nom}</div>
        <div className={`${crimson} text-am-ink-soft leading-snug`} style={{ fontSize: 14 }}>{children}</div>
      </div>
    </div>
  );
}

/** Poignées de bulle neutres : sur cette page, les éléments d'orbite sont des
 *  illustrations, leur texte est écrit juste à côté. */
const BULLE_INERTE = { attacher: () => {}, consume: () => false, handlers: {} };

const COUTS_DEMO: CostType[] = ["vie", "defausse", "sacrifice", "exil", "repli"];

const COMPTEURS_DEMO: { kind: CounterKind; teinte: string; total: number; valeur: number }[] = [
  { kind: "epargne", teinte: "var(--orbit-epargne)", total: MAX_EPARGNE, valeur: 4 },
  { kind: "foi", teinte: "var(--orbit-foi)", total: MAX_FOI, valeur: 3 },
  { kind: "conquete", teinte: "var(--orbit-conquete)", total: MAX_CONQUETE, valeur: 2 },
  { kind: "exploration", teinte: "var(--orbit-exploration)", total: EXPLORATION_PALIER, valeur: 1 },
];

const EMBLEMES_DEMO: { id: string; e: Emblem }[] = [
  { id: "permanent", e: { abilityId: "commandement", params: { amount: 1 }, stacks: 1 } },
  { id: "timed", e: { abilityId: "terreur", stacks: 1, duration: 2 } },
  { id: "triggered", e: { composed: { content: "deal_damage", magnitude: { x: 1 }, target: { entity: "hero", count: 1, side: "enemy", location: "board", designation: "automatic" } }, trigger: "on_end_of_turn", stacks: 2 } },
  { id: "curse", e: { abilityId: "terreur", stacks: 1, malediction: true } },
];

/** Un déclencheur par couleur ; le nom et le moment sont dans les messages
 *  (`tutorial.trig_<id>_name` / `_when`). */
const DECLENCHEURS_DEMO: { id: string; mode?: KeywordMode }[] = [
  { id: "permanent" }, { id: "entry", mode: "entry" }, { id: "tap", mode: "tap" }, { id: "attack", mode: "attack" },
  { id: "death", mode: "death" }, { id: "wound", mode: "wound" }, { id: "low_hp", mode: "low_hp" },
  { id: "start_of_turn", mode: "start_of_turn" }, { id: "end_of_turn", mode: "end_of_turn" },
  { id: "return", mode: "return" }, { id: "draw", mode: "draw" }, { id: "delay", mode: "delay" },
];

// ── Texte enrichi ─────────────────────────────────────────────────────────────
// TOUTE la prose du guide vit dans les messages (`tutorial.*`) : écrite en dur
// ici, elle restait en français dans les treize autres langues. Les passages
// mis en valeur y sont balisés (<hi>…</hi>), les couleurs de déclencheur aussi.
const teinte = (mode: KeywordMode) => function Teinte(c: React.ReactNode) {
  return <span style={{ color: keywordModeColor(mode)! }}>{c}</span>;
};
const BALISES = {
  hi: (c: React.ReactNode) => <Hi>{c}</Hi>,
  teal: (c: React.ReactNode) => <span style={{ color: "#0D9488" }}>{c}</span>,
  centry: teinte("entry"), ctap: teinte("tap"), cattack: teinte("attack"), cdeath: teinte("death"),
  cwound: teinte("wound"), clowhp: teinte("low_hp"), cstart: teinte("start_of_turn"), cend: teinte("end_of_turn"),
  creturn: teinte("return"), cdraw: teinte("draw"), cdelay: teinte("delay"),
};

/** `r("cle", { max: 10 })` : le message `tutorial.cle`, balises rendues. */
function useRiche() {
  const tt = useTranslations("tutorial");
  return (cle: string, valeurs: Record<string, string | number> = {}) => tt.rich(cle, { ...valeurs, ...BALISES });
}

// ── Beginner guide (complete) ─────────────────────────────────────────────────
function BeginnerGuide() {
  const tt = useTranslations("tutorial");
  const r = useRiche();
  const decouverte = !regleDecouverteActivee() ? "turn_b_draw" : varianteDecouverte() === 2 ? "turn_b_discover_v2" : "turn_b_discover_v1";
  return (
    <>
      <GoalSection />

      <Section title={tt("read_title")}>
        <P>{tt("read_intro")}</P>
        <div className="flex flex-wrap justify-center gap-6 my-5">
          <Demo legende={tt("read_demo_creature")}>
            <CostShield value={4} />
            <StatShields atk={3} hp={5} />
          </Demo>
          <Demo legende={tt("read_demo_action")} pointe>
            <CostShield value={2} />
          </Demo>
          <Demo legende={tt("read_demo_item")}>
            <CostShield value={2} />
            <EquipToken value={1} />
            <StatShields atk={2} hp={1} bonus />
          </Demo>
        </div>
        <Bullets items={[r("read_b_cost"), r("read_b_stats"), r("read_b_tokens"), r("read_b_bar")]} />
        <P>{r("read_items", { maxEnJeu: MAX_OBJETS_EN_JEU, maxParUnite: MAX_OBJETS_PAR_UNITE })}</P>
      </Section>

      <Section title={tt('turn_title')}>
        <P>{tt('turn_intro')}</P>
        <Bullets items={[r("turn_b_mana", { max: MAX_MANA }), r(decouverte), r("turn_b_wake"), r("turn_b_play")]} />
        <P>{r("turn_first", { mana: STARTING_MANA })}</P>
        <P>{r("turn_timer", { normal: TURN_TIMER_SECONDS, court: TURN_TIMER_OPENING_SECONDS, tours: TOURS_CHRONO_COURT, inactifs: TOURS_INACTIFS_FORFAIT })}</P>
      </Section>

      <Section title={tt('hand_title')}>
        <P>{r("hand_text", { second: STARTING_HAND_SIZE, first: FIRST_PLAYER_HAND_SIZE, max: MAX_HAND_SIZE })}</P>
      </Section>

      <Section title={tt('creatures_title')}>
        <P>{r("creatures_text", { max: MAX_BOARD_SIZE })}</P>
      </Section>

      <Section title={tt('spells_title')}>
        <P>{r("spells_text")}</P>
        <P>{r("spells_emblem")}</P>
      </Section>

      <Section title={tt('combat_title')}>
        <P>{r("combat_intro")}</P>
        <Bullets items={[r("combat_b_taunt"), r("combat_b_shield"), r("combat_b_first"), r("combat_b_resist"), r("combat_b_dodge")]} />
        <P>{tt('combat_see_full_list')}</P>
      </Section>

      <Section title={tt("trig_title")}>
        <P>{r("trig_intro")}</P>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 my-5">
          {DECLENCHEURS_DEMO.map(({ id, mode }) => (
            <div key={id} className="flex items-start gap-3 am-gild-border rounded-[var(--am-r-md)] bg-am-bg-1 px-3 py-2.5">
              <IconeDemo mode={mode} />
              <div className="min-w-0">
                <div className={`${cinzel} font-semibold`} style={{ fontSize: 14, color: (mode && keywordModeColor(mode)) || "#fff" }}>{tt(`trig_${id}_name`)}</div>
                <div className={`${crimson} text-am-ink-soft leading-snug`} style={{ fontSize: 14 }}>{tt(`trig_${id}_when`)}</div>
              </div>
            </div>
          ))}
        </div>
        <P>{tt("trig_markers_intro")}</P>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 my-5">
          <Marqueur icone={<IconeDemo mode="death" compose />} nom={tt("mark_compose_name")}>{tt("mark_compose_text")}</Marqueur>
          <Marqueur icone={<IconeDemo mode="entry" toutes />} nom={tt("mark_all_name")}>{tt("mark_all_text")}</Marqueur>
          <Marqueur icone={<IconeDemo mode="entry" soi />} nom={tt("mark_self_name")}>{tt("mark_self_text")}</Marqueur>
          <Marqueur icone={<span className="inline-flex items-center gap-1"><IconeDemo mode="spell" compose /><span className={`${cinzel} text-am-ink-soft font-bold`}>/</span><IconeDemo mode="spell" compose /></span>} nom={tt("mark_or_name")}>{tt("mark_or_text")}</Marqueur>
          <Marqueur icone={<IconeDemo mode="entry" singulier />} nom={tt("mark_singulier_name")}>{tt("mark_singulier_text")}</Marqueur>
          <Marqueur icone={<IconeDemo barree />} nom={tt("mark_barred_name")}>{tt("mark_barred_text")}</Marqueur>
          <Marqueur icone={<span className="inline-flex items-center gap-1"><IconeDemo mode="entry" /><span className={`${cinzel} font-black`} style={{ color: "#FFE05C", fontSize: 17 }}>2</span></span>} nom={tt("mark_value_name")}>{tt("mark_value_text")}</Marqueur>
        </div>
        <P>{r("trig_choice", { s: CHOICE_TIMER_SECONDS })}</P>
      </Section>

      <Section title={tt('hero_title')}>
        <P>{r("hero_hp", { min: HERO_HP_MIN, max: HERO_HP_MAX })}</P>
        <P>{r("hero_power")}</P>
        <P>{r("hero_orbit")}</P>
      </Section>

      <Section title={tt('alt_costs_title')}>
        <P>{r("costs_intro")}</P>
        <Bullets items={[r("costs_b_life"), r("costs_b_discard"), r("costs_b_sacrifice"), r("costs_b_exile"), r("costs_b_retreat")]} />
        <div className="flex flex-wrap justify-center gap-4 mt-5 mb-6">
          {COUTS_DEMO.map((type) => (
            <Demo key={type} legende={tt(`costs_demo_${type}`)} petite>
              <CostShield value={3} />
              <RightSlots cost={{ type, value: 2 }} />
            </Demo>
          ))}
          <Demo legende={tt("costs_demo_eveil")} petite>
            <RightSlots awaken={{ total: 5, paid: 2 }} />
          </Demo>
        </div>
        <P>{r("costs_eveil", { max: MAX_EVEIL })}</P>
      </Section>

      <Section title={tt("counters_title")}>
        <div className="flex flex-wrap justify-center gap-5 mb-6">
          {COMPTEURS_DEMO.map(({ kind, teinte: couleur, total, valeur }) => (
            <Pastille key={kind} legende={tt(`counter_${kind}`)}>
              <CounterMedallion size={48} teinte={couleur} total={total} valeur={valeur} ecu={valeur}
                ariaLabel={tt(`counter_${kind}`)} bulle={BULLE_INERTE}>
                <CounterIcon kind={kind} />
              </CounterMedallion>
            </Pastille>
          ))}
          <Pastille legende={tt("counter_machine")}>
            <MachineGear size={48} total={MAX_INVENTIONS_MACHINE} inventions={2} ariaLabel={tt("counter_machine_short")} bulle={BULLE_INERTE} />
          </Pastille>
        </div>
        <P>{r("counters_intro")}</P>
        <Bullets items={[
          r("counters_b_epargne", { max: MAX_EPARGNE }),
          r("counters_b_foi", { max: MAX_FOI }),
          r("counters_b_conquete", { n: MAX_CONQUETE }),
          r("counters_b_invention", { max: MAX_INVENTIONS_MACHINE }),
          r("counters_b_exploration", { n: EXPLORATION_PALIER }),
        ]} />
        <div className="flex flex-wrap justify-center gap-5 mt-7 mb-5">
          {EMBLEMES_DEMO.map(({ id, e }) => (
            <Pastille key={id} legende={tt(`emblem_demo_${id}`)}>
              <EmblemDiamond e={e} size={46} bulle={BULLE_INERTE} />
            </Pastille>
          ))}
        </div>
        <P>{r("emblems_text")}</P>
      </Section>

      <Section title={tt("zones_title")}>
        <P>{r("zones_intro")}</P>
        <Bullets items={[r("zones_b_keeps"), r("zones_b_loses"), r("zones_b_healed"), r("zones_b_rearmed"), r("zones_b_entry"), r("zones_b_stolen"), r("zones_b_hand")]} />
        <P>{r("zones_silence")}</P>
      </Section>

      <Section title={tt('singulier_title')}>
        <P>{r("singulier_text")}</P>
      </Section>

      <Section title={tt('deck_title')}>
        <P>{r("deck_intro", { n: DECK_SIZE })}</P>
        <Bullets items={[
          r("deck_b_alliance"), r("deck_b_faction"), r("deck_b_mercs"), r("deck_b_universal"), r("deck_b_rarity"), r("deck_b_copies"),
          DEROGATIONS_PLAFOND
            ? r("deck_b_cap_more", { n: MAX_SAME_CAPABILITY, autres: DEROGATIONS_PLAFOND })
            : r("deck_b_cap", { n: MAX_SAME_CAPABILITY }),
          r("deck_b_align"), r("deck_b_singulier"), r("deck_b_items"),
        ]} />
        <P>{r("deck_rotation")}</P>
      </Section>
    </>
  );
}

// ── TCG-player guide (concise) ────────────────────────────────────────────────
function TcgGuide() {
  const tt = useTranslations("tutorial");
  const r = useRiche();
  const debut = !regleDecouverteActivee() ? "tcg_loop_start" : varianteDecouverte() === 2 ? "tcg_loop_start_v2" : "tcg_loop_start_v1";
  return (
    <>
      <Section title={tt('tcg_numbers_title')}>
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          <Stat value={`${HERO_HP_MIN}–${HERO_HP_MAX}`} label={tt('stat_hero_hp')} />
          <Stat value={`${DECK_SIZE}`} label={tt('stat_deck_exact')} />
          <Stat value={`${FIRST_PLAYER_HAND_SIZE}–${STARTING_HAND_SIZE} → ${MAX_HAND_SIZE}`} label={tt('stat_hand_range')} />
          <Stat value={`${STARTING_MANA} → ${MAX_MANA}`} label={tt('stat_mana_per_turn')} />
        </div>
      </Section>

      <Section title={tt('tcg_gameloop_title')}>
        <Bullets items={[
          r(debut, { max: MAX_MANA }),
          r("tcg_loop_hp", { min: HERO_HP_MIN, max: HERO_HP_MAX, usual: HERO_MAX_HP }),
          r("tcg_loop_choice", { s: CHOICE_TIMER_SECONDS }),
          r("tcg_loop_timer", { normal: TURN_TIMER_SECONDS, court: TURN_TIMER_OPENING_SECONDS, tours: TOURS_CHRONO_COURT, inactifs: TOURS_INACTIFS_FORFAIT }),
          r("tcg_loop_win"),
          r("tcg_loop_caps", { board: MAX_BOARD_SIZE, items: MAX_OBJETS_EN_JEU, hand: MAX_HAND_SIZE }),
          r("tcg_loop_spark"),
          r("tcg_loop_sickness"),
        ]} />
      </Section>

      <Section title={tt('tcg_deckbuilding_title')}>
        <Bullets items={[
          r("tcg_deck_mono"), r("tcg_deck_slots"), r("tcg_deck_copies"),
          DEROGATIONS_PLAFOND
            ? r("tcg_deck_cap_more", { n: MAX_SAME_CAPABILITY, autres: DEROGATIONS_PLAFOND })
            : r("tcg_deck_cap", { n: MAX_SAME_CAPABILITY }),
          r("tcg_deck_align"), r("tcg_deck_formats"), r("tcg_deck_alliance"),
        ]} />
      </Section>

      <Section title={tt('tcg_combat_title')}>
        <Bullets items={[r("tcg_combat_trade"), r("tcg_combat_defense"), r("tcg_combat_bypass"), r("tcg_combat_offense"), r("tcg_combat_precision")]} />
      </Section>

      <Section title={tt('tcg_hero_spells_title')}>
        <Bullets items={[
          r("tcg_hs_power"),
          r("tcg_hs_costs", { max: MAX_EVEIL }),
          r("tcg_hs_counters", { epargne: MAX_EPARGNE, foi: MAX_FOI, conquete: MAX_CONQUETE, inventions: MAX_INVENTIONS_MACHINE }),
          r("tcg_hs_singulier"), r("tcg_hs_discounts"), r("tcg_hs_grant"),
          r("tcg_hs_items", { maxEnJeu: MAX_OBJETS_EN_JEU, maxParUnite: MAX_OBJETS_PAR_UNITE }),
          r("tcg_hs_colors"),
        ]} />
      </Section>
    </>
  );
}

// ── Alliances & factions ──────────────────────────────────────────────────────────
// Les alliances, leurs races et leurs factions viennent du REGISTRE (ALLIANCES) :
// renommer une faction dans le moteur le renomme ici. Seules les phrases de
// caractérisation sont écrites à la main — elles décrivent le profil réel de
// chaque faction (poids de stats + mots-clés les plus probables du générateur),
// pas une intention littéraire.

/** Faction volontairement ABSENT de cette page : il se découvre en jouant. */
const FACTIONS_CACHES = new Set(["La Forêt Enchantée"]);

/** Ordre de présentation : les camps tranchés encadrent les neutres. */
const ORDRE_ALIGNEMENT = ["bon", "neutre", "maléfique", "spéciale"];

function AlliancesGuide({
  factionVisuals, allianceVisuals,
}: { factionVisuals: Record<string, FactionVisual>; allianceVisuals: Record<string, FactionVisual[]> }) {
  const r = useRiche();
  const tt = useTranslations("tutorial");
  const vocab = useVocab();
  const safe = useSafeT();
  const alliances = Object.entries(ALLIANCES).sort(
    (a, b) => ORDRE_ALIGNEMENT.indexOf(a[1].alignment) - ORDRE_ALIGNEMENT.indexOf(b[1].alignment),
  );

  return (
    <>
      <Section title={tt("al_title")}>
        <P>{r("al_text1")}</P>
        <P>{r("al_text2")}</P>
        <P>{r("al_text3")}</P>
      </Section>

      {alliances.map(([id, f]) => {
        const factions = getAllFactionNames(id).filter((c) => !FACTIONS_CACHES.has(c));
        const vitrines = allianceVisuals[id] ?? [];
        return (
          <Section key={id} title={`${f.emoji} ${vocab.allianceName(id)}`}>
            <div className="flex flex-wrap items-center gap-2 mb-4">
              <span
                className={`${cinzel} am-gild-border rounded-full px-3 py-1 text-am-ink-soft`}
                style={{ fontSize: 12 }}
              >
                {vocab.alignmentLabel(f.alignment)}
              </span>
              <span className={`${crimson} italic text-am-ink-faint`} style={{ fontSize: 14 }}>
                {f.races.map((race) => vocab.raceName(race)).join(" · ")}
              </span>
            </div>

            <P>{safe(`vocab.alliances.${id}.description`) ?? f.description}</P>

            {factions.length > 0 ? (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 mt-5">
                {factions.map((faction) => (
                  <FactionCard key={faction} faction={faction} visual={factionVisuals[faction]} />
                ))}
              </div>
            ) : (
              <div className="grid grid-cols-3 gap-3 mt-5">
                {vitrines.map((v) => (
                  <Vignette key={v.id} visual={v} />
                ))}
              </div>
            )}
          </Section>
        );
      })}
    </>
  );
}

function FactionCard({ faction, visual }: { faction: string; visual?: FactionVisual }) {
  const vocab = useVocab();
  const safe = useSafeT();
  const tt = useTranslations("tutorial");
  const clans = getClansForFaction(faction);
  return (
    <div className="am-gild-border rounded-[var(--am-r-md)] bg-am-bg-1 p-3 flex gap-3">
      <div className="shrink-0 w-[76px]">
        {visual ? <Vignette visual={visual} /> : <VignetteVide />}
      </div>
      <div className="min-w-0">
        <div className={`${cinzel} am-foil-text font-bold mb-1`} style={{ fontSize: 15 }}>{vocab.factionName(faction)}</div>
        <p className={`${crimson} text-am-ink/85 leading-[1.6]`} style={{ fontSize: 14 }}>
          {safe(`tutorial.faction_blurbs.${faction}`) ?? tt("al_blurb_missing")}
        </p>
        {clans.length > 0 && (
          <p className={`${crimson} text-am-ink-faint leading-[1.5] mt-1.5`} style={{ fontSize: 12.5 }}>
            <span className={`${cinzel} text-am-ink-soft`} style={{ fontSize: 11, letterSpacing: "0.06em" }}>{tt("al_clans_label")}</span>{" "}
            {clans.map((clan) => vocab.clanName(clan)).join(" · ")}
          </p>
        )}
      </div>
    </div>
  );
}

function Vignette({ visual }: { visual: FactionVisual }) {
  return (
    <figure className="m-0">
      <div className="relative w-full aspect-[3/4] rounded-[var(--am-r-sm)] overflow-hidden am-gild-border">
        <Image
          src={visual.imageUrl}
          alt={visual.name}
          fill
          className="object-cover"
          sizes="120px"
          unoptimized
        />
      </div>
      <figcaption className={`${crimson} italic text-am-ink-faint mt-1 text-center leading-tight`} style={{ fontSize: 11 }}>
        {visual.name}
      </figcaption>
    </figure>
  );
}

/** Cadre en attente : cette faction n'a pas encore de carte illustrée. La place est
 *  réservée pour que la grille ne bouge pas le jour où l'illustration arrive. */
function VignetteVide() {
  const tt = useTranslations("tutorial");
  return (
    <figure className="m-0">
      <div
        className="relative w-full aspect-[3/4] rounded-[var(--am-r-sm)] border border-dashed border-am-gold/30 bg-am-bg-0/60 flex items-center justify-center"
        aria-label={tt("al_art_soon_label")}
      >
        <span className="text-am-gold/40" style={{ fontSize: 20 }} aria-hidden="true">◆</span>
      </div>
      <figcaption className={`${crimson} italic text-am-ink-faint mt-1 text-center leading-tight`} style={{ fontSize: 11 }}>
        {tt("al_art_soon")}
      </figcaption>
    </figure>
  );
}

// ── Auto-generated keyword reference (from the ability registry) ──────────────
/** Repères génériques d'une description de capacité (« {race_bare} », « {token} »…)
 *  remplacés par leur tournure neutre : le lexique décrit la capacité hors de
 *  toute carte. Un repère sans tournure connue disparaît. */
function sansReperes(texte: string, safe: (cle: string) => string | undefined): string {
  return texte.replace(/\{(\w+)\}/g, (_tout, nom: string) => safe(`vocab.markers.${nom}`)?.replace(/\{\w+\}/g, "…") ?? "").replace(/\s{2,}/g, " ").trim();
}

function KeywordReference() {
  const tt = useTranslations("tutorial");
  const safe = useSafeT();
  const [query, setQuery] = useState("");

  const creature = useMemo(
    () =>
      CREATURE_ABILITIES.map((ab) => ({
        key: ab.creature?.id ?? ab.id,
        label: safe(`vocab.keywords.${ab.creature?.id ?? ab.id}.label`) ?? ab.creature?.label ?? ab.label,
        symbol: ab.symbol,
        desc: sansReperes(safe(`vocab.keywords.${ab.creature?.id ?? ab.id}.desc`) ?? ab.creature?.desc ?? ab.desc, safe),
      })),
    [safe],
  );
  const spell = useMemo(
    () =>
      SPELL_ABILITIES.map((ab) => ({
        key: `spell_${ab.id}`,
        label: safe(`vocab.spell_keywords.${ab.id}.label`) ?? ab.spell?.label ?? ab.label,
        symbol: ab.symbol,
        desc: sansReperes(safe(`vocab.spell_keywords.${ab.id}.desc`) ?? ab.spell?.desc ?? ab.desc, safe),
      })),
    [safe],
  );

  const q = query.trim().toLowerCase();
  const match = (k: { label: string; desc: string }) =>
    !q || k.label.toLowerCase().includes(q) || k.desc.toLowerCase().includes(q);
  const creatureF = creature.filter(match);
  const spellF = spell.filter(match);

  return (
    <section className="mt-16 am-animate-rise">
      <AmHeading
        as="h2"
        eyebrow={tt('lexicon_eyebrow')}
        subtitle={tt('lexicon_subtitle')}
      >
        {tt('lexicon_title')}
      </AmHeading>

      <div className="flex justify-center mt-7 mb-9">
        <input
          type="text"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder={tt('search_placeholder')}
          className={`${crimson} w-full max-w-md px-4 py-3 rounded-[var(--am-r-md)] bg-am-bg-1 text-am-ink border border-am-gold/30 outline-none transition-shadow focus-visible:ring-2 focus-visible:ring-am-gold focus-visible:ring-offset-2 focus-visible:ring-offset-am-bg-0 placeholder:text-am-ink-soft/60`}
          style={{ fontSize: 16 }}
        />
      </div>

      <KeywordGroup title={tt('creature_abilities_group', { count: creatureF.length })} items={creatureF} />
      <KeywordGroup title={tt('spell_abilities_group', { count: spellF.length })} items={spellF} />

      {creatureF.length === 0 && spellF.length === 0 && (
        <p className={`${crimson} italic text-am-ink-soft text-center py-8`} style={{ fontSize: 16 }}>
          {tt('no_ability_match', { query })}
        </p>
      )}
    </section>
  );
}

function KeywordGroup({ title, items }: { title: string; items: { key: string; label: string; symbol: string; desc: string }[] }) {
  if (items.length === 0) return null;
  return (
    <div className="mb-10">
      <div className="flex items-center gap-4 mb-4">
        <h3 className={`${cinzel} text-am-gold font-semibold shrink-0`} style={{ fontSize: 17, letterSpacing: "0.05em" }}>
          {title}
        </h3>
        <span className="am-rule flex-1" aria-hidden="true" />
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        {items.map((k) => (
          <AmPanel key={k.key} className="flex items-start gap-3 !rounded-[var(--am-r-md)] p-3">
            <div
              className="shrink-0 flex items-center justify-center rounded-[var(--am-r-sm)] bg-am-bg-0 border border-am-gold/30"
              style={{ width: 40, height: 40 }}
            >
              <KeywordIcon symbol={k.symbol} keyword={k.key} size={22} />
            </div>
            <div className="min-w-0">
              <div className={`${cinzel} text-am-gold-bright font-semibold`} style={{ fontSize: 14.5 }}>{k.label}</div>
              <div className={`${crimson} text-am-ink-soft leading-snug mt-0.5`} style={{ fontSize: 14 }}>{k.desc}</div>
            </div>
          </AmPanel>
        ))}
      </div>
    </div>
  );
}
