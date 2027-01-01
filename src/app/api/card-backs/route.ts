import { refusSansFaction, validateAllianceFaction } from '@/lib/validation/alliance-faction';
import { NextResponse } from 'next/server';
import { createServerClient } from '@supabase/ssr';
import { createClient } from '@supabase/supabase-js';
import { cookies } from 'next/headers';
import { requireAdmin } from '@/lib/admin/requireAdmin';
import { CHAMPS_DU_MOIS, appliquerMoisEdition, dansUneEdition } from '@/lib/payments/subscription-editions';

export const dynamic = 'force-dynamic';
export const revalidate = 0;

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

  const supabase = getAdminClient();
  const { data, error } = await supabase
    .from('card_backs')
    .select('*')
    .order('created_at', { ascending: false });

  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json(data);
}

export async function POST(request: Request) {
  const auth = await requireAdmin();
  if (auth.error) return auth.error;

  const supabase = auth.supabase;

  try {
    const { name, imageBase64, imageMimeType, rarity, max_prints, is_default, alliance, faction, subscription_month } = await request.json();
    // Faction : validé contre l'alliance (un dos de faction est réservé aux decks de cette faction).
    const fc = validateAllianceFaction(alliance ?? null, faction ?? null);
    if (!fc.ok) return NextResponse.json({ error: fc.error }, { status: 400 });
    const refus = refusSansFaction('dos', fc.alliance, fc.faction);
    if (refus) return NextResponse.json({ error: refus }, { status: 400 });
    if (!name || !imageBase64 || !imageMimeType) {
      return NextResponse.json({ error: 'Nom et image requis' }, { status: 400 });
    }

    const buffer = Buffer.from(imageBase64, 'base64');
    const ext = imageMimeType.split('/')[1] || 'webp';
    const filePath = `card_back_${Date.now()}_${Math.random().toString(36).slice(2, 6)}.${ext}`;

    const { error: uploadErr } = await supabase.storage
      .from('card-back-images')
      .upload(filePath, buffer, { upsert: true, contentType: imageMimeType, cacheControl: '31536000' });
    if (uploadErr) throw new Error(`Image: ${uploadErr.message}`);

    const { data: urlData } = supabase.storage.from('card-back-images').getPublicUrl(filePath);
    const image_url = urlData.publicUrl;

    const insertData: Record<string, unknown> = { name, image_url };
    if (rarity != null) insertData.rarity = rarity;
    if (max_prints != null) insertData.max_prints = max_prints;
    if (alliance != null) insertData.alliance = alliance;
    if (fc.faction) insertData.faction = fc.faction;
    // Dos du mois (abonnement) : Peu Commun, sans tirage, réservé dès la
    // création. Voir subscription-editions.ts.
    const duMois = typeof subscription_month === 'string';
    if (duMois) {
      insertData.rarity = CHAMPS_DU_MOIS.rarity;
      delete insertData.max_prints;
      insertData.subscription_only = true;
    }
    if (is_default === true && !duMois) {
      await supabase.from('card_backs').update({ is_default: false }).eq('is_default', true);
      insertData.is_default = true;
    }

    const { data: inserted, error } = await supabase
      .from('card_backs')
      .insert(insertData)
      .select('id')
      .single();
    if (error) throw new Error(error.message);

    if (duMois && inserted?.id) {
      const refus = await appliquerMoisEdition(supabase, 'card_back_id', inserted.id, subscription_month);
      if (refus) {
        return NextResponse.json({ error: `Dos créé, mais pas rattaché à l'édition : ${refus}.` }, { status: 409 });
      }
    }

    return NextResponse.json({ success: true, id: inserted?.id });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Erreur inconnue' },
      { status: 500 }
    );
  }
}

