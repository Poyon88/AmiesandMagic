import Link from "next/link";
import { redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { createClient } from "@/lib/supabase/server";
import { LECONS } from "@/lib/tutoriel/lecons";
import { MENTORS, estAllianceDeLecon } from "@/lib/tutoriel/mentors";
import { ESSENCE_TUTORIEL_TOTAL } from "@/lib/tutoriel/sommaire";
import { avec, traduit } from "@/lib/tutoriel/textes";

export const metadata = { title: "Premiers pas | Armies of Legends" };

const TEXTES = {
  titre: "Ton armée t'attend",
  invitation: "Je suis {mentor}. Avant ta première bataille, laisse-moi te montrer comment on mène une armée : quelques parties courtes, à ton rythme.",
  recompense: "Le tutoriel entier rapporte {n} essence, de quoi forger une carte.",
  commencer: "Commencer la première leçon",
  plusTard: "Plus tard",
  retrouver: "Tu retrouveras les leçons à tout moment dans « Comment jouer ».",
} as const;

/** Proposé UNE fois, à la fin de l'inscription : le choix d'alliance y mène.
 *  Rien n'oblige à suivre le tutoriel. */
export default async function BienvenuePage() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect("/login");
  const { data: profil } = await supabase.from("profiles").select("starter_alliance").eq("id", user.id).single();
  const alliance = profil?.starter_alliance;
  if (!estAllianceDeLecon(alliance)) redirect("/tutoriel");

  const { data: heros } = await supabase.from("heroes").select("name, thumbnail_url").eq("id", MENTORS[alliance].heroId).maybeSingle();
  const t = await getTranslations();
  const dire = (k: keyof typeof TEXTES) => traduit(t, `bienvenue.${k}`, TEXTES[k]);

  return (
    <main className="flex min-h-screen items-center justify-center bg-am-bg-0 px-4 py-12 text-am-ink">
      <div className="am-glass w-full max-w-xl rounded-xl px-6 py-9 text-center">
        <div className="mx-auto h-28 w-28 overflow-hidden rounded-full border-2 border-am-gold">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          {heros?.thumbnail_url && <img src={heros.thumbnail_url as string} alt="" className="h-full w-full object-cover" />}
        </div>
        <h1 className="mt-5 text-2xl font-bold tracking-wide text-am-gold-bright md:text-3xl" style={{ fontFamily: "var(--font-cinzel), 'Cinzel', serif" }}>{dire("titre")}</h1>
        <p className="mt-4 text-[17px] leading-relaxed">{avec(dire("invitation"), { mentor: (heros?.name as string | undefined) ?? "" })}</p>
        <p className="mt-3 text-sm text-am-ink/70">{avec(dire("recompense"), { n: ESSENCE_TUTORIEL_TOTAL })}</p>
        <div className="mt-7 flex flex-wrap justify-center gap-3">
          <Link href="/" className="am-btn am-btn-ghost px-5 py-2.5 text-sm">{dire("plusTard")}</Link>
          <Link href={`/tutoriel/lecon/${LECONS[0].id}`} className="am-btn am-btn-gold px-5 py-2.5 text-sm">{dire("commencer")}</Link>
        </div>
        <p className="mt-5 text-xs text-am-ink/50">{dire("retrouver")}</p>
      </div>
    </main>
  );
}
