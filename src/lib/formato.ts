const FMT_MONEDA = new Intl.NumberFormat("es-ES", {
  style: "currency",
  currency: "EUR",
  maximumFractionDigits: 2,
});

const FMT_MONEDA_COMPACTA = new Intl.NumberFormat("es-ES", {
  style: "currency",
  currency: "EUR",
  notation: "compact",
  maximumFractionDigits: 1,
});

const FMT_NUMERO = new Intl.NumberFormat("es-ES");

export const euros = (n: number) => FMT_MONEDA.format(n);
export const eurosCompacto = (n: number) => FMT_MONEDA_COMPACTA.format(n);
export const numero = (n: number) => FMT_NUMERO.format(n);

export function fechaCorta(iso: string): string {
  const [a, m, d] = iso.split("-");
  return `${d}/${m}/${a.slice(2)}`;
}

export function fechaLarga(iso: string): string {
  const d = new Date(iso + "T00:00:00");
  return d.toLocaleDateString("es-ES", { day: "numeric", month: "long", year: "numeric" });
}

/** Etiqueta corta y estable para un identificador de categoría. */
export function etiquetaCategoria(c: string): string {
  return c.replace(/_/g, " ").replace(/\b\w/g, (l) => l.toUpperCase());
}
