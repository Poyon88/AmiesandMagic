import { validateClan } from '@/lib/card-engine/clans';
import { NextResponse } from 'next/server';
import { CLES_COUTS_POUVOIR, MAX_COUT_POUVOIR, coutsPouvoirStockes } from "@/lib/game/hero-power";
import type { CoutsPouvoir } from "@/lib/game/types";
import { createServerClient } from '@supabase/ssr';
import { createClient } from '@supabase/supabase-js';
import { cookies } from 'next/headers';
import { ALLIANCES } from '@/lib/card-engine/constants';
import { ABILITIES } from '@/lib/game/abilities';
import { refusSansFaction, validateAllianceFaction } from '@/lib/validation/alliance-faction';
import { requireAdmin } from '@/lib/admin/requireAdmin';
import { HERO_HP_MAX, HERO_HP_MIN, pvDeDepartValides } from '@/lib/game/hero-hp';
import { MAX_EFFETS_POUVOIR } from '@/lib/game/hero-power';
import { affecterEdition, appliquerMoisEdition, dansUneEdition } from '@/lib/payments/subscription-editions';

const ALLOWED_POWER_MODES = new Set(['grant_keyword', 'spell_trigger', 'aura', 'composed']);

type PowerEffectV2 = {
  mode: string;
  keywordId: string;
  params?: { amount?: number; amountY?: number; attack?: number; health?: number };
  tokenId?: number | null;
  race?: string;
  faction?: string;
  composed?: Record<string, unknown>;
};

function validatePowerEffect(
  raw: unknown,
): { ok: true; value: PowerEffectV2 } | { ok: false; error: string } {
  if (!raw || typeof raw !== 'object') {
    return { ok: false, error: 'powerEffect requis (objet { mode, keywordId, … })' };
  }
  const obj = raw as Record<string, unknown>;
  const mode = obj.mode;
  const keywordId = obj.keywordId;
  if (typeof mode !== 'string' || !ALLOWED_POWER_MODES.has(mode)) {
    return { ok: false, error: 'powerEffect.mode doit être grant_keyword, spell_trigger, aura ou composed' };
  }
  // Mode "composed" : effet générique (résolu comme un sort). Pas de keyword
  // dans ABILITIES ; on valide la présence d'un objet composed { content, … }.
  if (mode === 'composed') {
    const composed = obj.composed;
    if (!composed || typeof composed !== 'object') {
      return { ok: false, error: 'powerEffect.composed requis (objet { content, target?, magnitude? }) pour le mode composed' };
    }
    const content = (composed as Record<string, unknown>).content;
    if (typeof content !== 'string' || !content.trim()) {
      return { ok: false, error: 'powerEffect.composed.content requis' };
    }
    return { ok: true, value: { mode, keywordId: '_composed', composed: composed as Record<string, unknown> } };
  }
  if (typeof keywordId !== 'string' || !keywordId.trim()) {
    return { ok: false, error: 'powerEffect.keywordId requis' };
  }
  if (!(keywordId in ABILITIES)) {
    return { ok: false, error: `Mot-clé "${keywordId}" introuvable dans ABILITIES` };
  }
  const params = obj.params as Record<string, unknown> | undefined;
  const validated: PowerEffectV2 = { mode, keywordId };
  if (params && typeof params === 'object') {
    // Liste blanche stricte : un param absent d'ici est SILENCIEUSEMENT jeté.
    // C'est ce qui perdait `amountY` (le +Y des capacités conférées à couple,
    // Gloire +X/+Y) entre l'éditeur de héros et la base.
    const out: { amount?: number; amountY?: number; attack?: number; health?: number } = {};
    if (params.amount !== undefined) {
      if (typeof params.amount !== 'number' || params.amount < 0) {
        return { ok: false, error: 'powerEffect.params.amount doit être un nombre ≥ 0' };
      }
      out.amount = params.amount;
    }
    if (params.amountY !== undefined) {
      if (typeof params.amountY !== 'number' || params.amountY < 0) {
        return { ok: false, error: 'powerEffect.params.amountY doit être un nombre ≥ 0' };
      }
      out.amountY = params.amountY;
    }
    if (params.attack !== undefined) {
      if (typeof params.attack !== 'number' || params.attack < 0) {
        return { ok: false, error: 'powerEffect.params.attack doit être un nombre ≥ 0' };
      }
      out.attack = params.attack;
    }
    if (params.health !== undefined) {
      if (typeof params.health !== 'number' || params.health < 0) {
        return { ok: false, error: 'powerEffect.params.health doit être un nombre ≥ 0' };
      }
      out.health = params.health;
    }
    if (Object.keys(out).length > 0) validated.params = out;
  }
  if (obj.tokenId !== undefined && obj.tokenId !== null) {
    if (typeof obj.tokenId !== 'number' || !Number.isInteger(obj.tokenId)) {
      return { ok: false, error: 'powerEffect.tokenId doit être un entier ou null' };
    }
    validated.tokenId = obj.tokenId;
  }
  // Race/faction ciblé (Appel Suprême…) — conservés tels
  // quels pour que le moteur les reçoive via le SpellKeywordInstance synthétisé.
  if (typeof obj.race === 'string' && obj.race.trim()) validated.race = obj.race;
  if (typeof obj.faction === 'string' && obj.faction.trim()) validated.faction = obj.faction;
  return { ok: true, value: validated };
}

