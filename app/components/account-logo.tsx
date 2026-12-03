export default function AccountLogo({ name }: { name: string }) {
  const styles: Record<string, string> = {
    Nubank: "bg-[#820AD1] text-white",
    Inter: "bg-[#FF7A00] text-white",
    Caixa: "bg-[#075CA8] text-white",
  };

  const initials: Record<string, string> = {
    Nubank: "nu",
    Inter: "in",
    Caixa: "cx",
  };

  return (
    <div
      className={`flex h-12 w-12 items-center justify-center rounded-2xl text-lg font-bold shadow-sm ${
        styles[name] || "bg-slate-200 text-slate-600"
      }`}
    >
      {initials[name] || name.slice(0, 2).toLowerCase()}
    </div>
  );
}
