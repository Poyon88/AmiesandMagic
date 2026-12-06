// Appel à Claude pour les envois : sortie JSON contrainte par schéma.
// Même forme d'appel que src/lib/feedback/agent.ts (fetch direct, pas de SDK
// dans ce dépôt).

const MODEL = "claude-sonnet-5-5";

export async function appelerClaudeJson(opts: {
  consignes: string;
  demande: string;
  schema: unknown;
  maxTokens?: number;
  effort?: "low" | "medium";
}): Promise<unknown> {
  const apiKey = process.env.ANTHROPIC_API_KEY;
  if (!apiKey) throw new Error("ANTHROPIC_API_KEY non configurée");

  let derniere = "Erreur inconnue";
  for (let essai = 0; essai < 3; essai++) {
    const res = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-api-key": apiKey,
        "anthropic-version": "2023-06-01",
        "anthropic-beta": "server-side-fallback-2026-07-01",
      },
      body: JSON.stringify({
        model: MODEL,
        max_tokens: opts.maxTokens ?? 4000,
        output_config: { effort: opts.effort ?? "low", format: { type: "json_schema", schema: opts.schema } },
        fallbacks: "default",
        system: [{ type: "text", text: opts.consignes, cache_control: { type: "ephemeral" } }],
        messages: [{ role: "user", content: opts.demande }],
      }),
    });
    const data = await res.json().catch(() => null);
    if (res.status === 529 || res.status === 429 || res.status >= 500 || data?.error?.type === "overloaded_error") {
      derniere = `API indisponible (${res.status})`;
      await new Promise((r) => setTimeout(r, 2000 * (essai + 1)));
      continue;
    }
    if (!res.ok) throw new Error(data?.error?.message ?? `Erreur ${res.status}`);
    if (data?.stop_reason === "refusal") throw new Error("Demande refusée par le modèle");
    if (data?.stop_reason === "max_tokens") throw new Error("Réponse tronquée");
    const texte: string = (data?.content ?? [])
      .filter((c: { type: string }) => c.type === "text")
      .map((c: { text: string }) => c.text)
      .join("");
    const debut = texte.indexOf("{");
    const fin = texte.lastIndexOf("}");
    if (debut < 0 || fin < debut) { derniere = "Réponse illisible"; continue; }
    try {
      return JSON.parse(texte.slice(debut, fin + 1));
    } catch {
      derniere = "Réponse illisible";
    }
  }
  throw new Error(derniere);
}