/** Un effet seul (forme historique) ou une LISTE de 1 à 3 effets, chacun validé
 *  comme un effet seul. Une liste d'un élément est rangée comme l'objet seul. */
function validatePowerEffects(
  raw: unknown,
): { ok: true; value: PowerEffectV2 | PowerEffectV2[] } | { ok: false; error: string } {
  if (!Array.isArray(raw)) return validatePowerEffect(raw);
  if (raw.length < 1 || raw.length > MAX_EFFETS_POUVOIR) {
    return { ok: false, error: `powerEffect : entre 1 et ${MAX_EFFETS_POUVOIR} effets` };
  }
  const out: PowerEffectV2[] = [];
  for (let i = 0; i < raw.length; i++) {
    const v = validatePowerEffect(raw[i]);
    if (!v.ok) return { ok: false, error: `Effet ${i + 1} : ${v.error}` };
    out.push(v.value);
  }
  return { ok: true, value: out.length === 1 ? out[0] : out };
}

/** Coûts additionnels du pouvoir : objet de six entiers 0..MAX_COUT_POUVOIR au
 *  plus, rangé sous sa forme stockée (seuls les coûts > 0, null si aucun). */
function validateExtraCosts(raw: unknown): { ok: true; value: CoutsPouvoir | null } | { ok: false; error: string } {
  if (raw === null || raw === undefined) return { ok: true, value: null };
  if (typeof raw !== 'object' || Array.isArray(raw)) return { ok: false, error: 'power_extra_costs doit être un objet ou null' };
  for (const [cle, v] of Object.entries(raw as Record<string, unknown>)) {
    if (!(CLES_COUTS_POUVOIR as readonly string[]).includes(cle)) return { ok: false, error: `Coût additionnel inconnu : ${cle}` };
    if (typeof v !== 'number' || !Number.isInteger(v) || v < 0 || v > MAX_COUT_POUVOIR) {
      return { ok: false, error: `Coût additionnel « ${cle} » : entier entre 0 et ${MAX_COUT_POUVOIR}` };
    }
  }
  return { ok: true, value: coutsPouvoirStockes(raw as CoutsPouvoir) };
}

function validateUsageLimit(raw: unknown): { ok: true; value: number | null } | { ok: false; error: string } {
  if (raw === null || raw === undefined) return { ok: true, value: null };
  if (typeof raw !== 'number' || !Number.isInteger(raw) || raw < 1) {
    return { ok: false, error: "power_usage_limit doit être null (illimité) ou un entier ≥ 1" };
  }
  return { ok: true, value: raw };
}

function validateStartingHp(raw: unknown): { ok: true; value: number } | { ok: false; error: string } {
  if (!pvDeDepartValides(raw)) {
    return { ok: false, error: `starting_hp doit être un entier entre ${HERO_HP_MIN} et ${HERO_HP_MAX}` };
  }
  return { ok: true, value: raw };
}

async function getAuthUser() {
  const cookieStore = await cookies();
  const supabaseAuth = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll() { return cookieStore.getAll(); },
        setAll() { /* read-only */ },
      },
    },
  );
  const { data: { user } } = await supabaseAuth.auth.getUser();
  return user;
}

function getAdminClient() {
  return createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!,
  );
}

// Legacy simplified race IDs from the original 9-race hero system. Still
// accepted so existing rows survive, and so heroes that don't pick a alliance
// can still default to one of these.
const LEGACY_SIMPLIFIED_RACES = new Set([
  'elves', 'dwarves', 'halflings', 'humans', 'beastmen',
  'giants', 'dark_elves', 'orcs_goblins', 'undead',
]);

