import { NextResponse, after } from 'next/server';
import { toWebp } from '@/lib/images/toWebp';
import { createServerClient } from '@supabase/ssr';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { cookies } from 'next/headers';
import { LIMITED_PRINT_COUNTS, alignementAEnregistrer } from '@/lib/card-engine/constants';
import { refusUniteUniverselle, validateRace, validateRace2 } from '@/lib/validation/alliance-faction';
import { validateClan } from '@/lib/card-engine/clans';
import { deriveCapabilities } from '@/lib/game/capability-adapter';
import type { Capability, Card, CardStatus } from '@/lib/game/types';
import { requireAdmin } from '@/lib/admin/requireAdmin';
import { upsertCardTranslations } from '@/lib/cards/cardTranslations';
import { findNameCollision } from '@/lib/cards/nameCollision';
import { fetchAllRows } from '@/lib/supabase/fetchAllRows';
import { sanitizeComposed } from '@/lib/cards/composedCapabilities';
import { estStatutValide, refusTransition } from '@/lib/cards/cardStatusServer';

// Planifie (hors du chemin de réponse, via `after`) la (re)traduction nom +
// ambiance d'une carte vers les 5 langues. i18n : seuls nom/ambiance sont
// traduits ; les overrides manuels sont préservés côté helper.
function scheduleCardTranslation(
  supabaseAdmin: SupabaseClient,
  card: { id: number; name: string | null; flavor_text: string | null },
) {
  after(async () => {
    try {
      await upsertCardTranslations(supabaseAdmin, card);
    } catch (err) {
      console.error('[card-save] translation scheduling failed:', err);
    }
  });
}

// Champs dont dépend le modèle de capacités unifié : si l'un d'eux change, la
// colonne `capabilities` doit être recalculée (dual-write via l'adaptateur).
const CAPABILITY_FIELDS = [
  'card_type', 'keywords', 'keyword_instances', 'spell_keywords', 'effect_text',
  'convocation_token_id', 'convocation_tokens', 'lycanthropie_token_id', 'entraide_race',
] as const;


/** Réponse 409 commune : le client (forge) la reconnaît via `code` et propose
 *  de forcer la sauvegarde avec `allowDuplicateName: true`. Le message est
 *  auto-porteur (il inclut la question) pour que l'appelant n'ait aucun texte
 *  à composer — le reste de cette route renvoie déjà ses erreurs en français. */
function duplicateNameResponse(existing: { id: number; name: string }) {
  return NextResponse.json(
    {
      error: `Une carte nommée « ${existing.name.trim()} » existe déjà (id ${existing.id}). Enregistrer quand même ?`,
      code: 'duplicate_name',
      existingId: existing.id,
    },
    { status: 409 },
  );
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
    }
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

export async function GET() {
  const user = await getAuthUser();
  if (!user) return NextResponse.json({ error: 'Non authentifié' }, { status: 401 });

  const supabaseAdmin = getAdminClient();
  // Route service role : la RLS de `cards` ne s'applique pas, on écarte donc
  // nous-mêmes les BROUILLONS pour qui n'est ni admin ni testeur.
  const { data: profil } = await supabaseAdmin.from('profiles').select('role').eq('id', user.id).maybeSingle();
  const voitBrouillons = profil?.role === 'admin' || profil?.role === 'testeur';
  const COLONNES = 'id, name, mana_cost, card_type, attack, health, effect_text, flavor_text, keywords, keyword_instances, spell_keywords, spell_effects, capabilities, image_url, illustration_prompt, alliance, race, race2, faction, clan, rarity, card_alignment, convocation_token_id, convocation_tokens, lycanthropie_token_id, entraide_race, set_id, card_year, card_month, sfx_play_url, sfx_death_url, sfx_exile_url, life_cost, discard_cost, sacrifice_cost, exile_cost, topdeck_cost, retreat_cost, eveil_cost, equip_cost, discoverable, deckable, status, status_reason, status_changed_at, style_guide_id, created_at';

  // Lecture PAGINÉE : c'est la liste que charge l'éditeur de cartes. Sans
  // `.range()`, PostgREST plafonnait la réponse à 1 000 lignes sur les 1 713 de
  // la table — 713 cartes simplement absentes de l'éditeur, sans erreur ni
  // signe (« Soleil vivant », id 1742, en était). `name` seul ne départage pas
  // les homonymes : l'ordre total exige `id` en dernier, sans quoi deux pages
  // peuvent se recouvrir ou sauter une ligne.
  try {
    const data = await fetchAllRows(
      (from, to) => {
        let q = supabaseAdmin.from('cards').select(COLONNES);
        if (!voitBrouillons) q = q.neq('status', 'draft');
        return q.order('name').order('id').range(from, to);
      },
      { label: 'Lecture du catalogue (éditeur)' },
    );
    return NextResponse.json(data);
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 500 });
  }
}

