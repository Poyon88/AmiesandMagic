"use client";

import useScreenWakeLock from "@/hooks/useScreenWakeLock";
import { useEffect, useState, useCallback, useRef } from "react";
import { firstPlayerIndexForMatch, seedForMatch } from "@/lib/game/first-player";
import { useParams } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { useGameStore } from "@/lib/store/gameStore";
import { useAudioStore } from "@/lib/store/audioStore";
import SfxEngine from "@/lib/audio/SfxEngine";
import GameBoard from "@/components/game/GameBoard";
import CardTextProvider from "@/components/game/CardTextProvider";
import OrientationLock from "@/components/shared/OrientationLock";
import type { Card, FormatCode, GameAction, GameState, HeroDefinition } from "@/lib/game/types";
import { syncHash, reconcileVerdict } from "@/lib/game/stateHash";
import { MANA_SPARK_NAMES } from "@/lib/game/mana-spark";
import { INVENTION_SET_NAME } from "@/lib/game/constants";
import { fetchAllRows } from "@/lib/supabase/fetchAllRows";
import { useTranslations } from "next-intl";
import { GAME_CARD_COLUMNS, mapHeroRow, selectionAlliancesFor, buildPools, buildMutationPool, fetchMutationPoolRows, missingLinkedCardIds, type HeroRow } from "@/lib/game/match-setup";
import { vainqueurTransition } from "@/lib/game/match-result";
import { lireRegles, reglesDeCetteBuild, type ReglesDecouverte } from "@/lib/game/decouverte";
import { lireHistorique } from "@/lib/game/historique-vocabulaire";

interface MatchData {
  player1_id: string;
  player2_id: string;
  player1_deck_id: number;
  player2_deck_id: number;
}

/** Clôture côté SERVEUR : il rejoue la partie et écrit lui-même le résultat
 *  (le client ne fait que déclarer le vainqueur qu'il voit). Idempotente,
 *  appelée par les deux clients ; quelques essais en cas d'échec réseau. */
type RecompenseEssence = { amount: number; essence: number };

async function finaliserPartie(matchId: string, claimedWinner: string | null): Promise<RecompenseEssence | null> {
  for (let essai = 1; essai <= 3; essai++) {
    try {
      const res = await fetch(`/api/matches/${matchId}/finalize`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ claimedWinner }),
      });
      if (res.ok) {
        const data = await res.json().catch(() => null);
        const r = data?.essenceReward;
        return r && typeof r.amount === "number" && typeof r.essence === "number" ? r : null;
      }
      if (res.status === 202 || res.status === 403) return null;
    } catch { /* réseau : on réessaie */ }
    await new Promise((r) => setTimeout(r, 1000 * essai));
  }
  console.error("[match] clôture serveur impossible", matchId);
  return null;
}

