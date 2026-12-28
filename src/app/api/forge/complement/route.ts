import { NextResponse } from 'next/server';
import { requireAdmin } from '@/lib/admin/requireAdmin';
import { complementDuClan } from '@/lib/card-forge/complement-clan';

// /api/forge/complement?clan=… — ADMIN — briefs calculés depuis les cartes du
// clan pour combler ses cases vides du Set de Base (Unités, Actions).
export async function GET(request: Request) {
  const auth = await requireAdmin();
  if (auth.error) return auth.error;
  const clan = new URL(request.url).searchParams.get('clan')?.trim();
  if (!clan) return NextResponse.json({ error: 'Faction manquante' }, { status: 400 });
  const r = await complementDuClan(auth.supabase, clan);
  if ('error' in r) return NextResponse.json({ error: r.error }, { status: 400 });
  return NextResponse.json(r);
}
