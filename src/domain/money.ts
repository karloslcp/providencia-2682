/** Integer centavos. Never use floats for money. */
export type Cents = number;

const MXN = new Intl.NumberFormat("es-MX", { style: "currency", currency: "MXN" });

/** 100000 → "$1,000.00" */
export function formatCents(cents: Cents): string {
  return MXN.format(cents / 100);
}

/** "1,000.50", "$1000.5" or "1000" → 100050 / 100000. Throws on anything else. */
export function parseCents(input: string): Cents {
  const cleaned = input.trim().replace(/^\$/, "").replace(/,/g, "");
  if (!/^\d+(\.\d{1,2})?$/.test(cleaned)) throw new Error(`Not an amount: ${input}`);
  const [whole, frac = ""] = cleaned.split(".");
  return Number(whole) * 100 + Number(frac.padEnd(2, "0"));
}

export function sum(values: Iterable<Cents>): Cents {
  let total = 0;
  for (const v of values) total += v;
  return total;
}
