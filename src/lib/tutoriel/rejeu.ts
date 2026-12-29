// REJEU SANS ÉCRAN d'une leçon : on joue les gestes attendus, l'ordinateur ses
// coups écrits, et l'on relève tout ce qui cloche. Sert au test (catalogue
// factice) et au vérificateur (catalogue réel, alliance par alliance).
import { applyAction, getHeroPowerTargets, heroPowerNeedsTarget, pouvoirsActivables } from "@/lib/game/engine";
import type { Card, GameAction, GameState } from "@/lib/game/types";
import { BOT_ID } from "@/lib/solo/acces";
import { etatDeDepart } from "./etat";
import type { InstallationLecon } from "./installation";
import { actionPermise, coupEcritSuivant } from "./lecteur";
import type { Geste, Lecon } from "./types";

type Cartes = Record<string, Card>;

function actionPour(geste: Geste, etat: GameState, cartes: Cartes): GameAction | string {
  const moi = etat.players[0], lui = etat.players[1];
  const partout = [...moi.board, ...lui.board];
  switch (geste.action) {
    case "fin-de-tour": return { type: "end_turn" };
    case "pouvoir": {
      const def = moi.hero.heroDefinition;
      if (!def) return "pas de héros";
      if (!heroPowerNeedsTarget(def)) return { type: "hero_power" };
      const cible = getHeroPowerTargets(etat, def)[0];
      return cible ? { type: "hero_power", targetInstanceId: cible } : "aucune cible pour le pouvoir";
    }
    case "jouer": {
      const c = moi.hand.find((x) => !geste.carte || x.card.id === cartes[geste.carte].id);
      if (!c) return `${geste.carte ?? "carte"} absente de la main`;
      const paie = geste.sacrifie ? { sacrificeInstanceIds: moi.board.filter((x) => x.card.id === cartes[geste.sacrifie!].id).map((x) => x.instanceId).slice(0, 1) } : {};
      if (!geste.sur) return { type: "play_card", cardInstanceId: c.instanceId, ...paie };
      const cible = partout.find((x) => x.card.id === cartes[geste.sur!].id);
      if (cible) return { type: "play_card", cardInstanceId: c.instanceId, targetInstanceId: cible.instanceId, ...paie };
      const tombe = moi.graveyard.find((x) => x.card.id === cartes[geste.sur!].id);
      return tombe ? { type: "play_card", cardInstanceId: c.instanceId, graveyardTargetInstanceId: tombe.instanceId } : `cible ${geste.sur} absente`;
    }
    case "activer": {
      const avec = moi.board.find((x) => !geste.avec || x.card.id === cartes[geste.avec].id);
      if (!avec) return `${geste.avec ?? "unité"} absente du terrain`;
      const p = pouvoirsActivables(etat, avec)[0];
      if (!p || p.kind === "learned") return `${geste.avec ?? "unité"} n'a pas de pouvoir activable`;
      const cible = !geste.sur ? undefined : geste.sur === "heros" ? "enemy_hero" : partout.find((x) => x.card.id === cartes[geste.sur as string].id)?.instanceId;
      if (geste.sur && !cible) return `cible ${geste.sur} absente`;
      return {
        type: "tap_activate", sourceInstanceId: avec.instanceId,
        instanceIdx: p.kind === "keyword" ? p.instanceIdx : 0, ...(p.kind === "composed" ? { composedUid: p.uid } : {}),
        ...(cible ? { targetInstanceId: cible } : {}),
      };
    }
    case "equiper": {
      const objet = (moi.items ?? []).find((x) => !geste.objet || x.card.id === cartes[geste.objet].id);
      const porteur = moi.board.find((x) => !geste.sur || x.card.id === cartes[geste.sur].id);
      if (!objet || !porteur) return "objet ou porteur absent";
      return { type: "equip_item", itemInstanceId: objet.instanceId, targetInstanceId: porteur.instanceId };
    }
    case "attaquer": {
      const avec = moi.board.find((x) => (!geste.avec || x.card.id === cartes[geste.avec].id) && !x.hasAttacked && !x.hasSummoningSickness);
      if (!avec) return `${geste.avec ?? "unité"} ne peut pas attaquer`;
      if (!geste.cible || geste.cible === "heros") return { type: "attack", attackerInstanceId: avec.instanceId, targetInstanceId: "enemy_hero" };
      const cible = lui.board.find((x) => x.card.id === cartes[geste.cible as string].id);
      return cible ? { type: "attack", attackerInstanceId: avec.instanceId, targetInstanceId: cible.instanceId } : `cible ${geste.cible} absente`;
    }
  }
}

/** Un choix que le moteur pose (cible d'un déclencheur…) : en jeu, le joueur y
 *  répond dans une fenêtre ; ici on prend la résolution automatique. */
function sansChoixEnAttente(etat: GameState, seulement?: string): GameState {
  for (let i = 0; i < 10 && etat.pendingTriggers?.length; i++) {
    if (seulement && etat.pendingTriggers[0].controllerId !== seulement) break;
    const apres = applyAction(etat, { type: "auto_resolve_pending_triggers", headTriggerId: etat.pendingTriggers[0].id });
    if (apres === etat) break;
    etat = apres;
  }
  return etat;
}

