import SubscriptionManager from "@/components/admin/SubscriptionManager";

export const metadata = { title: "Abonnement — Admin | Armies of Legends" };

// L'accès admin est vérifié par src/app/admin/layout.tsx, et de nouveau par
// chaque appel à /api/admin/subscription.
export default function AbonnementAdminPage() {
  return (
    <div style={{ height: "100%", overflow: "auto", background: "#f5f5f5" }}>
      <SubscriptionManager />
    </div>
  );
}
