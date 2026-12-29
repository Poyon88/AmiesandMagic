// Où se trouve, à l'écran, ce qu'une étape veut montrer. Les zones du plateau
// portent déjà des attributs `data-*` ; on les lit sans toucher au plateau.
import type { Card, GameState } from "@/lib/game/types";
import type { Ancre } from "@/lib/tutoriel/types";

const ZONES: Record<Exclude<Ancre, object>, string> = {
  "main": '[data-hand-card="true"]',
  "mana": '[data-mana-bar="mine"]',
  "fin-de-tour": '[data-tuto="fin-de-tour"]',
  "attaque-generale": '[data-tuto="attaque-generale"]',
  "plateau": '[data-droptarget="my-board"]',
  "plateau-adverse": "",
  "heros": '[data-target-id="friendly_hero"]',
  "heros-adverse": '[data-target-id="enemy_hero"]',
  "pioche": '[data-cycle-deck="my"]',
  "cimetiere": '[data-graveyard-pile="my"]',
  "objets": "",
};

export interface Cadre { x: number; y: number; l: number; h: number }

function union(elements: Element[]): Cadre | null {
  let x1 = Infinity, y1 = Infinity, x2 = -Infinity, y2 = -Infinity;
  for (const e of elements) {
    const r = e.getBoundingClientRect();
    if (r.width === 0 || r.height === 0) continue;
    x1 = Math.min(x1, r.left); y1 = Math.min(y1, r.top); x2 = Math.max(x2, r.right); y2 = Math.max(y2, r.bottom);
  }
  return x1 === Infinity ? null : { x: x1, y: y1, l: x2 - x1, h: y2 - y1 };
}

const parInstances = (ids: string[]) =>
  ids.flatMap((id) => [...document.querySelectorAll(`[data-instance-id="${CSS.escape(id)}"]`)]);

export function cadreDe(ancre: Ancre | undefined, etat: GameState | null, joueurId: string, cartes: Record<string, Card>): Cadre | null {
  if (!ancre || !etat) return null;
  const moi = etat.players.find((p) => p.id === joueurId), lui = etat.players.find((p) => p.id !== joueurId);
  if (!moi || !lui) return null;
  if (typeof ancre === "object") {
    const p = ancre.camp === "ordinateur" ? lui : moi;
    const id = cartes[ancre.carte]?.id;
    const inst = [...p.hand, ...p.board, ...(p.items ?? [])].find((c) => c.card.id === id);
    return inst ? union(parInstances([inst.instanceId])) : null;
  }
  if (ancre === "plateau-adverse") return union(parInstances(lui.board.map((c) => c.instanceId)));
  if (ancre === "objets") return union(parInstances((moi.items ?? []).map((c) => c.instanceId)));
  return union([...document.querySelectorAll(ZONES[ancre])]);
}
