import { NextResponse } from 'next/server';
import { requireAdmin } from '@/lib/admin/requireAdmin';
import { aggregateMatchups, fetchCards, fetchSnapshots, sourceOf, primaryAttributeOf, Period } from '@/lib/admin/analytics';

export async function GET(request: Request) {
  const auth = await requireAdmin();
  if (auth.error) return auth.error;
  const { searchParams } = new URL(request.url);
  const source = sourceOf(searchParams);
  const period = (searchParams.get('period') ?? 'all') as Period;
  const by = searchParams.get('by') === 'faction' ? 'faction' : 'alliance';
  try {
    const snapshots = await fetchSnapshots(auth.supabase, period, source);
    let cells;
    if (by === 'faction') {
      const cards = await fetchCards(auth.supabase);
      cells = aggregateMatchups(snapshots, (s) => primaryAttributeOf(s, cards, 'faction'));
    } else {
      cells = aggregateMatchups(snapshots);
    }
    const alliances = Array.from(new Set(cells.flatMap((c) => [c.alliance_a, c.alliance_b]))).sort();
    return NextResponse.json({ alliances, cells, total_matches: snapshots.length / 2, by });
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 500 });
  }
}
