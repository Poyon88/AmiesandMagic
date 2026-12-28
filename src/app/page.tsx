import { createClient } from "@/lib/supabase/server";
import { redirect } from "next/navigation";
import { getLocale } from "next-intl/server";
import MainMenu from "@/components/MainMenu";
import { normalizeLocale } from "@/i18n/config";
import { resolveNewsLocale, type NewsItem } from "@/lib/news/types";
import type { BannerNews } from "@/components/NewsBanner";
import { ALLIANCES } from "@/lib/card-engine/constants";
import { choisirAffiches, jourCourant } from "@/lib/home/affichesDuHub";
import { CLE_IMAGE_JOUER } from "@/lib/vitrine/config";

export default async function HomePage() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  // Visiteur non connecté : la vitrine, comme dans le proxy.
  if (!user) redirect("/landing");

  const [profileResult, { data: wallet }, { data: activeNews }, locale, { data: illustrations }, { data: visuelJouer }] = await Promise.all([
    supabase.from("profiles").select("*").eq("id", user.id).single(),
    supabase.from("wallets").select("balance, gold_debt").eq("user_id", user.id).single(),
    // News actives du bandeau (RLS : lecture publique). Résolues dans la
    // locale du joueur ICI, côté serveur — le client reçoit du prêt-à-afficher.
    supabase
      .from("news")
      .select("id, slug, title, teaser, body_md, image_url, translations")
      .eq("active", true)
      .order("sort_order")
      .order("id"),
    getLocale(),
    // Illustrations des tuiles : les cartes jouables des deux raretés hautes.
    // Trois colonnes seulement — la carte entière ne sert à rien ici.
    supabase
      .from("cards")
      .select("id, alliance, image_url")
      .eq("status", "playable")
      .eq("deckable", true)
      .eq("card_type", "creature")
      .in("rarity", ["Légendaire", "Épique"])
      .not("image_url", "is", null)
      .order("id")
      .limit(400),
    // Visuel de la tuile « Jouer » choisi dans l'admin. Ligne absente (ou
    // lecture en échec) ⇒ `data` nul ⇒ l'image d'origine.
    supabase.from("vitrine_textes").select("fr").eq("key", CLE_IMAGE_JOUER).maybeSingle(),
  ]);
  let profile = profileResult.data;

  // Filet : un compte sans profil est bloqué partout — aucun aiguillage vers
  // l'onboarding (les gardes ci-dessous exigent une ligne), aucune carte, et un
  // choix d'alliance qui ne modifierait rien. Le trigger a été vu en échec en
  // production, on ne dépend donc pas de sa réussite. Sans effet dans le cas
  // normal : `ensureProfile` n'écrit que si la ligne manque.
  if (!profile) {
    const { ensureProfile } = await import("@/lib/auth/ensureProfile");
    await ensureProfile(user);
    ({ data: profile } = await supabase.from("profiles").select("*").eq("id", user.id).single());
  }

  // Second point d'aiguillage vers le choix de pseudo (le premier est
  // /auth/callback). Le menu principal est le passage obligé après connexion :
  // un joueur qui arriverait ici sans pseudo validé — session déjà ouverte
  // avant la migration, ou callback court-circuité — y est rattrapé.
  //
  // `username_confirmed` peut être absent tant que la migration
  // supabase-migration-signup-username.sql n'est pas appliquée : on ne redirige
  // que sur un `false` explicite, pour ne pas envoyer TOUS les joueurs sur
  // l'écran de choix si le code est déployé avant la migration.
  if (profile && profile.username_confirmed === false) {
    redirect("/onboarding/pseudo");
  }

  // Choix de l'alliance offerte. Deux gardes indispensables :
  //   • `legacy_full_access` — un compte grand-père a déjà accès à tout ;
  //     l'envoyer choisir une alliance lui RETIRERAIT des cartes ;
  //   • `=== false` explicite — tant que la migration des droits n'est pas
  //     appliquée la colonne est absente, et TOUS les joueurs seraient
  //     détournés vers un écran qui ne peut rien enregistrer.
  if (
    profile &&
    profile.legacy_full_access === false &&
    profile.starter_alliance == null
  ) {
    redirect("/onboarding/alliance");
  }

  // Le portefeuille est créé paresseusement à la première transaction
  // (adjust_wallet_balance fait un upsert) : son absence est normale pour un
  // compte neuf et vaut zéro.
  const loc = normalizeLocale(locale);
  const news: BannerNews[] = ((activeNews ?? []) as NewsItem[]).map((n) => {
    const { title, teaser } = resolveNewsLocale(n, loc);
    return { id: n.id, slug: n.slug, title, teaser, imageUrl: n.image_url };
  });

  return (
    <MainMenu
      username={profile?.username ?? "Player"}
      goldBalance={wallet?.balance ?? 0}
      goldDebt={wallet?.gold_debt ?? 0}
      news={news}
      imageJouer={visuelJouer?.fr || undefined}
      affiches={choisirAffiches(
        illustrations ?? [],
        (f) => !!ALLIANCES[f] && ALLIANCES[f].alignment !== "spéciale",
        jourCourant(),
        5,
      )}
    />
  );
}
