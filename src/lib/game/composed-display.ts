// Rendu des effets composés (modèle hybride) : icône réutilisée la plus proche
// de l'effet (teintée selon le déclencheur) + texte paramétrique. Partagé par
// tous les affichages de carte (forge, jeu, main, cimetière, mulligan, collection).
//
// Localisation : chaque fragment de phrase passe par `vocab.composed.*` (via un
// SafeT optionnel) avec repli FR intégré (COMPOSED_FR = source unique, aussi
// graine du générateur vocab). Sans traducteur (store, tests) → FR.

import { ABILITIES, creatureEngineId, getCapabilityTriggers, GRANT_COMPOSED_ID, XY_ABILITY_IDS } from "./abilities";
import { designatedCardIds, groupDesignatedIds, tuteurCardIds } from "./tuteur";
import { xNumeral, keywordModeColor, KEYWORD_LABELS, KEYWORD_SYMBOLS, applyKeywordValueToLabel } from "./keyword-labels";
import type { Capability, CapabilityTrigger, ComposedEffect, Keyword, KeywordMode, TargetSpec, TokenTemplate } from "./types";
import { LOW_HP_TRIGGER_THRESHOLD } from "./constants";
import { getFactionName, getAllianceDisplayName, getRaceName } from "@/lib/card-engine/constants";
import { getRaceCountForm } from "@/lib/card-engine/race-forms";
import { triggerBadge, type TriggerBadge } from "./keyword-display";
import { singulierHelp, singulierLabel } from "./desc-markers";
import { SINGULIER_COLOR } from "./singulier";
import { invocationDeZone, zonesDeCible } from "./target-scope";
import type { SafeT } from "@/i18n/config";

