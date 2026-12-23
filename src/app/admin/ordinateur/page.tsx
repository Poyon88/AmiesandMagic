import DecksOrdinateur from "@/components/admin/DecksOrdinateur";

export const metadata = { title: "Ordinateur — Admin | Armies of Legends" };

export default function OrdinateurPage() {
  return (
    <div style={{ height: "100%", overflow: "auto", background: "#f5f5f5" }}>
      <DecksOrdinateur />
    </div>
  );
}
