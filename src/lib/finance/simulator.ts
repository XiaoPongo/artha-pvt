/**
 * Financial simulator.
 *
 * Deterministic arithmetic for "what if" questions: how savings grow, when a
 * goal is reached, how long an emergency fund lasts, whether a purchase is
 * affordable, and what a loan costs. The results are hypothetical and depend
 * entirely on the assumptions typed in; the UI labels every output as such.
 * Nothing here reads or writes the ledger.
 *
 * Failure policy: inputs are validated before anything is calculated. Every
 * intermediate monetary value must stay a safe integer; a scenario that
 * cannot be represented exactly throws {@link SimulationError} instead of
 * returning Infinity, NaN, a silently truncated value or a clamped one. The
 * UI catches this error and shows a plain-language explanation.
 */

/** Raised when a scenario is unusable (invalid input) or exceeds the safe-integer money range. */
export class SimulationError extends Error {
  readonly reason: "invalid_input" | "range";
  constructor(message: string, reason: "invalid_input" | "range" = "invalid_input") {
    super(message);
    this.name = "SimulationError";
    this.reason = reason;
  }
}

/** Inputs are whole minor units; a monetary value outside 2^53 cannot be exact. */
function requireMinor(name: string, value: number, opts: { allowZero?: boolean } = {}): void {
  const min = opts.allowZero ? 0 : 1;
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < min) {
    throw new SimulationError(`${name} must be a whole amount${opts.allowZero ? " (zero is fine)" : " above zero"}`);
  }
}

/** Rates must be finite and within a range where compounding stays meaningful. */
function requireRate(name: string, rate: number): void {
  if (typeof rate !== "number" || !Number.isFinite(rate) || rate <= -1 || Math.abs(rate) > 1e4) {
    throw new SimulationError(`${name} must be a percentage between -100% and 1,000,000% a year`);
  }
}

/** Round to the nearest integer and refuse anything outside the safe range. */
function safeRound(value: number, what: string): number {
  const rounded = value >= 0 ? Math.round(value) : -Math.round(-value);
  if (!Number.isSafeInteger(rounded)) throw new SimulationError(`${what} grew beyond the largest amount ARTHA can show exactly`, "range");
  return rounded;
}

function checkedAdd(a: number, b: number, what: string): number {
  const result = a + b;
  if (!Number.isSafeInteger(result)) throw new SimulationError(`${what} grew beyond the largest amount ARTHA can show exactly`, "range");
  return result;
}

function checkedSub(a: number, b: number, what: string): number {
  const result = a - b;
  if (!Number.isSafeInteger(result)) throw new SimulationError(`${what} went beyond the largest amount ARTHA can show exactly`, "range");
  return result;
}

export interface ProjectionInput {
  startMinor: number;
  monthlyContributionMinor: number;
  /** For example 0.11 for 11% a year. */
  annualReturnRate: number;
  years: number;
  /** Used to show results in today's money. */
  annualInflationRate: number;
}

export interface ProjectionPoint {
  year: number;
  balanceMinor: number;
  /** Balance in today's purchasing power. */
  realBalanceMinor: number;
  contributedMinor: number;
  growthMinor: number;
}

export interface Projection {
  points: ProjectionPoint[];
  finalMinor: number;
  finalRealMinor: number;
  totalContributedMinor: number;
  totalGrowthMinor: number;
}

/** Validated projection inputs; throws {@link SimulationError} before any arithmetic runs. */
export function assertProjectionInput(input: ProjectionInput): void {
  requireMinor("Starting amount", input.startMinor, { allowZero: true });
  requireMinor("Monthly contribution", input.monthlyContributionMinor, { allowZero: true });
  requireRate("Yearly return", input.annualReturnRate);
  requireRate("Inflation", input.annualInflationRate);
  if (typeof input.years !== "number" || !Number.isSafeInteger(input.years) || input.years < 1 || input.years > 100) {
    throw new SimulationError("Years must be between 1 and 100");
  }
}