export async function PUT(request: Request) {
  const auth = await requireAdmin();
  if (auth.error) return auth.error;

  const supabase = auth.supabase;

  try {
    const { id, name, is_active, rarity, max_prints, is_default, imageBase64, imageMimeType, alliance, faction, subscription_month } = await request.json();
    if (!id) return NextResponse.json({ error: 'ID requis' }, { status: 400 });

    const updates: Record<string, unknown> = {};
    if (name !== undefined) updates.name = name;
    if (is_active !== undefined) updates.is_active = is_active;
    if (rarity !== undefined) updates.rarity = rarity;
    if (max_prints !== undefined) updates.max_prints = max_prints;
    if (alliance !== undefined) updates.alliance = alliance;
    if (alliance !== undefined || faction !== undefined) {
      // Rattachement modifié : le résultat doit garder une faction (ou être neutre).
      const { data: actuel } = await supabase.from('card_backs').select('alliance, faction').eq('id', id).single();
      const refus = refusSansFaction('dos',
        alliance !== undefined ? alliance : actuel?.alliance,
        faction !== undefined ? faction : actuel?.faction);
      if (refus) return NextResponse.json({ error: refus }, { status: 400 });
    }
    if (faction !== undefined) {
      // Faction envoyé seul : validé contre l'alliance ACTUELLE du dos.
      let allianceDeReference = alliance ?? null;
      if (alliance === undefined) {
        const { data: actuel } = await supabase.from('card_backs').select('alliance').eq('id', id).single();
        allianceDeReference = actuel?.alliance ?? null;
      }
      const fc = validateAllianceFaction(allianceDeReference, faction ?? null);
      if (!fc.ok) return NextResponse.json({ error: fc.error }, { status: 400 });
      updates.faction = fc.faction;
    }

    if (is_default === true) {
      await supabase.from('card_backs').update({ is_default: false }).eq('is_default', true).neq('id', id);
      updates.is_default = true;
    } else if (is_default === false) {
      updates.is_default = false;
    }

    if (imageBase64 && imageMimeType) {
      const buffer = Buffer.from(imageBase64, 'base64');
      const ext = imageMimeType.split('/')[1] || 'webp';
      const filePath = `card_back_${Date.now()}_${Math.random().toString(36).slice(2, 6)}.${ext}`;

      const { error: uploadErr } = await supabase.storage
        .from('card-back-images')
        .upload(filePath, buffer, { upsert: true, contentType: imageMimeType, cacheControl: '31536000' });
      if (uploadErr) throw new Error(`Image: ${uploadErr.message}`);

      const { data: urlData } = supabase.storage.from('card-back-images').getPublicUrl(filePath);
      updates.image_url = urlData.publicUrl;
    }

    // Élément du mois : son alliance est celle de l'édition, elle ne change plus
    // tant qu'il y est rattaché.
    if (alliance !== undefined && subscription_month === undefined && await dansUneEdition(supabase, 'card_back_id', id)) {
      return NextResponse.json(
        { error: "Ce dos appartient à une édition d'abonnement : retirez-le de l'édition avant de changer son alliance." },
        { status: 409 },
      );
    }
    // Idem pour sa faction : le dos du mois est celui d'une faction.
    if (faction !== undefined && alliance === undefined && subscription_month === undefined && await dansUneEdition(supabase, 'card_back_id', id)) {
      return NextResponse.json(
        { error: "Ce dos appartient à une édition d'abonnement : retirez-le de l'édition avant de changer sa faction." },
        { status: 409 },
      );
    }
    if (typeof subscription_month === 'string') Object.assign(updates, CHAMPS_DU_MOIS);

    if (Object.keys(updates).length > 0) {
      const { error } = await supabase.from('card_backs').update(updates).eq('id', id);
      if (error) throw new Error(error.message);
    }

    {
      const refus = await appliquerMoisEdition(supabase, 'card_back_id', id, subscription_month);
      if (refus) return NextResponse.json({ error: `Édition : ${refus}.` }, { status: 409 });
    }

    return NextResponse.json({ success: true });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Erreur inconnue' },
      { status: 500 }
    );
  }
}

export async function DELETE(request: Request) {
  const auth = await requireAdmin();
  if (auth.error) return auth.error;

  const supabase = auth.supabase;

  try {
    const { id } = await request.json();
    if (!id) return NextResponse.json({ error: 'ID requis' }, { status: 400 });

    const { data: cb } = await supabase.from('card_backs').select('image_url').eq('id', id).single();
    if (cb?.image_url) {
      const url = new URL(cb.image_url);
      const storagePath = url.pathname.split('/card-back-images/')[1];
      if (storagePath) {
        await supabase.storage.from('card-back-images').remove([storagePath]);
      }
    }

    const { error } = await supabase.from('card_backs').delete().eq('id', id);
    if (error) throw new Error(error.message);

    return NextResponse.json({ success: true });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Erreur inconnue' },
      { status: 500 }
    );
  }
}
