import { NextResponse } from 'next/server';
import { enforceAiQuota } from '@/lib/ai/rate-limit';
import { requireAdmin } from '@/lib/admin/requireAdmin';
import { buildHeroPowerPrompt } from '@/lib/ai/hero-power-prompt';
import { ALLIANCES, getAllFactionNames } from '@/lib/card-engine/constants';

const LEGACY_SIMPLIFIED_RACES = new Set([
  'humans', 'elves', 'dwarves', 'halflings', 'beastmen',
  'giants', 'dark_elves', 'orcs_goblins', 'undead',
]);
const ALLIANCE_GRANULAR_RACES = new Set(
  Object.values(ALLIANCES).flatMap((f) => f.races),
);
function isAllowedRace(race: string): boolean {
  return LEGACY_SIMPLIFIED_RACES.has(race) || ALLIANCE_GRANULAR_RACES.has(race);
}

async function enrichWithLLM(basePrompt: string, actionContext: string): Promise<string> {
  const apiKey = process.env.ANTHROPIC_API_KEY;
  if (!apiKey) return basePrompt;

  const userMessage =
    `You will receive a base image-generation prompt for a fantasy hero ACTION shot ` +
    `(the hero performing their special power). The reference image of the hero will be ` +
    `passed alongside this prompt to keep identity consistent.\n\n` +
    `Author's extra action description: "${actionContext}"\n\n` +
    `Produce ONE final English prompt that:\n` +
    `- Keeps the 5:7 portrait composition, the full-bleed (no frame) constraint, and the ` +
    `requirement that the character must match the reference image exactly INTACT.\n` +
    `- Naturally weaves the author's action into the description (pose, weapon, motion lines, FX).\n` +
    `- Makes the action read clearly as the named power being unleashed.\n` +
    `- Output: just the final prompt as plain text. No quotes, no JSON, no explanation, no markdown.\n\n` +
    `BASE PROMPT:\n${basePrompt}`;

  try {
    const response = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': apiKey,
        'anthropic-version': '2023-06-01',
        'anthropic-beta': 'server-side-fallback-2026-07-01',
      },
      body: JSON.stringify({
        model: 'claude-sonnet-5-5',
        // Sonnet 5.5 réfléchit par défaut et la réflexion compte dans
        // max_tokens : effort bas + marge pour ne pas tronquer le prompt.
        max_tokens: 2000,
        output_config: { effort: 'low' },
        fallbacks: 'default',
        messages: [{ role: 'user', content: userMessage }],
      }),
    });
    const data = await response.json();
    if (!response.ok) {
      console.error('[compose-power-prompt] Anthropic error:', data.error?.message || data);
      return basePrompt;
    }
    if (data.stop_reason === 'refusal' || data.stop_reason === 'max_tokens') {
      console.error('[compose-power-prompt] Anthropic stop_reason:', data.stop_reason, data.stop_details ?? '');
      return basePrompt;
    }
    const text = data.content?.find((b: { type: string; text?: string }) => b.type === 'text')?.text;
    if (typeof text === 'string' && text.trim()) {
      return text.trim();
    }
    return basePrompt;
  } catch (err) {
    console.error('[compose-power-prompt] LLM call failed:', err);
    return basePrompt;
  }
}

export async function POST(request: Request) {
  const auth = await requireAdmin();
  if (auth.error) return auth.error;

  const quota = await enforceAiQuota(auth.user.id, 'prompt_compose');
  if (!quota.ok) return quota.response;

  const body = await request.json().catch(() => ({})) as {
    name?: string;
    race?: string;
    alliance?: string | null;
    faction?: string | null;
    powerName?: string | null;
    powerDescription?: string | null;
    actionContext?: string | null;
  };

  const { name, race, alliance, faction, powerName, powerDescription, actionContext } = body;

  if (typeof race !== 'string' || !isAllowedRace(race)) {
    return NextResponse.json({ error: 'Race invalide' }, { status: 400 });
  }
  if (alliance != null && alliance !== '' && !(alliance in ALLIANCES)) {
    return NextResponse.json({ error: 'Faction invalide' }, { status: 400 });
  }
  if (faction != null && faction !== '' && alliance && alliance in ALLIANCES) {
    const validFactions = getAllFactionNames(alliance);
    if (validFactions.length > 0 && !validFactions.includes(faction)) {
      return NextResponse.json({ error: 'Faction invalide pour cette alliance' }, { status: 400 });
    }
  }

  const basePrompt = buildHeroPowerPrompt({
    name: name ?? null,
    race,
    alliance: alliance ?? null,
    faction: faction ?? null,
    powerName: powerName ?? null,
    powerDescription: powerDescription ?? null,
    actionContext: null,
  });

  const trimmedAction = (actionContext ?? '').trim();
  if (!trimmedAction) {
    return NextResponse.json({ prompt: basePrompt, llmEnriched: false });
  }

  const enriched = await enrichWithLLM(basePrompt, trimmedAction);
  if (enriched === basePrompt) {
    // LLM unavailable — append the action deterministically as fallback.
    const withAction = buildHeroPowerPrompt({
      name: name ?? null,
      race,
      alliance: alliance ?? null,
      faction: faction ?? null,
      powerName: powerName ?? null,
      powerDescription: powerDescription ?? null,
      actionContext: trimmedAction,
    });
    return NextResponse.json({ prompt: withAction, llmEnriched: false });
  }
  return NextResponse.json({ prompt: enriched, llmEnriched: true });
}