// ─── fragments FR (source unique : repli runtime + graine vocab.composed) ────
export const COMPOSED_FR: Record<string, string> = {
  "trigger.on_play": "À l'entrée",
  "trigger.on_death": "À la mort",
  "trigger.on_return": "Au retour en main",
  "trigger.on_activation": "À l'activation",
  "trigger.on_attack": "À l'attaque",
  "trigger.on_end_of_turn": "À la fin du tour",
  "trigger.on_end_of_turn_in_hand": "À la fin du tour, tant qu'elle est en main",
  "trigger.on_start_of_turn": "Au début du tour",
  "trigger.on_start_of_turn_in_hand": "Au début du tour, tant qu'elle est en main",
  "trigger.in_hand_suffix": "en main",
  "trigger.in_graveyard_suffix": "au cimetière",
  "trigger.on_end_of_turn_in_graveyard": "À la fin du tour, tant qu'elle est au cimetière",
  "trigger.on_draw": "Quand cette carte est piochée",
  "trigger.on_low_hp": "Sous 15 PV",
  "trigger.on_wound": "Blessure",
  "trigger.on_delay": "Retard {d}",

  "content.deal_damage_one": "inflige {x} dégât",
  "content.deal_damage_many": "inflige {x} dégâts",
  "siphon.heal": "et soigne votre héros de {x} PV",
  "siphon.heal_each": "et soigne votre héros de {x} PV par cible touchée",
  "siphon.heal_scatter": "et soigne votre héros de {x} PV au total",
  "content.heal": "soigne {x} PV",
  "content.buff": "octroie +{x}/+{y}",
  "content.usurpation": "octroie, par carte adverse jouée, +{x}/+{y}",
  "content.debuff": "inflige -{x}/-{y}",
  "content.destroy": "détruit",
  "content.domination": "prend le contrôle de",
  "domination.limit": "dans la limite des places",
  "content.bounce": "renvoie en main",
  "content.paralyze": "paralyse",
  // Entrave X : la durée se place APRÈS la cible (« paralyse une unité
  // ennemie pendant 2 tours »), d'où des fragments à part du verbe.
  "content.transformation": "transforme",
  // La carte d'arrivée se place APRÈS la cible (« transforme une unité ennemie
  // au choix en la carte désignée »), comme la durée d'Entrave.
  "content.transformation_en_one": "en la carte désignée",
  "content.transformation_en_many": "en une des {n} cartes désignées, au hasard",
  "self.transformation": "se transforme",
  "choice.transformation": "choisissez une unité à transformer",
  "content.paralyze_turns_one": "pendant {n} tour",
  "content.paralyze_turns_many": "pendant {n} tours",
  "content.poison": "empoisonne",
  "content.malediction": "maudit",
  "content.neutralise": "neutralise",
  // Ce que FAIT la neutralisation, après la durée : « neutralise une unité
  // ennemie au choix pendant 2 tours : paralysée, capacités sans effet ».
  "neutralise.suite_one": ": paralysée, capacités sans effet",
  "neutralise.suite_many": ": paralysées, capacités sans effet",
  "neutralise.tant_que": "tant qu'elle est en jeu",
  // Ce que FAIT la malédiction, à la suite de la cible : « maudit une unité
  // ennemie au choix : elle est exilée à la fin du prochain tour adverse ».
  "malediction.suite_one": ", exilée à la fin du prochain tour adverse",
  "malediction.suite_many": ", exilées à la fin du prochain tour adverse",
  "content.grant_keyword": "confère {ability}",

  // ─── EMBLÈME ─────────────────────────────────────────────────────────────
  // Un emblème n'est PAS un effet ponctuel : il est posé à l'arrivée de la
  // carte et réagit à un événement pour le reste de la partie. Sans ces
  // fragments, « Soigne 2 PV à toutes les unités alliées » se lisait comme un
  // soin d'entrée en jeu — rien ne disait qu'il subsiste, ni chez qui, ni à
  // quoi il réagit. Le seul réglage qui change ce que voit le joueur était tu.
  // Deux clés pour le même mot français, à dessein : le badge est peint dans un
  // espace contraint (créature au plateau, carte en main) et pourra vouloir une
  // forme courte là où l'en-tête de phrase reste en toutes lettres.
  "emblem.badge": "Emblème",
  "emblem.self": "Emblème",
  "emblem.opponent": "Emblème posé chez l'adversaire",
  "emblem.permanent": " (permanent)",
  "emblem.turns_one": " ({n} tour)",
  "emblem.turns_many": " ({n} tours)",
  "emblem.owner_self": "vos",
  "emblem.owner_opponent": "ses",
  "emblem.hero_self": "votre héros",
  "emblem.hero_opponent": "son héros",
  "emblem.turn_self": "votre",
  "emblem.turn_opponent": "son",
  // Clauses NUES : la ponctuation appartient aux appelants. L'en-tête de carte
  // les enchâsse (« Emblème (permanent). … : soigne 2 PV »), la bande
  // d'emblèmes les affiche seules sur leur ligne.
  "emblem.when.on_play": "chaque fois qu'une de {owner} unités entre en jeu",
  "emblem.when.on_death": "chaque fois qu'une de {owner} unités meurt",
  "emblem.when.on_attack": "chaque fois qu'une de {owner} unités attaque",
  "emblem.when.on_return": "chaque fois qu'une de {owner} unités revient en main",
  "emblem.when.on_activation": "chaque fois qu'une de {owner} unités s'active",
  "emblem.when.on_low_hp": "chaque fois que {hero} passe sous {n} PV",
  "emblem.when.on_end_of_turn": "à la fin de {turn} tour",
  "emblem.when.on_start_of_turn": "au début de {turn} tour",
  // QUAND la capacité conférée se déclenchera chez sa nouvelle porteuse. Sans
  // ce fragment, « confère Tempête 3 » ne disait pas si elle part à la mort, à
  // l'attaque ou en fin de tour — le texte de carte taisait le seul réglage qui
  // change ce que le joueur va voir.
  "grant_when.on_play": ", qui se déclenchera à son entrée en jeu",
  "grant_when.on_death": ", qui se déclenchera à sa mort",
  "grant_when.on_activation": ", qui se déclenchera à son activation",
  "grant_when.on_return": ", qui se déclenchera à son retour en main",
  "grant_when.on_end_of_turn": ", qui se déclenchera à la fin du tour",
  "grant_when.on_start_of_turn": ", qui se déclenchera au début du tour",
  "grant_when.on_attack": ", qui se déclenchera quand elle attaque",
  "grant_when.on_draw": ", qui se déclenchera à sa pioche",
  "grant_when.on_low_hp": ", qui se déclenchera sous 15 PV",
  "grant_when.on_wound": ", qui se déclenchera quand elle sera blessée sans mourir",
  "grant_when.on_end_of_turn_in_hand": ", qui se déclenchera à la fin du tour tant qu'elle est en main",
  "grant_when.on_start_of_turn_in_hand": ", qui se déclenchera au début du tour tant qu'elle est en main",
  "grant_when.on_end_of_turn_in_graveyard": ", qui se déclenchera à la fin du tour tant qu'elle est au cimetière",
  "grant_when.on_delay": ", qui se déclenchera dans {n} tour(s)",
  "content.random_range": "1 à {max}",
  "content.random_range_from": "{min} à {max}",
  // « met en jeu la 1re unité de votre deck de coût ≤ 2 » (+ filtre de pool
  // accolé par describePoolFilter : « de race Elfes », « portant Traque »…).
  "content.appel": "met en jeu la 1re unité de votre deck de coût ≤ {x}",
  "content.appel_item": "met en jeu le 1er objet de votre deck de coût ≤ {x}",
  "content.ability_generic": "une capacité",
  "content.draw_cards_one": "piochez {x} carte",
  "content.draw_cards_many": "piochez {x} cartes",
  "content.discard_filtered_one": "l'adversaire défausse {x} carte{filter} au hasard",
  "content.discard_filtered_many": "l'adversaire défausse {x} cartes{filter} au hasard",
  "content.discard_one": "l'adversaire défausse {x} carte au hasard",
  "content.discard_many": "l'adversaire défausse {x} cartes au hasard",
  "content.discard_self_filtered_one": "défaussez {x} carte{filter} au hasard",
  "content.discard_self_filtered_many": "défaussez {x} cartes{filter} au hasard",
  "content.discard_self_one": "défaussez {x} carte au hasard",
  "content.discard_self_many": "défaussez {x} cartes au hasard",
  "content.discard_active_filtered_one": "le joueur actif défausse {x} carte{filter} au hasard",
  "content.discard_active_filtered_many": "le joueur actif défausse {x} cartes{filter} au hasard",
  "content.discard_active_one": "le joueur actif défausse {x} carte au hasard",
  "content.discard_active_many": "le joueur actif défausse {x} cartes au hasard",
  "content.discard_both_filtered_one": "chaque joueur défausse {x} carte{filter} au hasard",
  "content.discard_both_filtered_many": "chaque joueur défausse {x} cartes{filter} au hasard",
  "content.discard_both_one": "chaque joueur défausse {x} carte au hasard",
  "content.discard_both_many": "chaque joueur défausse {x} cartes au hasard",
  "content.summon_one": "invoque un {token}",
  "content.summon_many": "invoque {x} {token}",
  "content.token_one": "token",
  "content.token_many": "tokens",
  "content.gain_mana": "gagnez {x} mana ce tour",
  "content.exhumation": "ressuscite {who} de votre cimetière (coût ≤ {x})",
  "content.exhum_one": "une unité",
  "content.exhum_all": "toutes les unités",
  "content.exhum_upto": "jusqu'à {n} unités",
  // Exhumation d'OBJETS : ils ne « ressuscitent » pas, ils reviennent en jeu.
  "content.exhumation_item": "remet en jeu {who} de votre cimetière (coût ≤ {x})",
  "content.exhum_item_one": "un objet",
  "content.exhum_item_all": "tous les objets",
  "content.exhum_item_upto": "jusqu'à {n} objets",
  "content.exhum_uoi_one": "une unité ou un objet",
  "content.exhum_uoi_all": "toutes les unités et tous les objets",
  "content.exhum_uoi_upto": "jusqu'à {n} unités ou objets",
  "content.rappel_one_item": "un objet",
  "content.rappel_all_item": "tous les objets",
  "content.rappel_upto_item": "jusqu'à {n} objets",
  // Unité ou objet / action ou objet (entité unit_or_item + nature).
  "content.rappel_one_creature_item": "une unité ou un objet",
  "content.rappel_all_creature_item": "toutes les unités et tous les objets",
  "content.rappel_upto_creature_item": "jusqu'à {n} unités ou objets",
  "content.rappel_one_spell_item": "une action ou un objet",
  "content.rappel_all_spell_item": "toutes les actions et tous les objets",
  "content.rappel_upto_spell_item": "jusqu'à {n} actions ou objets",
  "content.draw_items_one": "piochez {x} objet de votre deck",
  "content.draw_items_many": "piochez {x} objets de votre deck",
  "content.draw_filtered_one": "piochez {x} carte{filter} de votre deck",
  "content.draw_filtered_many": "piochez {x} cartes{filter} de votre deck",
  "content.invocation_item": "pose un objet aléatoire de coût {x}{filter}",
  // Rappel composé : {who} = « une carte / une unité / une action », etc.
  "content.rappel": "renvoie {who} de votre cimetière dans votre main{cost}",
  "content.rappel_cost": " (coût ≤ {max})",
  "content.rappel_one_any": "une carte",
  "content.rappel_one_creature": "une unité",
  "content.rappel_one_spell": "une action",
  "content.rappel_all_any": "toutes les cartes",
  "content.rappel_all_creature": "toutes les unités",
  "content.rappel_all_spell": "toutes les actions",
  "content.rappel_upto_any": "jusqu'à {n} cartes",
  "content.rappel_upto_creature": "jusqu'à {n} unités",
  "content.rappel_upto_spell": "jusqu'à {n} actions",
  // Sélection composée : {filter} porte la restriction de pool (vide si aucune).
  "content.invocation": "invoque une unité aléatoire de coût {x}{filter}",
  // Invocation DÉSIGNÉE : le nom de la carte est peint à part (pastille
  // CompagnonsNames), la phrase reste générique.
  "content.invocation_card": "invoque la carte désignée",
  "content.invocation_card_item": "pose l'objet désigné",
  "content.invocation_cards_item": "pose les {n} objets désignés",
  "content.invocation_copies_item": "pose {n} exemplaires de l'objet désigné",
  "content.invocation_cards": "invoque les {n} cartes désignées",
  // Toutes les désignations visent la MÊME carte : on compte les exemplaires
  // plutôt que « les 7 cartes désignées » — la pastille, elle, n'est peinte
  // qu'une fois (CompagnonsNames regroupe).
  "content.invocation_copies": "invoque {n} exemplaires de la carte désignée",
  "content.tuteur": "ajoutez la carte désignée à votre main",
  "content.tuteur_copies": "ajoutez {n} exemplaires de la carte désignée à votre main",
  "content.appel_supreme": "ajoutez à votre main la carte au coût le plus élevé de votre deck{filter}{cost}",
  "content.appel_supreme_cost": " (coût ≤ {max})",
  "content.tuteur_many": "ajoutez les {n} cartes désignées à votre main",
  "content.profanation_one": "exile la carte la plus récente de votre cimetière et gagne +1/+1",
  "content.profanation_many": "exile jusqu'à {x} cartes de votre cimetière, les plus récentes d'abord, et gagne +1/+1 par carte exilée",
  "content.epargne": "ajoute {x} à votre compteur d'Épargne",
  "content.foi": "ajoute {x} à votre compteur de Foi",
  "content.conquete": "ajoute {x} à votre compteur de Conquête",
  "content.entrainement": "donne +{x}/+{x} à vos unités en main de la même alliance",
  "content.exploration": "ajoute {x} à votre compteur d'Exploration",
  "content.contresort_one": "annule la prochaine action jouée par l'adversaire",
  "content.contresort_many": "annule les {x} prochaines actions jouées par l'adversaire",
  "content.exclusion_one": "annule la prochaine unité jouée par l'adversaire",
  "content.exclusion_many": "annule les {x} prochaines unités jouées par l'adversaire",
  "content.divination": "regardez les 3 premières cartes de votre deck : gardez-en une dessus, placez les autres dessous",
  "content.incineration": "remet {x} cartes du cimetière visé sous son deck",
  "content.enterrement_one": "place la 1re carte{filter} {deck}",
  "content.enterrement_many": "place les {x} premières cartes{filter} {deck}",
  "enterrement.deck_enemy": "du deck adverse dans son cimetière",
  "enterrement.deck_ally": "de votre deck dans votre cimetière",
  "enterrement.deck_any": "du deck visé dans son cimetière",
  // Incinération dont la cible DÉCRIT les cartes recyclées (cimetière visé,
  // nombre, nature, filtres) : « remet toutes les cartes de votre cimetière
  // sous votre deck ». {cartes} porte nombre + nature + filtres + désignation.
  "content.incineration_cible": "remet {cartes} {zone} sous {deck}",
  "incin.zone_ally": "de votre cimetière",
  "incin.zone_enemy": "du cimetière adverse",
  "incin.zone_any": "d'un cimetière",
  "incin.zone_both": "des deux cimetières",
  "incin.deck_ally": "votre deck",
  "incin.deck_enemy": "le deck adverse",
  "incin.deck_any": "le deck de son propriétaire",
  "incin.deck_both": "le deck de leur propriétaire",
  "incin.card_all": "toutes les cartes",
  "incin.card_one": "une carte",
  "incin.card_n": "{n} cartes",
  "incin.unit_all": "toutes les unités",
  "incin.unit_one": "une unité",
  "incin.unit_n": "{n} unités",
  "incin.spell_all": "toutes les actions",
  "incin.spell_one": "une action",
  "incin.spell_n": "{n} actions",
  "incin.item_all": "tous les objets",
  "incin.item_one": "un objet",
  "incin.item_n": "{n} objets",
  "content.occurrences": "{n} fois : ",
  "content.alternative": "Au choix : ",
  "content.devoration": "dévore",
  "content.silence": "réduit au silence",
  "content.dechainement": "joue {x} actions aléatoires de coût {y}",
  "content.dechainement_one": "joue une action aléatoire de coût {y}",
  "content.tactique_one": "donne au hasard une capacité d'une unité de même coût",
  "content.tactique_many": "donne au hasard {x} capacités d'unités de même coût",
  "content.retour_differe": "place sous le deck de son propriétaire",
  // Retour différé AVEC sa cible au milieu : « place {target} sous le deck de
  // {proprio} » — le propriétaire s'accorde avec le nombre de cibles.
  "content.retour_differe_cible": "place {target} sous le deck de {proprio}",
  "content.proprio_one": "son propriétaire",
  "content.proprio_many": "leur propriétaire respectif",
  "content.selection": "révèle 3 cartes{filter} (coût {x}) et en garde une en main",
  // Faveur : « au hasard » est la moitié de l'effet, il doit être dit — sans lui
  // la phrase se lirait comme un Tuteur, où le joueur désigne la carte.
  "content.faveur": "ajoute en main une carte{filter} (coût {x}) au hasard",
  "content.selection_magique": "révèle 3 actions{filter} (coût {x}) et en garde une en main",
  "content.renfort_royal": "révèle 3 cartes de collection{filter} (coût {x}) et en garde une en main",
  "content.tresor": "révèle 3 objets{filter} (coût {x}) et en garde un en main",
  // Variantes « n'importe quel coût » (X, ou Y de Déchainement, non renseigné).
  "content.selection_any": "révèle 3 cartes{filter} et en garde une en main",
  "content.faveur_any": "ajoute en main une carte{filter} au hasard",
  "content.selection_magique_any": "révèle 3 actions{filter} et en garde une en main",
  "content.renfort_royal_any": "révèle 3 cartes de collection{filter} et en garde une en main",
  "content.tresor_any": "révèle 3 objets{filter} et en garde un en main",
  // Forge : objet neutre ou de l'alignement de la carte, mélangé dans le deck.
  "content.forge": "mélange dans votre deck un objet neutre ou de votre alignement{filter} de coût {x} au plus, au hasard",
  "content.forge_range": "mélange dans votre deck un objet neutre ou de votre alignement{filter} de coût {min} à {x}, au hasard",
  "content.forge_any": "mélange dans votre deck un objet neutre ou de votre alignement{filter}, au hasard",
  "content.forge_any_min": "mélange dans votre deck un objet neutre ou de votre alignement{filter} de coût {min} au moins, au hasard",
  "content.invocation_any": "invoque une unité aléatoire{filter}",
  // Invocation depuis la main et/ou le deck : {who} porte nombre, filtres et
  // « au hasard » ; sans ce dernier, c'est le joueur qui désigne.
  "content.invocation_zone": "met en jeu {who} {zone}{cost}",
  "content.invocation_first_one": "la première unité",
  "content.invocation_first_many": "les {n} premières unités",
  "invocation.zone_hand": "de votre main",
  "invocation.zone_deck": "de votre deck",
  "invocation.zone_both": "de votre main ou de votre deck",
  "content.invocation_item_any": "pose un objet aléatoire{filter}",
  "content.exhumation_any": "ressuscite {who} de votre cimetière",
  "content.exhumation_item_any": "remet en jeu {who} de votre cimetière",
  "content.exhumation_enemy": "ressuscite sous votre contrôle {who} du cimetière adverse (coût ≤ {x})",
  "content.exhumation_item_enemy": "remet en jeu sous votre contrôle {who} du cimetière adverse (coût ≤ {x})",
  "content.exhumation_enemy_any": "ressuscite sous votre contrôle {who} du cimetière adverse",
  "content.exhumation_item_enemy_any": "remet en jeu sous votre contrôle {who} du cimetière adverse",
  "content.exhumation_both": "ressuscite sous votre contrôle {who} de n'importe quel cimetière (coût ≤ {x})",
  "content.exhumation_item_both": "remet en jeu sous votre contrôle {who} de n'importe quel cimetière (coût ≤ {x})",
  "content.exhumation_both_any": "ressuscite sous votre contrôle {who} de n'importe quel cimetière",
  "content.exhumation_item_both_any": "remet en jeu sous votre contrôle {who} de n'importe quel cimetière",
  "content.appel_any": "met en jeu la 1re unité de votre deck",
  "content.appel_item_any": "met en jeu le 1er objet de votre deck",
  "content.dechainement_any": "joue {x} actions aléatoires",
  "content.dechainement_one_any": "joue une action aléatoire",
  "pool.race": " de race {v}",
  "pool.alliance": " de l'alliance {v}",
  "pool.faction": " de la faction {v}",
  "pool.keyword": " avec la capacité {v}",
  "pool.type_creature": " de type unité",
  "pool.type_spell": " de type action",
  "pool.type_item": " de type objet",
  "pool.min_cost": " de coût {n} ou plus",

  // Cible « soi-même » : le français veut une tournure RÉFLÉCHIE, pas un
  // complément accolé — « Se renvoie en main », et non « Renvoie en main à
  // elle-même ». Ces fragments remplacent le couple contenu + cible quand la
  // capacité se vise elle-même ; `target.self` reste le repli pour les
  // contenus sans forme réfléchie déclarée.
  "self.deal_damage_one": "s'inflige {x} dégât",
  "self.deal_damage_many": "s'inflige {x} dégâts",
  "self.heal": "se soigne de {x} PV",
  "self.buff": "s'octroie +{x}/+{y}",
  "self.usurpation": "s'octroie +{x}/+{y} par carte adverse jouée",
  "self.debuff": "s'inflige -{x}/-{y}",
  "self.destroy": "se détruit",
  "self.bounce": "se renvoie en main",
  "self.paralyze": "se paralyse",
  "self.poison": "s'empoisonne",
  "self.malediction": "se maudit",
  "self.neutralise": "se neutralise",
  "self.grant_keyword": "se confère {ability}",

  // Variantes SANS préposition, pour les verbes transitifs directs (détruit,
  // renvoie, paralyse) : « Détruit une unité ennemie », et non « Détruit À une
  // unité ennemie ». Seuls les fragments porteurs de « à/au » sont dupliqués ;
  // camp, appartenance, zone et désignation sont communs aux deux formes.
  "targetd.count_all": "toutes les unités",
  "targetd.count_one": "une unité",
  "targetd.count_n": "{n} unités",
  "targetd.count_scatter": "au plus {n} unités",
  "targetd.item_count_all": "tous les objets",
  "targetd.item_count_one": "un objet",
  "targetd.item_count_n": "{n} objets",
  "targetd.item_count_scatter": "au plus {n} objets",
  "targetd.uoi_count_all": "toutes les unités et tous les objets",
  "targetd.uoi_count_one": "une unité ou un objet",
  "targetd.uoi_count_n": "{n} unités ou objets",
  "targetd.uoi_count_scatter": "au plus {n} unités ou objets",
  "targetd.hero_ally": "votre héros",
  "targetd.hero_enemy": "le héros adverse",
  "targetd.both_all": "toutes les unités et le héros {side}",
  "targetd.both_one": "une cible (unité ou héros){side}",

  "target.self": "à elle-même",
  "target.damage_source": "à ce qui l'a blessée",
  "targetd.damage_source": "ce qui l'a blessée",
  "target.hero_ally": "à votre héros",
  "target.hero_enemy": "au héros adverse",
  "target.both_all": "à toutes les unités et au héros {side}",
  "target.both_one": "à une cible (unité ou héros){side}",
  "target.both_side_ally": "alliés",
  "target.both_side_enemy": "ennemis",
  "target.both_side_ally_one": "alliée",
  "target.both_side_enemy_one": "ennemie",
  "target.count_all": "à toutes les unités",
  "target.count_one": "à une unité",
  "target.count_n": "à {n} unités",
  "target.count_all_autres": "à toutes les autres unités",
  "target.count_one_autre": "à une autre unité",
  "target.count_n_autres": "à {n} autres unités",
  "target.count_scatter": "à au plus {n} unités",
  // Cibles OBJET, et UNITÉ OU OBJET (accords au masculin).
  "target.item_count_all": "à tous les objets",
  "target.item_count_one": "à un objet",
  "target.item_count_n": "à {n} objets",
  "target.item_count_scatter": "à au plus {n} objets",
  "target.uoi_count_all": "à toutes les unités et tous les objets",
  "target.uoi_count_one": "à une unité ou un objet",
  "target.uoi_count_n": "à {n} unités ou objets",
  "target.uoi_count_scatter": "à au plus {n} unités ou objets",
  "target.side_ally_one_m": "allié",
  "target.side_ally_many_m": "alliés",
  "target.side_enemy_one_m": "ennemi",
  "target.side_enemy_many_m": "ennemis",
  "target.side_ally_one": "alliée",
  "target.side_ally_many": "alliées",
  "target.side_enemy_one": "ennemie",
  "target.side_enemy_many": "ennemies",
  "target.locs_board": "du plateau",
  "target.locs_hand": "de la main",
  "target.locs_deck": "du deck",
  "target.locs_graveyard": "du cimetière",
  "target.locs_sep": ", ",
  "target.locs_and": " et ",
  "target.locs_wrap": "{zones}",
  "target.loc_hand": "en main",
  "target.loc_deck": "du deck",
  "target.loc_graveyard": "du cimetière",
  // Bord indifférent : les DEUX cimetières sont visés — « du cimetière » se
  // lisait comme un seul, sans dire lequel.
  "target.loc_graveyard_any": "de n'importe quel cimetière",
  "target.des_random": "au hasard",
  "target.des_automatic": "automatiquement",
  "target.des_choice": "au choix",
  "target.max_cost": "de coût {n} ou moins",
  "target.with_keyword": "avec la capacité {v}",

  "scatter.action_damage": "inflige",
  "scatter.action_heal": "rend",
  "scatter.unit_damage": "dégât",
  "scatter.unit_heal": "PV",
  "scatter.times": "{x} fois 1 {unit}, à chaque fois",
  "scatter.target_both": "à une cible {side} aléatoire (unité ou héros)",
  "scatter.target_unit": "à une unité {side} aléatoire",

  "choice.deal_damage": "choisissez une cible à blesser",
  "choice.siphon": "choisissez une cible à siphonner",
  "choice.heal": "choisissez une cible à soigner",
  "choice.buff": "choisissez une unité à renforcer",
  "choice.usurpation": "choisissez une unité à renforcer",
  "choice.debuff": "choisissez une unité à affaiblir",
  "choice.destroy": "choisissez une unité à détruire",
  "choice.domination": "choisissez une unité à dominer",
  "choice.bounce": "choisissez une unité à renvoyer en main",
  "choice.paralyze": "choisissez une unité à paralyser",
  "choice.poison": "choisissez une unité à empoisonner",
  "choice.malediction": "choisissez une unité à maudire",
  "choice.neutralise": "choisissez une unité à neutraliser",
  "choice.grant_keyword": "choisissez une unité à qui conférer la capacité",
  "choice.exhumation": "choisissez une unité à ressusciter",
  "choice.rappel": "choisissez une carte à reprendre en main",
  "choice.default": "choisissez une cible",
};

