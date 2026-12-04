"use client";

import { AmButton } from "@/components/ui/AmButton";
import { rouvrirBandeauDiagnostic } from "@/lib/consent/diagnostic";

// Retirer son accord doit être aussi simple que le donner : ce bouton, sur la
// page Cookies, rouvre la demande. Texte en français comme le reste des pages
// légales (cf. src/content/legal/types.ts).
export default function ModifierChoixDiagnostic() {
  return (
    <div className="mt-10">
      <AmButton variant="ghost" size="sm" onClick={rouvrirBandeauDiagnostic}>
        Modifier mon choix sur la relecture de session
      </AmButton>
    </div>
  );
}