// Set of every race string that exists anywhere in ALLIANCES[*].races. The
// HeroManager UI cascades alliance → race using these values, so any race the
// user can pick from the dropdown lives in this set.
const ALLIANCE_GRANULAR_RACES = new Set(
  Object.values(ALLIANCES).flatMap((f) => f.races),
);

function isAllowedRace(race: string): boolean {
  return LEGACY_SIMPLIFIED_RACES.has(race) || ALLIANCE_GRANULAR_RACES.has(race);
}

const ALLOWED_RARITIES = new Set(['Commune', 'Peu Commune', 'Rare', 'Épique', 'Légendaire']);

async function uploadToBucket(
  supabase: ReturnType<typeof getAdminClient>,
  bucket: string,
  base64: string,
  mimeType: string,
  prefix: string,
): Promise<string> {
  const buffer = Buffer.from(base64, 'base64');
  const ext = mimeType.split('/').pop()?.replace('+xml', '') || 'bin';
  const filePath = `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 6)}.${ext}`;
  const { error } = await supabase.storage
    .from(bucket)
    .upload(filePath, buffer, { upsert: true, contentType: mimeType, cacheControl: '31536000' });
  if (error) throw new Error(`Upload ${bucket}: ${error.message}`);
  const { data } = supabase.storage.from(bucket).getPublicUrl(filePath);
  return data.publicUrl;
}

export async function GET() {
  const user = await getAuthUser();
  if (!user) return NextResponse.json({ error: 'Non authentifié' }, { status: 401 });

  const supabase = getAdminClient();
  const { data, error } = await supabase
    .from('heroes')
    .select('*')
    .order('race', { ascending: true })
    .order('id', { ascending: true });

  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json(data);
}