// Fragment localisé (vocab.composed.{key}) avec repli FR ; puis substitution
// manuelle des {jetons} (SafeT ne formate pas l'ICU, on reste sur du remplacement).
function frag(t: SafeT | undefined, key: string, params?: Record<string, string | number>): string {
  let s = t?.(`vocab.composed.${key}`) ?? COMPOSED_FR[key] ?? "";
  if (params) for (const [k, v] of Object.entries(params)) s = s.replace(new RegExp(`\\{${k}\\}`, "g"), String(v));
  return s;
}

/** Valeur affichée à côté de l'icône composée (comme « II » pour Impact 2) :
 *  X/Y pour buff/debuff, chiffre romain de X sinon. null si pas de valeur. */
const SANS_VALEUR = new Set<string>(["bounce", "destroy", "silence", "poison", "malediction", "divination"]);

export function composedValueText(cap: Capability): string | null {
  const m = cap.composed?.magnitude;
  if (!m) return null;
  // Neutralisation portée par une créature : elle dure tant que la créature est
  // en jeu, son X n'a aucun rôle — un « I » à côté de l'icône n'annonçait rien.
  if (cap.composed!.content === "neutralise" && neutraliseTantQuEnJeu(cap)) return null;
  // Invocation désignée : X ne compte plus, rien à peindre.
  if (cap.composed!.content === "invocation" && designatedCardIds(cap.composed).length > 0) return null;
  if (cap.composed!.content === "tuteur" || cap.composed!.content === "transformation") return null;
  // Dévoration : le moteur n'a pas de X (la victime est absorbée en entier) —
  // un chiffre resté de la saisie s'affichait à côté de l'icône sans rien dire.
  if (cap.composed!.content === "devoration") return null;
  // Contenus SANS valeur (Remontée, Destruction, Silence, Poison, Malédiction) :
  // le moteur n'y lit aucun X — celui resté de la saisie s'affichait à côté de
  // l'icône sans rien dire. Le chiffre annonce le NOMBRE d'unités visées, et
  // seulement s'il y en a plus d'une (une seule ou toutes se lisent déjà).
  if (SANS_VALEUR.has(cap.composed!.content)) {
    const n = cap.composed!.target?.count;
    return typeof n === "number" && n > 1 ? xNumeral(n) : null;
  }
  // Appel Suprême composé : X est un PLAFOND optionnel — 0 = sans, rien à peindre.
  if (cap.composed!.content === "appel_supreme" && !(m.x && m.x > 0)) return null;
  // Couple X/Y : buff/debuff, ou don d'une capacité à couple (Gloire +X/+Y).
  const grantedXY = cap.composed!.content === "grant_keyword"
    && XY_ABILITY_IDS.has(grantedEngineId(cap.composed!) ?? "");
  // Déchainement : couple NEUTRE « X sorts de coût Y », peint « 2/3 » comme son
  // homologue curé (cf. NEUTRAL_PAIR_KEYWORDS) — jamais « +2/+3 », qui ferait
  // croire à un buff.
  if (cap.composed!.content === "dechainement") {
    return (m.x != null || m.y != null) ? `${m.x ?? 0}/${m.y ?? 0}` : null;
  }
  if (cap.composed!.content === "buff" || cap.composed!.content === "usurpation" || cap.composed!.content === "debuff" || grantedXY) {
    return (m.x != null || m.y != null) ? `${m.x ?? 0}/${m.y ?? 0}` : null;
  }
  // DON d'une capacité SANS valeur (Transcendance, Vol, Provocation…) : le X
  // resté de la saisie ne veut rien dire. Le chiffre annonce alors le NOMBRE
  // d'unités qui la reçoivent, et seulement s'il y en a plus d'une — une seule
  // cible, toutes, ou la porteuse se lisent déjà sur la lettre.
  if (cap.composed!.content === "grant_keyword" && cap.composed!.grantAbilityId !== GRANT_COMPOSED_ID) {
    const id = cap.composed!.grantAbilityId;
    const def = id ? ABILITIES[id] ?? Object.values(ABILITIES).find((a) => creatureEngineId(a) === id) : undefined;
    if (def && !(def.creature?.scalable ?? false)) {
      const n = cap.composed!.target?.count;
      return typeof n === "number" && n > 1 ? xNumeral(n) : null;
    }
  }
  return (m.x != null && m.x > 0) ? xNumeral(m.x) : null;
}

/** Icône (emoji de repli) + clé d'icône (pour une éventuelle icône uploadée).
 *  La clé pointe vers un keyword existant quand l'effet en réutilise l'icône, ou
 *  vers un id propre (ex. conferer) pour les nouveaux. */
/** Id moteur de la capacité conférée par un effet `grant_keyword`.
 *  `grantAbilityId` peut être soit un id moteur de créature (ce que produit la
 *  forge via GRANTABLE), soit une clé d'ABILITIES : on accepte les deux, comme
 *  le fait déjà la description. Renvoie undefined si rien n'est résoluble. */
function grantedEngineId(eff: ComposedEffect): Keyword | undefined {
  const id = eff.grantAbilityId;
  if (!id) return undefined;
  const def = ABILITIES[id];
  const engineId = def ? creatureEngineId(def) : id;
  return engineId as Keyword;
}

