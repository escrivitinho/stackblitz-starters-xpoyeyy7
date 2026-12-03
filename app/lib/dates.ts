/** Data local de hoje no formato AAAA-MM-DD. */
export function todayISO() {
  const now = new Date();
  const localDate = new Date(
    now.getTime() - now.getTimezoneOffset() * 60000
  );
  return localDate.toISOString().slice(0, 10);
}

/** Converte AAAA-MM-DD em DD/MM/AAAA. */
export function displayDate(date: string) {
  if (!date) return "";
  const [year, month, day] = date.split("-");
  return `${day}/${month}/${year}`;
}
