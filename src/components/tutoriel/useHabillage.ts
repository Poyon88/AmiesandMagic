"use client";

import { useMemo } from "react";
import { useTranslations } from "next-intl";
import { HABILLAGE, traduit } from "@/lib/tutoriel/textes";

/** Les textes d'habillage du tutoriel, dans la langue du joueur si elle est traduite. */
export function useHabillage(): Record<keyof typeof HABILLAGE, string> {
  const t = useTranslations();
  return useMemo(
    () => Object.fromEntries(Object.entries(HABILLAGE).map(([k, fr]) => [k, traduit(t, `habillage.${k}`, fr)])) as Record<keyof typeof HABILLAGE, string>,
    [t],
  );
}