export function composedIcon(cap: Capability): { symbol: string; keyword: string } {
  const eff = cap.composed;
  if (!eff) return { symbol: "✦", keyword: "" };
  switch (eff.content) {
    case "siphon": return { symbol: "🩸", keyword: "spell_siphon" };
    case "deal_damage": {
      const t = eff.target;
      // N unités au hasard, chacune frappée d'un bloc → Canon, quel que soit le
      // camp visé (un tir « sur une unité Bâtiments au hasard » des deux camps
      // reste un tir, pas une tempête ; la phrase dit qui peut être touché).
      // Tempête garde les vraies répartitions (scatter) et les cibles plus larges.
      if (t && t.designation === "random" && t.entity === "unit" && typeof t.count === "number") return { symbol: KEYWORD_SYMBOLS.canon, keyword: "canon" };
      if (t?.designation === "random" || t?.designation === "scatter") return { symbol: "🌩️", keyword: "spell_tempete" };
      // Toutes les unités des DEUX camps (Unité / Indifférent / Toutes) → Cataclysme.
      if (t && t.entity === "unit" && t.count === "all" && t.side === "any") return { symbol: "☄️", keyword: "cataclysme" };
      if (t && t.entity === "unit" && t.count === "all" && t.side === "enemy") return { symbol: "🌊", keyword: "spell_deferlement" };
      return { symbol: "💥", keyword: "spell_impact" }; // cible unique / héros / repli
    }
    case "heal": return { symbol: "💚", keyword: "spell_guerison" };
    case "buff": return { symbol: "⬆️", keyword: "spell_renforcement" };
    case "debuff": return { symbol: "🔻", keyword: "affaiblissement" };
    case "destroy": return { symbol: "☠️", keyword: "spell_execution" };
    case "domination": return { symbol: "👁️‍🗨️", keyword: "spell_domination" };
    case "bounce": return { symbol: "🔼", keyword: "spell_remontee" };
    case "paralyze": return { symbol: "⛓️", keyword: "spell_entrave" };
    case "poison": return { symbol: KEYWORD_SYMBOLS.poison, keyword: "poison" };
    case "malediction": return { symbol: KEYWORD_SYMBOLS.malediction, keyword: "malediction" };
    case "neutralise": return { symbol: KEYWORD_SYMBOLS.neutralisation, keyword: "neutralisation" };
    // Une capacité conférée s'affiche avec l'icône de LA capacité conférée
    // (ex. Armure), pas avec l'icône générique « Conférer » : c'est ce que la
    // créature gagne qui compte, pas le fait qu'on le lui donne. L'astérisque
    // des composés reste posée par ComposedMarker, côté rendu.
    case "grant_keyword": {
      // Effet composé conféré : l'icône de CE qu'il fera.
      if (eff.grantAbilityId === GRANT_COMPOSED_ID && eff.grantCapability?.composed
        && eff.grantCapability.composed.grantAbilityId !== GRANT_COMPOSED_ID) {
        return composedIcon(eff.grantCapability);
      }
      const granted = grantedEngineId(eff);
      if (granted && KEYWORD_SYMBOLS[granted]) return { symbol: KEYWORD_SYMBOLS[granted], keyword: granted };
      // Repli : capacité inconnue ou sans symbole propre → icône générique.
      return { symbol: "✋", keyword: "conferer" };
    }
    case "draw_cards": return { symbol: "📖", keyword: "spell_inspiration" };
    case "discard": return { symbol: "💰", keyword: "pillage" };
    case "summon_token": return { symbol: "📣", keyword: "spell_invocation" };
    case "gain_mana": return { symbol: "💎", keyword: "spell_afflux" };
    case "exhumation": return { symbol: "🪦", keyword: "exhumation" };
    case "rappel": return { symbol: KEYWORD_SYMBOLS.rappel, keyword: "rappel" };
    // Mêmes symboles que les mots-clés curés homonymes (source unique).
    case "invocation": return { symbol: KEYWORD_SYMBOLS.invocation, keyword: "invocation" };
    case "appel_supreme": return { symbol: KEYWORD_SYMBOLS.appel_supreme, keyword: "appel_supreme" };
    // Tuteur : icône propre (clé « tuteur » pour une icône importable dans l'admin).
    case "tuteur": return { symbol: "🎓", keyword: "tuteur" };
    // Transformation : même icône que la capacité de créature homonyme.
    case "transformation": return { symbol: KEYWORD_SYMBOLS.transformation, keyword: "transformation" };
    case "profanation": return { symbol: KEYWORD_SYMBOLS.profanation, keyword: "profanation" };
    case "epargne": return { symbol: KEYWORD_SYMBOLS.epargne, keyword: "epargne" };
    case "foi": return { symbol: KEYWORD_SYMBOLS.foi, keyword: "foi" };
    case "conquete": return { symbol: KEYWORD_SYMBOLS.conquete, keyword: "conquete" };
    case "entrainement": return { symbol: KEYWORD_SYMBOLS.entrainement, keyword: "entrainement" };
    case "usurpation": return { symbol: KEYWORD_SYMBOLS.usurpation, keyword: "usurpation" };
    case "exploration": return { symbol: KEYWORD_SYMBOLS.exploration, keyword: "exploration" };
    case "contresort": return { symbol: KEYWORD_SYMBOLS.contresort, keyword: "contresort" };
    case "exclusion": return { symbol: KEYWORD_SYMBOLS.exclusion, keyword: "exclusion" };
    case "divination": return { symbol: KEYWORD_SYMBOLS.divination, keyword: "divination" };
    case "incineration": return { symbol: KEYWORD_SYMBOLS.incineration, keyword: "incineration" };
    case "enterrement": return { symbol: KEYWORD_SYMBOLS.enterrement, keyword: "enterrement" };
    case "devoration": return { symbol: KEYWORD_SYMBOLS.devoration, keyword: "devoration" };
    // Silence n'existe QUE côté sort : sa clé prend le préfixe `spell_`, comme
    // Impact ou Déferlement, pour que le nom se résolve dans le bon vocabulaire.
    case "silence": return { symbol: "🤫", keyword: "spell_silence" };
    case "dechainement": return { symbol: KEYWORD_SYMBOLS.dechainement, keyword: "dechainement" };
    case "tactique": return { symbol: KEYWORD_SYMBOLS.tactique, keyword: "tactique" };
    case "retour_differe": return { symbol: KEYWORD_SYMBOLS.retour_differe, keyword: "retour_differe" };
    case "selection": return { symbol: KEYWORD_SYMBOLS.selection, keyword: "selection" };
    case "faveur": return { symbol: KEYWORD_SYMBOLS.faveur, keyword: "faveur" };
    case "selection_magique": return { symbol: KEYWORD_SYMBOLS.selection_magique, keyword: "selection_magique" };
    case "renfort_royal": return { symbol: KEYWORD_SYMBOLS.renfort_royal, keyword: "renfort_royal" };
    case "tresor": return { symbol: KEYWORD_SYMBOLS.tresor, keyword: "tresor" };
    case "forge": return { symbol: KEYWORD_SYMBOLS.forge, keyword: "forge" };
    // L'APPEL emprunte l'icône et le nom d'« Appel de la faction », le mot-clé le plus
    // proche : c'est le même geste de jeu — sortir une unité du deck et la poser
    // en jeu — à ceci près que la cible se déclare au lieu d'être héritée.
    // Sans cette entrée, la carte tombait sur le repli « ✦ » générique, qui ne
    // dit rien de ce que l'effet fait.
    case "appel": return { symbol: KEYWORD_SYMBOLS.appel_de_la_faction, keyword: "appel_de_la_faction" };
    default: return { symbol: "✦", keyword: "" };
  }
}

/** Nom du pouvoir dont l'icône est réutilisée pour cette capacité composée
 *  (ex. buff → « Renforcement », dégât de zone → « Cataclysme »). Dérivé de la
 *  MÊME source que l'icône (composedIcon().keyword) → le nom colle toujours à
 *  l'icône affichée. "" si aucun libellé résoluble (pas de préfixe affiché).
 *  Localisé : le préfixe `spell_` de la clé oriente vers vocab.spell_keywords,
 *  sinon vocab.keywords ; repli FR = label moteur. */
export function composedKeywordName(cap: Capability, t?: SafeT): string {
  const key = composedIcon(cap).keyword;
  if (!key) return "";
  const bareId = key.replace(/^spell_/, ""); // spell_renforcement → renforcement
  const loc = key.startsWith("spell_")
    ? (t?.(`vocab.spell_keywords.${bareId}.label`) ?? t?.(`vocab.keywords.${bareId}.label`))
    : (t?.(`vocab.keywords.${bareId}.label`) ?? t?.(`vocab.spell_keywords.${bareId}.label`));
  const label = loc ?? ABILITIES[bareId]?.label ?? KEYWORD_LABELS[bareId as keyof typeof KEYWORD_LABELS];
  if (!label) return "";
  return label.replace(/\s*[-+]?X.*$/, "").trim(); // "Renforcement +X/+Y" → "Renforcement"
}

/** Mode (au sens couleur d'icône) déduit du déclencheur de la capacité :
 *  arrivée en jeu (on_play) ET sort (spell_resolution) → jaune (même moment :
 *  invocation), mort → rouge, retour → bleu, activation → orange, attaque →
 *  magenta, fin de tour → vert. Seul le passif (automatic) reste neutre
 *  (undefined → blanc). Réutilise keywordModeColor/keywordModeFilter. */
export function composedTriggerMode(cap: Capability): KeywordMode | undefined {
  // Retard X : aussi sur un effet de SORT différé (spell_resolution + delay).
  if ((cap.delay ?? 0) > 0 && (cap.trigger === "on_delay" || cap.trigger === "spell_resolution")) return "delay";
  switch (cap.trigger) {
    case "on_play": return "entry"; // arrivée en jeu → argent bleuté (distinct du passif blanc)
    case "on_death": return "death";
    case "on_return": return "return";
    case "on_activation": return "tap";
    case "on_attack": return "attack";
    case "on_end_of_turn": return "end_of_turn";
    case "on_end_of_turn_in_hand": return "end_of_turn"; // même couleur, badge suffixé « en main »
    case "on_end_of_turn_in_graveyard": return "end_of_turn"; // badge suffixé « au cimetière »
    case "on_start_of_turn": return "start_of_turn";
    case "on_start_of_turn_in_hand": return "start_of_turn"; // idem, badge suffixé « en main »
    case "on_draw": return "draw";
    case "on_low_hp": return "low_hp";
    case "on_wound": return "wound";
    case "on_delay": return "delay";
    case "spell_resolution": return "spell"; // sort (résolution immédiate) → gris
    default: return undefined; // automatic (passif/permanent) → blanc
  }
}

/** Le mot annoncé après le nom d'un pouvoir composé, et sa couleur.
 *
 *  Pour un EMBLÈME, « (Entrée) » était trompeur : il donnait à lire un soin
 *  d'arrivée en jeu, alors que rien ne se produit à ce moment-là — l'emblème est
 *  simplement POSÉ, et parlera à chaque entrée suivante. Le mot dit donc ce que
 *  la capacité EST ; la couleur continue de dire à quoi elle réagit, et la
 *  description porte la cadence en toutes lettres. */
export function composedBadge(cap: Capability, t?: SafeT): TriggerBadge | null {
  const base = composedBadgeBase(cap, t);
  // SINGULIER : même annonce que les mots-clés (« Mort · Singulier »), couleur réservée.
  if (cap.singulier === true) {
    return { label: base ? `${base.label} · ${singulierLabel(t)}` : singulierLabel(t), color: SINGULIER_COLOR };
  }
  return base;
}

function composedBadgeBase(cap: Capability, t?: SafeT): TriggerBadge | null {
  const mode = composedTriggerMode(cap);
  if (cap.effectKind !== "emblem") {
    // Pas de « Permanent » au dos d'une carte : même raison que pour les
    // mots-clés (cf. keywordTriggerBadge). Le mot appartient désormais aux seuls
    // EMBLÈMES, où il qualifie une durée de vie réelle.
    if (mode === undefined) return null;
    const badge = triggerBadge(mode, t, cap.delay);
    // « Fin de tour · en main » : même couleur que la fin de tour, mais le joueur
    // doit savoir que l'effet ne part QUE tant que la carte attend en main.
    if (badge && (cap.trigger === "on_end_of_turn_in_hand" || cap.trigger === "on_start_of_turn_in_hand")) {
      return { ...badge, label: `${badge.label} · ${frag(t, "trigger.in_hand_suffix")}` };
    }
    if (badge && cap.trigger === "on_end_of_turn_in_graveyard") {
      return { ...badge, label: `${badge.label} · ${frag(t, "trigger.in_graveyard_suffix")}` };
    }
    return badge;
  }
  return {
    label: frag(t, "emblem.badge"),
    // Même teinte que le déclencheur auquel il réagit : le code couleur du jeu
    // reste lisible d'un coup d'œil, seul le mot change.
    color: keywordModeColor(mode) ?? "#fff",
  };
}

/** Couleur du marqueur ✦ d'un effet composé, selon le déclencheur (arrivée &
 *  sort=jaune, mort=rouge, tap=orange, retour=bleu, attaque=magenta…). BLANC
 *  seulement par défaut (passif automatic) : dans ce mode l'icône n'est
 *  pas teintée (elle reste blanche), le ✦ doit donc matcher — même règle que la
 *  teinte de l'icône (keywordModeColor null ⇒ blanc). */
export function composedMarkerColor(mode: KeywordMode | undefined): string {
  return keywordModeColor(mode) ?? "#ffffff";
}

/** Libellé de la capacité conférée par un `grant_keyword`, valeurs injectées :
 *  « Gloire +2/+1 », « Résistance 3 », « Provocation ». Sans cette injection le
 *  texte de carte affichait littéralement le marqueur du registre (« Gloire
 *  +X/+Y »), l'amplitude saisie dans le forge restant invisible au joueur. */