export async function POST(request: Request) {
  const auth = await requireAdmin();
  if (auth.error) return auth.error;

  const supabase = auth.supabase;

  try {
    const body = await request.json();
    const {
      name, race, alliance, faction,
      power_name, power_cost, power_effect, power_description,
      power_usage_limit, starting_hp, power_extra_costs,
      glbBase64, glbMimeType, glbUrl,
      thumbnailBase64, thumbnailMimeType,
      powerImageBase64, powerImageMimeType,
      powerSfxBase64, powerSfxMimeType,
      rarity, max_prints, is_active,
      // Les trois drapeaux « défaut » se lisent sur `body` dans la boucle
      // d'unicité plus bas — un seul endroit pour les trois niveaux.
    } = body as Record<string, unknown>;

    if (typeof name !== 'string' || !name.trim()) {
      return NextResponse.json({ error: 'Nom requis' }, { status: 400 });
    }
    if (typeof race !== 'string' || !isAllowedRace(race)) {
      return NextResponse.json({ error: 'Race invalide' }, { status: 400 });
    }

    const fc = validateAllianceFaction(alliance, faction);
    if (!fc.ok) return NextResponse.json({ error: fc.error }, { status: 400 });
    const refus = refusSansFaction('heros', fc.alliance, fc.faction);
    if (refus) return NextResponse.json({ error: refus }, { status: 400 });

    const peVal = validatePowerEffects(power_effect);
    if (!peVal.ok) return NextResponse.json({ error: peVal.error }, { status: 400 });

    const ulVal = validateUsageLimit(power_usage_limit);
    if (!ulVal.ok) return NextResponse.json({ error: ulVal.error }, { status: 400 });

    // Absent ⇒ défaut de la colonne (30).
    const hpVal = starting_hp === undefined ? null : validateStartingHp(starting_hp);
    if (hpVal && !hpVal.ok) return NextResponse.json({ error: hpVal.error }, { status: 400 });

    // GLB source (optional): either base64 upload OR an already-hosted URL.
    let finalGlbUrl: string | null = null;
    if (typeof glbBase64 === 'string' && typeof glbMimeType === 'string') {
      finalGlbUrl = await uploadToBucket(supabase, 'hero-models', glbBase64, glbMimeType, 'hero');
    } else if (typeof glbUrl === 'string' && glbUrl.trim()) {
      finalGlbUrl = glbUrl.trim();
    }

    let finalThumbnailUrl: string | null = null;
    if (typeof thumbnailBase64 === 'string' && typeof thumbnailMimeType === 'string') {
      finalThumbnailUrl = await uploadToBucket(
        supabase, 'hero-models', thumbnailBase64, thumbnailMimeType, 'hero_thumb',
      );
    }

    let finalPowerImageUrl: string | null = null;
    if (typeof powerImageBase64 === 'string' && typeof powerImageMimeType === 'string') {
      finalPowerImageUrl = await uploadToBucket(
        supabase, 'hero-models', powerImageBase64, powerImageMimeType, 'power_image',
      );
    }

    // Bruitage du pouvoir : bucket `sfx-tracks` comme tous les autres sons, et
    // non `hero-models` — c'est de l'audio, pas un visuel de héros.
    let finalPowerSfxUrl: string | null = null;
    if (typeof powerSfxBase64 === 'string' && typeof powerSfxMimeType === 'string') {
      finalPowerSfxUrl = await uploadToBucket(
        supabase, 'sfx-tracks', powerSfxBase64, powerSfxMimeType, 'heroes/power_sfx',
      );
    }

    // The hero needs at least one visual: a 3D model (GLB) OR a 2D image.
    // The in-game viewer routes on `glb_url` so without either the player
    // ends up with a faceless emoji placeholder.
    if (!finalGlbUrl && !finalThumbnailUrl) {
      return NextResponse.json(
        { error: 'Modèle 3D (GLB) ou image 2D requis' },
        { status: 400 },
      );
    }

    const insert: Record<string, unknown> = {
      name: name.trim(),
      race,
      alliance: fc.alliance,
      faction: fc.faction,
      glb_url: finalGlbUrl,
      thumbnail_url: finalThumbnailUrl,
      power_image_url: finalPowerImageUrl,
      power_sfx_url: finalPowerSfxUrl,
    };

    if (typeof power_name === 'string') insert.power_name = power_name;
    if (typeof power_cost === 'number') insert.power_cost = power_cost;
    insert.power_effect = peVal.value;
    insert.power_usage_limit = ulVal.value;
    // Écrit seulement s'il y a un coût : la colonne garde sinon son défaut (null).
    const ecVal = validateExtraCosts(power_extra_costs);
    if (!ecVal.ok) return NextResponse.json({ error: ecVal.error }, { status: 400 });
    if (ecVal.value) insert.power_extra_costs = ecVal.value;
    if (hpVal) insert.starting_hp = hpVal.value;
    if (typeof power_description === 'string') insert.power_description = power_description;

    if (typeof rarity === 'string' && ALLOWED_RARITIES.has(rarity)) insert.rarity = rarity;
    if (typeof max_prints === 'number') insert.max_prints = max_prints;
    if (typeof is_active === 'boolean') insert.is_active = is_active;

    // Héros du mois (abonnement) : Peu Commun, sans tirage — ses exemplaires
    // ne naissent qu'à la livraison de l'édition. Réservé DÈS la création :
    // aucun exemplaire libre ne doit exister, même un instant, pour la forge.
    const moisEdition = typeof body.subscription_month === 'string' ? body.subscription_month : null;
    if (moisEdition) {
      insert.rarity = 'Peu Commune';
      delete insert.max_prints;
      insert.subscription_only = true;
    }

    // Trois niveaux de « défaut », indépendants : race, faction, alliance. Chacun a
    // son index partiel d'unicité — on libère donc le titulaire précédent avant
    // de poser le drapeau, sinon l'insertion est rejetée par la base.
    for (const [champ, colonne, valeur] of [
      ['is_default', 'race', race],
      ['is_default_faction', 'faction', faction],
      ['is_default_alliance', 'alliance', alliance],
    ] as const) {
      if (body[champ] !== true || !valeur) continue;
      await supabase.from('heroes').update({ [champ]: false })
        .eq(colonne, valeur).eq(champ, true);
      insert[champ] = true;
    }

    const { data, error } = await supabase
      .from('heroes')
      .insert(insert)
      .select('*')
      .single();
    if (error) throw new Error(error.message);

    if (moisEdition) {
      const refus = await affecterEdition(supabase, 'hero_id', data.id as number, moisEdition);
      if (refus) {
        // Le héros existe, réservé mais dans aucune édition : on le dit, il se
        // rattache depuis sa fiche ou depuis /admin/abonnement.
        return NextResponse.json(
          { error: `Héros créé, mais pas rattaché à l'édition : ${refus}.`, hero: data },
          { status: 409 },
        );
      }
    }

    return NextResponse.json({ success: true, hero: data });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Erreur inconnue' },
      { status: 500 },
    );
  }
}