function tourAdverse(lecon: Lecon, etat: GameState, cartes: Cartes): GameState {
  let curseur = 0, garde = 0;
  while (etat.phase === "playing" && etat.players[etat.currentPlayerIndex].id === BOT_ID && garde++ < 20) {
    const ecrit = coupEcritSuivant(lecon, etat, BOT_ID, cartes, curseur);
    curseur = ecrit?.curseur ?? curseur;
    const apres = applyAction(etat, ecrit?.action ?? { type: "end_turn" });
    etat = sansChoixEnAttente(apres === etat ? applyAction(etat, { type: "end_turn" }) : apres, BOT_ID);
  }
  return etat;
}

function variantes(action: GameAction, etat: GameState): GameAction[] {
  if (action.type !== "play_card") return [];
  const carte = etat.players[0].hand.find((c) => c.instanceId === action.cardInstanceId)?.card;
  const res: GameAction[] = [{ ...action, divinationChoiceIndex: 0 }];
  const cible = action.targetInstanceId ?? action.graveyardTargetInstanceId;
  if (cible && carte) {
    const targetMap: Record<string, string> = {};
    for (const cap of carte.capabilities ?? []) { targetMap[cap.uid] = cible; targetMap[`${cap.uid}#0`] = cible; }
    res.push({ ...action, targetMap }, { ...action, targetInstanceId: undefined, targetMap });
  }
  return res;
}

/** Rejoue la leçon. Rend la liste des anomalies (vide = la leçon tient). */
export function rejouer(lecon: Lecon, inst: Pick<InstallationLecon, "cartes" | "heros" | "viviers">, joueurId: string): string[] {
  const { cartes } = inst;
  const soucis: string[] = [];
  if (lecon.sansPartie) return lecon.etapes.every((e) => e.type === "bulle") ? [] : ["leçon sans plateau : toutes les étapes doivent être des bulles"];
  let etat: GameState;
  try { etat = etatDeDepart(lecon, inst, joueurId); }
  catch (e) { return [`mise en place : ${e instanceof Error ? e.message : e}`]; }

  const jouer = (geste: Geste, ou: string, etape?: Parameters<typeof actionPermise>[0]): boolean => {
    const action = actionPour(geste, etat, cartes);
    if (typeof action === "string") { soucis.push(`${ou} : ${action}`); return false; }
    if (etape && !actionPermise(etape, action, etat, cartes)) { soucis.push(`${ou} : le geste attendu est refusé par la leçon`); return false; }
    let apres = applyAction(etat, action);
    // Une carte jouée peut réclamer plus qu'une cible simple : on essaie les
    // formes que l'écran sait produire (cible d'effet composé, choix de deck).
    for (const variante of variantes(action, etat)) {
      if (apres !== etat) break;
      if (etape && !actionPermise(etape, variante, etat, cartes)) continue;
      apres = applyAction(etat, variante);
    }
    if (apres === etat) { soucis.push(`${ou} : geste refusé par le moteur`); return false; }
    etat = sansChoixEnAttente(apres);
    return true;
  };

  for (const etape of lecon.etapes) {
    if (etat.phase === "finished" && etape.type !== "exercice") { soucis.push(`${etape.id} : la partie est déjà finie`); break; }
    if (etape.type === "bulle") {
      if (actionPermise(etape, { type: "end_turn" }, etat, cartes)) soucis.push(`${etape.id} : plateau non verrouillé`);
    } else if (etape.type === "geste") {
      if (!jouer(etape.geste, etape.id, etape)) break;
      if (etape.effet && !etape.effet(etat, joueurId, cartes)) soucis.push(`${etape.id} : le geste n'a pas l'effet annoncé`);
    } else if (etape.type === "attente") {
      etat = tourAdverse(lecon, etat, cartes);
      if (!etape.jusqua(etat, joueurId, cartes)) {
        soucis.push(`${etape.id} : l'attente ne se termine pas (tour ${etat.turnNumber}, PV ${etat.players.map((p) => p.hero.hp).join("/")}, terrains ${etat.players.map((p) => p.board.map((c) => `${c.card.name} ${c.currentAttack}/${c.currentHealth}`).join("+") || "vide").join(" contre ")})`);
        break;
      }
    } else {
      if (etat.players[etat.currentPlayerIndex].id !== joueurId) soucis.push(`${etape.id} : l'exercice ne s'ouvre pas au tour du joueur`);
      if (etape.objectif(etat, joueurId, cartes)) soucis.push(`${etape.id} : objectif déjà atteint`);
      // L'exercice consiste à répondre à un choix que le jeu pose (Découverte…).
      if (etat.pendingTriggers?.length && !etape.solution) {
        etat = sansChoixEnAttente(etat);
        if (!etape.objectif(etat, joueurId, cartes)) soucis.push(`${etape.id} : répondre au choix n'atteint pas l'objectif`);
      }
      if (etape.solution) {
        for (const [i, geste] of etape.solution.entries()) {
          if (etape.objectif(etat, joueurId, cartes)) break;
          if (!jouer(geste, `${etape.id} (solution ${i + 1})`)) return soucis;
        }
        if (!etape.objectif(etat, joueurId, cartes)) soucis.push(`${etape.id} : la solution n'atteint pas l'objectif`);
      }
    }
  }
  return soucis;
}