function grantedAbilityLabel(eff: ComposedEffect, x: number, y: number, t?: SafeT, tokens?: TokenTemplate[]): string {
  // EFFET COMPOSÉ conféré : la phrase de l'effet lui-même, précédée de son
  // déclencheur — « À la fin du tour : dévore une unité ennemie au hasard… ».
  // Un nom de capacité ne dirait rien, il n'y en a pas.
  const don = eff.grantAbilityId === GRANT_COMPOSED_ID ? eff.grantCapability : undefined;
  if (don?.composed && don.composed.grantAbilityId !== GRANT_COMPOSED_ID) {
    const quand = frag(t, `trigger.${don.trigger}`, { d: String(don.delay ?? 1) });
    const quoi = describeComposedCap({ ...don, alternative: undefined }, tokens, t).replace(/\.$/, "");
    return `« ${quand} : ${quoi.charAt(0).toLowerCase()}${quoi.slice(1)} »`;
  }
  return grantedAbilityLabelBase(eff, x, y, t) + grantedTokenSuffix(eff, tokens, t);
}

/** « (Squelette) » — le token d'une Convocation conférée, nommé à la suite du
 *  libellé : sans lui la phrase ne dit pas CE que la capacité créera. */
function grantedTokenSuffix(eff: ComposedEffect, tokens?: TokenTemplate[], t?: SafeT): string {
  if (eff.tokenId == null) return "";
  const id = grantedEngineId(eff);
  if (id !== "convocation" && id !== "convocation_simple") return "";
  const tok = tokens?.find((tk) => tk.id === eff.tokenId);
  if (!tok) return "";
  return ` (${t?.(`vocab.tokens.${tok.id}`) ?? tok.name})`;
}

function grantedAbilityLabelBase(eff: ComposedEffect, x: number, y: number, t?: SafeT): string {
  const id = eff.grantAbilityId;
  const a = id ? (ABILITIES[id] ?? Object.values(ABILITIES).find((d) => creatureEngineId(d) === id)) : undefined;
  // Nom de capacité localisé quand disponible (vocab.keywords), sinon label moteur.
  const label = (id ? t?.(`vocab.keywords.${id}.label`) : undefined)
    ?? a?.label ?? id ?? frag(t, "content.ability_generic");
  const engineId = grantedEngineId(eff);
  if (!engineId || (x <= 0 && y <= 0)) return label;
  // La place exigée (Positionnement conféré) voyage avec le don : sans elle, un
  // don « à gauche » et un don « à droite » s'écrivaient de la même façon.
  return applyKeywordValueToLabel(engineId, label, x, { id: engineId, y, position: eff.grantPosition });
}

/** « , qui se déclenchera à sa mort » — le moment où la capacité conférée
 *  partira chez sa nouvelle porteuse.
 *
 *  Tu, volontairement, quand la capacité n'a PAS le choix : une passive se lit à
 *  sa seule présence, un râle d'agonie ne part qu'à la mort. Le préciser
 *  alourdirait toutes les cartes existantes pour ne rien apprendre. */
function describeGrantTrigger(eff: ComposedEffect, t?: SafeT): string {
  const id = grantedEngineId(eff);
  if (!eff.grantTrigger || !id) return "";
  if (getCapabilityTriggers("creature", id).length <= 1) return "";
  return frag(t, `grant_when.${eff.grantTrigger}`, eff.grantTrigger === "on_delay" ? { n: String(eff.grantDelay ?? 1) } : undefined);
}

/** Restriction de pool d'une Sélection composée, en fragment accolable au
 *  contenu (« de race Hommes-Bêtes portant Traque »). "" si aucun filtre.
 *  Tous les libellés passent par leur helper d'affichage. Pour la ALLIANCE c'est
 *  indispensable et non cosmétique : son id reste stable en code et en base
 *  (« Elfes ») mais n'est pas ce que le joueur lit (« L'Alliance Céleste »).
 *  Race et faction ont un id identique à leur libellé FR — rien ne bouge en
 *  français, les autres langues cessent de recevoir la valeur brute. */
/** Nom d'une capacité sans son amplitude (« Invention », pas « Invention +X/+Y »),
 *  traduit. Accepte l'id du registre comme son alias moteur. */
function libelleMotCle(id: string, t?: SafeT): string {
  const a = ABILITIES[id] ?? Object.values(ABILITIES).find((d) => creatureEngineId(d) === id);
  const label = t?.(`vocab.keywords.${id}.label`)
    ?? a?.label
    ?? KEYWORD_LABELS[id as keyof typeof KEYWORD_LABELS]
    ?? id;
  return label.replace(/\s*[-+]?X.*$/, "").trim();
}

function describePoolFilter(eff: ComposedEffect, t?: SafeT): string {
  const p = eff.pool;
  if (!p) return "";
  const parts: string[] = [];
  // La ALLIANCE passe par son nom d'affichage, et c'est le point : son id reste
  // stable en code et en base (« Elfes ») mais n'est PAS ce que le joueur lit
  // (« L'Alliance Céleste »). La carte annonçait donc « de l'alliance Elfes »
  // juste au-dessus de son propre bandeau « L'Alliance Céleste ».
  //
  // Race et faction y passent aussi : leur id EST leur libellé en français, donc
  // rien ne change en FR, mais les sept autres langues cessent de recevoir la
  // valeur brute là où un `vocab.races.*` / `vocab.factions.*` existe.
  if (p.race) parts.push(frag(t, "pool.race", { v: getRaceName(p.race, t) }));
  if (p.alliance) parts.push(frag(t, "pool.alliance", { v: getAllianceDisplayName(p.alliance, t) }));
  if (p.faction) parts.push(frag(t, "pool.faction", { v: getFactionName(p.faction, t) }));
  if (p.cardType) parts.push(frag(t, `pool.type_${p.cardType}`));
  if (p.minCost) parts.push(frag(t, "pool.min_cost", { n: p.minCost }));
  if (p.keywordId) parts.push(frag(t, "pool.keyword", { v: libelleMotCle(p.keywordId, t) }));
  return parts.join("");
}

/** L'amplitude TELLE QU'ELLE S'AFFICHE. Une valeur aléatoire se lit « 1 à 4 » :
 *  le nombre saisi est un plafond, pas le montant. Sans ça, la carte annonçait
 *  « inflige 4 dégâts » pour un effet qui peut n'en infliger qu'un.
 *
 *  Rendue en CHAÎNE, tandis que les appelants gardent le nombre pour choisir le
 *  singulier ou le pluriel — « 1 à 4 dégâts » s'accorde sur le plafond. */
function amplitudeAffichee(v: number, aleatoire: boolean | undefined, t?: SafeT, min?: number): string | number {
  if (!aleatoire || v <= 1) return v;
  // Plancher A (> 1) : « 4 à 6 ». Borné au plafond, comme le moteur.
  const a = Math.min(Math.max(1, Math.floor(min ?? 1)), v);
  return a > 1
    ? frag(t, "content.random_range_from", { min: a, max: v })
    : frag(t, "content.random_range", { max: v });
}


/** Préfixe « 3 fois : » des contenus répétés (cf. ComposedEffect.occurrences).
 *  En TÊTE de phrase, et non en queue : la répétition porte sur tout ce qui
 *  suit, filtre de pool et plafond de coût compris. */
function prefixeOccurrences(eff: ComposedEffect, t?: SafeT): string {
  const n = eff.occurrences;
  return typeof n === "number" && n > 1 ? frag(t, "content.occurrences", { n: Math.floor(n) }) : "";
}

function describeContent(eff: ComposedEffect, tokens: TokenTemplate[] | undefined, t?: SafeT): string {
  return prefixeOccurrences(eff, t) + describeContentBody(eff, tokens, t);
}