function monthlyRate(annualRate: number): number {
  return Math.pow(1 + annualRate, 1 / 12) - 1;
}

/** Monthly compounding with a contribution at the end of each month. */
export function projectWealth(input: ProjectionInput): Projection {
  assertProjectionInput(input);
  const r = monthlyRate(input.annualReturnRate);
  const inflation = monthlyRate(input.annualInflationRate);
  const points: ProjectionPoint[] = [];
  let balance = input.startMinor;
  let contributed = 0;
  for (let year = 1; year <= input.years; year += 1) {
    for (let month = 1; month <= 12; month += 1) {
      balance = checkedAdd(safeRound(balance * (1 + r), "The projected balance"), input.monthlyContributionMinor, "The projected balance");
      contributed = checkedAdd(contributed, input.monthlyContributionMinor, "Total contributed");
    }
    const contributedTotal = checkedAdd(contributed, input.startMinor, "Total contributed");
    points.push({
      year,
      balanceMinor: balance,
      realBalanceMinor: safeRound(balance / Math.pow(1 + inflation, year * 12), "The inflation-adjusted balance"),
      contributedMinor: contributedTotal,
      growthMinor: checkedSub(balance, contributedTotal, "Growth")
    });
  }
  const last = points[points.length - 1]!;
  return {
    points,
    finalMinor: last.balanceMinor,
    finalRealMinor: last.realBalanceMinor,
    totalContributedMinor: last.contributedMinor,
    totalGrowthMinor: last.growthMinor
  };
}

export interface GoalEstimate {
  months: number | null;
  /** Month key (`YYYY-MM`) of completion, or null when the goal is never reached. */
  estimatedMonth: string | null;
}

/** Number of monthly contributions needed to reach a target at a given return. */
export function monthsToTarget(targetMinor: number, savedMinor: number, monthlyMinor: number, annualReturnRate: number, maxMonths = 600): number | null {
  requireMinor("Goal amount", targetMinor, { allowZero: true });
  requireMinor("Already saved", savedMinor, { allowZero: true });
  requireMinor("Monthly saving", monthlyMinor, { allowZero: true });
  requireRate("Yearly return", annualReturnRate);
  if (savedMinor >= targetMinor) return 0;
  if (monthlyMinor <= 0) return null;
  const r = monthlyRate(annualReturnRate);
  let balance = savedMinor;
  for (let month = 1; month <= maxMonths; month += 1) {
    balance = checkedAdd(safeRound(balance * (1 + r), "The projected balance"), monthlyMinor, "The projected balance");
    if (balance >= targetMinor) return month;
  }
  return null;
}

export function addMonthsToKey(monthKey: string, months: number): string {
  const [y, m] = monthKey.split("-").map(Number) as [number, number];
  const total = y * 12 + (m - 1) + months;
  return `${Math.floor(total / 12)}-${String((total % 12) + 1).padStart(2, "0")}`;
}

/** How many months the current liquid money covers at a given monthly essential spend. */
export function emergencyRunwayMonths(liquidMinor: number, monthlyEssentialMinor: number): number | null {
  requireMinor("Liquid balance", liquidMinor, { allowZero: true });
  requireMinor("Essential spending", monthlyEssentialMinor, { allowZero: true });
  if (monthlyEssentialMinor <= 0) return null;
  return Math.round((liquidMinor / monthlyEssentialMinor) * 10) / 10;
}

export interface Affordability {
  /** Liquid money left after the purchase. */
  leftAfterMinor: number;
  /** True when buying keeps at least the emergency buffer untouched. */
  affordableNow: boolean;
  shortfallMinor: number;
  /** Months of saving needed before the purchase keeps the buffer intact. */
  monthsToSave: number | null;
}

