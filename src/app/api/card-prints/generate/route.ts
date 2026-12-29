import { NextResponse } from 'next/server';
import { LIMITED_PRINT_COUNTS } from '@/lib/card-engine/constants';
import { requireAdmin } from '@/lib/admin/requireAdmin';

// POST /api/card-prints/generate
// Body: { cardId: number } — exemplaires manquants d'une carte
// Body: { batch: true }    — exemplaires manquants de toutes les cartes éligibles
//
// ⚠️ N'AJOUTE QUE CE QUI MANQUE. La version précédente supprimait tous les
// exemplaires avant de les recréer, donc aussi ceux que des joueurs possédaient
// (enchères, forge d'essence) — et le mode « batch » le faisait pour tout le
// catalogue. La fonction SQL `generate_missing_card_prints` insère les numéros
// absents et ne touche à aucun exemplaire existant
// (supabase-migration-exemplaires-manquants.sql).
export async function POST(request: Request) {
  const auth = await requireAdmin();
  if (auth.error) return auth.error;

  const supabaseAdmin = auth.supabase;

  try {
    const body = await request.json();
    const ajouter = async (cardId: number | null) => {
      const { data, error } = await supabaseAdmin.rpc('generate_missing_card_prints', {
        p_counts: LIMITED_PRINT_COUNTS,
        p_card_id: cardId,
      });
      if (error) throw new Error(error.message);
      const ligne = (Array.isArray(data) ? data[0] : data) as { cartes: number; exemplaires: number } | null;
      return { cartes: ligne?.cartes ?? 0, exemplaires: ligne?.exemplaires ?? 0 };
    };

    if (body.batch) {
      const { cartes, exemplaires } = await ajouter(null);
      return NextResponse.json({
        success: true,
        generated: cartes,
        message: exemplaires === 0
          ? 'Aucun exemplaire manquant : rien à créer'
          : `${exemplaires} exemplaire(s) créé(s) pour ${cartes} carte(s) — aucun exemplaire existant modifié`,
      });

    } else if (body.cardId) {
      const { data: card, error: cardErr } = await supabaseAdmin
        .from('cards')
        .select('id, rarity, set_id, card_year')
        .eq('id', body.cardId)
        .single();
      if (cardErr) throw new Error(cardErr.message);

      if (card.set_id) {
        return NextResponse.json({ error: 'Cette carte appartient à un set, pas d\'édition limitée' }, { status: 400 });
      }
      if (!card.card_year) {
        return NextResponse.json({ error: 'Cette carte n\'a pas d\'année définie' }, { status: 400 });
      }
      const printCount = card.rarity ? LIMITED_PRINT_COUNTS[card.rarity] : undefined;
      if (!printCount) {
        return NextResponse.json({ error: `Rareté "${card.rarity}" non éligible aux exemplaires limités` }, { status: 400 });
      }

      const { exemplaires } = await ajouter(card.id);
      const { count } = await supabaseAdmin.from('card_prints').select('id', { count: 'exact', head: true }).eq('card_id', card.id);
      return NextResponse.json({
        success: true,
        printCount,
        message: exemplaires === 0
          ? `Rien à créer : la carte a déjà ses exemplaires (${count ?? '?'} sur ${printCount})`
          : `${exemplaires} exemplaire(s) créé(s) — ${count ?? '?'} sur ${printCount} au total, aucun existant modifié`,
      });

    } else {
      return NextResponse.json({ error: 'cardId ou batch requis' }, { status: 400 });
    }
  } catch (err) {
    console.error('[card-prints/generate] error:', err);
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Erreur inconnue' },
      { status: 500 }
    );
  }
}