/** Genres acceptés par la contrainte `cards_gender_check`. */
const GENRES = new Set(['homme', 'femme', 'neutre', 'indetermine']);

/** Valide `gender` et `sfx_play_url` d'un patch partiel. Renvoie le message
 *  d'erreur, ou null. `sfx_play_url` doit pointer DANS le bucket public
 *  `sfx-tracks` du projet (ou valoir null pour retirer le son) : la route
 *  n'enregistre pas d'URL arbitraire, jouée ensuite chez tous les joueurs. */
function validerChampsVoix(patch: Record<string, unknown>): string | null {
  if ('gender' in patch && patch.gender !== null && !GENRES.has(String(patch.gender))) {
    return `gender invalide : ${String(patch.gender)} (attendu : ${[...GENRES].join(', ')} ou null)`;
  }
  if ('sfx_play_url' in patch && patch.sfx_play_url !== null) {
    const prefixe = `${process.env.NEXT_PUBLIC_SUPABASE_URL}/storage/v1/object/public/sfx-tracks/`;
    if (typeof patch.sfx_play_url !== 'string' || !patch.sfx_play_url.startsWith(prefixe)) {
      return `sfx_play_url doit être une URL publique du bucket sfx-tracks (${prefixe}…) ou null`;
    }
  }
  return null;
}

