const formatter = new Intl.NumberFormat("en-ZA", { style: "currency", currency: "ZAR", maximumFractionDigits: 2 });
export const zar = (cents: number) => formatter.format(cents / 100);
export const toCents = (input: string | number) => Math.round(Number(String(input).replace(",", ".")) * 100);
