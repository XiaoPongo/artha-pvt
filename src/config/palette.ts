/**
 * Chart colours. Lime is reserved for the one thing that matters on a screen
 * (a total, a selected series); categories use quieter, distinguishable tones.
 */

export const ACCENT = "#C0FF35";
export const ACCENT_2 = "#9FE52B";
export const POSITIVE = "#8BEA61";
export const NEGATIVE = "#FF6464";
export const WARNING = "#F5C451";
export const GRID = "rgb(243_245_239/0.07)";
export const AXIS = "#6F786F";

/** Category colours, in the order categories are listed in the taxonomy. */
export const CATEGORY_COLOURS: Record<string, string> = {
  food: "#C0FF35",
  transport: "#8BEA61",
  housing: "#F5C451",
  utilities: "#7FD1C0",
  health: "#FF9F8A",
  shopping: "#C9B8FF",
  personal_care: "#F7A8D8",
  entertainment: "#8FC7FF",
  education: "#B8E986",
  travel: "#FFD28A",
  insurance: "#A2AAA0",
  family: "#F0B6B6",
  pets: "#D9C7A7",
  finance_costs: "#FF6464",
  other: "#6F786F",
  income_salary: "#8BEA61",
  income_freelance: "#7FD1C0",
  income_investment: "#8FC7FF",
  income_other: "#A2AAA0"
};

const FALLBACK = ["#C0FF35", "#8BEA61", "#F5C451", "#7FD1C0", "#C9B8FF", "#8FC7FF", "#FF9F8A", "#F7A8D8", "#A2AAA0"];

export function seriesColour(key: string, index: number): string {
  return CATEGORY_COLOURS[key] ?? FALLBACK[index % FALLBACK.length]!;
}
