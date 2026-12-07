export const SOUTH_AFRICAN_BANKS = [
  "Absa Bank",
  "Access Bank South Africa",
  "African Bank",
  "Albaraka Bank",
  "Bank of China Johannesburg",
  "Bank Zero",
  "Bidvest Bank",
  "Capitec Bank",
  "Citibank South Africa",
  "Discovery Bank",
  "Finbond Mutual Bank",
  "First National Bank (FNB)",
  "FirstRand Bank",
  "Grindrod Bank",
  "Habib Overseas Bank",
  "HSBC Bank plc",
  "Investec Bank",
  "Ithala SOC Limited",
  "JPMorgan Chase Bank",
  "Mercantile Bank",
  "Nedbank",
  "Sasfin Bank",
  "Societe Generale",
  "South African Postbank",
  "Standard Bank",
  "Standard Chartered Bank",
  "State Bank of India",
  "TymeBank",
  "Ubank",
] as const;

export const SOUTH_AFRICAN_ACCOUNT_TYPES = [
  "Cheque/Current",
  "Savings",
  "Transmission",
  "Business Cheque/Current",
  "Business Savings",
  "Business Transmission",
] as const;

export type SouthAfricanBank = (typeof SOUTH_AFRICAN_BANKS)[number];
export type SouthAfricanAccountType = (typeof SOUTH_AFRICAN_ACCOUNT_TYPES)[number];
