import EnvoisManager from "@/components/admin/EnvoisManager";

export const metadata = { title: "Envois — Admin | Armies of Legends" };

// L'accès admin est vérifié par src/app/admin/layout.tsx, et de nouveau par
// chaque appel à /api/admin/envois.
export default function EnvoisAdminPage() {
  return (
    <div style={{ height: "100%", overflow: "auto", background: "#f5f5f5" }}>
      <EnvoisManager />
    </div>
  );
}
