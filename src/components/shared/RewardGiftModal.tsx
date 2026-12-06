"use client";

// Le MOT de l'équipe, et la récompense qui l'accompagne.
//
// S'ouvre tout seul à l'arrivée du joueur s'il a un mot qu'il n'a pas encore
// vu, puis reste consultable depuis la cloche (qui émet `am:ouvrir-mot`). La
// récompense est déjà sur le compte : la fenêtre l'annonce, elle ne la remet
// pas. Fermer la fenêtre marque le mot comme vu.
import { useCallback, useEffect, useState } from "react";
import Image from "next/image";
import { useLocale, useTranslations } from "next-intl";
import AmPanel from "@/components/ui/AmPanel";
import { AmButton } from "@/components/ui/AmButton";
import GoldCoin from "@/components/shared/GoldCoin";
import EssenceIcon from "@/components/shared/EssenceIcon";

export const EVENEMENT_OUVRIR_MOT = "am:ouvrir-mot";

interface MotRecu {
  id: string;
  vu: boolean;
  texte: string;
  gold: number;
  essence: number;
  tickets: number;
  items: { kind: "card" | "hero" | "board" | "card_back"; id: number; name: string; image: string | null }[];
}

export default function RewardGiftModal() {
  const t = useTranslations("common");
  const locale = useLocale();
  const [file, setFile] = useState<MotRecu[]>([]);

  const lire = useCallback(async (id?: string): Promise<MotRecu[]> => {
    try {
      const res = await fetch(`/api/envois?locale=${encodeURIComponent(locale)}${id ? `&id=${encodeURIComponent(id)}` : ""}`);
      if (!res.ok) return [];
      return ((await res.json()) as { mots?: MotRecu[] }).mots ?? [];
    } catch {
      return [];
    }
  }, [locale]);

  // À l'arrivée : les mots non vus.
  useEffect(() => {
    let actif = true;
    lire().then((mots) => { if (actif && mots.length > 0) setFile(mots); });
    return () => { actif = false; };
  }, [lire]);

  // Depuis la cloche : un mot précis, vu ou non.
  useEffect(() => {
    function ouvrir(e: Event) {
      const id = (e as CustomEvent<string>).detail;
      if (typeof id === "string") void lire(id).then((mots) => { if (mots.length > 0) setFile(mots); });
    }
    window.addEventListener(EVENEMENT_OUVRIR_MOT, ouvrir);
    return () => window.removeEventListener(EVENEMENT_OUVRIR_MOT, ouvrir);
  }, [lire]);

  const mot = file[0];

  const fermer = useCallback(() => {
    if (!mot) return;
    if (!mot.vu) {
      void fetch("/api/envois", {
        method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id: mot.id }),
      }).catch(() => {});
    }
    setFile((f) => f.slice(1));
  }, [mot]);

  useEffect(() => {
    if (!mot) return;
    const touche = (e: KeyboardEvent) => { if (e.key === "Escape") fermer(); };
    window.addEventListener("keydown", touche);
    return () => window.removeEventListener("keydown", touche);
  }, [mot, fermer]);

  if (!mot) return null;
  const aRecu = mot.gold > 0 || mot.essence > 0 || mot.tickets > 0 || mot.items.length > 0;

  return (
    <div
      className="fixed inset-0 z-[200] grid place-items-center overflow-y-auto bg-black/75 p-4"
      role="dialog" aria-modal="true" aria-labelledby="mot-titre"
      onClick={fermer}
    >
      <AmPanel corners className="w-full max-w-lg p-6 md:p-8">
        <div onClick={(e) => e.stopPropagation()}>
          <h2 id="mot-titre" className="text-center font-display text-xl font-bold text-am-ink">{t("gift_title")}</h2>

          {aRecu && (
            <div className="mt-5 rounded-lg border border-am-gold/25 bg-am-bg-2 p-4">
              <p className="text-center text-xs uppercase tracking-[0.18em] text-am-ink-3">{t("gift_received")}</p>
              <div className="mt-3 flex flex-wrap items-center justify-center gap-x-6 gap-y-2 text-lg font-bold text-am-ink">
                {mot.gold > 0 && <span className="inline-flex items-center gap-2"><GoldCoin size={20} />{mot.gold}</span>}
                {mot.essence > 0 && <span className="inline-flex items-center gap-2"><EssenceIcon size={20} />{mot.essence}</span>}
                {mot.tickets > 0 && <span>{t("gift_tickets", { count: mot.tickets })}</span>}
              </div>
              {mot.items.length > 0 && (
                <ul className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3">
                  {mot.items.map((o) => (
                    <li key={`${o.kind}:${o.id}`} className="flex flex-col items-center gap-2 text-center">
                      <div className="relative aspect-[4/3] w-full overflow-hidden rounded-md border border-am-gold/25 bg-am-bg-1">
                        {o.image && <Image src={o.image} alt="" fill unoptimized sizes="160px" className="object-cover" />}
                      </div>
                      <span className="text-[11px] uppercase tracking-[0.14em] text-am-ink-3">{t(`gift_kind_${o.kind}`)}</span>
                      <span className="text-sm font-semibold text-am-ink">{o.name}</span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}

          {mot.texte && (
            <p className="mt-5 whitespace-pre-line text-[15px] leading-relaxed text-am-ink" dir="auto">{mot.texte}</p>
          )}
          <p className="mt-4 text-right text-sm italic text-am-ink-3">{t("gift_signature")}</p>

          <div className="mt-6 flex justify-center">
            <AmButton onClick={fermer}>{file.length > 1 ? t("gift_next") : t("gift_close")}</AmButton>
          </div>
        </div>
      </AmPanel>
    </div>
  );
}