function describeContentBody(eff: ComposedEffect, tokens: TokenTemplate[] | undefined, t?: SafeT): string {
  const x = eff.magnitude?.x ?? 0;
  const xAff = amplitudeAffichee(x, eff.magnitude?.randomX, t, eff.magnitude?.minX);
  // COÛT OPTIONNEL laissé vide (X — ou Y pour Déchainement — absent) :
  // n'importe quel coût, la phrase perd sa mention du coût (clés « _any »).
  // ≤ 0 compte comme vide : c'est la convention du moteur (cf. coutLibre).
  const valeurDeCout = eff.content === "dechainement" ? eff.magnitude?.y : eff.magnitude?.x;
  const coutLibre = valeurDeCout == null || valeurDeCout <= 0;
  const libre = (cle: string) => (coutLibre ? `${cle}_any` : cle);
  const y = eff.magnitude?.y ?? 0;
  const yAff = amplitudeAffichee(y, eff.magnitude?.randomY, t);
  switch (eff.content) {
    case "siphon":
    case "deal_damage": return frag(t, x > 1 ? "content.deal_damage_many" : "content.deal_damage_one", { x: xAff });
    case "heal": return frag(t, "content.heal", { x: xAff });
    case "buff": return frag(t, "content.buff", { x: xAff, y: yAff });
    case "usurpation": return frag(t, "content.usurpation", { x: xAff, y: yAff });
    case "debuff": return frag(t, "content.debuff", { x: xAff, y: yAff });
    case "destroy": return frag(t, "content.destroy");
    case "domination": return frag(t, "content.domination");
    case "bounce": return frag(t, "content.bounce");
    case "paralyze": return frag(t, "content.paralyze");
    case "transformation": return frag(t, "content.transformation");
    case "poison": return frag(t, "content.poison");
    case "malediction": return frag(t, "content.malediction");
    case "neutralise": return frag(t, "content.neutralise");
    case "grant_keyword": return frag(t, "content.grant_keyword", { ability: grantedAbilityLabel(eff, x, y, t, tokens) })
      + describeGrantTrigger(eff, t);
    case "appel": {
      // Le type n'est pas un filtre accolé ici mais le NOM de ce qui est appelé :
      // « le 1er objet », et non « la 1re unité … de type objet ».
      if (eff.pool?.cardType === "item") {
        const { cardType: _type, ...reste } = eff.pool;
        return frag(t, libre("content.appel_item"), { x: xAff }) + describePoolFilter({ ...eff, pool: reste }, t);
      }
      return frag(t, libre("content.appel"), { x: xAff }) + describePoolFilter(eff, t);
    }
    case "appel_supreme":
      return frag(t, "content.appel_supreme", {
        filter: describePoolFilter(eff, t),
        cost: x > 0 ? frag(t, "content.appel_supreme_cost", { max: xAff }) : "",
      });
    case "draw_cards":
    {
      // Objets seuls : tournure dédiée (« piochez 1 objet de votre deck ») ;
      // tout autre filtre s'énonce à la suite du nom (« … carte de race Elfes
      // portant Invention de votre deck »).
      const { cardType, ...reste } = eff.pool ?? {};
      const autres = Object.values(reste).some(Boolean);
      if (cardType === "item" && !autres) return frag(t, x > 1 ? "content.draw_items_many" : "content.draw_items_one", { x: xAff });
      if (cardType || autres) return frag(t, x > 1 ? "content.draw_filtered_many" : "content.draw_filtered_one", { x: xAff, filter: describePoolFilter(eff, t) });
    }
      return frag(t, x > 1 ? "content.draw_cards_many" : "content.draw_cards_one", { x: xAff });
    case "discard": {
      const filter = describePoolFilter(eff, t);
      // Adversaire (défaut) : clés historiques, sans préfixe de joueur.
      const v = eff.discardVictim && eff.discardVictim !== "opponent" ? `${eff.discardVictim}_` : "";
      const nb = x > 1 ? "many" : "one";
      if (filter) return frag(t, `content.discard_${v}filtered_${nb}`, { x: xAff, filter });
      return frag(t, `content.discard_${v}${nb}`, { x: xAff });
    }
    case "summon_token": {
      // NOM SEUL. Les stats du token — et depuis peu ses effets composés, qu'une
      // phrase ne saurait de toute façon pas dire — vivent dans la pastille qui
      // suit, laquelle montre son verso au survol.
      // Repli sur « token(s) » générique quand aucun template n'est fourni.
      const tok = eff.tokenId != null ? tokens?.find((tk) => tk.id === eff.tokenId) : undefined;
      const label = tok
        ? ((tok.id != null ? t?.(`vocab.tokens.${tok.id}`) : undefined) ?? tok.name)
        : frag(t, x > 1 ? "content.token_many" : "content.token_one");
      return frag(t, x > 1 ? "content.summon_many" : "content.summon_one", { x: xAff, token: label });
    }
    case "gain_mana": return frag(t, "content.gain_mana", { x: xAff });
    case "profanation": return frag(t, x > 1 ? "content.profanation_many" : "content.profanation_one", { x: xAff });
    case "epargne": return frag(t, "content.epargne", { x: xAff });
    case "foi": return frag(t, "content.foi", { x: xAff });
    case "conquete": return frag(t, "content.conquete", { x: xAff });
    case "entrainement": return frag(t, "content.entrainement", { x: xAff });
    case "exploration": return frag(t, "content.exploration", { x: xAff });
    case "contresort": return frag(t, x > 1 ? "content.contresort_many" : "content.contresort_one", { x: xAff });
    case "exclusion": return frag(t, x > 1 ? "content.exclusion_many" : "content.exclusion_one", { x: xAff });
    case "divination": return frag(t, "content.divination");
    case "incineration": return frag(t, "content.incineration", { x: xAff });
    case "enterrement": {
      // Le camp se dit DANS la phrase (« du deck adverse ») : le complément de
      // cible habituel (« au héros adverse ») ne se lirait pas.
      const bord = eff.target?.side === "enemy" ? "enemy" : eff.target?.side === "ally" ? "ally" : "any";
      return frag(t, x > 1 ? "content.enterrement_many" : "content.enterrement_one",
        { x: xAff, filter: describePoolFilter(eff, t), deck: frag(t, `enterrement.deck_${bord}`) });
    }
    // Verbes transitifs directs : « Dévore une unité ennemie », sans préposition.
    case "devoration": return frag(t, "content.devoration");
    // Verbe transitif direct lui aussi : « réduit au silence une unité ennemie ».
    case "silence": return frag(t, "content.silence");
    // Déchainement : X sorts de coût Y. Le « ? » sur Y en fait un plafond, que
    // `amplitudeAffichee` rend « 1 à 4 » — le texte ne doit pas promettre un
    // coût exact quand le moteur tire dans une fourchette.
    case "dechainement":
      return frag(t, libre(x > 1 ? "content.dechainement" : "content.dechainement_one"), { x: xAff, y: yAff });
    // « … à une unité alliée » : verbe à complément indirect, donc hors de
    // DIRECT_OBJECT_CONTENT.
    case "tactique": return frag(t, x > 1 ? "content.tactique_many" : "content.tactique_one", { x: xAff });
    case "retour_differe": return frag(t, "content.retour_differe");
    case "exhumation": {
      const n = eff.target?.count;
      const ent = eff.target?.entity;
      const q = ent === "item" ? "exhum_item_" : ent === "unit_or_item" ? "exhum_uoi_" : "exhum_";
      const plafond = eff.target?.maxCost != null ? ` ${frag(t, "target.max_cost", { n: eff.target.maxCost })}` : "";
      const who = ((ent === "unit" ? nomCompteDeRace(eff.target, t) : null)
        ?? (typeof n === "number" && n > 1 ? frag(t, `content.${q}upto`, { n })
          : n === "all" ? frag(t, `content.${q}all`)
          : frag(t, `content.${q}one`)) + appartenance(eff.target, t)) + plafond
        // Le moteur tire vraiment dans ce cas (cf. case "exhumation") ; « toutes » ne tire rien.
        + (eff.target?.designation === "random" && n !== "all" ? ` ${frag(t, "target.des_random")}` : "");
      const camp = eff.target?.side === "enemy" ? "_enemy" : eff.target?.side === "any" ? "_both" : "";
      return frag(t, libre(`${ent === "item" || ent === "unit_or_item" ? "content.exhumation_item" : "content.exhumation"}${camp}`), { who, x });
    }
    case "rappel": {
      const n = eff.target?.count;
      // Unité ou objet / action ou objet : entité unit_or_item + nature.
      const ent = eff.target?.entity;
      const nature = eff.target?.cardKind;
      const kind = ent === "item" ? "item"
        : ent === "unit_or_item" ? (nature ? `${nature}_item` : "any")
        : nature ?? "any";
      const who = (kind === "any" || kind === "creature" ? nomCompteDeRace(eff.target, t) : null)
        ?? (typeof n === "number" && n > 1 ? frag(t, `content.rappel_upto_${kind}`, { n })
          : n === "all" ? frag(t, `content.rappel_all_${kind}`)
          : frag(t, `content.rappel_one_${kind}`)) + appartenance(eff.target, t);
      const whoTire = who + (eff.target?.designation === "random" && n !== "all" ? ` ${frag(t, "target.des_random")}` : "");
      const cost = eff.target?.maxCost != null ? frag(t, "content.rappel_cost", { max: eff.target.maxCost }) : "";
      return frag(t, "content.rappel", { who: whoTire, cost });
    }
    case "invocation":
      {
        // Depuis la main / le deck : la cible dit tout (nombre, filtres, zone).
        const zone = invocationDeZone(eff);
        if (zone) {
          const n = zone.count;
          // AUTOMATIQUE : ni tirage ni choix, ce sont les PREMIÈRES éligibles —
          // la phrase le dit (« les 2 premières unités »), comme l'Appel.
          const premieres = zone.designation === "automatic" && typeof n === "number";
          const who = premieres
            ? frag(t, n > 1 ? "content.invocation_first_many" : "content.invocation_first_one", { n }) + appartenance(zone, t)
            : (nomCompteDeRace(zone, t)
              ?? (typeof n === "number" && n > 1 ? frag(t, "content.rappel_upto_creature", { n })
                : n === "all" ? frag(t, "content.rappel_all_creature")
                : frag(t, "content.rappel_one_creature")) + appartenance(zone, t))
              + (zone.designation === "random" && n !== "all" ? ` ${frag(t, "target.des_random")}` : "");
          const zones = zonesDeCible(zone);
          const ou = zones.includes("hand") && zones.includes("deck") ? "both" : zones.includes("deck") ? "deck" : "hand";
          const cost = zone.maxCost != null ? frag(t, "content.rappel_cost", { max: zone.maxCost }) : "";
          return frag(t, "content.invocation_zone", { who, zone: frag(t, `invocation.zone_${ou}`), cost });
        }
        const ids = designatedCardIds(eff);
        const n = ids.length;
        // Objet(s) désigné(s) : posés, pas invoqués.
        const o = eff.pool?.cardType === "item" ? "_item" : "";
        if (n > 1) return frag(t, (groupDesignatedIds(ids).length === 1 ? "content.invocation_copies" : "content.invocation_cards") + o, { n });
        if (n === 1) return frag(t, "content.invocation_card" + o);
      }
      if (eff.pool?.cardType === "item") {
        const { cardType: _type, ...reste } = eff.pool;
        return frag(t, libre("content.invocation_item"), { x: xAff, filter: describePoolFilter({ ...eff, pool: reste }, t) });
      }
      return frag(t, libre("content.invocation"), { x: xAff, filter: describePoolFilter(eff, t) });
    case "tuteur": {
      const ids = tuteurCardIds(eff);
      const n = ids.length;
      if (n <= 1) return frag(t, "content.tuteur");
      // Une seule carte désignée N fois : « N exemplaires », pas « les N cartes ».
      return frag(t, groupDesignatedIds(ids).length === 1 ? "content.tuteur_copies" : "content.tuteur_many", { n });
    }
    case "selection":
    case "selection_magique":
    case "renfort_royal":
    case "faveur":
    case "tresor":
      return frag(t, libre(`content.${eff.content}`), { x: xAff, filter: describePoolFilter(eff, t) });
    // Forge : X est un PLAFOND, la borne basse A (minX) s'y ajoute.
    case "forge": {
      const a = eff.magnitude?.minX ?? 1;
      const cle = coutLibre ? (a > 1 ? "content.forge_any_min" : "content.forge_any")
        : a > 1 ? "content.forge_range" : "content.forge";
      return frag(t, cle, { x, min: a, filter: describePoolFilter(eff, t) });
    }
    default: return String(eff.content);
  }
}

// Forme réfléchie du contenu quand la capacité se cible elle-même. Renvoie
// null si le contenu n'en a pas : on retombe alors sur « contenu + à elle-même ».
function describeSelfContent(eff: ComposedEffect, t?: SafeT): string | null {
  const x = eff.magnitude?.x ?? 0;
  const xAff = amplitudeAffichee(x, eff.magnitude?.randomX, t, eff.magnitude?.minX);
  const y = eff.magnitude?.y ?? 0;
  const yAff = amplitudeAffichee(y, eff.magnitude?.randomY, t);
  switch (eff.content) {
    case "siphon":
    case "deal_damage": return frag(t, x > 1 ? "self.deal_damage_many" : "self.deal_damage_one", { x: xAff });
    case "heal": return frag(t, "self.heal", { x: xAff });
    case "buff": return frag(t, "self.buff", { x: xAff, y: yAff });
    case "usurpation": return frag(t, "self.usurpation", { x: xAff, y: yAff });
    case "debuff": return frag(t, "self.debuff", { x: xAff, y: yAff });
    case "destroy": return frag(t, "self.destroy");
    case "bounce": return frag(t, "self.bounce");
    case "paralyze": return frag(t, "self.paralyze");
    case "transformation": return frag(t, "self.transformation");
    case "poison": return frag(t, "self.poison");
    case "malediction": return frag(t, "self.malediction");
    case "neutralise": return frag(t, "self.neutralise");
    case "grant_keyword": return frag(t, "self.grant_keyword", { ability: grantedAbilityLabel(eff, x, y, t) }) + describeGrantTrigger(eff, t);
    default: return null;
  }
}

// Adjectif de camp accordé en genre/nombre (alliée/alliées/ennemie/ennemies).
function sideAdj(t: SafeT | undefined, side: string | undefined, many: boolean, masculin = false): string {
  const m = masculin ? "_m" : "";
  if (side === "ally") return frag(t, (many ? "target.side_ally_many" : "target.side_ally_one") + m);
  if (side === "enemy") return frag(t, (many ? "target.side_enemy_many" : "target.side_enemy_one") + m);
  return "";
}

/** Retour différé : la cible est un complément DIRECT placé au milieu de la
 *  phrase, et le propriétaire s'accorde avec le nombre de cibles — « Place
 *  toutes les unités ennemies sous le deck de leur propriétaire respectif. » */
function describeRetourDiffere(target: TargetSpec, t?: SafeT): string {
  const many = target.count === "all" || (typeof target.count === "number" && target.count > 1);
  return frag(t, "content.retour_differe_cible", {
    target: describeTarget(target, t, true),
    proprio: frag(t, many ? "content.proprio_many" : "content.proprio_one"),
  });
}

/** Incinération dont la cible désigne des cartes d'un CIMETIÈRE : la cible est
 *  le complément direct (les cartes recyclées), le camp dit à la fois d'où
 *  elles partent et sous quel deck elles vont. Le générique « à toutes les
 *  unités alliées du cimetière » collé derrière « remet X cartes » se
 *  contredisait (X contre « toutes ») et appelait « unités » des actions.
 *
 *  Nombre : « toutes » vide le pool ; sinon c'est X qui compte (cf. moteur).
 *  null hors cimetière (cible héros = l'ancienne écriture, inchangée). */
