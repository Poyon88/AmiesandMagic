"use client";

// Banc d'essai de la MISE EN PAGE du plateau.
//
// Rend le VRAI GameBoard sur un état fabriqué sur place : aucune partie, aucun
// adversaire, aucune écriture en base. Sert à juger le plateau à toutes les
// largeurs de fenêtre (16:9, ultra-large, tablette) sans risquer de jouer un
// coup dans une vraie partie — il suffit de redimensionner la fenêtre.
//
// Réglages par l'adresse :
//   ?disposition=mtgo|classic   disposition du plateau (défaut : mtgo)
//   ?main=7                     cartes en main (défaut : 7)
//   ?terrain=5                  unités par rangée (défaut : 5, 8 au plus)
//   ?historique=7               vignettes dans la bande d'historique (défaut : 3)
//   ?image=<url>                illustration du plateau à essayer
//   ?tactile=1                  simule un pointeur grossier (téléphone, tablette)
//   ?modale=selection|divination|mulligan|cimetiere|action   ouvre la modale par-dessus le plateau
//                               (cimetiere : une unité à Exhumation 3 + Rappel 2 en cours de pose, 16 cartes)
//   ?large=<url>                sa version 21:9 (centre identique à ?image)
//   ?objets=1|porteur|libres [&illus=<url>]
//                               les 2 objets de chaque joueur (plafond MAX_OBJETS_EN_JEU) :
//                               1 = un équipé + un libre ; porteur = les deux sur la même
//                               créature ; libres = deux libres, empilés en bout de rangée
//   ?position=1                 Positionnement : trois porteuses (gauche, centre, droite)
//   ?renvoi=1                   l'ADVERSAIRE a la main et tient une unité « renvoie toutes
//                               les unités en main » ; la jouer depuis la console :
//                               __banc.jouerRenvoi()
import { useEffect } from "react";
import GameBoard from "@/components/game/GameBoard";
import { useGameStore } from "@/lib/store/gameStore";
import { mkCard, mkInstance, mkState } from "@/lib/game/test-harness";
import { MAX_BOARD_SIZE } from "@/lib/game/constants";
import { recalculateAuras } from "@/lib/game/engine";

const unite = (i: number, cout: number) =>
  mkInstance(mkCard({
    name: `Unité d'essai ${i}`, mana_cost: cout, attack: 1 + (i % 5), health: 2 + (i % 4),
    alliance: "Mercenaires", rarity: "Commune", card_type: "creature",
  }));