export function affordOneTime(priceMinor: number, liquidMinor: number, emergencyBufferMinor: number, monthlySavingsMinor: number): Affordability {
  requireMinor("Purchase price", priceMinor, { allowZero: true });
  requireMinor("Liquid balance", liquidMinor, { allowZero: true });
  requireMinor("Emergency buffer", emergencyBufferMinor, { allowZero: true });
  requireMinor("Monthly savings", monthlySavingsMinor, { allowZero: true });
  const leftAfterMinor = checkedSub(liquidMinor, priceMinor, "What is left after buying");
  const shortfallMinor = Math.max(0, checkedSub(emergencyBufferMinor, leftAfterMinor, "The shortfall"));
  const monthsToSave =
    shortfallMinor === 0
      ? 0
      : monthlySavingsMinor > 0
        ? (() => {
            const months = Math.ceil(shortfallMinor / monthlySavingsMinor);
            if (!Number.isSafeInteger(months)) throw new SimulationError("Saving up would take more months than ARTHA can show", "range");
            return months;
          })()
        : null;
  return {
    leftAfterMinor,
    affordableNow: shortfallMinor === 0,
    shortfallMinor,
    monthsToSave
  };
}

export interface LoanInput {
  principalMinor: number;
  annualRatePercent: number;
  months: number;
}

export interface LoanResult {
  emiMinor: number;
  totalInterestMinor: number;
  totalPayableMinor: number;
  /** Outstanding principal at the end of each year. */
  yearlyOutstandingMinor: number[];
}

/** A loan scenario that makes no sense at all (no principal, no term, fractional months) returns null. */
function invalidLoanInput(input: LoanInput): boolean {
  return (
    !Number.isSafeInteger(input.principalMinor) ||
    input.principalMinor <= 0 ||
    !Number.isSafeInteger(input.months) ||
    input.months <= 0 ||
    input.months > 1200 ||
    typeof input.annualRatePercent !== "number" ||
    !Number.isFinite(input.annualRatePercent) ||
    input.annualRatePercent < 0 ||
    input.annualRatePercent > 1e4
  );
}

/**
 * Reducing-balance EMI, rounded up to whole minor units. Returns null for a
 * structurally invalid scenario; throws {@link SimulationError} (reason
 * "range") when the EMI, the interest or the total payable cannot be
 * represented exactly.
 */
export function loanEmi(input: LoanInput): LoanResult | null {
  if (invalidLoanInput(input)) return null;
  const r = input.annualRatePercent / 100 / 12;
  let emi: number;
  if (r === 0) emi = Math.ceil(input.principalMinor / input.months);
  else {
    const growth = Math.pow(1 + r, input.months);
    if (!Number.isFinite(growth)) throw new SimulationError("This interest rate and term compound beyond what the simulator can show", "range");
    emi = Math.ceil((input.principalMinor * r * growth) / (growth - 1));
  }
  if (!Number.isSafeInteger(emi) || emi <= 0) throw new SimulationError("The monthly instalment is beyond the largest amount ARTHA can show exactly", "range");
  let outstanding = input.principalMinor;
  let interest = 0;
  const yearlyOutstandingMinor: number[] = [];
  for (let month = 1; month <= input.months; month += 1) {
    const monthInterest = safeRound(outstanding * r, "The interest");
    // The instalment must at least cover the interest; rounding up the EMI
    // guarantees it, and clamping at zero keeps the schedule monotonic.
    const principalPart = Math.max(0, Math.min(outstanding, checkedSub(emi, monthInterest, "The principal part")));
    outstanding = checkedSub(outstanding, principalPart, "The outstanding loan");
    interest = checkedAdd(interest, monthInterest, "The total interest");
    if (month % 12 === 0) yearlyOutstandingMinor.push(outstanding);
  }
  if (yearlyOutstandingMinor.length === 0 || yearlyOutstandingMinor[yearlyOutstandingMinor.length - 1] !== 0) {
    if (input.months % 12 !== 0) yearlyOutstandingMinor.push(outstanding);
  }
  return { emiMinor: emi, totalInterestMinor: interest, totalPayableMinor: checkedAdd(input.principalMinor, interest, "The total repayment"), yearlyOutstandingMinor };
}