function describeIncineration(eff: ComposedEffect, t?: SafeT): string | null {
  const tg0 = eff.target;
  if (!tg0) return null;
  // Cible HÉROS : le héros ne sert qu'à nommer le cimetière, le moteur y tire X
  // cartes au hasard — même phrase que « X cartes au hasard » de ce camp.
  const tg: TargetSpec = tg0.entity === "hero"
    ? { ...tg0, entity: "unit", cardKind: undefined, count: 1, designation: "random", location: "graveyard", membership: undefined, maxCost: undefined, keywordId: undefined }
    : tg0;
  if (tg.location !== "graveyard") return null;
  if (tg.entity === "both" || tg.entity === "self" || tg.entity === "damage_source") return null;
  const x = eff.magnitude?.x ?? 1;
  // Nature : une seule famille se nomme (« unités », « actions », « objets ») ;
  // un mélange se lit « cartes ».
  const nature = tg.entity === "item" ? "item"
    : tg.entity === "unit_or_item" ? "card"
    : tg.cardKind === "creature" ? "unit"
    : tg.cardKind === "spell" ? "spell"
    : "card";
  const all = tg.count === "all";
  const nombre = all ? frag(t, `incin.${nature}_all`)
    : x === 1 ? frag(t, `incin.${nature}_one`)
    : frag(t, `incin.${nature}_n`, { n: amplitudeAffichee(x, eff.magnitude?.randomX, t, eff.magnitude?.minX) });
  const mtxt = filtreLabel(tg, t);
  const costTxt = tg.maxCost != null ? frag(t, "target.max_cost", { n: tg.maxCost }) : "";
  const desTxt = all ? "" : tg.designation === "choice" ? frag(t, "target.des_choice") : frag(t, "target.des_random");
  // Bord indifférent : les DEUX cimetières (cf. moteur), sauf cible héros où
  // le joueur désigne UN cimetière en cliquant un héros.
  const camp = tg.side === "ally" ? "ally" : tg.side === "enemy" ? "enemy"
    : tg0.entity === "hero" ? "any" : "both";
  return frag(t, "content.incineration_cible", {
    cartes: [nombre, mtxt && `(${mtxt})`, motCleLabel(tg, t), costTxt, desTxt].filter(Boolean).join(" "),
    zone: frag(t, `incin.zone_${camp}`),
    deck: frag(t, `incin.deck_${camp}`),
  });
}

// Contenus dont le verbe est TRANSITIF DIRECT : ils prennent leur cible sans
// préposition. Les autres (« inflige … à », « octroie … à ») gardent « à ».
const DIRECT_OBJECT_CONTENT = new Set(["destroy", "domination", "bounce", "paralyze", "poison", "malediction", "neutralise", "silence", "transformation", "devoration"]);

/** Libellé d'une appartenance de cible.
 *
 *  Reflète la sémantique du filtre (cf. TargetSpec.membership) : les valeurs
 *  d'une même catégorie sont ALTERNATIVES et se lisent « / », les catégories se
 *  CUMULENT et se lisent « + ». Tout joindre par « / », comme avant, annonçait
 *  un pool plus large que celui réellement visé.
 *
 *  Le « + » évite d'ajouter une conjonction à traduire dans les huit locales,
 *  et se lit de la même façon partout. */
function membershipLabel(
  memb: { alliance?: string[]; race?: string[]; faction?: string[] } | undefined,
  tr: SafeT | undefined,
): string {
  if (!memb) return "";
  // Alliance lue par son nom d'AFFICHAGE, pas par son id — même règle que le
  // filtre de pool.
  const categories = [
    (memb.race ?? []).map((v) => getRaceName(v, tr)),
    (memb.faction ?? []).map((v) => getFactionName(v, tr)),
    (memb.alliance ?? []).map((v) => getAllianceDisplayName(v, tr)),
  ];
  return categories.filter((c) => c.length > 0).map((c) => c.join("/")).join(" + ");
}

/** « (Machines) avec la capacité Invention » — filtres accolés au complément
 *  d'Exhumation et de Rappel, qui ne passent pas par describeTarget (cf.
 *  skipTarget) : sans eux, « ressuscite une créature » taisait le filtre. */
function appartenance(t: TargetSpec | undefined, tr?: SafeT): string {
  const m = filtreLabel(t, tr);
  return [m && ` (${m})`, motCleLabel(t, tr) && ` ${motCleLabel(t, tr)}`].join("");
}

/** Appartenance de la cible (race, faction, alliance), affichée entre parenthèses. */
function filtreLabel(t: TargetSpec | undefined, tr?: SafeT): string {
  return membershipLabel(t?.membership, tr);
}

/** Mot-clé porté par la cible, HORS parenthèses : « (Canon) » se lisait comme
 *  une race ; « avec la capacité Canon » dit ce que c'est. */
function motCleLabel(t: TargetSpec | undefined, tr?: SafeT): string {
  return t?.keywordId ? frag(tr, "target.with_keyword", { v: libelleMotCle(t.keywordId, tr) }) : "";
}

/** « une Machine » / « toutes les Machines » / « jusqu'à 2 Machines » quand
 *  le filtre se réduit à UNE race et que la langue en a la forme ; sinon null
 *  (→ « une créature (Machines) »). Plusieurs races, une faction ou une alliance en
 *  plus ne se disent pas en un nom : la parenthèse reste. */
function nomCompteDeRace(t: TargetSpec | undefined, tr?: SafeT): string | null {
  const m = t?.membership;
  if (m?.race?.length !== 1 || m.faction?.length || m.alliance?.length || t?.keywordId) return null;
  const n = t!.count;
  const form = n === "all" ? "all" : typeof n === "number" && n > 1 ? "upto" : "one";
  return getRaceCountForm(m.race[0], form, tr)?.replace(/\{n\}/g, String(n)) ?? null;
}

function describeTarget(
  t: TargetSpec | undefined, tr?: SafeT, direct = false,
  // « autres » : la porteuse est exclue des cibles (don à l'entrée en jeu, cf.
  // exclutPorteuse dans le moteur). Seul le jeu d'unités avec « à » le dit.
  autres = false,
): string {
  if (!t) return "";
  // `p` sélectionne le jeu de fragments : avec ou sans préposition.
  const p = direct ? "targetd" : "target";
  if (t.entity === "self") return frag(tr, "target.self");
  if (t.entity === "damage_source") return frag(tr, `${p}.damage_source`);
  if (t.entity === "hero") return t.side === "ally" ? frag(tr, `${p}.hero_ally`) : frag(tr, `${p}.hero_enemy`);
  if (t.entity === "both") {
    if (t.count === "all") {
      const sideTxt = t.side === "ally" ? frag(tr, "target.both_side_ally") : t.side === "enemy" ? frag(tr, "target.both_side_enemy") : "";
      return frag(tr, `${p}.both_all`, { side: sideTxt }).replace(/\s+$/, "");
    }
    // Une seule cible : l'adjectif s'accorde au singulier (« une cible … ennemie »),
    // et le hasard se dit comme pour les unités — il manquait au texte.
    const sideTxt = t.side === "ally" ? frag(tr, "target.both_side_ally_one") : t.side === "enemy" ? frag(tr, "target.both_side_enemy_one") : "";
    const desTxt = t.designation === "random" || t.designation === "scatter" ? frag(tr, "target.des_random") : "";
    return [frag(tr, `${p}.both_one`, { side: sideTxt ? ` ${sideTxt}` : "" }), desTxt].filter(Boolean).join(" ");
  }
  const many = t.count === "all" || (typeof t.count === "number" && t.count > 1);
  // Répartition au hasard hors dégâts/soin (ceux-là passent par describeScatter) :
  // les `n` passes sont tirées AVEC REMISE, le nombre de cibles distinctes va
  // donc de 1 à n. Annoncer « n unités » mentirait — d'où la fourchette. À n = 1
  // la fourchette n'a pas lieu d'être et on retombe sur la tournure normale.
  const scatterRange = t.designation === "scatter" && typeof t.count === "number" && t.count > 1;
  // Jeu de fragments selon la nature visée : unités (défaut), objets, ou les deux.
  const q = t.entity === "item" ? `${p}.item_` : t.entity === "unit_or_item" ? `${p}.uoi_` : `${p}.`;
  const aut = autres && q === "target." && !scatterRange;
  const count = scatterRange ? frag(tr, `${q}count_scatter`, { n: t.count })
    : t.count === "all" ? frag(tr, aut ? "target.count_all_autres" : `${q}count_all`)
    : t.count === 1 ? frag(tr, aut ? "target.count_one_autre" : `${q}count_one`)
    : frag(tr, aut ? "target.count_n_autres" : `${q}count_n`, { n: t.count });
  const sideTxt = sideAdj(tr, t.side, many, t.entity === "item" || t.entity === "unit_or_item");
  const mtxt = filtreLabel(t, tr);
  const zones = zonesDeCible(t);
  const locTxt = zones.length > 1 ? listeZones(zones, tr) : t.location === "hand" ? frag(tr, "target.loc_hand") : t.location === "deck" ? frag(tr, "target.loc_deck") : t.location === "graveyard" ? frag(tr, t.side === "any" ? "target.loc_graveyard_any" : "target.loc_graveyard") : "";
  const desTxt = t.designation === "random" || t.designation === "scatter" ? frag(tr, "target.des_random")
    : t.designation === "automatic" ? (t.count !== "all" ? frag(tr, "target.des_automatic") : "")
    : (t.count !== "all" ? frag(tr, "target.des_choice") : "");
  // Un plafond de 0 se lit « de coût 0 ou moins » : il doit s'écrire comme les
  // autres, d'où le test sur `undefined` (cf. TargetSpec.maxCost).
  const costTxt = t.maxCost != null ? frag(tr, "target.max_cost", { n: t.maxCost }) : "";
  return [count, sideTxt, mtxt && `(${mtxt})`, motCleLabel(t, tr), costTxt, locTxt, desTxt].filter(Boolean).join(" ");
}

/** « du plateau, de la main et du deck » : plusieurs zones visées par « toutes ». */
function listeZones(zones: TargetSpec["location"][], tr?: SafeT): string {
  const noms = zones.map((z) => frag(tr, `target.locs_${z}`));
  const liste = `${noms.slice(0, -1).join(frag(tr, "target.locs_sep"))}${frag(tr, "target.locs_and")}${noms[noms.length - 1]}`;
  return frag(tr, "target.locs_wrap", { zones: liste });
}

/** Répartition point par point (designation "scatter") : décrit les X points
 *  distribués un à un, chacun sur une cible aléatoire du pool. Renvoie null si
 *  l'effet n'est pas un scatter de dégâts/soin. Ex. « inflige 2 fois 1 dégât,
 *  à chaque fois à une cible ennemie aléatoire (unité ou héros) ». */
function describeScatter(eff: ComposedEffect, t?: SafeT): string | null {
  const tg = eff.target;
  if (!tg || tg.designation !== "scatter") return null;
  if (eff.content !== "deal_damage" && eff.content !== "siphon" && eff.content !== "heal") return null;
  const x = eff.magnitude?.x ?? 0;
  const xAff = amplitudeAffichee(x, eff.magnitude?.randomX, t, eff.magnitude?.minX);
  const degats = eff.content !== "heal";
  const action = degats ? frag(t, "scatter.action_damage") : frag(t, "scatter.action_heal");
  const unit = degats ? frag(t, "scatter.unit_damage") : frag(t, "scatter.unit_heal");
  const side = sideAdj(t, tg.side, false);
  const mtxt = filtreLabel(tg, t);
  const targetTxt = tg.entity === "both"
    ? frag(t, "scatter.target_both", { side })
    : frag(t, "scatter.target_unit", { side });
  const costTxt = tg.maxCost != null ? frag(t, "target.max_cost", { n: tg.maxCost }) : "";
  return [`${action} ${frag(t, "scatter.times", { x: xAff, unit })}`, targetTxt, mtxt && `(${mtxt})`, motCleLabel(tg, t), costTxt].filter(Boolean).join(" ");
}

