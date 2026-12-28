import { NextResponse } from 'next/server';
import { requireAdmin } from '@/lib/admin/requireAdmin';
import { complementDuFaction } from '@/lib/card-forge/complement-faction';

// /api/forge/complement?faction=… — ADMIN — briefs calculés depuis les cartes du
// faction pour combler ses cases vides du Set de Base (Unités, Actions).
export async function GET(request: Request) {
  const auth = await requireAdmin();
  if (auth.error) return auth.error;
  const faction = new URL(request.url).searchParams.get('faction')?.trim();
  if (!faction) return NextResponse.json({ error: 'Faction manquante' }, { status: 400 });
  const r = await complementDuFaction(auth.supabase, faction);
  if ('error' in r) return NextResponse.json({ error: r.error }, { status: 400 });
  return NextResponse.json(r);
}
