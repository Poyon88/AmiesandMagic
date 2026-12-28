import { NextResponse } from 'next/server';
import { enforceAiQuota } from '@/lib/ai/rate-limit';
import { generateImage, GenerateImageError } from '@/lib/ai/generate-image';
import { buildHeroPortraitPrompt } from '@/lib/ai/hero-portrait-prompt';
import { loadStyleGuide } from '@/lib/ai/style-guide';
import { getAdminClient, requireAdmin } from '@/lib/admin/requireAdmin';
import { chromaKeyToPng } from '@/lib/ai/chroma-key';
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

export async function POST(request: Request) {
  const auth = await requireAdmin();
  if (auth.error) return auth.error;

  const quota = await enforceAiQuota(auth.user.id, 'hero_portrait');
  if (!quota.ok) return quota.response;

  const body = await request.json().catch(() => ({})) as {
    prompt?: string;
    name?: string;
    race?: string;
    alliance?: string | null;
    faction?: string | null;
    extraContext?: string | null;
    useReference?: boolean;
    referenceImageBase64?: string;
    referenceImageMimeType?: string;
  };

  const {
    prompt: providedPrompt,
    name, race, alliance, faction, extraContext,
    useReference, referenceImageBase64, referenceImageMimeType,
  } = body;

  // race + alliance + faction validation only matters when we still have to
  // build the prompt server-side. With a caller-provided prompt we trust it
  // (the V2 flow composes via /compose-prompt which validates upstream).
  let prompt: string;
  if (typeof providedPrompt === 'string' && providedPrompt.trim()) {
    prompt = providedPrompt.trim();
  } else {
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
    // Charte graphique par défaut de la faction : costume et accents du portrait.
    const factionStyle = faction ? await loadStyleGuide(getAdminClient(), { faction }) : null;
    prompt = buildHeroPortraitPrompt({
      name: name ?? null,
      race,
      alliance: alliance ?? null,
      faction: faction ?? null,
      factionStyle,
      extraContext: extraContext ?? null,
    });
  }

  // When the user opted in to reference-image fidelity AND uploaded one, we
  // route through Gemini multimodal (lower res, accepts inline images).
  // Otherwise Imagen 4 Ultra at 2K, no reference.
  const hasUsableRef =
    !!useReference &&
    typeof referenceImageBase64 === 'string' && !!referenceImageBase64 &&
    typeof referenceImageMimeType === 'string' && !!referenceImageMimeType;

  try {
    const result = await generateImage(
      hasUsableRef
        ? {
            prompt,
            aspectRatio: '1:1',
            referenceImageBase64,
            referenceImageMimeType,
          }
        : {
            prompt,
            highRes: true,
            aspectRatio: '1:1',
          },
    );
    // Strip the neon-cyan background to a real alpha channel. Both Imagen
    // (no ref) and Gemini (with ref) honor the cyan-fill rule reasonably
    // well; the chroma-key tolerance in chroma-key.ts is wide enough to
    // forgive small color drift.
    const keyed = await chromaKeyToPng(result.imageBase64, result.mimeType);
    return NextResponse.json({
      imageBase64: keyed.base64,
      mimeType: keyed.mimeType,
      model: result.model,
    });
  } catch (err) {
    if (err instanceof GenerateImageError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Erreur inconnue' },
      { status: 500 },
    );
  }
}