/** En-tête d'un EMBLÈME : ce qu'il est, chez qui il est rangé, combien de temps
 *  il vit, et à quoi il réagit — « Emblème (permanent). Chaque fois qu'une de vos
 *  créatures entre en jeu : ».
 *
 *  Rien de tout cela ne se lisait sur la carte. La description d'un emblème était
 *  celle de son effet seul, indiscernable d'un effet d'entrée en jeu ponctuel :
 *  ni sa PERSISTANCE, ni son camp, ni sa cadence n'apparaissaient. Un effet
 *  permanent que le texte ne nomme pas est une surprise, pas une mécanique —
 *  c'est le raisonnement qui a fait naître la bande d'emblèmes en jeu.
 *
 *  "" pour une capacité ordinaire : l'assemblage habituel est inchangé. */
export function emblemCadence(
  trigger: CapabilityTrigger | undefined,
  porteur: "self" | "opponent",
  t?: SafeT,
): string {
  // L'emblème surveille les créatures de SON PORTEUR : rangé chez l'adversaire,
  // il réagit donc aux SIENNES. C'est ce qui en fait une malédiction, et le
  // possessif est le seul endroit du texte où ça se voit — d'où le paramètre,
  // plutôt qu'un « vos » écrit d'office.
  //
  // `trigger` absent ⇒ fin de tour, la valeur que lit `fireEmblemsForEvent`.
  const chezAdversaire = porteur === "opponent";
  const clause = frag(t, `emblem.when.${trigger ?? "on_end_of_turn"}`, {
    owner: frag(t, chezAdversaire ? "emblem.owner_opponent" : "emblem.owner_self"),
    hero: frag(t, chezAdversaire ? "emblem.hero_opponent" : "emblem.hero_self"),
    turn: frag(t, chezAdversaire ? "emblem.turn_opponent" : "emblem.turn_self"),
    n: LOW_HP_TRIGGER_THRESHOLD,
  });
  return clause.charAt(0).toUpperCase() + clause.slice(1);
}

function describeEmblemLead(cap: Capability, t?: SafeT): string {
  if (cap.effectKind !== "emblem") return "";
  const chezAdversaire = cap.side === "opponent";

  const quoi = frag(t, chezAdversaire ? "emblem.opponent" : "emblem.self");
  // Une durée absente (ou nulle, que le moteur traite comme absente) = permanent.
  const duree = cap.duration != null && cap.duration > 0
    ? frag(t, cap.duration === 1 ? "emblem.turns_one" : "emblem.turns_many", { n: cap.duration })
    : frag(t, "emblem.permanent");

  const quand = emblemCadence(cap.trigger, chezAdversaire ? "opponent" : "self", t);

  return `${quoi}${duree}. ${quand} : `;
}

/** Phrase décrivant un effet composé (générateur paramétrique). Passer `tokens`
 *  (templates) pour nommer/chiffrer les tokens d'un effet summon_token, et `t`
 *  (SafeT) pour la localisation (repli FR sinon). */
export function describeComposedCap(cap: Capability, tokens?: TokenTemplate[], t?: SafeT): string {
  const base = alternativePrefixe(cap, describeComposedCapBase(cap, tokens, t), t);
  if (cap.singulier !== true || !base) return base;
  // SINGULIER : la phrase d'aide suit, avec le moment du déclencheur.
  return `${base} ${singulierHelp(composedTriggerMode(cap), t)}`;
}

/** « Au choix : » devant une BRANCHE d'un groupe OU.
 *
 *  Chaque branche porte le marqueur, et c'est voulu : les descriptions se lisent
 *  une par une (infobulle d'une pastille, volet de détail), jamais en bloc. Sans
 *  lui, deux effets qui s'excluent se liraient comme deux effets cumulés — le
 *  contresens exact que le « / » entre les icônes sert à prévenir. */
function alternativePrefixe(cap: Capability, phrase: string, t?: SafeT): string {
  if (cap.alternative !== true || !phrase) return phrase;
  return frag(t, "content.alternative") + phrase.charAt(0).toLowerCase() + phrase.slice(1);
}

function describeComposedCapBase(cap: Capability, tokens?: TokenTemplate[], t?: SafeT): string {
  const eff = cap.composed;
  if (!eff) return "";
  // Pas de préfixe de déclencheur (« À l'entrée : », « À la fin du tour : », « Au
  // retour en main : »…) : la couleur de l'icône transmet désormais le moment de
  // déclenchement, le texte reste ainsi allégé.
  // Exhumation : la phrase de contenu décrit déjà le nombre + la zone (cimetière)
  // → on n'y accole pas le descripteur de cible générique (qui dirait « à N unités
  // alliées du cimetière au choix », redondant).
  const skipTarget = eff.content === "exhumation" || eff.content === "rappel" || eff.content === "enterrement"
    || !!invocationDeZone(eff);
  // Capacité qui se vise elle-même : tournure réfléchie, sans complément de
  // cible (« Se renvoie en main. »). Les contenus sans forme réfléchie
  // déclarée gardent l'assemblage contenu + « à elle-même ».
  const selfBody = eff.target?.entity === "self" ? describeSelfContent(eff, t) : null;
  const body = selfBody
    ?? describeScatter(eff, t)
    ?? (eff.content === "retour_differe" && eff.target ? describeRetourDiffere(eff.target, t) : null)
    ?? (eff.content === "incineration" ? describeIncineration(eff, t) : null)
    ?? [
      describeContent(eff, tokens, t),
      skipTarget ? "" : describeTarget(eff.target, t, DIRECT_OBJECT_CONTENT.has(eff.content),
        eff.content === "grant_keyword" && cap.trigger === "on_play"),
    ].filter(Boolean).join(" ")
      // Élision française : « prend le contrôle de une unité » → « d'une unité ».
      // Ancrée sur la tournure française elle-même, pour ne jamais toucher un
      // « de un » espagnol ou portugais.
      .replace(/prend le contrôle de (une?|au plus)\b/g, "prend le contrôle d'$1");
  const duree = eff.content === "paralyze" ? dureeParalysie(eff, t)
    : eff.content === "neutralise"
      ? `${neutraliseTantQuEnJeu(cap) ? frag(t, "neutralise.tant_que") : dureeNeutralisation(eff, t)} ${frag(t, eff.target?.count === 1 ? "neutralise.suite_one" : "neutralise.suite_many")}`
    : eff.content === "transformation" ? carteDArrivee(eff, t)
    : eff.content === "siphon" ? soinSiphonTexte(eff, t)
    : eff.content === "domination" && eff.target?.count !== 1 ? frag(t, "domination.limit")
    : eff.content === "malediction" ? frag(t, eff.target?.count === 1 ? "malediction.suite_one" : "malediction.suite_many") : "";
  // La suite d'une Malédiction commence par une virgule : pas d'espace avant.
  const phraseCorps = duree ? `${body}${duree.startsWith(",") ? "" : " "}${duree}` : body;
  const lead = describeEmblemLead(cap, t);
  // Sous un en-tête d'emblème, le corps est une SUBORDONNÉE (« … entre en jeu :
  // soigne 2 PV ») : la capitale irait au milieu de la phrase.
  const phrase = lead
    ? lead + phraseCorps
    : phraseCorps.charAt(0).toUpperCase() + phraseCorps.slice(1);
  return phrase + ".";
}

/** Part « soin » d'un Siphon : X par cible touchée, X au total en répartition. */
function soinSiphonTexte(eff: ComposedEffect, t?: SafeT): string {
  const x = amplitudeAffichee(eff.magnitude?.x ?? 0, eff.magnitude?.randomX, t, eff.magnitude?.minX);
  const tg = eff.target;
  if (tg?.designation === "scatter") return frag(t, "siphon.heal_scatter", { x });
  const plusieurs = tg?.count === "all" || (typeof tg?.count === "number" && tg.count > 1);
  return frag(t, plusieurs ? "siphon.heal_each" : "siphon.heal", { x });
}

/** Carte d'arrivée d'une transformation : une désignée, ou l'une des N au hasard. */
function carteDArrivee(eff: ComposedEffect, t?: SafeT): string {
  const n = new Set(tuteurCardIds(eff)).size;
  return n > 1 ? frag(t, "content.transformation_en_many", { n }) : frag(t, "content.transformation_en_one");
}

/** Durée d'une paralysie composée (Entrave X). Magnitude absente ⇒ 1 tour, la
 *  durée que le moteur applique aux cartes d'avant X. */
/** NEUTRALISATION composée : tient-elle « tant que la porteuse est en jeu » ?
 *  Oui quand l'effet part d'une CRÉATURE qui reste sur le plateau ; non pour
 *  une action, un emblème, ou un déclencheur qui part hors du plateau (mort,
 *  main, cimetière) — ceux-là comptent en tours. Le moteur tranche sur la
 *  présence réelle de la source ; ceci en est le reflet pour le texte et la
 *  forge. */
export function neutraliseTantQuEnJeu(cap: Pick<Capability, "trigger" | "effectKind">): boolean {
  if (cap.effectKind === "emblem") return false;
  return !["spell_resolution", "on_death", "on_end_of_turn_in_hand", "on_start_of_turn_in_hand", "on_end_of_turn_in_graveyard", "on_draw"]
    .includes(cap.trigger as string);
}
/** Durée d'une Neutralisation en tours : jamais moins de 1 (X nul ou absent). */
function dureeNeutralisation(eff: ComposedEffect, t?: SafeT): string {
  const x = Math.max(1, eff.magnitude?.x ?? 1);
  return frag(t, x > 1 ? "content.paralyze_turns_many" : "content.paralyze_turns_one", { n: x });
}

function dureeParalysie(eff: ComposedEffect, t?: SafeT): string {
  const x = eff.magnitude?.x ?? 1;
  const n = amplitudeAffichee(x, eff.magnitude?.randomX, t, eff.magnitude?.minX);
  return frag(t, x > 1 ? "content.paralyze_turns_many" : "content.paralyze_turns_one", { n });
}

/** Capacités composées portées par une carte (pour les renderers). */
/** La pastille de cette branche doit-elle être suivie d'un « / » ?
 *
 *  Vrai pour toutes les branches d'un groupe OU sauf la dernière : « 📚6 / ✨6 ».
 *  Le séparateur vit DANS la pastille de gauche, ce qui le colle à ses deux
 *  voisines sans toucher à l'espacement de la rangée — les pastilles ordinaires
 *  gardent exactement leur écart d'avant.
 *
 *  Une branche isolée (l'auteur n'en a coché qu'une) ne reçoit rien : le moteur
 *  la résout comme un effet ordinaire, la carte doit le dire pareil. */
export function alternativeSuivieDunSlash(
  capabilities: Capability[] | null | undefined,
  cap: Capability,
): boolean {
  if (cap.alternative !== true) return false;
  const branches = composedCapsOf(capabilities).filter((c) => c.alternative === true);
  return branches.length >= 2 && branches[branches.length - 1] !== cap;
}

export function composedCapsOf(capabilities: Capability[] | null | undefined): Capability[] {
  return (capabilities ?? []).filter((c) => !!c.composed);
}

/** Libellé du sélecteur de cible d'un effet composé « au choix » (ex. le
 *  déclencheur interactif de fin de tour). Décrit l'ACTION à réaliser sur la
 *  cible à désigner — auparavant l'overlay affichait un texte de Remontée figé
 *  quel que soit l'effet réel (bug : un buff de fin de tour proposait « une
 *  créature à remonter en main »). Préfixé de l'icône de l'effet. */
export function composedChoicePrompt(cap: Capability, t?: SafeT): string {
  const eff = cap.composed;
  if (!eff) return `🎯 ${frag(t, "choice.default")}`;
  const ic = composedIcon(cap).symbol;
  const icon = ic.startsWith("/") || ic.startsWith("http") ? "🎯" : ic;
  const key = ["deal_damage", "siphon", "heal", "buff", "usurpation", "debuff", "destroy", "domination", "bounce", "paralyze", "poison", "malediction", "neutralise", "grant_keyword", "exhumation", "transformation"].includes(eff.content)
    ? `choice.${eff.content}`
    : "choice.default";
  const body = frag(t, key);
  return `${icon} ${body.charAt(0).toUpperCase() + body.slice(1)}`;
}
