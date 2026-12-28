// Hero power image prompt builder.
//
// Produces a prompt fed to Gemini multimodal alongside the hero's portrait
// (passed as a reference image so the character identity stays consistent).
// Output target is a 5:7 card-portrait full-bleed action illustration that
// drops into the in-game HeroPowerCastOverlay (252×350 px, animated 2.8 s).
//
// This is intentionally distinct from the portrait builder:
//  - no neon-cyan chroma-key (the result is full-bleed art, not a cutout)
//  - no static round frame / banner / emblem (those belong to the portrait)
//  - emphasis on motion and the named action

import {
  RACE_DESCRIPTORS,
  GRANULAR_RACE_DESCRIPTORS,
  ALLIANCE_DESCRIPTORS,
  DEFAULT_ALLIANCE_DESCRIPTOR,
  FACTION_ACCENTS,
} from '@/lib/ai/hero-portrait-prompt';
import { ALLIANCES } from '@/lib/card-engine/constants';

const STYLE_PREAMBLE =
  'Dynamic full-body fantasy hero action illustration, painterly matte concept-art style, ' +
  '5:7 card-portrait composition (taller than wide), dramatic cinematic lighting. ' +
  'PRIMARY SUBJECT (do NOT omit): a clearly humanoid hero figure — visible head, face, torso, limbs — ' +
  'as the central focus of the composition, in motion, mid-action. ' +
  'Do NOT replace the character with abstract symbols, sigils, kaleidoscopic patterns, mandalas, or floating runes. ' +
  'The character must keep the EXACT identity of the reference image — same face, same hair, ' +
  'same skin tone, same armor and alliance colors. ' +
  // Match the portrait builder's eye rule so action shots don't drift into
  // flat-yellow or hollow-orb eyes on mundane races.
  'EYE RULE: each eye must show a distinct round iris with a single naturalistic color (blue, grey, green, hazel, brown or amber) and a clearly defined dark pupil with a small specular highlight. ' +
  'Avoid uniform yellow, blank glowing or sclera-only eyes UNLESS the per-race descriptor explicitly mandates glowing / supernatural eyes. ' +
  'Body language conveys the power being unleashed. ' +
  'Atmospheric environment matching the alliance mood (ruins, battlefield, mystical glade…). ' +
  'No frame, no border, no banner, no emblem cartouche, no text — just the illustration filling the canvas edge to edge.';

export function buildHeroPowerPrompt(input: {
  name?: string | null;
  // Accepts both legacy simplified IDs and granular ALLIANCES races.
  race: string;
  alliance?: string | null;
  faction?: string | null;
  powerName?: string | null;
  powerDescription?: string | null;
  actionContext?: string | null;
}): string {
  const racePart =
    GRANULAR_RACE_DESCRIPTORS[input.race]
    ?? (RACE_DESCRIPTORS as Record<string, string>)[input.race]
    ?? `A clearly humanoid ${input.race} fantasy hero in dynamic action.`;

  const allianceDef = input.alliance ? ALLIANCE_DESCRIPTORS[input.alliance] : null;
  const fd = allianceDef ?? DEFAULT_ALLIANCE_DESCRIPTOR;

  const alignment = input.alliance ? ALLIANCES[input.alliance]?.alignment : null;
  const moodCue =
    alignment === 'maléfique' ? 'sinister, dark, oppressive atmosphere with cold rim lighting' :
    alignment === 'bon' ? 'noble, sacred atmosphere with warm golden light' :
    alignment === 'spéciale' ? 'enigmatic, ambiguous atmosphere with mixed warm-and-cool lighting' :
    'balanced epic atmosphere with cinematic lighting';

  const factionAccent = input.faction ? FACTION_ACCENTS[input.faction] : null;

  const alliancePart =
    `Alliance look: ${fd.mood}, color palette of ${fd.palette}. ` +
    `Wearing ${fd.armor}. ` +
    (factionAccent ? `Faction accent (${input.faction}): ${factionAccent}. ` : '');

  const powerName = (input.powerName ?? '').trim();
  const powerDescription = (input.powerDescription ?? '').trim();
  const action = (input.actionContext ?? '').trim() || 'the hero unleashing this power in a heroic stance';

  const powerPart =
    (powerName ? `Power name: "${powerName}". ` : '') +
    (powerDescription ? `Power effect: "${powerDescription}". ` : '') +
    `Visual action to depict: ${action}.`;

  return [
    STYLE_PREAMBLE,
    racePart,
    alliancePart,
    powerPart,
    `Mood: ${moodCue}.`,
  ].filter(Boolean).join(' ');
}