export async function PUT(request: Request) {
  const auth = await requireAdmin();
  if (auth.error) return auth.error;

  const supabase = auth.supabase;

  try {
    const body = await request.json();
    const {
      id, name, alliance, faction,
      power_name, power_cost, power_effect, power_description,
      power_usage_limit, starting_hp, power_extra_costs,
      glbBase64, glbMimeType, glbUrl,
      thumbnailBase64, thumbnailMimeType,
      powerImageBase64, powerImageMimeType,
      powerSfxBase64, powerSfxMimeType,
      rarity, max_prints, is_active,
      // Les trois drapeaux « défaut » se lisent sur `body` dans la boucle
      // d'unicité plus bas — un seul endroit pour les trois niveaux.
    } = body as Record<string, unknown>;

    if (typeof id !== 'number') {
      return NextResponse.json({ error: 'ID requis' }, { status: 400 });
    }

    const updates: Record<string, unknown> = {};
    if (typeof name === 'string') updates.name = name;
    if (alliance !== undefined || faction !== undefined) {
      const fc = validateAllianceFaction(alliance, faction);
      if (!fc.ok) return NextResponse.json({ error: fc.error }, { status: 400 });
      if (alliance !== undefined) updates.alliance = fc.alliance;
      if (faction !== undefined) updates.faction = fc.faction;
      // Rattachement modifié : le héros doit garder une faction.
      const { data: actuel } = await supabase.from('heroes').select('faction').eq('id', id).single();
      const refus = refusSansFaction('heros', fc.alliance, faction !== undefined ? fc.faction : actuel?.faction);
      if (refus) return NextResponse.json({ error: refus }, { status: 400 });
    }
    // Clan du héros (narratif) : accepté s'il appartient à sa faction — celle du
    // corps de la requête, sinon celle déjà en base. Une faction qui change
    // emporte un clan devenu étranger.
    if (body.clan !== undefined || updates.faction !== undefined) {
      const { data: courant } = await supabase.from('heroes').select('faction, clan').eq('id', id).single();
      const factionFinale = (updates.faction !== undefined ? updates.faction : courant?.faction) as string | null;
      const clanVoulu = (body.clan !== undefined ? body.clan : courant?.clan) as string | null;
      const vc = validateClan(factionFinale, clanVoulu);
      if (vc.ok) updates.clan = vc.clan;
      else if (body.clan !== undefined && body.clan !== null && body.clan !== '') {
        return NextResponse.json({ error: vc.error }, { status: 400 });
      } else updates.clan = null;
    }
    if (typeof power_name === 'string') updates.power_name = power_name;
    if (typeof power_cost === 'number') updates.power_cost = power_cost;
    if (power_effect !== undefined) {
      const peVal = validatePowerEffects(power_effect);
      if (!peVal.ok) return NextResponse.json({ error: peVal.error }, { status: 400 });
      updates.power_effect = peVal.value;
    }
    if (power_extra_costs !== undefined) {
      const ecVal = validateExtraCosts(power_extra_costs);
      if (!ecVal.ok) return NextResponse.json({ error: ecVal.error }, { status: 400 });
      updates.power_extra_costs = ecVal.value;
    }
    if (power_usage_limit !== undefined) {
      const ulVal = validateUsageLimit(power_usage_limit);
      if (!ulVal.ok) return NextResponse.json({ error: ulVal.error }, { status: 400 });
      updates.power_usage_limit = ulVal.value;
    }
    if (starting_hp !== undefined) {
      const hpVal = validateStartingHp(starting_hp);
      if (!hpVal.ok) return NextResponse.json({ error: hpVal.error }, { status: 400 });
      updates.starting_hp = hpVal.value;
    }
    if (typeof power_description === 'string') updates.power_description = power_description;
    if (typeof rarity === 'string' && ALLOWED_RARITIES.has(rarity)) updates.rarity = rarity;
    if (max_prints !== undefined) {
      updates.max_prints = typeof max_prints === 'number' ? max_prints : null;
    }
    if (typeof is_active === 'boolean') updates.is_active = is_active;

    if (typeof glbBase64 === 'string' && typeof glbMimeType === 'string') {
      updates.glb_url = await uploadToBucket(supabase, 'hero-models', glbBase64, glbMimeType, 'hero');
    } else if (typeof glbUrl === 'string' && glbUrl.trim()) {
      updates.glb_url = glbUrl.trim();
    }

    if (typeof thumbnailBase64 === 'string' && typeof thumbnailMimeType === 'string') {
      updates.thumbnail_url = await uploadToBucket(
        supabase, 'hero-models', thumbnailBase64, thumbnailMimeType, 'hero_thumb',
      );
    }

    if (typeof powerImageBase64 === 'string' && typeof powerImageMimeType === 'string') {
      updates.power_image_url = await uploadToBucket(
        supabase, 'hero-models', powerImageBase64, powerImageMimeType, 'power_image',
      );
    }

    if (typeof powerSfxBase64 === 'string' && typeof powerSfxMimeType === 'string') {
      updates.power_sfx_url = await uploadToBucket(
        supabase, 'sfx-tracks', powerSfxBase64, powerSfxMimeType, 'heroes/power_sfx',
      );
    }

    // Même règle qu'à la création, pour les trois niveaux. On relit la ligne
    // plutôt que de faire confiance au corps de la requête : la faction ou la
    // alliance d'un héros peuvent ne pas y figurer.
    const veutUnDefaut = ([ 'is_default', 'is_default_faction', 'is_default_alliance' ] as const)
      .some((champ) => typeof body[champ] === 'boolean');
    if (veutUnDefaut) {
      const { data: row } = await supabase
        .from('heroes').select('race, faction, alliance').eq('id', id).single();
      for (const [champ, colonne] of [
        ['is_default', 'race'],
        ['is_default_faction', 'faction'],
        ['is_default_alliance', 'alliance'],
      ] as const) {
        if (body[champ] === true) {
          const valeur = (row as Record<string, string | null> | null)?.[colonne];
          if (valeur) {
            await supabase.from('heroes').update({ [champ]: false })
              .eq(colonne, valeur).eq(champ, true).neq('id', id);
          }
          updates[champ] = true;
        } else if (body[champ] === false) {
          updates[champ] = false;
        }
      }
    }

    // Héros du mois : une chaîne rattache le héros à l'édition de ce mois,
    // `null` l'en retire. Absent du corps : on n'y touche pas.
    const moisEdition = body.subscription_month as unknown;
    // Son alliance est celle de l'édition : elle ne change plus tant qu'il y est.
    if (updates.alliance !== undefined && moisEdition === undefined && await dansUneEdition(supabase, 'hero_id', id)) {
      return NextResponse.json(
        { error: "Ce héros appartient à une édition d'abonnement : retirez-le de l'édition avant de changer son alliance." },
        { status: 409 },
      );
    }
    if (typeof moisEdition === 'string') {
      updates.rarity = 'Peu Commune';
      updates.max_prints = null;
      updates.is_default = false;
    }

    if (Object.keys(updates).length > 0) {
      const { error } = await supabase.from('heroes').update(updates).eq('id', id);
      if (error) throw new Error(error.message);
    }

    {
      const refus = await appliquerMoisEdition(supabase, 'hero_id', id, moisEdition);
      if (refus) return NextResponse.json({ error: `Édition : ${refus}.` }, { status: 409 });
    }

    return NextResponse.json({ success: true });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Erreur inconnue' },
      { status: 500 },
    );
  }
}

export async function DELETE(request: Request) {
  const auth = await requireAdmin();
  if (auth.error) return auth.error;

  const supabase = auth.supabase;

  try {
    const { id } = await request.json();
    if (typeof id !== 'number') {
      return NextResponse.json({ error: 'ID requis' }, { status: 400 });
    }

    // Best-effort cleanup of GLB + thumbnail in the bucket. Non-fatal if
    // storage removal fails (e.g. URL is external — Meshy CDN).
    const { data: hero } = await supabase
      .from('heroes')
      .select('glb_url, thumbnail_url')
      .eq('id', id)
      .single();

    const toRemove: string[] = [];
    for (const url of [hero?.glb_url, hero?.thumbnail_url]) {
      if (typeof url !== 'string') continue;
      const marker = '/hero-models/';
      const idx = url.indexOf(marker);
      if (idx >= 0) toRemove.push(url.slice(idx + marker.length));
    }
    if (toRemove.length > 0) {
      await supabase.storage.from('hero-models').remove(toRemove);
    }

    const { error } = await supabase.from('heroes').delete().eq('id', id);
    if (error) throw new Error(error.message);

    return NextResponse.json({ success: true });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Erreur inconnue' },
      { status: 500 },
    );
  }
}
