import { createClient } from "@/lib/supabase/server";
import { redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import EssenceForge from "@/components/essence/EssenceForge";
import PageChrome from "@/components/shared/PageChrome";

export async function generateMetadata() {
  const t = await getTranslations("shop");
  return { title: `${t("forge_title")} — Armies of Legends` };
}

// La forge d'essence a SA page, distincte de la boutique : l'essence se gagne
// en jouant et ne s'achète pas, alors que la boutique vend contre de l'or ou
// des euros. Les mêler laissait croire que l'essence était à vendre.
//
// On y arrive par le solde d'essence de l'en-tête (EssenceBadge).
export default async function EssencePage() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect("/login");

  return (
    <PageChrome>
      {/* Masquée d'elle-même tant que la migration essence n'est pas appliquée. */}
      <EssenceForge />
    </PageChrome>
  );
}
