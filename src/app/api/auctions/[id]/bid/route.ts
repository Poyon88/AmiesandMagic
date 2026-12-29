import { NextResponse } from 'next/server';
import { createServerClient } from '@supabase/ssr';
import { createClient } from '@supabase/supabase-js';
import { cookies } from 'next/headers';
import type { PlaceBidPayload } from '@/lib/auction/types';
import { gateFeature } from '@/lib/geo/rules';
import { blocageMise } from '@/lib/auction/ownership';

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

// POST /api/auctions/[id]/bid — dépose un budget maximum, ou achète immédiatement.
//
// `amount` est un PLAFOND (enchères à budget maximum) : il est séquestré en
// entier, et le prix affiché ne monte que du nécessaire. La réponse dit si le
// joueur mène (`leading`), à quel prix (`price`), et sous quelle issue
// (`kind` : first | raised | leads | beaten | buyout). Règle complète :
// supabase-migration-encheres-budget.sql et src/lib/auction/budget.ts.
export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const user = await getAuthUser();
  if (!user) return NextResponse.json({ error: 'Non authentifié' }, { status: 401 });

  const geo = await gateFeature(request, 'auctions');
  if (geo.error) return geo.error;

  const { id } = await params;
  const body = await request.json() as PlaceBidPayload;
  const { amount, is_buyout } = body;

  if (!Number.isInteger(amount) || amount <= 0 || amount > 1_000_000_000) {
    return NextResponse.json({ error: 'Montant invalide' }, { status: 400 });
  }

  const supabase = getAdminClient();

  // Un seul exemplaire par carte limitée : pas de mise sur une carte déjà
  // possédée, ni sur une carte où l'on mène déjà une autre enchère.
  const blocage = await blocageMise(supabase, user.id, id);
  if (blocage) {
    return NextResponse.json(
      {
        error: blocage === 'already_owned'
          ? 'Vous possédez déjà cette carte.'
          : 'Vous menez déjà une autre enchère sur cette carte.',
        code: blocage,
      },
      { status: 400 },
    );
  }

  const { data, error } = await supabase.rpc('place_bid', {
    p_auction_id: id,
    p_bidder_id: user.id,
    p_amount: amount,
    p_is_buyout: is_buyout ?? false,
  });

  if (error) {
    if (error.message.includes('check') || error.message.includes('violates')) {
      return NextResponse.json({ error: 'Solde insuffisant' }, { status: 400 });
    }
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  const result = data as Record<string, unknown>;
  if (result?.error) {
    // `code` (+ `minimum` / `maximum`) permet à l'écran de dire le refus dans
    // la langue du joueur, avec le bon montant.
    return NextResponse.json(
      { error: result.error, code: result.code, minimum: result.minimum, maximum: result.maximum },
      { status: 400 },
    );
  }

  return NextResponse.json({ success: true, ...result });
}
