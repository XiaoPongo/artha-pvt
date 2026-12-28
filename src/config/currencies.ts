import type { CurrencyCode } from "@/types/finance";

export interface CurrencyInfo {
  code: CurrencyCode;
  symbol: string;
  minorDigits: number;
  label: string;
}

export const CURRENCIES: Record<CurrencyCode, CurrencyInfo> = {
  INR: { code: "INR", symbol: "₹", minorDigits: 2, label: "Indian Rupee" },
  USD: { code: "USD", symbol: "$", minorDigits: 2, label: "US Dollar" },
  EUR: { code: "EUR", symbol: "€", minorDigits: 2, label: "Euro" },
  GBP: { code: "GBP", symbol: "£", minorDigits: 2, label: "Pound Sterling" },
  AED: { code: "AED", symbol: "AED ", minorDigits: 2, label: "UAE Dirham" },
  SGD: { code: "SGD", symbol: "S$", minorDigits: 2, label: "Singapore Dollar" },
  AUD: { code: "AUD", symbol: "A$", minorDigits: 2, label: "Australian Dollar" },
  CAD: { code: "CAD", symbol: "C$", minorDigits: 2, label: "Canadian Dollar" },
  JPY: { code: "JPY", symbol: "¥", minorDigits: 0, label: "Japanese Yen" }
};

export const DEFAULT_CURRENCY: CurrencyCode = "INR";

export interface CountryProfile {
  code: string;
  label: string;
  currency: CurrencyCode;
  locale: string;
  fyStartMonth: number;
}

export const COUNTRIES: CountryProfile[] = [
  { code: "IN", label: "India", currency: "INR", locale: "en-IN", fyStartMonth: 4 },
  { code: "US", label: "United States", currency: "USD", locale: "en-US", fyStartMonth: 1 },
  { code: "GB", label: "United Kingdom", currency: "GBP", locale: "en-GB", fyStartMonth: 4 },
  { code: "AE", label: "United Arab Emirates", currency: "AED", locale: "en-AE", fyStartMonth: 1 },
  { code: "SG", label: "Singapore", currency: "SGD", locale: "en-SG", fyStartMonth: 1 },
  { code: "AU", label: "Australia", currency: "AUD", locale: "en-AU", fyStartMonth: 7 },
  { code: "CA", label: "Canada", currency: "CAD", locale: "en-CA", fyStartMonth: 1 },
  { code: "DE", label: "Germany", currency: "EUR", locale: "de-DE", fyStartMonth: 1 },
  { code: "JP", label: "Japan", currency: "JPY", locale: "ja-JP", fyStartMonth: 4 }
];

export function currencyInfo(code: CurrencyCode): CurrencyInfo {
  return CURRENCIES[code] ?? CURRENCIES.INR;
}
