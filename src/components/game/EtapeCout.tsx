"use client";

// ÉTAPE DE COÛT — bandeau du haut de plateau pendant la désignation d'un coût
// additionnel (défausse, repli, sacrifice, retraite) : il dit QUOI désigner,
// combien il en reste, et porte OK / Annuler. La sélection elle-même se fait
// sur les cartes de la main et les créatures du plateau (HandCard,
// BoardCreature) ; rien n'est payé tant que la carte n'est pas partie.
//
// Une carte ne porte qu'UN coût additionnel (règle de l'enregistrement des
// cartes) : il n'y a donc qu'une étape de coût, la première du parcours. Si
// plusieurs coûts à désigner se présentaient malgré tout, ils sont annoncés
// ensemble sur ce même bandeau plutôt que perdus.
import { useTranslations } from "next-intl";
import type { GameAction } from "@/lib/game/types";
import { getExileCost, getLifeCost } from "@/lib/game/engine";
import { coutsDuPouvoir } from "@/lib/game/hero-power";
import { useGameStore } from "@/lib/store/gameStore";
import BandeauJeu, { BoutonBandeau } from "./BandeauJeu";

interface Props {
  /** Reçoit l'action quand valider l'étape suffit à jouer la carte (aucune
   *  cible à désigner ensuite) : le parent la diffuse à l'adversaire. */
  onConfirmedAction?: (action: GameAction | null) => void;
}

export default function EtapeCout({ onConfirmedAction }: Props) {
  const t = useTranslations("game");
  const targetingMode = useGameStore(s => s.targetingMode);
  const cout = useGameStore(s => s.pendingCostCard);
  const defausse = useGameStore(s => s.selectedDiscardIds.length);
  const sacrifice = useGameStore(s => s.selectedSacrificeIds.length);
  const repli = useGameStore(s => s.selectedTopdeckIds.length);
  const retraite = useGameStore(s => s.selectedRetreatIds.length);
  const confirmCostPayment = useGameStore(s => s.confirmCostPayment);
  const cancelCostPayment = useGameStore(s => s.cancelCostPayment);
  const gameState = useGameStore(s => s.gameState);

  if (targetingMode !== "cost_payment" || !cout) return null;

  // Les coûts à désigner, dans l'ordre où le moteur les paie.
  const etapes = [
    { cle: "cost_step_discard", fait: defausse, voulu: cout.discardNeeded },
    { cle: "cost_step_topdeck", fait: repli, voulu: cout.topdeckNeeded },
    { cle: "cost_step_sacrifice", fait: sacrifice, voulu: cout.sacrificeNeeded },
    { cle: "cost_step_retreat", fait: retraite, voulu: cout.retreatNeeded },
  ].filter(e => e.voulu > 0);
  if (etapes.length === 0) return null;
  const complet = etapes.every(e => e.fait === e.voulu);
  // Le titre suit le premier coût encore incomplet, sinon le dernier.
  const courante = etapes.find(e => e.fait < e.voulu) ?? etapes[etapes.length - 1];

  // Coûts SANS choix de la même carte (PV, exil) : payés d'office, rappelés.
  const joueur = gameState?.players[gameState.currentPlayerIndex];
  const carte = joueur?.hand.find(c => c.instanceId === cout.instanceId)
    ?? (joueur?.eveil ?? []).find(e => e.instance.instanceId === cout.instanceId)?.instance
    ?? joueur?.graveyard.find(c => c.instanceId === cout.instanceId);
  // Pouvoir de héros : pas de carte, ses coûts d'office viennent du héros.
  const duPouvoir = cout.origine === "pouvoir" ? coutsDuPouvoir(joueur?.hero.heroDefinition) : null;
  const pv = duPouvoir ? duPouvoir.life : carte ? getLifeCost(carte.card) : 0;
  const exil = duPouvoir ? duPouvoir.exile : carte ? getExileCost(carte.card) : 0;

  const detail = [
    etapes.map(e => `${e.fait}/${e.voulu}`).join(" · "),
    cout.topdeckNeeded > 1 ? t("cost_topdeck_order_hint") : null,
    pv > 0 ? t("cost_step_recall_life", { count: pv }) : null,
    exil > 0 ? t("cost_step_recall_exile", { count: exil }) : null,
  ].filter(Boolean).join(" — ");

  return (
    <BandeauJeu
      ton="cible"
      surtitre={t("cost_step_surtitre", { n: 1 })}
      detail={detail}
      actions={
        <>
          <BoutonBandeau onClick={cancelCostPayment}>{t("action_cancel")}</BoutonBandeau>
          <BoutonBandeau
            principal
            disabled={!complet}
            onClick={() => {
              if (!complet) return;
              const action = confirmCostPayment();
              if (action && onConfirmedAction) onConfirmedAction(action);
            }}
          >
            {t("action_ok")}
          </BoutonBandeau>
        </>
      }
    >
      {t(courante.cle, { count: courante.voulu })}
    </BandeauJeu>
  );
}