export default function GamePage() {
  const { matchId } = useParams<{ matchId: string }>();
  // Écran maintenu allumé pendant la partie (sinon veille ⇒ musique coupée).
  useScreenWakeLock();
  const supabase = createClient();
  const t = useTranslations("game");
  const channelRef = useRef<ReturnType<typeof supabase.channel> | null>(null);
  const derniereJournalisationRef = useRef<Promise<unknown>>(Promise.resolve());
  const presencePollRef = useRef<NodeJS.Timeout | null>(null);

  // Re-fetch the SFX catalog on game page mount so recently admin-uploaded
  // sound effects (summon, timer_warning, …) are picked up without requiring
  // a full app reload.
  useEffect(() => {
    fetch("/api/sfx", { cache: "no-store" })
      .then((r) => r.json())
      .then((data) => {
        if (!Array.isArray(data)) return;
        const urls: Record<string, string> = {};
        for (const t of data) urls[t.event_type] = t.file_url;
        useAudioStore.getState().setStandardSfxUrls(urls);
        SfxEngine.getInstance().preload(Object.values(urls));
      })
      .catch(() => {});
  }, []);
  const [phase, setPhase] = useState<"loading" | "waiting" | "playing">("loading");
  const [error, setError] = useState("");
  // Set when an action could not be persisted to match_actions after retries.
  // A missing row means the opponent can't resync past that seq, so we surface
  // a non-blocking banner inviting a reload rather than failing silently.
  const [persistWarning, setPersistWarning] = useState(false);
  // Essence reçue pour la première victoire du jour, annoncée sur l'écran de
  // fin. Connue seulement après la clôture serveur, donc un peu après lui.
  const [recompenseEssence, setRecompenseEssence] = useState<number | null>(null);
  // Vrai quand l'adversaire a fini son animation de révélation de mulligan
  // (broadcast "mulligan_reveal_done"). Le plateau n'est dévoilé que lorsque les
  // DEUX joueurs ont terminé (cf. GameBoard) → démarrage synchronisé. État de
  // page (remonté par match) : pas de reset manuel nécessaire.
  const [opponentMulliganRevealDone, setOpponentMulliganRevealDone] = useState(false);
  const matchDataRef = useRef<{
    match: MatchData;
    p1Cards: { card: Card; quantity: number }[];
    p2Cards: { card: Card; quantity: number }[];
    p1Hero: HeroDefinition | null;
    p2Hero: HeroDefinition | null;
    allianceCards: Card[];
    allSpells: Card[];
    p1OwnedLimitedIds: number[];
    p2OwnedLimitedIds: number[];
    formatCode: FormatCode | null;
  } | null>(null);
  const gameInitializedRef = useRef(false);
  // Per-match monotonic action sequence. The sender increments and tags
  // each broadcast ; the receiver detects gaps and replays missing rows
  // from match_actions. Both clients converge on the same lastSeq because
  // only ONE client can dispatch at a time (UI lock): the active player, or —
  // while a choice is pending — the choice's owner, who may be the inactive
  // player (the store guard then blocks every other action on both sides).
  // The sender always increments by exactly 1 per dispatched action.
  const lastSeqRef = useRef(0);
  // Async-safe lock so concurrent broadcasts can't trigger overlapping
  // gap-fetches that would replay the same seqs twice.
  const inflightCatchupRef = useRef<Promise<void> | null>(null);
  // Rattrapage de l'état depuis match_actions ; défini dans loadMatch et appelé
  // au réveil de veille / retour réseau / re-souscription realtime.
  const resyncRef = useRef<(() => void) | null>(null);
  // Règles de la partie figées par le serveur (cf. /api/matches/[id]/setup).
  // Nul tant que la réponse n'est pas arrivée : la partie ne s'initialise pas.
  const reglesPartieRef = useRef<ReglesDecouverte | null>(null);
  // Seq d'un snapshot à écrire dès que l'animation de l'action locale se termine
  // (le commit du gameState est différé pendant l'animation — cf. writeSnapshot).
  const pendingSnapshotSeqRef = useRef<number | null>(null);
  // Dernier checkpoint {seq, hash} reçu de l'adversaire (hash faisant autorité
  // de l'état post-action). Comparé à notre propre hash dès qu'on a appliqué le
  // même seq et qu'on est au repos ; sur divergence on adopte le snapshot.
  const pendingCheckpointRef = useRef<{ seq: number; hash: string } | null>(null);
  const reconcileRef = useRef<(() => void) | null>(null);

  // Sélecteurs INDIVIDUELS : ces actions sont stables, alors qu'un
  // `useGameStore()` nu abonnait la page au store entier — elle se re-rendait,
  // et `GameBoard` avec elle, à chaque `set`.
  const setLocalPlayerId = useGameStore((s) => s.setLocalPlayerId);
  const initGame = useGameStore((s) => s.initGame);
  const setOwnedLimitedCardIds = useGameStore((s) => s.setOwnedLimitedCardIds);

  // Initialize match
  useEffect(() => {
    let cancelled = false;

    async function loadMatch() {
      try {
        const {
          data: { user },
        } = await supabase.auth.getUser();
        if (cancelled) return;
        if (!user) {
          setError(t("error_not_authenticated"));
          return;
        }

        setLocalPlayerId(user.id);

        // Fetch match data
        const { data: match, error: matchError } = await supabase
          .from("matches")
          .select("*")
          .eq("id", matchId)
          .single();

        if (cancelled) return;
        if (matchError || !match) {
          setError(t("error_match_not_found"));
          return;
        }

        // Fetch both player deck cards and hero data.
        // Token templates go through the `/api/token-templates` endpoint
        // (service-role) instead of a direct Supabase read — the table has
        // no public RLS read policy, so a client-side
        // `supabase.from("token_templates").select("*")` returns []
        // silently and creature spawns from Convocation X / Convocations
        // multiples / Lycanthropie X end up looking up an empty registry
        // at game time.
        const [p1DeckCards, p2DeckCards, p1DeckData, p2DeckData, tokenTemplatesJson, defaultBoardRes, p1CollectionsJson, p2CollectionsJson] = await Promise.all([
          supabase
            .from("deck_cards")
            .select("card_id, quantity, cards(*)")
            .eq("deck_id", match.player1_deck_id),
          supabase
            .from("deck_cards")
            .select("card_id, quantity, cards(*)")
            .eq("deck_id", match.player2_deck_id),
          supabase
            .from("decks")
            .select("hero_id, board_id, card_back_id, format_id, heroes(*), card_back:card_back_id(image_url)")
            .eq("id", match.player1_deck_id)
            .single(),
          supabase
            .from("decks")
            .select("hero_id, board_id, card_back_id, format_id, heroes(*), card_back:card_back_id(image_url)")
            .eq("id", match.player2_deck_id)
            .single(),
          fetch("/api/token-templates").then((r) => {
            if (!r.ok) throw new Error(`[match] modèles de jetons : HTTP ${r.status}`);
            return r.json();
          }),
          supabase
            .from("game_boards")
            .select("id")
            .eq("is_default", true)
            .eq("is_active", true)
            .maybeSingle(),
          // Owned-limited card ids for both players. RLS on card_prints
          // hides the opponent's rows from a direct supabase read, so we
          // proxy through /api/collections (service role).
          fetch(`/api/collections?userId=${match.player1_id}`).then((r) => {
            if (!r.ok) throw new Error(`[match] collection du joueur 1 : HTTP ${r.status}`);
            return r.json();
          }),
          fetch(`/api/collections?userId=${match.player2_id}`).then((r) => {
            if (!r.ok) throw new Error(`[match] collection du joueur 2 : HTTP ${r.status}`);
            return r.json();
          }),
        ]);

        // Une lecture en échec sur UN SEUL client lançait la partie avec un deck
        // vide ou sans héros : désynchronisation immédiate, et muette. Tout ce
        // qui entre dans l'état de jeu doit être lu ou faire échouer le
        // chargement (même règle que le rejeu serveur, cf. match-setup.ts).
        for (const [quoi, res] of [
          ["cartes du deck 1", p1DeckCards],
          ["cartes du deck 2", p2DeckCards],
          ["deck 1", p1DeckData],
          ["deck 2", p2DeckData],
        ] as const) {
          if (res.error) throw new Error(`[match] ${quoi} : ${res.error.message}`);
        }
        for (const [quoi, lignes] of [["deck 1", p1DeckCards.data], ["deck 2", p2DeckCards.data]] as const) {
          if (!lignes || lignes.length === 0) throw new Error(`[match] ${quoi} : aucune carte`);
          // Carte masquée par la RLS ou supprimée : l'embed revient à null.
          if (lignes.some((dc) => !dc.cards)) throw new Error(`[match] ${quoi} : carte illisible`);
        }
        // Un deck SANS héros (hero_id nul) reste permis ; un héros désigné mais
        // illisible, non.
        for (const [quoi, deck] of [["deck 1", p1DeckData.data], ["deck 2", p2DeckData.data]] as const) {
          if (deck?.hero_id != null && !deck.heroes) throw new Error(`[match] ${quoi} : héros illisible`);
        }

        // Store token templates
        useGameStore.getState().setTokenTemplates(Array.isArray(tokenTemplatesJson) ? tokenTemplatesJson : []);

        if (cancelled) return;

        // Sort by card_id to guarantee identical ordering on both clients
        const p1Cards = (p1DeckCards.data ?? [])
          .sort((a, b) => a.card_id - b.card_id)
          .map((dc) => ({
            card: dc.cards as unknown as Card,
            quantity: dc.quantity,
          }));
        const p2Cards = (p2DeckCards.data ?? [])
          .sort((a, b) => a.card_id - b.card_id)
          .map((dc) => ({
            card: dc.cards as unknown as Card,
            quantity: dc.quantity,
          }));

        // Format du match : porté par les decks (le matchmaking apparie par
        // format_id, les deux decks partagent donc le même). Résolu en code
        // ("expert-standard"…) pour le moteur — Invocation X restreint son pool
        // aux cartes légales dans ce format. Null (deck sans format / partie
        // amicale) ⇒ aucun filtre.
        const matchFormatId =
          ((p1DeckData.data as { format_id?: number | null } | null)?.format_id ?? null)
          ?? ((p2DeckData.data as { format_id?: number | null } | null)?.format_id ?? null);
        let matchFormatCode: FormatCode | null = null;
        if (matchFormatId != null) {
          const { data: fmtRow, error: fmtErr } = await supabase
            .from("formats")
            .select("code")
            .eq("id", matchFormatId)
            .maybeSingle();
          if (fmtErr) throw new Error(`[match] format : ${fmtErr.message}`);
          matchFormatCode = (fmtRow?.code as FormatCode | undefined) ?? null;
        }

        // Map hero data
        const p1Hero = mapHeroRow(
          (p1DeckData.data?.heroes as unknown as HeroRow) ?? null
        );
        const p2Hero = mapHeroRow(
          (p2DeckData.data?.heroes as unknown as HeroRow) ?? null
        );

        // Alliances du pool de Sélection & co : règle partagée avec le rejeu
        // serveur (selectionAlliancesFor) — deux copies divergeraient en silence.
        const selectionAlliances = new Set(selectionAlliancesFor([...p1Cards, ...p2Cards]));
        // `.returns<Card[]>()` : la projection est une string dynamique, donc
        // supabase-js ne peut pas inférer la forme des lignes — on la fournit.
        //
        // PAGINÉ (fetchAllRows) : PostgREST plafonne à 1 000 lignes EN SILENCE.
        // Un deck Elfes charge toutes les alliances bonnes ET neutres — plus de
        // 1 700 cartes en septembre 2026 — et le pool s'arrêtait à un
        // sous-ensemble arbitraire : le Phénix du Dernier Crépuscule n'y était
        // pas, et « Renaissance de l'Aube Immémoriale » (Invocation race Phoenix,
        // coût 6) n'invoquait jamais rien, sans la moindre erreur. Ordre TOTAL
        // par `id`, exigé par le helper — et c'est aussi ce qui garantit aux
        // deux clients un pool identique.
        const [allianceCardsData, manaSparkRes, allSpellsData, specialSetsRes, machineTemplates, mutationRows] = await Promise.all([
          fetchAllRows<Card>(
            (from, to) => supabase.from("cards").select(GAME_CARD_COLUMNS).in("alliance", Array.from(selectionAlliances)).order("id").range(from, to).returns<Card[]>(),
            { label: "Pool des alliances du match" },
          ),
          // `.in(...)` et non `.eq(...)` : le nom exact de la ligne dépend de la
          // saisie admin dans la forge (cf. MANA_SPARK_NAMES).
          supabase.from("cards").select(GAME_CARD_COLUMNS).in("name", MANA_SPARK_NAMES as unknown as string[]).eq("card_type", "spell").limit(1).returns<Card[]>(),
          // Concentration X: needs every spell across every alliance/set, not
          // just the deck-alliance subset that allianceCardPool covers.
          fetchAllRows<Card>(
            (from, to) => supabase.from("cards").select(GAME_CARD_COLUMNS).eq("card_type", "spell").order("id").range(from, to).returns<Card[]>(),
            { label: "Pool des sorts du match" },
          ),
          // Sets « spéciaux » : leurs cartes sont écartées des pools de tirage
          // (cf. excludeSpecialSets). Requête à part plutôt qu'un filtre dans
          // les deux requêtes ci-dessus — PostgREST ne sait pas faire un
          // anti-join, et la liste tient en quelques ids.
          supabase.from("sets").select("id").eq("type", "special").returns<{ id: number }[]>(),
          // INVENTION : modèles de machine (set « Inventions », un par coût).
          // Ils n'habillent que la machine — hors de tout vivier de tirage.
          (async (): Promise<Card[]> => {
            const { data: set, error: setErr } = await supabase.from("sets").select("id").eq("name", INVENTION_SET_NAME).order("id").limit(1).maybeSingle<{ id: number }>();
            if (setErr) throw new Error(`[match] set Inventions : ${setErr.message}`);
            if (!set) return [];
            const { data, error } = await supabase.from("cards").select(GAME_CARD_COLUMNS).eq("set_id", set.id).eq("card_type", "creature").order("id").returns<Card[]>();
            if (error) throw new Error(`[match] modèles de machine : ${error.message}`);
            return data ?? [];
          })(),
          // MUTATION X : toutes les créatures communes, toutes alliances (helper
          // partagé avec le rejeu serveur — même requête, même tri).
          fetchMutationPoolRows(supabase),
        ]);
        // Le VIDE est légitime pour ces deux lectures (aucun set spécial, pas
        // d'Étincelle en base) ; l'ERREUR, non : elle changerait les viviers
        // d'un seul client.
        if (specialSetsRes.error) throw new Error(`[match] sets spéciaux : ${specialSetsRes.error.message}`);
        if (manaSparkRes.error) throw new Error(`[match] Étincelle de Mana : ${manaSparkRes.error.message}`);
        useGameStore.getState().setMachineTemplates(machineTemplates);
        // Les deux clients interrogent la même base au démarrage du match : ils
        // bâtissent donc des pools identiques, condition de la synchro des
        // tirages semés.
        const specialSetIds = new Set((specialSetsRes.data ?? []).map((r) => r.id));
        const manaSpark = manaSparkRes.data?.[0];
        if (!manaSpark) {
          // Sans cette ligne, le moteur sert un repli sans illustration et
          // introuvable dans card_translations : autant que ça se voie.
          console.warn(
            "[match] Étincelle de Mana introuvable en base — repli dégradé servi au 2e joueur.",
          );
        }
        const { allianceCards, allSpells } = buildPools(allianceCardsData, allSpellsData, manaSpark, specialSetIds);
        useGameStore.getState().setMutationPool(buildMutationPool(mutationRows, specialSetIds));

        // Compagnons : les cartes LIÉES (linkedCardIds) doivent être résolvables
        // par id au déclenchement, or elles peuvent tomber hors des pools déjà
        // chargés (autre alliance / alignement, set spécial). On balaie tout ce
        // qui est en mémoire (decks + pools) et on complète allianceCardPool avec
        // les manquantes — une seule passe : une carte liée qui porterait
        // elle-même des Compagnons hors pool resterait irrésolue (warn moteur).
        // Requête et tri déterministes : les deux clients bâtissent le même pool.
        const missingLinkedIds = missingLinkedCardIds([...p1Cards, ...p2Cards], allianceCards, allSpells, [p1Hero, p2Hero]);
        if (missingLinkedIds.length > 0) {
          // Route service role, par lots de 50 (sa limite) : une carte liée
          // suit sa mère QUEL QUE SOIT SON STATUT, or la RLS cacherait au
          // joueur un jeton resté en brouillon.
          const linkedRows: Card[] = [];
          for (let i = 0; i < missingLinkedIds.length; i += 50) {
            const lot = missingLinkedIds.slice(i, i + 50);
            const res = await fetch(`/api/cards/by-ids?ids=${lot.join(",")}`);
            if (res.ok) linkedRows.push(...((await res.json()) as Card[]));
            else console.warn("[match] Compagnons : chargement des cartes liées en échec :", res.status);
          }
          linkedRows.sort((a, b) => a.id - b.id);
          // Aucun filtre ici : une carte liée est une désignation EXPLICITE de
          // l'auteur, pas un tirage — elle doit se résoudre même hors des
          // viviers. Mais elle est rangée À PART (linkedCardPool) et non dans
          // allianceCards, où Sélection, Faveur ou Invocation X pourraient la
          // tirer — une carte hors deck ne doit arriver que désignée.
          useGameStore.getState().setLinkedCardPool(linkedRows);
        } else {
          useGameStore.getState().setLinkedCardPool([]);
        }

        // Determine which board the match uses: the second player's deck board,
        // falling back to the admin-chosen default board.
        const firstPlayerIdx = firstPlayerIndexForMatch(matchId);
        const secondPlayerIdx = firstPlayerIdx === 0 ? 1 : 0;
        const secondPlayerDeck = [p1DeckData.data, p2DeckData.data][secondPlayerIdx] as
          | { board_id: number | null }
          | null;
        const targetBoardId =
          secondPlayerDeck?.board_id ?? defaultBoardRes.data?.id ?? null;

        if (targetBoardId) {
          // Aliasing the directly-linked single track field to `single_music_track`
          // (instead of the previous `music_tracks` alias) prevents a potential
          // shadowing of the actual `music_tracks` table reference inside the
          // embedded `game_board_music_tracks(...)` join — PostgREST resolves
          // embed names against the schema, and reusing a table name as a
          // top-level alias has produced inconsistent shapes in some cases.
          const { data: boardRow, error: boardErr } = await supabase
            .from("game_boards")
            .select("id, name, image_url, image_url_wide, image_url_tall, layout, graveyard_image_url, single_music_track:music_track_id(file_url), tense_track:tense_track_id(file_url), victory_track:victory_track_id(file_url), defeat_track:defeat_track_id(file_url), game_board_music_tracks(track_id, music_tracks(file_url))")
            .eq("id", targetBoardId)
            .maybeSingle();
          if (boardErr) console.warn("[game] board load error:", boardErr);
          if (boardRow) {
            useGameStore.getState().setBoardImageUrl(boardRow.image_url);
            const board = boardRow as Record<string, unknown>;
            // Version 21:9 de l'illustration, si le plateau en a une : elle
            // couvre le terrain élargi des écrans ultra-larges.
            useGameStore.getState().setBoardImageWideUrl((board.image_url_wide as string | null) ?? null);
            // Version 4:3, pour les écrans plus hauts que le 16:9 (iPad).
            useGameStore.getState().setBoardImageTallUrl((board.image_url_tall as string | null) ?? null);
            useGameStore.getState().setBoardLayout((board.layout as string) ?? "classic");
            useGameStore.getState().setBoardGraveyardImageUrl((board.graveyard_image_url as string | null) ?? null);
            const musicData = board.single_music_track as { file_url: string } | null;
            const tenseData = board.tense_track as { file_url: string } | null;
            const victoryData = board.victory_track as { file_url: string } | null;
            const defeatData = board.defeat_track as { file_url: string } | null;
            // PostgREST can return the embedded `music_tracks` either as an
            // object or as an array; normalize both shapes.
            const playlistRows = (board.game_board_music_tracks as { music_tracks: { file_url: string } | { file_url: string }[] | null }[] | null) ?? [];
            const playlistUrls = playlistRows
              .flatMap((r) => {
                const mt = r.music_tracks;
                if (!mt) return [];
                return Array.isArray(mt) ? mt.map((m) => m.file_url) : [mt.file_url];
              })
              .filter((u): u is string => !!u);
            if (musicData?.file_url && !playlistUrls.includes(musicData.file_url)) {
              playlistUrls.push(musicData.file_url);
            }
            const store = useGameStore.getState();
            store.setBoardMusicUrls(playlistUrls);
            if (tenseData?.file_url) store.setBoardTenseMusicUrl(tenseData.file_url);
            if (victoryData?.file_url) store.setBoardVictoryMusicUrl(victoryData.file_url);
            if (defeatData?.file_url) store.setBoardDefeatMusicUrl(defeatData.file_url);
          }
        }

        // Card backs — extract each deck's chosen card back and assign to local vs opponent.
        const p1CardBack = (p1DeckData.data as { card_back: { image_url: string } | null } | null)?.card_back;
        const p2CardBack = (p2DeckData.data as { card_back: { image_url: string } | null } | null)?.card_back;
        const localIsP1 = user.id === match.player1_id;
        const myBackUrl = (localIsP1 ? p1CardBack : p2CardBack)?.image_url ?? null;
        const oppBackUrl = (localIsP1 ? p2CardBack : p1CardBack)?.image_url ?? null;
        // Fallback: default card back if a deck has none configured.
        let fallbackBackUrl: string | null = null;
        if (!myBackUrl || !oppBackUrl) {
          const { data: def, error: defErr } = await supabase
            .from("card_backs")
            .select("image_url")
            .eq("is_default", true)
            .eq("is_active", true)
            .maybeSingle();
          // Purement cosmétique, hors état de jeu : on trace sans bloquer.
          if (defErr) console.warn("[game] default card back load error:", defErr);
          fallbackBackUrl = def?.image_url ?? null;
        }
        useGameStore.getState().setMyCardBackUrl(myBackUrl ?? fallbackBackUrl);
        useGameStore.getState().setOpponentCardBackUrl(oppBackUrl ?? fallbackBackUrl);

        // Store match data for later initialization
        const p1OwnedLimitedIds = Array.isArray(p1CollectionsJson?.limitedCardIds) ? p1CollectionsJson.limitedCardIds : [];
        const p2OwnedLimitedIds = Array.isArray(p2CollectionsJson?.limitedCardIds) ? p2CollectionsJson.limitedCardIds : [];
        matchDataRef.current = { match, p1Cards, p2Cards, p1Hero, p2Hero, allianceCards: (allianceCards ?? []) as unknown as Card[], allSpells, p1OwnedLimitedIds, p2OwnedLimitedIds, formatCode: matchFormatCode };
        // Le SERVEUR fige sa propre copie de la configuration (decks, pools,
        // héros…) pour pouvoir rejouer la partie à la fin et en décider l'issue.
        // Idempotent : la première capture fait foi.
        // Sa réponse porte les RÈGLES de la partie (variante de découverte) :
        // les deux clients les reprennent, au lieu de lire chacun le drapeau de
        // sa build — deux déploiements différents figeaient la partie à la
        // première découverte. La partie ne s'initialise qu'une fois la réponse
        // arrivée ; sans réponse (capture indisponible, réseau), on se rabat
        // sur le drapeau local, comme avant.
        const repliLocal = () => {
          if (reglesPartieRef.current) return;
          console.warn("[match] règles figées indisponibles — drapeau local utilisé");
          reglesPartieRef.current = reglesDeCetteBuild();
        };
        void fetch(`/api/matches/${matchId}/setup`, { method: "POST", signal: AbortSignal.timeout(8000) })
          .then((r) => r.json())
          .then((d) => {
            const lues = lireRegles(d?.regles);
            if (lues) reglesPartieRef.current = lues;
            else repliLocal();
          })
          .catch(repliLocal)
          .finally(() => tryInit("poll"));

        // Join realtime channel with presence
        const channel = supabase.channel(`match:${matchId}`, {
          config: { broadcast: { self: false } },
        });

        // Applique une action reçue (broadcast ou rattrapage). Sérialisé via le
        // pipeline d'animation : si une anim joue déjà, on empile.
        const applyOne = (a: GameAction) => {
          const store = useGameStore.getState();
          if (!store.gameState) return;
          if (a.type === "concede") {
            store.dispatchAction(a);
          } else if (store.isAnimating) {
            useGameStore.setState((s) => ({
              pendingIncomingActions: [...s.pendingIncomingActions, a],
            }));
          } else {
            store.dispatchAction(a);
          }
        };

        // Rattrape TOUTES les actions persistées au-delà de lastSeq. Appelé au
        // réveil de veille (visibilitychange), au retour réseau (online) et à la
        // re-souscription realtime (SUBSCRIBED) — car pendant la veille le
        // websocket meurt et plus aucun broadcast n'arrive pour déclencher le
        // rattrapage de gap habituel. Sérialisé avec les gap-fetch.
        const resyncFromLog = () => {
          if (!useGameStore.getState().gameState) return; // partie pas encore initialisée
          const run = (inflightCatchupRef.current ?? Promise.resolve()).then(async () => {
            // 1) Adopte le snapshot serveur faisant autorité s'il nous devance.
            //    Récupère d'un coup l'état (RNG inclus via state.rngState) après
            //    une veille/déconnexion où des actions ont pu être manquées OU le
            //    rejeu diverger. Garde !isAnimating : setGameState court-circuite
            //    la file d'animation. Le rejeu du log ci-dessous complète ensuite
            //    avec les actions plus récentes que le snapshot.
            if (!useGameStore.getState().isAnimating) {
              const { data: snap } = await supabase
                .from("match_state")
                .select("seq, state")
                .eq("match_id", matchId)
                .maybeSingle();
              const snapSeq = snap?.seq as number | undefined;
              if (snap && snapSeq != null && snapSeq > lastSeqRef.current) {
                // Re-test APRÈS l'await (comme reconcileCheckpoint) : une action
                // a pu démarrer son animation pendant la lecture.
                const apres = useGameStore.getState();
                const local = apres.gameState;
                if (local && !apres.isAnimating) {
                  // Ré-attache les pools statiques retirés du snapshot (chaque
                  // client les a déjà en mémoire depuis l'init du match).
                  useGameStore.getState().setGameState({
                    ...lireHistorique(snap.state as GameState),
                    allianceCardPool: local.allianceCardPool,
                    allSpellsPool: local.allSpellsPool,
                    tokenTemplates: local.tokenTemplates,
                    machineTemplates: local.machineTemplates,
                    mutationPool: local.mutationPool,
                    linkedCardPool: local.linkedCardPool,
                  });
                  lastSeqRef.current = snapSeq;
                }
              }
            }
            // 2) Complète avec les actions journalisées après notre seq courant.
            const { data: missing, error } = await supabase
              .from("match_actions")
              .select("seq, action")
              .eq("match_id", matchId)
              .gt("seq", lastSeqRef.current)
              .order("seq", { ascending: true });
            if (error) {
              console.error("[match] resync failed", error);
              return;
            }
            for (const row of lireHistorique(missing ?? [])) {
              applyOne(row.action as GameAction);
              lastSeqRef.current = row.seq as number;
            }
            reconcileCheckpoint();
          });
          inflightCatchupRef.current = run;
          run.finally(() => {
            if (inflightCatchupRef.current === run) inflightCatchupRef.current = null;
          });
        };
        resyncRef.current = resyncFromLog;

        // Réconciliation anti-désync. L'adversaire diffuse, après chaque action,
        // un hash faisant autorité de son état post-action (cf. writeSnapshot).
        // Dès qu'on a appliqué le même seq et qu'aucune animation ne joue, on
        // compare ; sur divergence avérée (non-déterminisme du moteur OU action
        // perdue passée sous le radar du gap-recovery) on adopte le snapshot
        // serveur de ce seq. Purement additif : ne se déclenche que sur mismatch
        // confirmé, jamais sur le chemin in-order/gap normal.
        const reconcileCheckpoint = () => {
          const cp = pendingCheckpointRef.current;
          if (!cp) return;
          const store = useGameStore.getState();
          const gs = store.gameState;
          const localHash = gs ? syncHash(gs) : null;
          // Pré-vérif synchrone (sans lecture DB) : in-sync / pas aligné → rien.
          const pre = reconcileVerdict({
            localSeq: lastSeqRef.current,
            localHash,
            checkpointSeq: cp.seq,
            checkpointHash: cp.hash,
            isAnimating: store.isAnimating,
            snapSeq: null,
          });
          if (pre === "ok" || pre === "stale") { pendingCheckpointRef.current = null; return; }
          if (pre === "wait") return; // re-tenté après catch-up / fin d'animation
          // pre === "refetch" : divergence à seq égal → lit le snapshot et adopte.
          const run = (inflightCatchupRef.current ?? Promise.resolve()).then(async () => {
            const cur = pendingCheckpointRef.current;
            if (!cur || cur.seq !== cp.seq) return; // remplacé par un checkpoint plus récent
            const { data: snap } = await supabase
              .from("match_state")
              .select("seq, state")
              .eq("match_id", matchId)
              .maybeSingle();
            const snapSeq = (snap?.seq as number | undefined) ?? null;
            const s = useGameStore.getState();
            const v = reconcileVerdict({
              localSeq: lastSeqRef.current,
              localHash: s.gameState ? syncHash(s.gameState) : null,
              checkpointSeq: cur.seq,
              checkpointHash: cur.hash,
              isAnimating: s.isAnimating,
              snapSeq,
            });
            if (v === "adopt" && snap) {
              const local = s.gameState;
              if (local && !s.isAnimating && lastSeqRef.current === cur.seq) {
                useGameStore.getState().setGameState({
                  ...lireHistorique(snap.state as GameState),
                  allianceCardPool: local.allianceCardPool,
                  allSpellsPool: local.allSpellsPool,
                  tokenTemplates: local.tokenTemplates,
                  machineTemplates: local.machineTemplates,
                  mutationPool: local.mutationPool,
                  linkedCardPool: local.linkedCardPool,
                });
                console.warn("[match] checkpoint mismatch — adopted authoritative snapshot", { seq: cur.seq });
              }
              pendingCheckpointRef.current = null;
            } else if (v === "refetch") {
              setTimeout(() => reconcileRef.current?.(), 400); // snapshot pas encore à jour
            } else if (v !== "wait") {
              pendingCheckpointRef.current = null; // ok / stale : plus rien à faire
            }
          });
          inflightCatchupRef.current = run;
          run.finally(() => { if (inflightCatchupRef.current === run) inflightCatchupRef.current = null; });
        };
        reconcileRef.current = reconcileCheckpoint;

        channel
          .on("broadcast", { event: "game_action" }, (payload) => {
            // Payload shape evolved: legacy broadcasts are bare actions, the
            // new shape is { action, seq }. Coerce both so an old client
            // mid-upgrade doesn't break — but seq=null actions won't trigger
            // gap recovery, they're applied as-is.
            const raw = payload.payload as GameAction | { action: GameAction; seq: number };
            const incomingAction: GameAction = "action" in raw ? raw.action : raw;
            const incomingSeq: number | null = "action" in raw ? raw.seq : null;

            // Legacy / untracked: apply as-is, can't detect or repair gaps.
            if (incomingSeq == null) {
              applyOne(incomingAction);
              return;
            }

            // Already applied (duplicate, or a stale broadcast we covered
            // via gap-fetch) — drop silently.
            if (incomingSeq <= lastSeqRef.current) return;

            // In-order : apply directly.
            if (incomingSeq === lastSeqRef.current + 1) {
              applyOne(incomingAction);
              lastSeqRef.current = incomingSeq;
              reconcileCheckpoint();
              return;
            }

            // Gap detected. Fetch the missing range from the persisted log
            // and replay in order, then apply the incoming action. Serialize
            // catchups so two near-simultaneous broadcasts don't both fetch
            // and double-apply.
            const catchup = (inflightCatchupRef.current ?? Promise.resolve()).then(async () => {
              if (incomingSeq <= lastSeqRef.current) {
                applyOne(incomingAction);
                if (incomingSeq > lastSeqRef.current) lastSeqRef.current = incomingSeq;
                return;
              }
              const { data: missing, error: missingErr } = await supabase
                .from("match_actions")
                .select("seq, action")
                .eq("match_id", matchId)
                .gt("seq", lastSeqRef.current)
                .lt("seq", incomingSeq)
                .order("seq", { ascending: true });
              if (missingErr) {
                console.error("[match] gap fetch failed", missingErr);
                return;
              }
              for (const row of lireHistorique(missing ?? [])) {
                applyOne(row.action as GameAction);
                lastSeqRef.current = row.seq as number;
              }
              applyOne(incomingAction);
              lastSeqRef.current = incomingSeq;
              reconcileCheckpoint();
            });
            inflightCatchupRef.current = catchup;
            catchup.finally(() => {
              if (inflightCatchupRef.current === catchup) {
                inflightCatchupRef.current = null;
              }
            });
          })
          .on("broadcast", { event: "mulligan" }, (payload) => {
            // Confirmation de mulligan de l'adversaire, hors voie seq (cf.
            // handleAction). Appliquée de façon idempotente : on ignore si ce
            // joueur a déjà confirmé (applyMulligan re-piocherait sinon) ou si on
            // a déjà quitté la phase mulligan — couvre les doublons de broadcast
            // et les arrivées tardives.
            const raw = payload.payload as { action: GameAction } | null;
            const a = raw?.action;
            if (!a || a.type !== "mulligan") return;
            const st = useGameStore.getState().gameState;
            if (!st || st.phase !== "mulligan") return;
            const pIdx = st.players.findIndex((p) => p.id === a.playerId);
            if (pIdx === -1 || st.mulliganReady[pIdx]) return;
            applyOne(a);
          })
          .on("broadcast", { event: "mulligan_reveal_done" }, () => {
            // L'adversaire a fini son animation de révélation de mulligan
            // (self:false → seul l'adversaire émet). On mémorise pour ne dévoiler
            // le plateau que lorsque les DEUX ont terminé (cf. GameBoard).
            setOpponentMulliganRevealDone(true);
          })
          .on("broadcast", { event: "checkpoint" }, (payload) => {
            const cp = payload.payload as { seq: number; hash: string } | null;
            if (!cp || typeof cp.seq !== "number" || typeof cp.hash !== "string") return;
            const prev = pendingCheckpointRef.current;
            if (!prev || cp.seq >= prev.seq) pendingCheckpointRef.current = cp;
            reconcileCheckpoint();
          })
          .on("presence", { event: "sync" }, () => tryInit("sync"))
          .subscribe(async (status) => {
            if (status === "SUBSCRIBED") {
              // Re-souscription (notamment après une coupure de veille) : on
              // rattrape les actions manquées pendant que le socket était mort.
              resyncFromLog();
              try {
                await channel.track({ user_id: user.id });
              } catch (e) {
                console.error("[match] presence track failed", e);
                // Retry once after 1s — covers transient WebSocket hiccups
                setTimeout(() => {
                  channel.track({ user_id: user.id }).catch((e2) =>
                    console.error("[match] presence track retry failed", e2)
                  );
                }, 1000);
              }
            }
          });

        // Init helper — called both by presence sync event AND the polling
        // fallback below. Sync events can occasionally be missed (transient
        // realtime hiccup, slow loader on one side), so we re-check every
        // 2s while in waiting phase as a safety net.
        function tryInit(_source: "sync" | "poll") {
          if (gameInitializedRef.current) return;
          if (!matchDataRef.current) return;
          // Les règles figées par le serveur ne sont pas encore arrivées.
          const regles = reglesPartieRef.current;
          if (!regles) return;
          const state = channel.presenceState();
          const playerCount = Object.keys(state).length;
          if (playerCount < 2) return;
          gameInitializedRef.current = true;
          const { match: m, p1Cards: p1, p2Cards: p2, p1Hero, p2Hero, allianceCards, allSpells, p1OwnedLimitedIds, p2OwnedLimitedIds, formatCode } = matchDataRef.current;
          const seed = seedForMatch(matchId);
          const firstPlayer = firstPlayerIndexForMatch(matchId);
          initGame(m.player1_id, m.player2_id, p1, p2, firstPlayer, seed, p1Hero, p2Hero, allianceCards, allSpells, formatCode, regles);
          setOwnedLimitedCardIds(p1OwnedLimitedIds, p2OwnedLimitedIds);
          setPhase("playing");
          if (presencePollRef.current) {
            clearInterval(presencePollRef.current);
            presencePollRef.current = null;
          }
        }

        channelRef.current = channel;
        setPhase("waiting");

        // Polling fallback against missed presence sync events.
        presencePollRef.current = setInterval(() => tryInit("poll"), 2000);
      } catch (err) {
        if (!cancelled) {
          setError(t("error_load_failed"));
          console.error(err);
        }
      }
    }

    loadMatch();

    return () => {
      cancelled = true;
      if (presencePollRef.current) {
        clearInterval(presencePollRef.current);
        presencePollRef.current = null;
      }
      if (channelRef.current) {
        supabase.removeChannel(channelRef.current);
        channelRef.current = null;
      }
    };
  }, [matchId]); // eslint-disable-line react-hooks/exhaustive-deps

  // Réveil de veille (iPad) / retour réseau : forcer un rattrapage immédiat des
  // actions persistées. Pendant la veille le websocket realtime meurt, donc plus
  // aucun broadcast n'arrive pour déclencher le rattrapage habituel — sans ça
  // l'état (plateau + timer dérivé de turnStartedAt) reste figé/décalé.
  useEffect(() => {
    const onVisible = () => {
      if (document.visibilityState === "visible") resyncRef.current?.();
    };
    const onOnline = () => resyncRef.current?.();
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("online", onOnline);
    return () => {
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("online", onOnline);
    };
  }, []);

  // Persist an action row to match_actions, the source of truth used by gap
  // recovery / resync. Runs off the broadcast path (latency unchanged) but is
  // retried with backoff: a lost row leaves a permanent hole in the log that
  // the opponent can never resync past, causing a permanent desync. A unique
  // violation (23505) means the row is already there — treat as success.
  const persistAction = useCallback(
    async (seq: number, action: GameAction) => {
      const MAX_ATTEMPTS = 5;
      for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
        const { error } = await supabase
          .from("match_actions")
          .insert({ match_id: matchId, seq, action });
        if (!error || error.code === "23505") return;
        console.error(
          `[match] persist action failed (attempt ${attempt}/${MAX_ATTEMPTS})`,
          { seq, error }
        );
        if (attempt < MAX_ATTEMPTS) {
          await new Promise((r) => setTimeout(r, 300 * attempt));
        } else {
          // Exhausted retries — the log now has a hole at this seq.
          setPersistWarning(true);
        }
      }
    },
    [matchId, supabase]
  );

  // Upsert the authoritative full GameState into match_state, tagged with the
  // action's seq. This is the source of truth a peer adopts on resync (vs only
  // replaying the action log). The heavy static card pools are stripped — each
  // client already holds them and re-attaches on adopt — keeping the row small.
  // Fire-and-forget: snapshots are a recovery aid; the action log is primary,
  // and a stale/older snapshot is simply ignored by peers already ahead of it.
  const writeSnapshot = useCallback(
    (seq: number) => {
      const gs = useGameStore.getState().gameState;
      if (!gs) return;
      const { allianceCardPool: _f, allSpellsPool: _a, tokenTemplates: _t, machineTemplates: _m, mutationPool: _mu, linkedCardPool: _l, ...lean } = gs;
      void _f; void _a; void _t; void _m; void _mu; void _l;
      supabase
        .from("match_state")
        .upsert(
          { match_id: matchId, seq, state: lean, updated_at: new Date().toISOString() },
          { onConflict: "match_id" }
        )
        .then(({ error }) => {
          if (error) console.error("[match] snapshot upsert failed", { seq, error });
        });
      // Diffuse le hash faisant autorité de cet état post-action. Le pair le
      // compare au sien une fois ce seq appliqué et adopte le snapshot ci-dessus
      // en cas de divergence silencieuse (cf. reconcileCheckpoint).
      channelRef.current?.send({
        type: "broadcast",
        event: "checkpoint",
        payload: { seq, hash: syncHash(gs) },
      });
    },
    [matchId, supabase]
  );

  // Broadcast actions to opponent. Each broadcast carries a per-match
  // monotonic seq so the receiver can detect gaps and fetch missing rows
  // from match_actions. Broadcast goes out immediately; persistence is
  // retried in the background (persistAction) so the action log stays
  // gap-free for resync.
  const handleAction = useCallback(
    (action: GameAction) => {
      // Le mulligan est la SEULE action que les deux joueurs peuvent émettre
      // simultanément. Le seq monotone est partagé et assigné par l'émetteur :
      // en jeu tour-par-tour un seul client émet à la fois, mais au mulligan les
      // deux assignent seq=1 → chacun rejette celui de l'autre comme doublon
      // (incomingSeq <= lastSeqRef) → mulligan figé. On le route donc sur un
      // event dédié IDEMPOTENT, hors de la voie seq. L'application locale a déjà
      // eu lieu dans le store (confirmMulligan) ; ici on ne fait que prévenir le
      // pair. La voie seq démarre proprement à la 1re action de tour (lastSeqRef
      // reste à 0 pendant le mulligan).
      if (action.type === "mulligan") {
        channelRef.current?.send({
          type: "broadcast",
          event: "mulligan",
          payload: { action },
        });
        // Journalisé à part (une ligne par joueur) : le rejeu serveur en a
        // besoin, il change la main de départ. 23505 = déjà écrit.
        void supabase
          .from("match_mulligans")
          .insert({ match_id: matchId, action })
          .then(({ error }) => {
            if (error && error.code !== "23505") console.warn("[match] mulligan non journalisé", error.message);
          });
        // Si ce confirm a fait basculer en jeu, on fige un snapshot (le mulligan
        // n'étant pas dans le log seq, la reprise après reconnexion s'appuie sur
        // ce snapshot tant qu'aucune action de tour n'a encore été persistée).
        const st = useGameStore.getState();
        if (st.gameState?.phase === "playing" && !st.isAnimating) {
          writeSnapshot(lastSeqRef.current);
        }
        return;
      }

      const seq = lastSeqRef.current + 1;
      lastSeqRef.current = seq;

      channelRef.current?.send({
        type: "broadcast",
        event: "game_action",
        payload: { action, seq },
      });

      derniereJournalisationRef.current = persistAction(seq, action);

      // Snapshot the post-action state. On the fast path the store committed it
      // synchronously (write now); during an animation the gameState commit is
      // deferred to phaseUnlock, so defer the snapshot until the animation ends
      // (the isAnimating→false subscription below picks it up).
      if (useGameStore.getState().isAnimating) {
        pendingSnapshotSeqRef.current = seq;
      } else {
        writeSnapshot(seq);
      }
    },
    [matchId, supabase, persistAction, writeSnapshot]
  );

  // Prévient le pair que notre animation de révélation de mulligan est terminée,
  // pour un dévoilement synchronisé du plateau (cf. GameBoard). Hors voie seq,
  // idempotent (le récepteur ne fait que poser un booléen).
  const emitRevealDone = useCallback(() => {
    channelRef.current?.send({
      type: "broadcast",
      event: "mulligan_reveal_done",
      payload: {},
    });
  }, []);

  // Deferred-snapshot drain: when an animated local action finishes (the
  // animation pipeline flips isAnimating true→false and commits the new
  // gameState), write the snapshot that handleAction parked for it.
  useEffect(() => {
    const unsub = useGameStore.subscribe((state, prev) => {
      if (prev.isAnimating && !state.isAnimating) {
        if (pendingSnapshotSeqRef.current != null) {
          const seq = pendingSnapshotSeqRef.current;
          pendingSnapshotSeqRef.current = null;
          writeSnapshot(seq);
        }
        // L'animation bloquait toute comparaison de checkpoint : re-tente
        // maintenant que l'état est commité et le client au repos.
        reconcileRef.current?.();
      }
    });
    return unsub;
  }, [writeSnapshot]);

  // Fin de partie : clôture côté SERVEUR. Se déclenche sur la TRANSITION de
  // l'état, et non juste après l'action : une action animée ne commit
  // `gameState` qu'à la fin de son animation, si bien qu'un test placé après
  // l'envoi voyait encore la partie en cours et ne clôturait jamais. Le délai
  // laisse à l'émetteur le temps de journaliser l'action finale ; sans elle, le
  // rejeu serait inachevé. Les deux clients appellent, la route est idempotente.
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const unsub = useGameStore.subscribe((state, prev) => {
      const gagnant = vainqueurTransition(prev.gameState, state.gameState);
      if (!gagnant) return;
      timer = setTimeout(() => {
        void derniereJournalisationRef.current
          .then(() => finaliserPartie(matchId, gagnant))
          .then((recompense) => { if (recompense) setRecompenseEssence(recompense.amount); });
      }, 2500);
    });
    return () => {
      unsub();
      if (timer) clearTimeout(timer);
    };
  }, [matchId]);

  if (error) {
    return (
      <>
        <OrientationLock />
        <div className="min-h-screen bg-background flex items-center justify-center">
          <div className="text-center">
            <p className="text-accent text-lg mb-4">{error}</p>
            <button
              onClick={() => (window.location.href = "/")}
              className="px-6 py-2 bg-primary text-background rounded-lg font-bold"
            >
              {t("return_to_menu")}
            </button>
          </div>
        </div>
      </>
    );
  }

  if (phase === "loading" || phase === "waiting") {
    return (
      <>
        <OrientationLock />
        <div className="min-h-screen bg-background flex items-center justify-center">
          <div className="text-center">
            <div className="text-4xl mb-4 animate-bounce">⚔️</div>
            <p className="text-foreground/50">
              {phase === "loading" ? t("loading") : t("waiting_opponent")}
            </p>
          </div>
        </div>
      </>
    );
  }

  return (
    <>
      <OrientationLock />
      {persistWarning && (
        <div
          role="alert"
          className="fixed top-0 inset-x-0 z-[100] flex items-center justify-center gap-3 px-4 py-2 bg-red-900/90 text-white text-xs sm:text-sm backdrop-blur-sm"
          style={{ paddingTop: "max(0.5rem, env(safe-area-inset-top))" }}
        >
          <span>{t("persist_warning")}</span>
          <button
            onClick={() => window.location.reload()}
            className="shrink-0 px-2 py-0.5 rounded bg-white/20 hover:bg-white/30 font-bold"
          >
            {t("reload")}
          </button>
          <button
            onClick={() => setPersistWarning(false)}
            aria-label={t("close")}
            className="shrink-0 px-1.5 leading-none text-base hover:opacity-80"
          >×</button>
        </div>
      )}
      <CardTextProvider>
        <GameBoard onAction={handleAction} onMulliganRevealDone={emitRevealDone} opponentMulliganRevealDone={opponentMulliganRevealDone} dailyWinEssence={recompenseEssence} />
      </CardTextProvider>
    </>
  );
}
