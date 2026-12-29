import { NextResponse } from 'next/server';
import { createServerClient } from '@supabase/ssr';
import { createClient } from '@supabase/supabase-js';
import { cookies } from 'next/headers';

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

async function requireAdmin() {
  const user = await getAuthUser();
  if (!user) return { error: NextResponse.json({ error: 'Non authentifié' }, { status: 401 }) };

  const supabase = getAdminClient();
  const { data: profile } = await supabase
    .from('profiles')
    .select('role')
    .eq('id', user.id)
    .single();

  if (profile?.role !== 'admin') {
    return { error: NextResponse.json({ error: 'Non autorisé' }, { status: 403 }) };
  }

  return { user, supabase };
}

// GET /api/auctions/admin — list all auctions (any status)
export async function GET(request: Request) {
  const auth = await requireAdmin();
  if ('error' in auth && auth.error) return auth.error;
  const { supabase } = auth as { user: NonNullable<Awaited<ReturnType<typeof getAuthUser>>>; supabase: ReturnType<typeof getAdminClient> };

  const { searchParams } = new URL(request.url);
  const status = searchParams.get('status');
  const page = parseInt(searchParams.get('page') ?? '1');
  const limit = Math.min(parseInt(searchParams.get('limit') ?? '20'), 50);
  const offset = (page - 1) * limit;

  let query = supabase
    .from('auctions')
    .select(`
      *,
      items:auction_items(
        *,
        card:cards(id, name, rarity, alliance, faction, card_type),
        board:game_boards(id, name, image_url, rarity),
        card_back:card_backs(id, name, image_url, rarity)
      )
    `, { count: 'exact' });

  if (status) query = query.eq('status', status);

  // FILTRES PAR CONTENU DU LOT. Une enchère passe si AU MOINS UN de ses objets
  // correspond. Ils portent sur la carte (alliance, faction, rareté, type) ; la
  // recherche par nom regarde aussi les plateaux et les dos de cartes. Toutes
  // les valeurs sont liées par `.eq` / `.ilike`, jamais interpolées.
  const alliance = searchParams.get('alliance');
  const faction = searchParams.get('faction');
  const rarity = searchParams.get('rarity');
  const cardType = searchParams.get('cardType');
  const search = (searchParams.get('search') ?? '').trim().slice(0, 80);
  const ensembles: string[][] = [];

  if (alliance || faction || rarity || cardType) {
    let q = supabase.from('auction_items').select('auction_id, card:cards!inner(alliance, faction, rarity, card_type)');
    if (alliance) q = q.eq('card.alliance', alliance);
    if (faction) q = faction === '__sans_faction__' ? q.is('card.faction', null) : q.eq('card.faction', faction);
    if (rarity) q = q.eq('card.rarity', rarity);
    if (cardType) q = q.eq('card.card_type', cardType);
    const { data: lignes, error: e } = await q;
    if (e) return NextResponse.json({ error: e.message }, { status: 500 });
    ensembles.push([...new Set((lignes ?? []).map((l) => l.auction_id as string))]);
  }

  if (search) {
    // `%` et `_` sont des jokers d'ILIKE : neutralisés pour chercher le texte tel quel.
    const motif = `%${search.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
    const [cartes, plateaux, dos] = await Promise.all([
      supabase.from('auction_items').select('auction_id, card:cards!inner(name)').ilike('card.name', motif),
      supabase.from('auction_items').select('auction_id, board:game_boards!inner(name)').ilike('board.name', motif),
      supabase.from('auction_items').select('auction_id, card_back:card_backs!inner(name)').ilike('card_back.name', motif),
    ]);
    const ids = [cartes, plateaux, dos].flatMap((r) => (r.data ?? []).map((l) => l.auction_id as string));
    ensembles.push([...new Set(ids)]);
  }

  if (ensembles.length > 0) {
    const communs = ensembles.reduce((acc, cur) => { const s = new Set(cur); return acc.filter((id) => s.has(id)); });
    if (communs.length === 0) return NextResponse.json({ auctions: [], total: 0, page, limit });
    query = query.in('id', communs);
  }

  query = query.order('created_at', { ascending: false }).range(offset, offset + limit - 1);

  const { data, error, count } = await query;
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });

  // Fetch seller usernames
  const sellerIds = [...new Set((data ?? []).map(a => a.seller_id))];
  const { data: profiles } = sellerIds.length
    ? await supabase.from('profiles').select('id, username').in('id', sellerIds)
    : { data: [] };
  const usernameMap = new Map((profiles ?? []).map(p => [p.id, p.username]));

  // BUDGETS MAXIMUM, pour l'administration seulement : le plafond du meneur, et
  // les dépôts battus regroupés par joueur. Un dépôt battu est remboursé en
  // entier, donc sonder le plafond d'un rival par petits pas ne coûte rien :
  // c'est accepté, mais ce relevé permet de repérer qui le fait en série.
  // (Erreur ignorée : table absente tant que la migration n'est pas appliquée.)
  const idsPage = (data ?? []).map(a => a.id as string);
  const { data: budgets } = idsPage.length
    ? await supabase
        .from('auction_budgets')
        .select('auction_id, bidder_id, max_amount, status')
        .in('auction_id', idsPage)
        .in('status', ['active', 'beaten'])
    : { data: [] };
  const joueurs = [...new Set((budgets ?? []).filter(b => b.status === 'beaten').map(b => b.bidder_id as string))];
  const { data: profilsBattus } = joueurs.length
    ? await supabase.from('profiles').select('id, username').in('id', joueurs)
    : { data: [] };
  const pseudo = new Map((profilsBattus ?? []).map(p => [p.id, p.username]));

  const auctions = (data ?? []).map(a => {
    const lignes = (budgets ?? []).filter(b => b.auction_id === a.id);
    const battus = new Map<string, { bidder_id: string; username: string | null; count: number; highest: number }>();
    for (const b of lignes) {
      if (b.status !== 'beaten') continue;
      const j = battus.get(b.bidder_id) ?? { bidder_id: b.bidder_id, username: pseudo.get(b.bidder_id) ?? null, count: 0, highest: 0 };
      j.count += 1;
      j.highest = Math.max(j.highest, b.max_amount);
      battus.set(b.bidder_id, j);
    }
    return {
      ...a,
      seller_username: usernameMap.get(a.seller_id) ?? null,
      leader_max: lignes.find(b => b.status === 'active')?.max_amount ?? null,
      beaten_deposits: [...battus.values()].sort((x, y) => y.count - x.count),
    };
  });

  return NextResponse.json({ auctions, total: count ?? 0, page, limit });
}

// DELETE /api/auctions/admin — force cancel any auction
export async function DELETE(request: Request) {
  const auth = await requireAdmin();
  if ('error' in auth && auth.error) return auth.error;
  const { supabase } = auth as { user: NonNullable<Awaited<ReturnType<typeof getAuthUser>>>; supabase: ReturnType<typeof getAdminClient> };

  const body = await request.json();
  const { auctionId } = body as { auctionId: string };

  if (!auctionId) return NextResponse.json({ error: 'auctionId requis' }, { status: 400 });

  const { data: auction, error } = await supabase
    .from('auctions')
    .select('*, items:auction_items(*)')
    .eq('id', auctionId)
    .single();

  if (error || !auction) return NextResponse.json({ error: 'Enchère introuvable' }, { status: 404 });
  if (auction.status !== 'active') return NextResponse.json({ error: 'Enchère non active' }, { status: 400 });

  // Rembourse le meneur : tout son budget maximum, sous séquestre depuis le
  // dépôt, EXACTEMENT comme il a été payé (or + crédits sur leurs lots) — un
  // remboursement tout en or transformerait des crédits en or.
  if (auction.current_bidder_id && auction.current_bid) {
    const { data: budget, error: budgetErr } = await supabase
      .from('auction_budgets')
      .select('id, max_amount')
      .eq('auction_id', auctionId)
      .eq('status', 'active')
      .maybeSingle();
    if (budgetErr) return NextResponse.json({ error: budgetErr.message }, { status: 500 });
    if (budget) {
      const { error: refundErr } = await supabase.rpc('refund_budget', {
        p_budget_id: budget.id,
        p_keep: 0,
        p_description: 'Enchère annulée par un administrateur',
      });
      if (refundErr) return NextResponse.json({ error: refundErr.message }, { status: 500 });
    }

    // Notify bidder
    await supabase.from('notifications').insert({
      user_id: auction.current_bidder_id,
      type: 'auction_cancelled',
      title: 'Enchère annulée',
      message: `L'enchère a été annulée par un administrateur. Votre budget de ${budget?.max_amount ?? auction.current_bid} a été remboursé.`,
      metadata: { auction_id: auctionId },
    });
  }

  // Les objets retournent d'où ils viennent. Vente d'un JOUEUR : à lui. Vente de
  // la PLATEFORME : l'exemplaire redevient LIBRE (sans propriétaire) — le rendre
  // au « vendeur » l'attribuait au compte administrateur qui avait saisi
  // l'annonce, et le retirait du stock (enchères, forge d'essence).
  const proprietaireRendu = auction.seller_type === 'admin' ? null : auction.seller_id;
  const renduLe = proprietaireRendu ? new Date().toISOString() : null;
  for (const item of auction.items) {
    if (item.source_type === 'collection') {
      if (!proprietaireRendu) continue;
      await supabase
        .from('user_collections')
        .upsert({ user_id: auction.seller_id, card_id: item.card_id }, { onConflict: 'user_id,card_id' });
    } else if (item.source_type === 'print') {
      await supabase
        .from('card_prints')
        .update({ owner_id: proprietaireRendu, assigned_at: renduLe })
        .eq('id', item.source_id);
    } else if (item.source_type === 'board_print') {
      await supabase
        .from('user_board_prints')
        .update({ owner_id: proprietaireRendu, assigned_at: renduLe })
        .eq('id', item.source_id);
    } else if (item.source_type === 'card_back_print') {
      await supabase
        .from('user_card_back_prints')
        .update({ owner_id: proprietaireRendu, assigned_at: renduLe })
        .eq('id', item.source_id);
    }
  }

  // Notify seller
  if (auction.seller_type === 'player') {
    await supabase.from('notifications').insert({
      user_id: auction.seller_id,
      type: 'auction_cancelled',
      title: 'Enchère annulée',
      message: 'Votre enchère a été annulée par un administrateur. Vos cartes vous ont été restituées.',
      metadata: { auction_id: auctionId },
    });
  }

  await supabase
    .from('auctions')
    .update({ status: 'cancelled', settled_at: new Date().toISOString() })
    .eq('id', auctionId);

  return NextResponse.json({ success: true });
}
