import { redirect } from "next/navigation";

// Ancienne adresse du suivi d'abonnement, réuni depuis avec l'offre sur
// /abonnement. Gardée en redirection : les courriels et notifications déjà
// envoyés, ainsi que les retours de Stripe en cours, pointent encore ici.
export default async function AncienneAbonnementPage({
  searchParams,
}: {
  searchParams: Promise<{ bienvenue?: string }>;
}) {
  redirect((await searchParams).bienvenue === "1" ? "/abonnement?bienvenue=1" : "/abonnement");
}