export default function BoardLab() {
  // Le plateau n'est monté qu'une fois l'état d'essai posé dans le store.
  const pret = useGameStore((s) => s.gameState !== null);

  useEffect(() => {
    const q = new URLSearchParams(window.location.search);
    // `?tactile=1` : fait répondre « oui » à `(pointer: coarse)`, pour juger la
    // mise en page tactile depuis un navigateur de bureau. Posé AVANT que le
    // plateau ne soit monté (il attend l'état d'essai, plus bas).
    if (q.get("tactile")) {
      const origine = window.matchMedia.bind(window);
      window.matchMedia = (requete: string) =>
        requete.includes("pointer: coarse")
          ? ({ ...origine(requete), matches: true, media: requete, addEventListener() {}, removeEventListener() {} } as unknown as MediaQueryList)
          : origine(requete);
    }
    const borne = (cle: string, defaut: number, max: number) =>
      Math.max(0, Math.min(max, Number(q.get(cle) ?? defaut) || 0));
    const main = borne("main", 7, 14);
    const terrain = borne("terrain", 5, MAX_BOARD_SIZE);

    const etat = mkState();
    const [moi, adversaire] = etat.players;
    for (let i = 0; i < terrain; i++) {
      moi.board.push(unite(i, 2));
      adversaire.board.push(unite(i + 20, 3));
    }
    // `?etats=1` : montre les états empilés (Peste seule, Peste + Poison,
    // Peste + Poison + Paralysie) pour régler pastilles et voiles.
    if (q.get("etats")) {
      const [a, b, c] = moi.board;
      if (a) a.isPlagued = true;
      if (b) { b.isPlagued = true; b.isPoisoned = true; }
      if (c) { c.isPlagued = true; c.isPoisoned = true; c.isParalyzed = true; }
    }
    // `?objets=…` : les cas d'affichage des 2 objets d'un joueur, chez les deux.
    if (q.get("objets")) {
      const objet = (name: string, atk: number, pv: number, image?: string) =>
        mkInstance(mkCard({
          name, card_type: "item", mana_cost: 2, attack: atk, health: pv, equip_cost: 1,
          alliance: "Mercenaires", rarity: "Commune", image_url: image ?? null,
        } as unknown as Parameters<typeof mkCard>[0]));
      for (const joueur of [moi, adversaire]) {
        const [a] = joueur.board;
        const liste = [
          objet("Bouclier de chêne", 0, 2, q.get("illus") ?? undefined),
          objet("Épée du veilleur", 2, 0, q.get("illus") ?? undefined),
        ];
        const cas = q.get("objets");
        if (cas === "porteur" && a) for (const o of liste) o.equippedToInstanceId = a.instanceId;
        else if (cas !== "libres" && a) liste[0].equippedToInstanceId = a.instanceId;
        joueur.items = liste;
      }
      moi.mana = moi.maxMana = 10;
    }
    // `?position=1` : POSITIONNEMENT — une porteuse à gauche, une au centre,
    // une à droite (2/2, +2/+1 tant que la place est tenue). Poser une carte
    // de la main à un bout ou au milieu pour voir bonus et halo basculer.
    if (q.get("position") && moi.board.length > 0) {
      const porteuse = (position: "gauche" | "centre" | "droite") => mkInstance(mkCard({
        name: `Garde ${position}`, mana_cost: 2, attack: 2, health: 2,
        alliance: "Mercenaires", rarity: "Commune", card_type: "creature",
        keywords: ["positionnement"] as never,
        keyword_instances: [{ id: "positionnement", x: 2, y: 1, position }] as never,
      }));
      const n = moi.board.length;
      moi.board[0] = porteuse("gauche");
      if (n > 2) moi.board[Math.floor((n - 1) / 2)] = porteuse("centre");
      if (n > 1) moi.board[n - 1] = porteuse("droite");
      recalculateAuras(moi, adversaire);
    }
    for (let i = 0; i < main; i++) moi.hand.push(unite(i + 40, 1 + (i % 6)));
    for (let i = 0; i < 5; i++) adversaire.hand.push(unite(i + 60, 2));
    // ?espion=1 : ESPIONNAGE — 3 cartes adverses révélées, et 2 des nôtres.
    if (q.get("espion")) {
      adversaire.hand.slice(0, 3).forEach((c) => { c.revelee = true; });
      moi.hand.slice(0, 2).forEach((c) => { c.revelee = true; });
    }
    for (let i = 0; i < 30; i++) {
      moi.deck.push(unite(i + 100, 2));
      adversaire.deck.push(unite(i + 200, 2));
    }
    etat.turnStartedAt = Date.now();
    let renvoi: string | null = null;
    if (q.get("renvoi")) {
      const carte = mkInstance(mkCard({
        name: "Tempête d'essai", mana_cost: 1, attack: 5, health: 5, alliance: "Mercenaires", rarity: "Commune", card_type: "creature",
        capabilities: [{ uid: "cx_0", trigger: "on_play", abilityId: "_composed", effectKind: "immediate", position: 0,
          composed: { target: { side: "any", count: "all", entity: "unit", location: "board", designation: "automatic" }, content: "bounce", magnitude: { x: 1 } } }],
      } as unknown as Parameters<typeof mkCard>[0]));
      adversaire.hand.push(carte);
      adversaire.mana = adversaire.maxMana = 10;
      etat.currentPlayerIndex = 1;
      renvoi = carte.instanceId;
    }
    // `?modale=` : juge une modale de partie à la taille de la fenêtre.
    const modale = q.get("modale");
    if (modale === "mulligan") {
      etat.phase = "mulligan";
      etat.mulliganReady = [false, false];
      moi.hand.length = Math.min(moi.hand.length, 4);
    }
    // Fenêtre du CIMETIÈRE : une unité à Exhumation + Rappel en cours de pose,
    // devant 16 cartes — le cas qui a motivé le bandeau d'effet.
    let poseAuCimetiere: string | null = null;
    if (modale === "cimetiere") {
      const fossoyeur = mkInstance(mkCard({
        name: "Héritière des tombes", mana_cost: 4, attack: 3, health: 3, alliance: "Mercenaires", rarity: "Commune",
        keywords: ["rappel", "exhumation"], keyword_instances: [{ id: "rappel", x: 2 }, { id: "exhumation", x: 3 }],
      } as unknown as Parameters<typeof mkCard>[0]));
      moi.hand.push(fossoyeur);
      for (let i = 0; i < 16; i++) moi.graveyard.push(unite(i + 600, 1 + (i % 3)));
      poseAuCimetiere = fossoyeur.instanceId;
    }
    const historique = borne("historique", 3, 7);

    useGameStore.setState({
      gameState: etat,
      localPlayerId: moi.id,
      isAnimating: false,
      boardLayout: q.get("disposition") === "classic" ? "classic" : "mtgo",
      actionHistory: Array.from({ length: historique }, (_, i) => ({
        id: `essai-${i}`,
        kind: i % 2 ? ("attack" as const) : ("spell" as const),
        side: i % 3 ? ("friendly" as const) : ("enemy" as const),
        card: unite(i + 300, 2).card,
        timestamp: Date.now() - i * 1000,
      })),
      ...(modale === "selection"
        ? { targetingMode: "selection" as const, selectionCards: [0, 1, 2].map((i) => unite(i + 400, 2 + i).card) }
        : modale === "divination"
          ? { targetingMode: "divination" as const, divinationCards: [0, 1, 2].map((i) => unite(i + 500, 2 + i)) }
          : poseAuCimetiere
            ? { targetingMode: "graveyard" as const, selectedCardInstanceId: poseAuCimetiere, validTargets: moi.graveyard.map((c) => c.instanceId) }
            : modale === "action"
              // Annonce d'une ACTION à capacité d'action + effet composé : les
              // deux doivent se lire sur la carte montrée.
              ? { spellCastEvent: { spellName: "Conseil d'essai", effectText: "", timestamp: Date.now(), card: mkCard({
                  name: "Conseil d'essai", mana_cost: 8, alliance: "Elfes", rarity: "Commune", card_type: "spell", keywords: [],
                  spell_keywords: [{ id: "afflux", amount: 8 }],
                  capabilities: [
                    { uid: "sk_0", params: { x: 8 }, targets: [], trigger: "spell_resolution", abilityId: "afflux", effectKind: "immediate" },
                    { uid: "cx_0", trigger: "spell_resolution", abilityId: "_composed", effectKind: "immediate", position: 0,
                      composed: { pool: { race: "Hommes-Arbres" }, content: "selection", magnitude: { x: 10, randomX: true } } },
                  ],
                } as unknown as Parameters<typeof mkCard>[0]) } }
              : {}),
      boardImageUrl: q.get("image"),
      boardImageWideUrl: q.get("large"),
      boardImageTallUrl: q.get("haute"),
    });
    if (renvoi) {
      const id = renvoi;
      (window as unknown as { __banc?: unknown }).__banc = {
        store: useGameStore,
        jouerRenvoi: () => useGameStore.getState().dispatchAction({ type: "play_card", cardInstanceId: id }),
      };
    }
    return () => useGameStore.setState({ gameState: null });
  }, []);

  return pret ? <GameBoard /> : null;
}
