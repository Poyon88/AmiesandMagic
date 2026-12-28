import { createClient } from "@/lib/supabase/server";
import { redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import TicketShop from "@/components/payments/TicketShop";
import { publicTicketPacks } from "@/lib/payments/config";
import PageChrome from "@/components/shared/PageChrome";

export async function generateMetadata() {
  const t = await getTranslations("shop");
  return { title: `${t("tickets_title")} — Armies of Legends` };
}

// Les tickets de tournoi ont LEUR page, distincte de la boutique : on y vient
// depuis les tournois ou depuis le compteur de tickets de l'en-tête, avec une
// seule intention. La boutique garde l'or et les alliances.
//
// Le catalogue est servi SANS `price_id` ni nom de variable d'environnement :
// le navigateur voit ce qu'il y a à vendre, jamais la configuration de
// facturation.
export default async function TicketsPage() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect("/login");

  return (
    <PageChrome>
      <TicketShop packs={publicTicketPacks()} />
    </PageChrome>
  );
}
