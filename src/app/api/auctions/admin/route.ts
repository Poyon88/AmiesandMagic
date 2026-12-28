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
        card:cards(id, name, rarity, alliance),
        board:game_boards(id, name, image_url, rarity),
        card_back:card_backs(id, name, image_url, rarity)
      )
    `, { count: 'exact' });

  if (status) query = query.eq('status', status);

  query = query.order('created_at', { ascending: false }).range(offset, offset + limit - 1);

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

  // Refund current bidder
  if (auction.current_bidder_id && auction.current_bid) {
    // Rembourse EXACTEMENT ce qui a été payé (or + crédits sur leurs lots) :
    // un remboursement tout en or transformerait des crédits en or.
    const { data: lastBid } = await supabase
      .from('auction_bids')
      .select('id')
      .eq('auction_id', auctionId)
      .eq('bidder_id', auction.current_bidder_id)
      .is('refunded_at', null)
      .is('refund_tx_id', null)
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle();
    if (lastBid) {
      const { error: refundErr } = await supabase.rpc('refund_bid', {
        p_bid_id: lastBid.id,
        p_description: 'Enchère annulée par un administrateur',
      });
      if (refundErr) return NextResponse.json({ error: refundErr.message }, { status: 500 });
    }

    // Notify bidder
    await supabase.from('notifications').insert({
      user_id: auction.current_bidder_id,
      type: 'auction_cancelled',
      title: 'Enchère annulée',
      message: `L'enchère a été annulée par un administrateur. Votre mise de ${auction.current_bid} a été remboursée.`,
      metadata: { auction_id: auctionId },
    });
  }

  // Return items to seller
  for (const item of auction.items) {
    if (item.source_type === 'collection') {
      await supabase
        .from('user_collections')
        .upsert({ user_id: auction.seller_id, card_id: item.card_id }, { onConflict: 'user_id,card_id' });
    } else if (item.source_type === 'print') {
      await supabase
        .from('card_prints')
        .update({ owner_id: auction.seller_id, assigned_at: new Date().toISOString() })
        .eq('id', item.source_id);
    } else if (item.source_type === 'board_print') {
      await supabase
        .from('user_board_prints')
        .update({ owner_id: auction.seller_id, assigned_at: new Date().toISOString() })
        .eq('id', item.source_id);
    } else if (item.source_type === 'card_back_print') {
      await supabase
        .from('user_card_back_prints')
        .update({ owner_id: auction.seller_id, assigned_at: new Date().toISOString() })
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