export async function POST(request: Request) {
  const auth = await requireAdmin();
  if (auth.error) return auth.error;

  const supabaseAdmin = auth.supabase;

  try {
    const { card, imageBase64, imageMimeType, imageModel, updateId, sfxPlayBase64, sfxPlayMimeType, sfxDeathBase64, sfxDeathMimeType, sfxExileBase64, sfxExileMimeType, clearSfxPlay, partial, composed_capabilities, allowDuplicateName } = await request.json();
    const composedCaps = sanitizeComposed(composed_capabilities);

    // Partial update path: only update the fields explicitly present in
    // `card`. Used by callers that just want to bump a couple of columns
    // (e.g. setting `card_year` from the editor before generating
    // prints) without forcing them to fill the entire card payload —
    // sending an incomplete card through the full-update branch would
    // null out everything not provided.
    if (partial && updateId) {
      const allowed = new Set([
        'name', 'mana_cost', 'card_type', 'attack', 'health',
        'effect_text', 'flavor_text', 'illustration_prompt',
        'keywords', 'keyword_instances', 'spell_keywords', 'spell_effects',
        'alliance', 'race', 'race2', 'faction', 'clan', 'rarity', 'card_alignment',
        'convocation_token_id', 'convocation_tokens',
        'lycanthropie_token_id', 'entraide_race',
        'set_id', 'card_year', 'card_month',
        'life_cost', 'discard_cost', 'sacrifice_cost', 'exile_cost', 'topdeck_cost', 'retreat_cost',
        // Coût ALTERNATIF d'éveil — même exigence : hors de cette liste, la
        // valeur saisie serait jetée en silence à l'édition.
        'eveil_cost',
        'equip_cost',
        // Carte écartée des tirages (Sélection, Invocation…) sans cesser d'être
        // collectionnable ni jouable. Absente de cette liste blanche, la case
        // serait silencieusement ignorée à l'édition.
        'discoverable',
        // Carte HORS DECK (deckable = false) : ni deck, ni collection, ni tirage.
        'deckable',
        // Cycle de vie (brouillon / jouable / retirée / exclue) et son motif.
        'status',
        'status_reason',
        // Charte graphique ayant servi au prompt d'illustration (traçabilité).
        'style_guide_id',
        // Voix d'entrée en jeu (skill des bruitages) : genre déduit de la carte
        // et URL du fichier dans `sfx-tracks` (cf. /api/cards/sfx-upload-url).
        'gender',
        'sfx_play_url',
      ]);
      const patch: Record<string, unknown> = {};
      const ignored: string[] = [];
      for (const [k, v] of Object.entries(card ?? {})) {
        if (allowed.has(k)) patch[k] = v; else ignored.push(k);
      }
      // Un champ hors liste blanche était jeté EN SILENCE, et la réponse
      // « noop: true » passait pour un succès : l'appelant croyait avoir écrit.
      // Désormais les champs refusés sont nommés, et un patch dont AUCUN champ
      // n'est accepté est une erreur.
      if (Object.keys(patch).length === 0) {
        if (ignored.length > 0) {
          return NextResponse.json(
            { error: `Aucun champ accepté pour une mise à jour partielle : ${ignored.join(', ')}`, ignored },
            { status: 400 },
          );
        }
        return NextResponse.json({ success: true, updated: true, noop: true });
      }
      const invalide = validerChampsVoix(patch);
      if (invalide) return NextResponse.json({ error: invalide }, { status: 400 });
      // Seconde race : validée contre la race principale, celle du patch ou,
      // à défaut, celle déjà en base. Une race principale vidée emporte la seconde.
      if ('race2' in patch || ('race' in patch && !patch.race)) {
        let race = patch.race as string | null | undefined;
        if (!('race' in patch)) {
          const { data: courante } = await supabaseAdmin.from('cards').select('race').eq('id', updateId).single();
          race = courante?.race;
        }
        if (!race) patch.race2 = null;
        else if ('race2' in patch) {
          const r2 = validateRace2(patch.race2, race);
          if (!r2.ok) return NextResponse.json({ error: r2.error }, { status: 400 });
          patch.race2 = r2.race;
        }
      }
      if ('status' in patch) {
        if (!estStatutValide(patch.status)) {
          return NextResponse.json({ error: `status invalide : ${String(patch.status)}` }, { status: 400 });
        }
        const refus = await refusTransition(supabaseAdmin, updateId, patch.status);
        if (refus) return NextResponse.json({ error: refus }, { status: 409 });
      }
      // Clan : troisième niveau, narratif. Seules les unités en portent un, et il
      // doit appartenir à la faction de la carte. Changer de faction ou de type
      // emporte un clan devenu incohérent, plutôt que de le laisser traîner.
      if ('clan' in patch || 'faction' in patch || 'card_type' in patch) {
        const { data: courante } = await supabaseAdmin
          .from('cards').select('faction, card_type, clan').eq('id', updateId).single();
        const faction = ('faction' in patch ? patch.faction : courante?.faction) as string | null | undefined;
        const type = ('card_type' in patch ? patch.card_type : courante?.card_type) as string | null | undefined;
        const clan = ('clan' in patch ? patch.clan : courante?.clan) as string | null | undefined;
        if (type !== 'creature' || !faction) {
          if (clan) patch.clan = null;
        } else if ('clan' in patch) {
          const vc = validateClan(faction, clan);
          if (!vc.ok) return NextResponse.json({ error: vc.error }, { status: 400 });
          patch.clan = vc.clan;
        } else if (clan && !validateClan(faction, clan).ok) {
          patch.clan = null;
        }
      }
      // Universel : jamais d'unité — contrôlé dès que l'alliance OU le type change.
      if ('alliance' in patch || 'card_type' in patch) {
        let alliance = patch.alliance;
        let type = patch.card_type;
        if (!('alliance' in patch) || !('card_type' in patch)) {
          const { data: courante } = await supabaseAdmin
            .from('cards').select('alliance, card_type').eq('id', updateId).single();
          if (!('alliance' in patch)) alliance = courante?.alliance;
          if (!('card_type' in patch)) type = courante?.card_type;
        }
        const refus = refusUniteUniverselle(alliance, type);
        if (refus) return NextResponse.json({ error: refus }, { status: 400 });
      }
      // Alignement : recalculé dès que l'alliance OU l'alignement change, pour
      // qu'il reste celui de l'alliance (choix libre pour les Mercenaires).
      if ('alliance' in patch || 'card_alignment' in patch) {
        let alliance = patch.alliance as string | null | undefined;
        let choisi = patch.card_alignment as string | null | undefined;
        if (!('alliance' in patch) || !('card_alignment' in patch)) {
          const { data: courante } = await supabaseAdmin
            .from('cards').select('alliance, card_alignment').eq('id', updateId).single();
          if (!('alliance' in patch)) alliance = courante?.alliance;
          if (!('card_alignment' in patch)) choisi = courante?.card_alignment;
        }
        patch.card_alignment = alignementAEnregistrer(alliance, choisi);
      }
      // Un renommage partiel peut lui aussi créer un homonyme.
      if ('name' in patch && !allowDuplicateName) {
        const clash = await findNameCollision(supabaseAdmin, patch.name, updateId);
        if (clash) return duplicateNameResponse(clash);
      }
      // Dual-write : si le patch touche un champ dont dépendent les capacités,
      // on recharge la ligne, on fusionne et on recalcule `capabilities`.
      if (CAPABILITY_FIELDS.some((f) => f in patch)) {
        const { data: current } = await supabaseAdmin
          .from('cards')
          .select('card_type, effect_text, keywords, keyword_instances, spell_keywords, capabilities, convocation_token_id, convocation_tokens, lycanthropie_token_id, entraide_race')
          .eq('id', updateId)
          .single();
        const merged = { ...(current ?? {}), ...patch } as unknown as Card;
        // Préserver les effets composés existants (le legacy ne les porte pas).
        const keptComposed = ((current?.capabilities as Capability[] | null) ?? []).filter((c) => c?.composed);
        patch.capabilities = [...deriveCapabilities(merged), ...keptComposed];
      }
      const { error: patchErr } = await supabaseAdmin
        .from('cards')
        .update(patch)
        .eq('id', updateId);
      if (patchErr) throw new Error(patchErr.message);
      // i18n : si le nom ou l'ambiance a été touché(e), replanifie la traduction.
      if ('name' in patch || 'flavor_text' in patch) {
        const { data: row } = await supabaseAdmin
          .from('cards')
          .select('id, name, flavor_text')
          .eq('id', updateId)
          .single();
        if (row) scheduleCardTranslation(supabaseAdmin, row);
      }
      return NextResponse.json({ success: true, updated: true, ...(ignored.length ? { ignored } : {}) });
    }

    // Entraide: when the keyword is present, the targeted race must be set
    // and must be a known race. Other constraints (card.race / alliance)
    // don't apply — Entraide can target any race, regardless of the host
    // card's own race.
    const race2 = validateRace2(card?.race2 ?? null, card?.race || null);
    if (!race2.ok) return NextResponse.json({ error: race2.error }, { status: 400 });

    const refusUniversel = refusUniteUniverselle(card?.alliance, card?.card_type);
    if (refusUniversel) return NextResponse.json({ error: refusUniversel }, { status: 400 });

    const carriesEntraide = Array.isArray(card?.keywords) && card.keywords.includes('entraide');
    if (carriesEntraide) {
      const rc = validateRace(card.entraide_race ?? null, null);
      if (!rc.ok) return NextResponse.json({ error: `Entraide : ${rc.error}` }, { status: 400 });
      if (!rc.race) return NextResponse.json({ error: 'Entraide : race cible requise.' }, { status: 400 });
    }

    // Garde anti-homonyme (création ET renommage). Volontairement AVANT tout
    // upload : un refus ne doit pas laisser d'image ni de SFX orphelins dans le
    // storage. `allowDuplicateName` permet à l'admin de forcer en connaissance
    // de cause (des homonymes légitimes existent déjà en base).
    if (!allowDuplicateName) {
      const clash = await findNameCollision(
        supabaseAdmin,
        card?.name,
        typeof updateId === 'number' ? updateId : undefined,
      );
      if (clash) return duplicateNameResponse(clash);
    }

    // Upload image if provided
    let image_url: string | null = null;
    if (imageBase64 && imageMimeType) {
      // Converti en webp à la même résolution avant l'envoi (cf. toWebp) : les
      // générateurs rendent des JPEG ~6 fois plus lourds pour la même image.
      const image = await toWebp(Buffer.from(imageBase64, 'base64'), imageMimeType);
      const filePath = `forge_${Date.now()}_${Math.random().toString(36).slice(2, 6)}.${image.ext}`;
      const { error: uploadErr } = await supabaseAdmin.storage
        .from('card-images')
        .upload(filePath, image.buffer, { upsert: true, contentType: image.mimeType, cacheControl: '31536000' });
      if (uploadErr) throw new Error(`Image: ${uploadErr.message}`);
      const { data: urlData } = supabaseAdmin.storage.from('card-images').getPublicUrl(filePath);
      image_url = urlData.publicUrl;
    }

    // RÈGLE DE DESIGN : une carte ne porte qu'UN coût additionnel (vie,
    // défausse, sacrifice, exil ou repli) — l'Éveil, coût ALTERNATIF, est à
    // part. Le coin droit de la carte n'a que deux slots (Éveil + un jeton) ;
    // plutôt que d'en cacher un à l'affichage, on refuse la sauvegarde.
    {
      const additionnels = [
        ['vie', card.life_cost], ['défausse', card.discard_cost], ['sacrifice', card.sacrifice_cost],
        ['exil', card.exile_cost], ['repli', card.topdeck_cost], ['retraite', card.retreat_cost],
      ].filter(([, v]) => (Number(v) || 0) > 0).map(([k]) => k as string);
      if (additionnels.length > 1) {
        return NextResponse.json(
          { error: `Une carte ne porte qu'un seul coût additionnel — celle-ci en déclare ${additionnels.length} (${additionnels.join(', ')}).` },
          { status: 400 },
        );
      }
    }

    const cardData: Record<string, unknown> = {
      name: card.name,
      mana_cost: card.mana_cost,
      card_type: card.card_type,
      attack: card.attack,
      health: card.health,
      effect_text: card.effect_text,
      flavor_text: card.flavor_text || null,
      illustration_prompt: card.illustration_prompt || null,
      keywords: card.keywords,
      keyword_instances: card.keyword_instances ?? null,
      spell_keywords: card.spell_keywords || null,
      spell_effects: card.spell_effects || null,
      alliance: card.alliance || null,
      race: card.race || null,
      race2: race2.race,
      faction: card.faction || null,
      convocation_token_id: card.convocation_token_id ?? null,
      convocation_tokens: card.convocation_tokens || null,
      lycanthropie_token_id: card.lycanthropie_token_id ?? null,
      entraide_race: carriesEntraide ? (card.entraide_race ?? null) : null,
      set_id: card.set_id || null,
      // Défaut DÉCOUVRABLE : une carte créée sans y penser reste dans les tirages.
      discoverable: card.discoverable ?? true,
      // Hors deck : écrit SEULEMENT si l'appelant le fournit. Un `?? true`
      // remettrait la carte en deck à chaque sauvegarde qui omet le champ ; à
      // la création, le défaut de la colonne (true) s'applique.
      ...(typeof card.deckable === 'boolean' ? { deckable: card.deckable } : {}),
      card_year: card.card_year || null,
      card_month: card.card_month || null,
      rarity: card.rarity || null,
      // Alignement de l'alliance (choix libre pour les seuls Mercenaires).
      card_alignment: alignementAEnregistrer(card.alliance, card.card_alignment),
      life_cost: card.life_cost ?? null,
      discard_cost: card.discard_cost ?? null,
      sacrifice_cost: card.sacrifice_cost ?? null,
      exile_cost: card.exile_cost ?? null,
      topdeck_cost: card.topdeck_cost ?? null,
      retreat_cost: card.retreat_cost ?? null,
      eveil_cost: card.eveil_cost ?? null,
      equip_cost: card.equip_cost ?? null,
    };
    // Statut : recopié s'il est fourni ; à la CRÉATION, défaut brouillon (une
    // carte se publie explicitement). À l'édition, l'absence le laisse intact.
    if (card.status !== undefined) {
      if (!estStatutValide(card.status)) {
        return NextResponse.json({ error: `status invalide : ${String(card.status)}` }, { status: 400 });
      }
      cardData.status = card.status;
    } else if (!updateId) {
      cardData.status = 'draft';
    }
    if (card.status_reason !== undefined) cardData.status_reason = card.status_reason || null;
    // Charte graphique du prompt : recopiée si fournie, laissée intacte sinon.
    if (card.style_guide_id !== undefined) cardData.style_guide_id = Number.isInteger(card.style_guide_id) ? card.style_guide_id : null;
    // Genre (Création assistée) : recopié s'il est fourni, laissé intact sinon.
    if (card.gender !== undefined) {
      const refusGenre = validerChampsVoix({ gender: card.gender });
      if (refusGenre) return NextResponse.json({ error: refusGenre }, { status: 400 });
      cardData.gender = card.gender ?? null;
    }
    if (updateId && cardData.status) {
      const refus = await refusTransition(supabaseAdmin, updateId, cardData.status as CardStatus);
      if (refus) return NextResponse.json({ error: refus }, { status: 409 });
    }
    // Dual-write du modèle unifié : dérivé de la carte sauvegardée (l'adaptateur
    // reproduit fidèlement la sémantique legacy). Source de vérité côté moteur
    // une fois lue (getCapabilities) ; sinon repli adaptateur.
    cardData.capabilities = [...deriveCapabilities(cardData as unknown as Card), ...composedCaps];
    if (image_url) {
      cardData.image_url = image_url;
      // Modèle qui a produit CETTE image (null = import manuel). Écrit avec
      // l'image et jamais sans elle : une édition qui ne touche pas à
      // l'illustration garde le modèle déjà consigné.
      cardData.image_model = typeof imageModel === 'string' && /^[a-z0-9.-]{1,80}$/.test(imageModel) ? imageModel : null;
    }

    // Retrait du son d'entrée en jeu : la carte retombe sur le bruitage
    // générique de pose. Drapeau EXPLICITE, et non « sfx_play_url absent du
    // payload » — cardData ne recopie jamais les colonnes sfx_*, ce qui est
    // précisément ce qui préserve un son posé dans la forge à chaque
    // sauvegarde de l'éditeur. Un nouveau fichier dans la même requête
    // l'emporte (écrit plus bas).
    if (clearSfxPlay === true) cardData.sfx_play_url = null;

    // Upload SFX files if provided
    for (const [base64Key, mimeKey, urlKey] of [
      ['sfxPlayBase64', 'sfxPlayMimeType', 'sfx_play_url'],
      ['sfxDeathBase64', 'sfxDeathMimeType', 'sfx_death_url'],
      ['sfxExileBase64', 'sfxExileMimeType', 'sfx_exile_url'],
    ] as const) {
      // Aiguillage explicite : les trois sons partagent le même chemin d'upload,
      // seule la source du base64 change.
      const b64 = base64Key === 'sfxPlayBase64' ? sfxPlayBase64
        : base64Key === 'sfxDeathBase64' ? sfxDeathBase64
        : sfxExileBase64;
      const mime = mimeKey === 'sfxPlayMimeType' ? sfxPlayMimeType
        : mimeKey === 'sfxDeathMimeType' ? sfxDeathMimeType
        : sfxExileMimeType;
      if (b64 && mime) {
        const buf = Buffer.from(b64, 'base64');
        const ext = mime.split('/')[1]?.replace('mpeg', 'mp3') || 'mp3';
        const sfxPath = `cards/${urlKey}_${Date.now()}_${Math.random().toString(36).slice(2, 6)}.${ext}`;
        const { error: sfxErr } = await supabaseAdmin.storage
          .from('sfx-tracks')
          .upload(sfxPath, buf, { upsert: true, contentType: mime, cacheControl: '31536000' });
        if (sfxErr) throw new Error(`SFX upload: ${sfxErr.message}`);
        const { data: sfxUrl } = supabaseAdmin.storage.from('sfx-tracks').getPublicUrl(sfxPath);
        cardData[urlKey] = sfxUrl.publicUrl;
      }
    }

    if (updateId) {
      // Update existing card — capture l'ancien nom/ambiance pour ne
      // retraduire que si l'un des deux a réellement changé.
      const { data: prev } = await supabaseAdmin
        .from('cards')
        .select('name, flavor_text')
        .eq('id', updateId)
        .single();
      const { error: updateErr } = await supabaseAdmin
        .from('cards')
        .update(cardData)
        .eq('id', updateId);
      if (updateErr) throw new Error(updateErr.message);
      if (
        !prev ||
        prev.name !== cardData.name ||
        (prev.flavor_text ?? null) !== (cardData.flavor_text ?? null)
      ) {
        scheduleCardTranslation(supabaseAdmin, {
          id: updateId as number,
          name: cardData.name as string | null,
          flavor_text: cardData.flavor_text as string | null,
        });
      }
      return NextResponse.json({ success: true, name: card.name, updated: true });
    } else {
      // Insert new card
      if (!image_url) cardData.image_url = null;
      const { data: inserted, error: insertErr } = await supabaseAdmin
        .from('cards')
        .insert(cardData)
        .select('id')
        .single();
      if (insertErr) throw new Error(insertErr.message);

      // i18n : traduit nom + ambiance de la nouvelle carte en arrière-plan.
      if (inserted) {
        scheduleCardTranslation(supabaseAdmin, {
          id: inserted.id as number,
          name: cardData.name as string | null,
          flavor_text: cardData.flavor_text as string | null,
        });
      }

      // Generate limited prints for forged cards with date
      const printCount = card.rarity ? LIMITED_PRINT_COUNTS[card.rarity] : undefined;
      if (!card.set_id && card.card_year && printCount && inserted) {
        const prints = Array.from({ length: printCount }, (_, i) => ({
          card_id: inserted.id,
          print_number: i + 1,
          max_prints: printCount,
        }));
        const { error: printErr } = await supabaseAdmin.from('card_prints').insert(prints);
        if (printErr) console.error('[card-save] prints error:', printErr.message);
      }

      return NextResponse.json({ success: true, name: card.name, updated: false, id: inserted?.id ?? null });
    }
  } catch (err) {
    console.error('[card-save] error:', err);
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Erreur inconnue' },
      { status: 500 }
    );
  }
}

export async function DELETE(request: Request) {
  const auth = await requireAdmin();
  if (auth.error) return auth.error;

  const supabaseAdmin = auth.supabase;

  try {
    const { id } = await request.json();
    if (!id) return NextResponse.json({ error: 'ID requis' }, { status: 400 });

    // Delete from deck_cards first (foreign key)
    await supabaseAdmin.from('deck_cards').delete().eq('card_id', id);

    // Delete the card
    const { error } = await supabaseAdmin.from('cards').delete().eq('id', id);
    if (error) throw new Error(error.message);

    return NextResponse.json({ success: true });
  } catch (err) {
    console.error('[card-delete] error:', err);
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Erreur inconnue' },
      { status: 500 }
    );
  }
}
