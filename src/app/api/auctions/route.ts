import { NextResponse } from 'next/server';
import { createServerClient } from '@supabase/ssr';
import { createClient } from '@supabase/supabase-js';
import { cookies } from 'next/headers';
import type { CreateAuctionPayload } from '@/lib/auction/types';
import { isPlayerSellingEnabled } from '@/lib/auction/flags';
import { minStartingBidForLot, forbiddenRarities } from '@/lib/auction/pricing';
import { ALL_KEYWORDS } from '@/lib/game/keyword-labels';
import { attachPrintNumbers } from '@/lib/auction/prints';
import { localiserCartesDesEncheres } from '@/lib/auction/localize';
import { getLocale } from 'next-intl/server';
import { DEFAULT_LOCALE, normalizeLocale } from '@/i18n/config';
import { gateFeature } from '@/lib/geo/rules';
import type { Keyword } from '@/lib/game/types';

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

// GET /api/auctions — list active auctions with filters
export async function GET(request: Request) {
  const user = await getAuthUser();
  if (!user) return NextResponse.json({ error: 'Non authentifié' }, { status: 401 });

  const { searchParams } = new URL(request.url);
  const status = searchParams.get('status') ?? 'active';
  const alliance = searchParams.get('alliance');
  const rarity = searchParams.get('rarity');
  const cardType = searchParams.get('cardType');
  const faction = searchParams.get('faction');
  const manaCost = searchParams.get('manaCost');
  const ability = searchParams.get('ability');
  const printNumber = searchParams.get('printNumber');
  const minPrice = searchParams.get('minPrice');
  const maxPrice = searchParams.get('maxPrice');
  const search = searchParams.get('search');
  const sort = searchParams.get('sort') ?? 'ending_soon';
  const page = parseInt(searchParams.get('page') ?? '1');
  const limit = Math.min(parseInt(searchParams.get('limit') ?? '20'), 50);
  const offset = (page - 1) * limit;

  const supabase = getAdminClient();

  // Settle any expired auctions on-demand
  const { data: expired } = await supabase
    .from('auctions')
    .select('id')
    .eq('status', 'active')
    .lte('ends_at', new Date().toISOString());

  if (expired?.length) {
    for (const a of expired) {
      await supabase.rpc('settle_auction', { p_auction_id: a.id });
    }
  }

  // Build query for auctions with items + card/board/card_back details
  let query = supabase
    .from('auctions')
    .select(`
      *,
      items:auction_items(
        *,
        card:cards(*),
        board:game_boards(id, name, image_url, rarity, max_prints),
        card_back:card_backs(id, name, image_url, rarity, max_prints)
      )
    `, { count: 'exact' })
    .eq('status', status);

  // ─── Filtres portant sur les OBJETS de l'enchère ──────────────────────────
  //
  // Chaque critère produit un ensemble d'`auction_id`, et on garde
  // l'INTERSECTION : demander « faction X » ET « capacité Y » doit rendre les
  // enchères qui satisfont les deux, pas leur union. Les critères ne peuvent pas
  // être empilés sur une seule requête, parce qu'ils ne portent pas tous sur la
  // même table (la carte pour les uns, le tirage pour le numéro d'exemplaire).
  const ensembles: string[][] = [];

  if (alliance || rarity || cardType || search || faction || manaCost) {
    let cardQuery = supabase
      .from('auction_items')
      .select('auction_id, card:cards!inner(name, alliance, rarity, card_type, faction, mana_cost)');

    if (alliance) cardQuery = cardQuery.eq('card.alliance', alliance);
    if (rarity) cardQuery = cardQuery.eq('card.rarity', rarity);
    if (cardType) cardQuery = cardQuery.eq('card.card_type', cardType);
    if (faction) cardQuery = cardQuery.eq('card.faction', faction);
    // Valeur liée par `.eq`, jamais interpolée : pas de liste blanche requise,
    // contrairement au filtre par capacité. On borne tout de même la saisie.
    if (manaCost) {
      const n = parseInt(manaCost, 10);
      if (!Number.isFinite(n) || n < 0 || n > 99) {
        return NextResponse.json({ error: 'Coût de mana invalide' }, { status: 400 });
      }
      cardQuery = cardQuery.eq('card.mana_cost', n);
    }
    if (search) {
      // NOM : le français ET la langue du visiteur. Un joueur anglophone lit
      // « Flutist of the Sacred Winds » sur la carte ; chercher « Flutist » doit
      // la trouver. `%` et `_` sont des jokers d'ILIKE : neutralisés.
      const motif = `%${search.trim().slice(0, 80).replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
      const locale = normalizeLocale(await getLocale());
      const [enFrancais, traduits] = await Promise.all([
        supabase.from('cards').select('id').ilike('name', motif).limit(500),
        locale === DEFAULT_LOCALE
          ? Promise.resolve({ data: [] as { card_id: number }[] })
          : supabase.from('card_translations').select('card_id').eq('locale', locale).ilike('name', motif).limit(500),
      ]);
      const idsParNom = [...new Set([
        ...(enFrancais.data ?? []).map((c) => c.id as number),
        ...(traduits.data ?? []).map((c) => c.card_id as number),
      ])];
      if (idsParNom.length === 0) {
        return NextResponse.json({ auctions: [], total: 0, page, limit });
      }
      cardQuery = cardQuery.in('card_id', idsParNom);
    }

    const { data: matchingItems } = await cardQuery;
    ensembles.push([...new Set((matchingItems ?? []).map(i => i.auction_id))]);
  }

  // CAPACITÉ. Deux colonnes à interroger : `keywords` (tableau de texte, côté
  // créature) et `spell_keywords` (jsonb d'objets `{id}`, côté sort). Une carte
  // ne peut donc pas être trouvée par une seule condition.
  //
  // ⚠️ `ability` est injecté dans une chaîne `.or()`, donc VALIDÉ contre le
  // registre avant : une valeur libre y serait une injection PostgREST.
  if (ability) {
    if (!ALL_KEYWORDS.includes(ability as Keyword)) {
      return NextResponse.json({ error: 'Capacité inconnue' }, { status: 400 });
    }
    const { data: cardRows } = await supabase
      .from('cards')
      .select('id')
      .or(`keywords.cs.{${ability}},spell_keywords.cs.[{"id":"${ability}"}]`);

    const cardIds = (cardRows ?? []).map((c) => c.id as number);
    if (cardIds.length === 0) {
      return NextResponse.json({ auctions: [], total: 0, page, limit });
    }
    const { data: items } = await supabase
      .from('auction_items').select('auction_id').in('card_id', cardIds);
    ensembles.push([...new Set((items ?? []).map(i => i.auction_id as string))]);
  }

  // NUMÉRO D'EXEMPLAIRE dans la série. Il vit sur le TIRAGE (`card_prints`), pas
  // sur la carte : une enchère système (`source_type = 'admin'`) n'en a aucun et
  // sort donc légitimement des résultats dès que ce filtre est posé.
  if (printNumber) {
    const n = parseInt(printNumber, 10);
    if (!Number.isFinite(n) || n < 1) {
      return NextResponse.json({ error: "Numéro d'exemplaire invalide" }, { status: 400 });
    }
    const { data: prints } = await supabase
      .from('card_prints').select('id').eq('print_number', n);
    const printIds = (prints ?? []).map((p) => p.id as number);
    if (printIds.length === 0) {
      return NextResponse.json({ auctions: [], total: 0, page, limit });
    }
    const { data: items } = await supabase
      .from('auction_items').select('auction_id')
      .eq('source_type', 'print').in('source_id', printIds);
    ensembles.push([...new Set((items ?? []).map(i => i.auction_id as string))]);
  }

  if (ensembles.length > 0) {
    const intersection = ensembles.reduce((acc, cur) => {
      const s = new Set(cur);
      return acc.filter((id) => s.has(id));
    });
    if (intersection.length === 0) {
      return NextResponse.json({ auctions: [], total: 0, page, limit });
    }
    query = query.in('id', intersection);
  }

  // Price filters
  if (minPrice) {
    query = query.gte('current_bid', parseInt(minPrice));
  }
  if (maxPrice) {
    query = query.lte('current_bid', parseInt(maxPrice));
  }

  // Sorting
  switch (sort) {
    case 'price_asc':
      query = query.order('current_bid', { ascending: true, nullsFirst: true });
      break;
    case 'price_desc':
      query = query.order('current_bid', { ascending: false, nullsFirst: false });
      break;
    case 'newest':
      query = query.order('created_at', { ascending: false });
      break;
    case 'ending_soon':
    default:
      query = query.order('ends_at', { ascending: true });
      break;
  }

  query = query.range(offset, offset + limit - 1);

  const { data, error, count } = await query;

  if (error) return NextResponse.json({ error: error.message }, { status: 500 });

  // Fetch seller usernames
  const sellerIds = [...new Set((data ?? []).map(a => a.seller_id))];
  const { data: profiles } = sellerIds.length
    ? await supabase.from('profiles').select('id, username').in('id', sellerIds)
    : { data: [] };
  const usernameMap = new Map((profiles ?? []).map(p => [p.id, p.username]));

  const auctions = (data ?? []).map(a => ({
    ...a,
    seller_username: usernameMap.get(a.seller_id) ?? null,
  }));

  // Numéro d'exemplaire : jointure impossible (source_id est polymorphe),
  // d'où un enrichissement en une requête pour toute la page.
  await attachPrintNumbers(supabase, auctions);
  await localiserCartesDesEncheres(supabase, auctions);

  return NextResponse.json({ auctions, total: count ?? 0, page, limit });
}

// POST /api/auctions — create a new auction
export async function POST(request: Request) {
  const user = await getAuthUser();
  if (!user) return NextResponse.json({ error: 'Non authentifié' }, { status: 401 });

  const geo = await gateFeature(request, 'auctions');
  if (geo.error) return geo.error;

  const supabase = getAdminClient();

  // Check profile role
  const { data: profile } = await supabase
    .from('profiles')
    .select('role')
    .eq('id', user.id)
    .single();

  // Load settings
  const { data: settings } = await supabase
    .from('auction_settings')
    .select('*')
    .eq('id', 1)
    .single();

  if (!settings?.is_marketplace_open) {
    return NextResponse.json({ error: 'Le marché est actuellement fermé' }, { status: 400 });
  }

  const body = await request.json() as CreateAuctionPayload;
  const { items, starting_bid, buyout_price, duration_minutes } = body;

  // Validations
  if (!items?.length) {
    return NextResponse.json({ error: 'Au moins un objet requis' }, { status: 400 });
  }
  if (items.length > settings.max_items_per_lot) {
    return NextResponse.json({ error: `Maximum ${settings.max_items_per_lot} objets par lot` }, { status: 400 });
  }
  if (!starting_bid || starting_bid <= 0) {
    return NextResponse.json({ error: 'Mise de départ invalide' }, { status: 400 });
  }
  if (buyout_price !== undefined && buyout_price <= starting_bid) {
    return NextResponse.json({ error: 'Le prix d\'achat immédiat doit être supérieur à la mise de départ' }, { status: 400 });
  }

  // Plancher de mise selon la RARETÉ, et interdiction des communes.
  //
  // Garde SERVEUR : le formulaire d'administration borne déjà la saisie, mais
  // c'est ici que la règle est opposable — une requête forgée contournerait
  // l'écran sans difficulté.
  //
  // Ne concerne que les CARTES : les plateaux et les dos de cartes portent le
  // même vocabulaire de rareté mais relèvent d'une autre grille, non arbitrée.
  const cardIds = items.map((i) => i.card_id).filter((id): id is number => id != null);
  if (cardIds.length > 0) {
    const { data: rarityRows } = await supabase
      .from('cards').select('id, rarity, status, deckable').in('id', cardIds);
    // Statut : une carte EXCLUE ne reviendra jamais, on ne vend pas une carte
    // morte ; un BROUILLON n'est pas encore public. Une RETIRÉE reste vendable
    // (elle reviendra). Les enchères déjà ouvertes vont à leur terme.
    const bloquees = (rarityRows ?? []).filter((r) => r.status === 'excluded' || r.status === 'draft');
    if (bloquees.length > 0) {
      return NextResponse.json(
        { error: 'Une carte exclue du jeu ou en brouillon ne peut pas être mise aux enchères.' },
        { status: 400 },
      );
    }
    // Hors deck : la carte ne se possède pas, elle n'arrive en partie que
    // désignée par une autre.
    if ((rarityRows ?? []).some((r) => r.deckable === false)) {
      return NextResponse.json(
        { error: 'Une carte hors deck ne peut pas être mise aux enchères.' },
        { status: 400 },
      );
    }
    const byId = new Map((rarityRows ?? []).map((r) => [r.id as number, r.rarity as string | null]));
    // Une carte introuvable ressort en `undefined` et sera donc refusée : mieux
    // vaut bloquer une vente douteuse que lui inventer un plancher.
    const rarities = cardIds.map((id) => byId.get(id) ?? null);

    const interdites = forbiddenRarities(rarities);
    if (interdites.length > 0) {
      return NextResponse.json(
        { error: `Ces raretés ne peuvent pas être mises aux enchères : ${interdites.join(', ')}.` },
        { status: 400 },
      );
    }

    const plancher = minStartingBidForLot(rarities);
    if (plancher !== null && starting_bid < plancher) {
      return NextResponse.json(
        { error: `La mise de départ doit être d'au moins ${plancher} or pour ce lot (rareté la plus élevée).` },
        { status: 400 },
      );
    }
  }
  if (!settings.allowed_durations.includes(duration_minutes)) {
    return NextResponse.json({ error: 'Durée non autorisée' }, { status: 400 });
  }

  const isAdmin = profile?.role === 'admin';
  const sellerType = isAdmin ? 'admin' : 'player';

  // La revente de cartes par les joueurs est désactivée (conformité jeu d'argent).
  // Seul un admin peut créer une annonce tant que le flag n'est pas réactivé.
  if (!isAdmin && !isPlayerSellingEnabled()) {
    return NextResponse.json(
      { error: "La vente de cartes est temporairement indisponible." },
      { status: 403 },
    );
  }

  // Validate ownership and escrow items
  for (const item of items) {
    if (item.source_type === 'collection') {
      if (!item.card_id) return NextResponse.json({ error: 'card_id requis' }, { status: 400 });
      const { data: owned } = await supabase
        .from('user_collections')
        .select('card_id')
        .eq('user_id', user.id)
        .eq('card_id', item.card_id)
        .single();

      if (!owned) {
        return NextResponse.json({ error: `Vous ne possédez pas la carte ${item.card_id}` }, { status: 400 });
      }
    } else if (item.source_type === 'print') {
      const { data: print } = await supabase
        .from('card_prints')
        .select('id, owner_id, is_tradeable')
        .eq('id', item.source_id)
        .single();

      if (!print) {
        return NextResponse.json({ error: `Print introuvable` }, { status: 400 });
      }
      if (!isAdmin && print.owner_id !== user.id) {
        return NextResponse.json({ error: `Vous ne possédez pas ce print` }, { status: 400 });
      }
      if (print.owner_id && print.owner_id !== user.id && !isAdmin) {
        return NextResponse.json({ error: `Ce print appartient à un autre joueur` }, { status: 400 });
      }
      if (!print.is_tradeable && print.owner_id) {
        return NextResponse.json({ error: `Ce print n'est pas échangeable` }, { status: 400 });
      }
    } else if (item.source_type === 'board_print') {
      if (!item.source_id || !item.board_id) {
        return NextResponse.json({ error: 'board_id et source_id requis pour un plateau' }, { status: 400 });
      }
      const { data: bp } = await supabase
        .from('user_board_prints')
        .select('id, board_id, owner_id, is_tradeable')
        .eq('id', item.source_id)
        .single();

      if (!bp) {
        return NextResponse.json({ error: `Print de plateau introuvable` }, { status: 400 });
      }
      if (bp.board_id !== item.board_id) {
        return NextResponse.json({ error: `Incohérence entre board_id et source_id` }, { status: 400 });
      }
      if (!isAdmin && bp.owner_id !== user.id) {
        return NextResponse.json({ error: `Vous ne possédez pas ce plateau` }, { status: 400 });
      }
      if (bp.owner_id && bp.owner_id !== user.id && !isAdmin) {
        return NextResponse.json({ error: `Ce plateau appartient à un autre joueur` }, { status: 400 });
      }
      if (!bp.is_tradeable && bp.owner_id) {
        return NextResponse.json({ error: `Ce plateau n'est pas échangeable` }, { status: 400 });
      }
    } else if (item.source_type === 'card_back_print') {
      if (!item.source_id || !item.card_back_id) {
        return NextResponse.json({ error: 'card_back_id et source_id requis pour un dos' }, { status: 400 });
      }
      const { data: cbp } = await supabase
        .from('user_card_back_prints')
        .select('id, card_back_id, owner_id, is_tradeable')
        .eq('id', item.source_id)
        .single();

      if (!cbp) {
        return NextResponse.json({ error: `Print de dos introuvable` }, { status: 400 });
      }
      if (cbp.card_back_id !== item.card_back_id) {
        return NextResponse.json({ error: `Incohérence entre card_back_id et source_id` }, { status: 400 });
      }
      if (!isAdmin && cbp.owner_id !== user.id) {
        return NextResponse.json({ error: `Vous ne possédez pas ce dos` }, { status: 400 });
      }
      if (cbp.owner_id && cbp.owner_id !== user.id && !isAdmin) {
        return NextResponse.json({ error: `Ce dos appartient à un autre joueur` }, { status: 400 });
      }
      if (!cbp.is_tradeable && cbp.owner_id) {
        return NextResponse.json({ error: `Ce dos n'est pas échangeable` }, { status: 400 });
      }
    } else if (item.source_type === 'admin') {
      if (!isAdmin) {
        return NextResponse.json({ error: 'Seuls les admins peuvent lister des cartes système' }, { status: 403 });
      }
    }
  }

  // Create auction
  const endsAt = new Date(Date.now() + duration_minutes * 60 * 1000).toISOString();
  const { data: auction, error: auctionError } = await supabase
    .from('auctions')
    .insert({
      seller_id: user.id,
      seller_type: sellerType,
      starting_bid,
      buyout_price: buyout_price ?? null,
      commission_rate: settings.commission_rate,
      duration_minutes,
      ends_at: endsAt,
    })
    .select()
    .single();

  if (auctionError) return NextResponse.json({ error: auctionError.message }, { status: 500 });

  // Insert auction items and escrow cards
  for (const item of items) {
    await supabase.from('auction_items').insert({
      auction_id: auction.id,
      card_id: item.card_id ?? null,
      board_id: item.board_id ?? null,
      card_back_id: item.card_back_id ?? null,
      source_type: item.source_type,
      source_id: item.source_id ?? null,
      quantity: item.quantity,
    });

    if (item.source_type === 'collection') {
      await supabase
        .from('user_collections')
        .delete()
        .eq('user_id', user.id)
        .eq('card_id', item.card_id);
    } else if (item.source_type === 'print') {
      await supabase
        .from('card_prints')
        .update({ owner_id: null })
        .eq('id', item.source_id);
    } else if (item.source_type === 'board_print') {
      await supabase
        .from('user_board_prints')
        .update({ owner_id: null })
        .eq('id', item.source_id);
    } else if (item.source_type === 'card_back_print') {
      await supabase
        .from('user_card_back_prints')
        .update({ owner_id: null })
        .eq('id', item.source_id);
    }
  }

  return NextResponse.json({ success: true, auction });
}
