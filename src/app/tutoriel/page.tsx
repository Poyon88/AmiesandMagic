import { createClient } from "@/lib/supabase/server";
import { redirect } from "next/navigation";
import TutorialView, { type FactionVisual } from "@/components/tutorial/TutorialView";
import { fetchAllRows } from "@/lib/supabase/fetchAllRows";

type CarteVitrine = {
  id: number;
  name: string;
  faction: string | null;
  alliance: string | null;
  rarity: string | null;
  image_url: string | null;
};

export const metadata = { title: "Comment jouer | Armies of Legends" };

/** Ordre de préférence pour choisir la carte VITRINE d'une faction : on montre ce
 *  que l'alliance a de plus marquant. À rareté égale, le plus petit id gagne —
 *  la vitrine reste donc stable d'un rendu à l'autre, au lieu de changer au gré
 *  de l'ordre renvoyé par la base. */
const RARETE_RANG: Record<string, number> = {
  "Légendaire": 0, "Épique": 1, "Rare": 2, "Peu Commune": 3, "Commune": 4,
};

export default async function TutorielPage() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) redirect("/login");

  const [{ data: profile }, { data: wallet }, { data: illustrees }, { data: etapes }] = await Promise.all([
    supabase.from("profiles").select("*").eq("id", user.id).single(),
    supabase.from("wallets").select("balance").eq("user_id", user.id).single(),
    // Vitrines de l'onglet « Alliances & factions ». On ne remonte que les colonnes
    // d'affichage : cette page illustre, elle ne joue pas.
    // Paginé : 1 711 cartes illustrées, PostgREST en rendait 1 000 — des factions
    // entiers pouvaient rester sans vitrine sans que rien ne le signale.
    fetchAllRows<CarteVitrine>(
      (from, to) =>
        supabase
          .from("cards")
          .select("id, name, faction, alliance, rarity, image_url")
          .not("image_url", "is", null)
          .order("id")
          .range(from, to),
      { label: "Lecture des cartes illustrées (tutoriel)" },
    ).then((data) => ({ data })),
    // Progression dans les leçons jouables (lecture de ses propres lignes).
    supabase.from("tutorial_progress").select("step").eq("user_id", user.id),
  ]);

  // Une vitrine par faction, plus quelques-unes par alliance (utiles aux alliances
  // sans faction, comme les Mercenaires). Une faction sans aucune carte illustrée reste
  // ABSENT de la table : l'onglet affiche alors un cadre en attente, sans casser
  // la grille — c'est le cas aujourd'hui de trois factions.
  const rang = (r?: string | null) => RARETE_RANG[r ?? "Commune"] ?? 9;
  const parFaction: Record<string, FactionVisual> = {};
  const parAlliance: Record<string, FactionVisual[]> = {};

  for (const c of illustrees ?? []) {
    const visuel: FactionVisual = {
      id: c.id, name: c.name, imageUrl: c.image_url as string, rarity: c.rarity,
    };
    if (c.faction) {
      const actuel = parFaction[c.faction];
      if (!actuel || rang(c.rarity) < rang(actuel.rarity)
        || (rang(c.rarity) === rang(actuel.rarity) && c.id < actuel.id)) {
        parFaction[c.faction] = visuel;
      }
    }
    if (c.alliance) (parAlliance[c.alliance] ??= []).push(visuel);
  }

  const vitrinesAlliance: Record<string, FactionVisual[]> = {};
  for (const [fid, liste] of Object.entries(parAlliance)) {
    vitrinesAlliance[fid] = liste
      .sort((a, b) => rang(a.rarity) - rang(b.rarity) || a.id - b.id)
      .slice(0, 3);
  }

  return (
    <TutorialView
      username={profile?.username ?? "Player"}
      goldBalance={wallet?.balance ?? 0}
      factionVisuals={parFaction}
      allianceVisuals={vitrinesAlliance}
      leconsFaites={(etapes ?? []).map((e) => e.step as string)}
    />
  );
}
