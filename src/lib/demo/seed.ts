/**
 * Removable demo ledger.
 *
 * Everything the demo writes is marked: transactions are created with
 * `source: "demo"` and every row has an id that starts with `demo-`. That lets
 * `removeDemoData` take the demo out again without touching what the user
 * entered. The data is generated relative to today, so bills, budgets and
 * goals always look current, and it is deterministic: the same day always
 * produces the same ledger.
 */
import type { Account, Bill, BillPayment, Budget, Goal, RecurringSeries, Transaction, TxType, ValuationEntry } from "@/types/finance";
import { accountInputSchema, billInputSchema, budgetInputSchema, goalInputSchema, recurringInputSchema, transactionInputSchema } from "@/lib/validation/schemas";
import { normaliseAccount, normaliseBill, normaliseBudget, normaliseGoal, normaliseRecurring } from "@/lib/finance/repos";
import { toTransaction } from "@/lib/transactions/service";
import { occurrences } from "@/lib/finance/bills";
import { getDb, getMeta, setMeta } from "@/lib/db/schema";
import { applyCountryProfile, updateSettings } from "@/lib/db/settings";
import { addDays, addMonths, clampDay, daysInMonth, fromDateKey, monthKeyOf, todayKey } from "@/lib/utils/date";

export const DEMO_PREFIX = "demo-";
/** Full months before the current one. */
export const FULL_MONTHS = 6;

export const DEMO_PERSON = { name: "Meera", city: "Bengaluru", employer: "Brightwave Labs" };

const CURRENCY = "INR" as const;
const rs = (rupees: number): number => Math.round(rupees * 100);

export const DEMO_ACCOUNT = {
  cash: "demo-acct-cash",
  bank: "demo-acct-hdfc",
  card: "demo-acct-sbi-card",
  wallet: "demo-acct-paytm",
  invest: "demo-acct-groww",
  fd: "demo-acct-fd",
  loan: "demo-acct-car-loan"
} as const;

export const DEMO_GOAL = { emergency: "demo-goal-emergency", japan: "demo-goal-japan", laptop: "demo-goal-laptop" } as const;

export const DEMO_BILL = {
  rent: "demo-bill-rent",
  emi: "demo-bill-emi",
  card: "demo-bill-card",
  power: "demo-bill-power",
  broadband: "demo-bill-broadband",
  mobile: "demo-bill-mobile",
  netflix: "demo-bill-netflix",
  spotify: "demo-bill-spotify",
  gym: "demo-bill-gym",
  society: "demo-bill-society",
  health: "demo-bill-health-insurance",
  car: "demo-bill-car-insurance"
} as const;

export const DEMO_SERIES = { sip: "demo-series-sip" } as const;

export function isDemoId(id: string | null | undefined): boolean {
  return typeof id === "string" && id.startsWith(DEMO_PREFIX);
}

/* ------------------------------------------------------------------ */
/* Generation                                                          */
/* ------------------------------------------------------------------ */

export interface DemoLedger {
  accounts: Account[];
  valuations: ValuationEntry[];
  transactions: Transaction[];
  budgets: Budget[];
  goals: Goal[];
  bills: Bill[];
  payments: BillPayment[];
  recurring: RecurringSeries[];
}

/** Everything a transaction needs except the demo markers and its id. */
type Row = Omit<Transaction, "id" | "createdAt" | "updatedAt" | "currency" | "source" | "importId">;

/** Small deterministic generator: the same month always yields the same amounts. */
function generator(seed: number): () => number {
  let state = seed | 0;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function seedOf(text: string): number {
  let hash = 2166136261;
  for (let index = 0; index < text.length; index += 1) hash = Math.imul(hash ^ text.charCodeAt(index), 16777619);
  return hash >>> 0;
}

class Rows {
  list: Transaction[] = [];
  private seq = 0;

  add(row: Row): string {
    this.seq += 1;
    const id = `${DEMO_PREFIX}tx-${String(this.seq).padStart(4, "0")}`;
    const parsed = transactionInputSchema.parse({ ...row, id, currency: CURRENCY, source: "demo", importId: DEMO_PREFIX.slice(0, -1) });
    this.list.push(toTransaction(parsed, id, this.seq));
    return id;
  }
}

const rupeesBetween = (rng: () => number, min: number, max: number): number => rs(min + Math.floor(rng() * (max - min + 1)));
const pick = <T,>(rng: () => number, items: readonly T[]): T => items[Math.floor(rng() * items.length)]!;

/** Electricity is higher in the Bengaluru summer (March to June). */
function powerBill(month: number): number {
  const base = month >= 3 && month <= 6 ? 2100 : month >= 7 && month <= 9 ? 1600 : 1150;
  const wobble = Math.floor((seedOf(`power-${month}`) % 41) - 20) * 10;
  return rs(base + wobble);
}

export function buildDemoLedger(today = todayKey()): DemoLedger {
  const stamp = fromDateKey(today).getTime();
  /** Normalisers stamp rows with the wall clock; the demo uses one fixed stamp so it is reproducible. */
  const stamped = <T extends { createdAt: number; updatedAt: number }>(row: T): T => ({ ...row, createdAt: stamp, updatedAt: stamp });
  const current = monthKeyOf(today);
  const months: string[] = [];
  for (let index = 0; index <= FULL_MONTHS; index += 1) months.push(addMonths(current, index - FULL_MONTHS));
  const windowStart = `${months[0]!}-01`;
  const firstOfMonth = (delta: number): string => `${addMonths(current, delta)}-01`;

  /* ---- accounts and goals come first: transactions refer to them ---- */
  const account = (id: string, name: string, type: Account["type"], openingMinor: number, extra: Partial<Account> = {}): Account =>
    stamped(
      normaliseAccount(
        accountInputSchema.parse({
          id,
          name,
          type,
          currency: CURRENCY,
          openingMinor,
          creditLimitMinor: extra.creditLimitMinor ?? null,
          institution: extra.institution ?? null,
          billingDay: extra.billingDay ?? null,
          note: extra.note ?? null,
          includeInNetWorth: extra.includeInNetWorth ?? true,
          archived: false,
          valuationMode: extra.valuationMode ?? "ledger"
        }),
        id,
        null
      )
    );

  const accounts: Account[] = [
    account(DEMO_ACCOUNT.bank, "HDFC Savings", "savings", rs(48200), { institution: "HDFC Bank", note: "Salary account" }),
    account(DEMO_ACCOUNT.cash, "Cash", "cash", rs(2000)),
    account(DEMO_ACCOUNT.card, "SBI Credit Card", "credit_card", rs(18640), { institution: "SBI Card", creditLimitMinor: rs(300000), billingDay: 2, note: "Cashback card" }),
    account(DEMO_ACCOUNT.wallet, "Paytm Wallet", "wallet", rs(1450), { institution: "Paytm" }),
    account(DEMO_ACCOUNT.invest, "Groww Portfolio", "investment", rs(165000), { institution: "Groww" }),
    account(DEMO_ACCOUNT.fd, "HDFC Fixed Deposit", "fixed_deposit", rs(300000), { institution: "HDFC Bank", valuationMode: "manual", note: "Matures in 2028" }),
    account(DEMO_ACCOUNT.loan, "Car Loan", "loan", rs(486000), { institution: "HDFC Bank", note: "Remaining principal at the start" })
  ];

  const goals: Goal[] = [
    { id: DEMO_GOAL.emergency, name: "Emergency fund", kind: "emergency_fund", targetMinor: rs(150000), targetDate: firstOfMonth(14), note: "Six months of essential expenses." },
    { id: DEMO_GOAL.japan, name: "Japan trip", kind: "travel", targetMinor: rs(180000), targetDate: firstOfMonth(10), note: "Two weeks in spring, flights and stay included." },
    { id: DEMO_GOAL.laptop, name: "New laptop", kind: "electronics", targetMinor: rs(45000), targetDate: firstOfMonth(5), note: null }
  ].map((goal) =>
    stamped(
      normaliseGoal(
        goalInputSchema.parse({ ...goal, currency: CURRENCY, accountId: null, archived: false }),
        goal.id,
        null
      )
    )
  );

  const startDay = `${months[0]!}-01`;
  const bill = (id: string, name: string, kind: Bill["kind"], amountMinor: number, frequency: Bill["frequency"], schedule: Partial<Bill>, categoryId: string | null, accountId: string): Bill =>
    stamped(
      normaliseBill(
      billInputSchema.parse({
        id,
        name,
        kind,
        amountMinor,
        currency: CURRENCY,
        frequency,
        interval: 1,
        dueDay: schedule.dueDay ?? null,
        dueMonth: schedule.dueMonth ?? null,
        weekday: null,
        startDate: startDay,
        endDate: null,
        categoryId,
        accountId,
        active: true,
        note: null
      }),
      id,
      null
      )
    );

  // Yearly premiums fall inside the demo window so their history shows up.
  const healthMonth = Number(addMonths(current, -4).slice(5));
  const carMonth = Number(addMonths(current, -5).slice(5));

  const bills: Bill[] = [
    bill(DEMO_BILL.rent, "House rent", "rent", rs(32000), "monthly", { dueDay: 5 }, "housing", DEMO_ACCOUNT.bank),
    bill(DEMO_BILL.card, "SBI credit card bill", "credit_card", rs(11000), "monthly", { dueDay: 2 }, null, DEMO_ACCOUNT.bank),
    bill(DEMO_BILL.emi, "Car EMI", "emi", rs(12850), "monthly", { dueDay: 10 }, null, DEMO_ACCOUNT.bank),
    bill(DEMO_BILL.power, "BESCOM electricity", "utilities", rs(1600), "monthly", { dueDay: 8 }, "utilities", DEMO_ACCOUNT.bank),
    bill(DEMO_BILL.broadband, "ACT Fibernet", "internet", rs(1099), "monthly", { dueDay: 6 }, "utilities", DEMO_ACCOUNT.bank),
    bill(DEMO_BILL.mobile, "Airtel recharge", "mobile", rs(349), "monthly", { dueDay: 7 }, "utilities", DEMO_ACCOUNT.wallet),
    bill(DEMO_BILL.netflix, "Netflix", "subscription", rs(649), "monthly", { dueDay: 18 }, "entertainment", DEMO_ACCOUNT.card),
    bill(DEMO_BILL.spotify, "Spotify", "subscription", rs(119), "monthly", { dueDay: 22 }, "entertainment", DEMO_ACCOUNT.card),
    bill(DEMO_BILL.gym, "Cult.fit", "membership", rs(1499), "monthly", { dueDay: 20 }, "health", DEMO_ACCOUNT.card),
    bill(DEMO_BILL.society, "Society maintenance", "other", rs(2400), "quarterly", { dueDay: 1 }, "housing", DEMO_ACCOUNT.bank),
    bill(DEMO_BILL.health, "Health insurance", "insurance", rs(18600), "yearly", { dueMonth: healthMonth, dueDay: 20 }, "insurance", DEMO_ACCOUNT.card),
    bill(DEMO_BILL.car, "Car insurance", "insurance", rs(14200), "yearly", { dueMonth: carMonth, dueDay: 14 }, "insurance", DEMO_ACCOUNT.card)
  ];

  /* ---- transactions ---- */
  const rows = new Rows();
  const payments: BillPayment[] = [];
  const { bank, card, cash, wallet, invest, loan } = DEMO_ACCOUNT;

  const entry = (patch: Partial<Row> & Pick<Row, "amountMinor" | "type" | "date" | "description">): Row => ({
    categoryId: null,
    subcategoryId: null,
    merchant: null,
    time: null,
    accountId: bank,
    counterAccountId: null,
    direction: null,
    tags: [],
    allocation: null,
    note: null,
    parentId: null,
    seriesId: null,
    billId: null,
    goalId: null,
    dedupeKey: null,
    ...patch
  });

  const OPENING_CARD_DUES = rs(18640);

  months.forEach((monthKey, index) => {
    const [year, month] = monthKey.split("-").map(Number) as [number, number];
    const isCurrent = index === months.length - 1;
    const lastDay = isCurrent ? Number(today.slice(8)) : daysInMonth(monthKey);
    const rng = generator(seedOf(monthKey));
    const full = !isCurrent;

    /** A day in this month, or null when it falls after the data was generated. */
    const on = (day: number, jitter = 0): string | null => {
      const moved = jitter ? day + Math.round((rng() * 2 - 1) * jitter) : day;
      if (moved > lastDay) return null;
      return clampDay(year, month - 1, Math.max(1, moved));
    };
    const spend = (date: string | null, patch: Partial<Row> & Pick<Row, "amountMinor" | "description">): void => {
      if (date) rows.add(entry({ ...patch, type: "expense", date }));
    };

    /* Income */
    rows.add(entry({ type: "income", amountMinor: rs(128000), categoryId: "income_salary", merchant: DEMO_PERSON.employer, description: `Salary · ${DEMO_PERSON.employer}`, date: on(1)!, time: "09:12" }));
    if (index % 3 === 1) {
      const date = on(21, 2);
      if (date) rows.add(entry({ type: "income", amountMinor: rupeesBetween(rng, 18000, 32000), categoryId: "income_freelance", description: "Freelance · brand illustrations", date }));
    }
    if (month % 3 === 0 && full) {
      rows.add(entry({ type: "income", amountMinor: rupeesBetween(rng, 1100, 1900), categoryId: "income_investment", subcategoryId: "interest", description: "Savings account interest", date: clampDay(year, month - 1, daysInMonth(monthKey)) }));
    }

    /* Fixed commitments that are not bills */
    const topUp = on(1);
    if (index % 2 === 0 && topUp) rows.add(entry({ type: "transfer", amountMinor: rs(1500), accountId: bank, counterAccountId: wallet, description: "Wallet top-up", date: topUp }));
    const withdrawal = on(2);
    if (withdrawal) rows.add(entry({ type: "transfer", amountMinor: rs(3000), accountId: bank, counterAccountId: cash, description: "ATM withdrawal", date: withdrawal }));
    const sip = on(3);
    if (sip) rows.add(entry({ type: "transfer", amountMinor: rs(8000), accountId: bank, counterAccountId: invest, description: "Monthly SIP · Nifty index fund", date: sip, seriesId: DEMO_SERIES.sip, tags: ["recurring"] }));

    /* Goals */
    const emergency = on(12);
    if (emergency) rows.add(entry({ type: "goal_contribution", amountMinor: rs(5000), goalId: DEMO_GOAL.emergency, description: "Emergency fund", date: emergency }));
    const japan = on(15);
    if (japan) rows.add(entry({ type: "goal_contribution", amountMinor: rs(6000), goalId: DEMO_GOAL.japan, description: "Japan trip", date: japan }));
    if (index === 1) {
      const date = on(8);
      if (date) rows.add(entry({ type: "goal_contribution", amountMinor: rs(20000), goalId: DEMO_GOAL.laptop, description: "Laptop fund · top-up", date }));
    } else if (index >= 2) {
      const date = on(16);
      if (date) rows.add(entry({ type: "goal_contribution", amountMinor: rs(4000), goalId: DEMO_GOAL.laptop, description: "New laptop", date }));
    }

    /* Everyday spending */
    for (const day of [4, 11, 18, 25]) {
      const date = on(day, 1);
      const useCash = rng() < 0.15;
      const amount = rupeesBetween(rng, 1450, 2750);
      spend(date, { amountMinor: amount, categoryId: "food", subcategoryId: "groceries", merchant: pick(rng, ["DMart", "BigBasket", "Zepto", "More Supermarket", "Reliance Smart", "Srinidhi Stores"]), description: "Groceries", accountId: useCash ? cash : bank });
    }
    for (const day of [6, 13, 20, 27]) {
      const date = on(day, 1);
      const delivered = rng() < 0.45;
      const onCard = rng() < 0.5;
      const amount = rupeesBetween(rng, delivered ? 380 : 700, delivered ? 900 : 1650);
      spend(date, {
        amountMinor: amount,
        categoryId: "food",
        subcategoryId: delivered ? "food_delivery" : "dining_out",
        merchant: delivered ? pick(rng, ["Swiggy", "Zomato"]) : pick(rng, ["Third Wave Coffee", "Biryani Blues", "Meghana Foods", "Toit", "MTR", "Blue Tokai"]),
        description: delivered ? "Food delivery" : "Eating out",
        accountId: onCard ? card : bank
      });
    }
    for (const day of [9, 23]) {
      spend(on(day, 1), { amountMinor: rupeesBetween(rng, 1500, 2100), categoryId: "transport", subcategoryId: "fuel", merchant: pick(rng, ["HP Pay", "Bharat Petroleum", "Indian Oil"]), description: "Petrol" });
    }
    for (const day of [3, 8, 14, 16, 21, 26]) {
      if (rng() < 0.7) spend(on(day), { amountMinor: rupeesBetween(rng, 160, 540), categoryId: "transport", subcategoryId: "ride_hailing", merchant: pick(rng, ["Uber", "Namma Yatri"]), description: "Cab ride" });
    }
    for (const day of [10, 19]) {
      if (rng() < 0.55) {
        const date = on(day, 1);
        const amount = rupeesBetween(rng, 899, 6499);
        spend(date, {
          amountMinor: amount,
          categoryId: "shopping",
          subcategoryId: pick(rng, ["clothing", "electronics", "general"]),
          merchant: pick(rng, ["Amazon", "Myntra", "Decathlon", "Uniqlo", "Flipkart"]),
          description: "Online order",
          accountId: card
        });
      }
    }
    if (rng() < 0.5) {
      const date = on(21, 1);
      const amount = rupeesBetween(rng, 300, 1200);
      spend(date, { amountMinor: amount, categoryId: "entertainment", subcategoryId: "movies", merchant: "BookMyShow", description: "Movie tickets", accountId: card });
    }
    if (rng() < 0.6) {
      const date = on(12, 1);
      const amount = rupeesBetween(rng, 450, 1400);
      spend(date, { amountMinor: amount, categoryId: "personal_care", subcategoryId: "salon", merchant: pick(rng, ["BBlunt", "Lakmé Salon"]), description: "Haircut", accountId: card });
    }
    if (rng() < 0.4) spend(on(14), { amountMinor: rupeesBetween(rng, 280, 980), categoryId: "health", subcategoryId: "pharmacy", merchant: "Apollo Pharmacy", description: "Pharmacy" });
    spend(on(5), { amountMinor: rs(120), categoryId: "housing", subcategoryId: "home_services", description: "Ironing", accountId: cash });
    spend(on(13), { amountMinor: rs(40), categoryId: "food", subcategoryId: "dining_out", description: "Chai at the stall", accountId: cash });
    spend(on(22), { amountMinor: rupeesBetween(rng, 260, 480), categoryId: "food", subcategoryId: "groceries", merchant: "Srinidhi Stores", description: "Sabzi mandi", accountId: cash });
    spend(on(9), { amountMinor: rs(101), categoryId: "family", subcategoryId: "charity", description: "Offering at the temple", accountId: cash });
    spend(on(17), { amountMinor: rs(240), categoryId: "housing", subcategoryId: "home_services", description: "Laundry", accountId: cash });
    spend(on(26), { amountMinor: rs(60), categoryId: "food", subcategoryId: "dining_out", description: "Pani puri at the stall", accountId: cash });
    for (const day of [6, 19]) {
      spend(on(day), { amountMinor: rupeesBetween(rng, 60, 260), categoryId: "transport", subcategoryId: "ride_hailing", merchant: "Namma Yatri", description: "Auto ride", accountId: wallet });
    }

    /* Seasonal */
    if (index === 1) {
      const date = on(9)!;
      const parentId = rows.add(entry({ type: "expense", amountMinor: rs(5489), merchant: "Amazon", description: "Amazon · festive order", date, accountId: card }));
      rows.add(entry({ type: "expense", amountMinor: rs(1289), categoryId: "shopping", subcategoryId: "general", description: "Fairy lights and diyas", date, accountId: card, parentId }));
      rows.add(entry({ type: "expense", amountMinor: rs(2600), categoryId: "family", subcategoryId: "gifts", description: "Dry fruit gift boxes", date, accountId: card, parentId }));
      rows.add(entry({ type: "expense", amountMinor: rs(1600), categoryId: "housing", subcategoryId: "home_goods", description: "New bedsheets", date, accountId: card, parentId }));
    }
    if (index === 2) {
      const outbound = on(9)!;
      const stay = on(10)!;
      const home = on(12)!;
      rows.add(entry({ type: "expense", amountMinor: rs(7450), categoryId: "travel", subcategoryId: "flights", merchant: "IndiGo", description: "IndiGo · Bengaluru to Goa", date: outbound, accountId: card }));
      rows.add(entry({ type: "expense", amountMinor: rs(18450), categoryId: "travel", subcategoryId: "stay", merchant: "Taj Holiday Village", description: "Taj Holiday Village · two nights", date: stay, accountId: card }));
      rows.add(entry({ type: "expense", amountMinor: rs(6920), categoryId: "travel", subcategoryId: "flights", merchant: "IndiGo", description: "IndiGo · Goa to Bengaluru", date: home, accountId: card }));
    }
    if (month === 10 || month === 11) {
      const date = on(17, 2);
      if (date) rows.add(entry({ type: "expense", amountMinor: rs(6500), categoryId: "family", subcategoryId: "gifts", description: "Diwali gifts for the family", date }));
    }
    if (index === 3) {
      const date = on(16);
      if (date) {
        rows.add(entry({ type: "refund", amountMinor: rs(1299), merchant: "Myntra", description: "Refund · Myntra return", date, accountId: card }));
      }
    }
    if (index === 5) {
      const date = on(9);
      if (date) rows.add(entry({ type: "refund", amountMinor: rs(214), merchant: "Zepto", description: "Refund · Zepto order cancelled", date }));
    }
    if (index === 4) {
      const dinner = on(14);
      if (dinner) {
        rows.add(entry({ type: "expense", amountMinor: rs(3450), categoryId: "food", subcategoryId: "dining_out", merchant: "Toit", description: "Dinner at Toit · paid for the table", date: dinner, accountId: card }));
      }
      const paid = on(15);
      if (paid) rows.add(entry({ type: "reimbursement", amountMinor: rs(1150), merchant: "Rohan", description: "Rohan paid his share of dinner", date: paid }));
    }

    /* Investments move with the market */
    if (full) {
      const up = index % 3 !== 1;
      const date = clampDay(year, month - 1, daysInMonth(monthKey));
      rows.add(entry({ type: "adjustment", amountMinor: up ? rupeesBetween(rng, 2100, 5800) : rupeesBetween(rng, 1200, 3400), direction: up ? "in" : "out", description: up ? "Portfolio gained value" : "Portfolio lost value", date, accountId: invest }));
    }

    /* A few entries close to today so Home looks alive */
    if (isCurrent) {
      const recent = (daysAgo: number, patch: Partial<Row> & Pick<Row, "description">, amount: number): void => {
        const date = addDays(today, -daysAgo);
        if (date >= windowStart) rows.add(entry({ ...patch, type: "expense", amountMinor: rs(amount), date }));
      };
      recent(6, { categoryId: "entertainment", subcategoryId: "movies", merchant: "BookMyShow", description: "Movie tickets · paid for two", accountId: card }, 1000);
      recent(1, { categoryId: "transport", subcategoryId: "ride_hailing", merchant: "Uber", description: "Uber · office to home" }, 234);
      recent(2, { categoryId: "food", subcategoryId: "groceries", merchant: "Zepto", description: "Zepto · quick groceries" }, 612);
      recent(3, { categoryId: "food", subcategoryId: "dining_out", merchant: "Third Wave Coffee", description: "Third Wave Coffee", accountId: card }, 420);
      const returned = addDays(today, -5);
      if (returned >= windowStart) rows.add(entry({ type: "reimbursement", amountMinor: rs(500), merchant: "Ananya", description: "Ananya returned her share", date: returned }));
    }
  });

  /* ---- bills and their payments ---- */
  const SUBCATEGORY: Partial<Record<string, string>> = {
    [DEMO_BILL.power]: "electricity",
    [DEMO_BILL.broadband]: "broadband",
    [DEMO_BILL.mobile]: "mobile",
    [DEMO_BILL.netflix]: "streaming",
    [DEMO_BILL.spotify]: "streaming",
    [DEMO_BILL.gym]: "fitness",
    [DEMO_BILL.society]: "maintenance",
    [DEMO_BILL.health]: "health",
    [DEMO_BILL.car]: "vehicle"
  };
  const EMI_INTEREST = rs(2938);
  /** Net amount put on the card during a month (purchases minus refunds). */
  const cardStatement = (monthKey: string): number => {
    if (!monthKey) return OPENING_CARD_DUES;
    return rows.list
      .filter((row) => row.accountId === card && row.date.startsWith(monthKey) && !row.parentId && row.billId !== DEMO_BILL.card)
      .reduce((sum, row) => sum + (row.type === "expense" ? row.amountMinor : row.type === "refund" ? -row.amountMinor : 0), 0);
  };

  // The card bill is settled last so its statement includes every other bill paid with the card.
  const cardBillRow = bills.find((row) => row.id === DEMO_BILL.card)!;
  for (const billRow of [...bills.filter((row) => row.id !== DEMO_BILL.card), cardBillRow]) {
    for (const dueDate of occurrences(billRow, windowStart, today)) {
      const monthIndex = months.indexOf(monthKeyOf(dueDate));
      if (monthIndex < 0) continue;
      let amount = billRow.amountMinor;
      let type: TxType = "expense";
      let counterAccountId: string | null = null;
      let categoryId: string | null = billRow.categoryId;
      if (billRow.id === DEMO_BILL.card) {
        // Settles everything put on the card during the previous month.
        amount = cardStatement(months[monthIndex - 1] ?? "");
        type = "transfer";
        counterAccountId = card;
        categoryId = null;
      } else if (billRow.id === DEMO_BILL.emi) {
        type = "loan_repayment";
        counterAccountId = loan;
        categoryId = null;
      } else if (billRow.id === DEMO_BILL.power) {
        amount = powerBill(Number(dueDate.slice(5, 7)));
      }
      const transactionId = rows.add(
        entry({
          type,
          amountMinor: amount,
          categoryId,
          subcategoryId: type === "expense" ? (SUBCATEGORY[billRow.id] ?? null) : null,
          merchant: billRow.name,
          description: billRow.name,
          date: dueDate,
          accountId: billRow.accountId,
          counterAccountId,
          billId: billRow.id,
          tags: ["bill"]
        })
      );
      payments.push({ id: `${DEMO_PREFIX}pay-${billRow.id.slice(DEMO_PREFIX.length)}-${monthKeyOf(dueDate)}`, billId: billRow.id, transactionId, dueDate, paidOn: dueDate, amountMinor: amount });
      if (billRow.id === DEMO_BILL.emi) {
        rows.add(entry({ type, amountMinor: amount - EMI_INTEREST, description: "Principal", date: dueDate, accountId: bank, counterAccountId: loan, billId: billRow.id, parentId: transactionId }));
        rows.add(entry({ type, amountMinor: EMI_INTEREST, categoryId: "finance_costs", subcategoryId: "interest", description: "Interest", date: dueDate, accountId: bank, counterAccountId: loan, billId: billRow.id, parentId: transactionId }));
      }
    }
  }
  // The card bill's typical amount, for the upcoming bill card.
  const cardBill = bills.find((row) => row.id === DEMO_BILL.card)!;
  const settled = payments.filter((payment) => payment.billId === DEMO_BILL.card).map((payment) => payment.amountMinor);
  cardBill.amountMinor = settled.length ? Math.round(settled.reduce((sum, value) => sum + value, 0) / settled.length / 100) * 100 : cardBill.amountMinor;

  const transactions = rows.list
    .map((row, position) => ({ row, position }))
    .sort((a, b) => (a.row.date === b.row.date ? a.position - b.position : a.row.date < b.row.date ? -1 : 1))
    .map((item) => item.row);

  /* ---- the rest ---- */
  const valuations: ValuationEntry[] = months.slice(0, -1).map((monthKey) => {
    const [year, month] = monthKey.split("-").map(Number) as [number, number];
    const elapsed = months.indexOf(monthKey) + 1;
    return {
      id: `${DEMO_PREFIX}val-fd-${monthKey}`,
      accountId: DEMO_ACCOUNT.fd,
      date: clampDay(year, month - 1, daysInMonth(monthKey)),
      valueMinor: rs(300000 + 1625 * elapsed),
      note: "Interest accrued",
      createdAt: stamp
    };
  });

  const budget = (id: string, name: string, amountMinor: number, categoryId: string | null, rollover = false): Budget =>
    stamped(normaliseBudget(budgetInputSchema.parse({ id, name, period: "monthly", amountMinor, currency: CURRENCY, categoryId, strategy: "simple", rollover, allocations: [], active: true }), id, null));
  const budgets: Budget[] = [
    budget("demo-budget-total", "Monthly spending", rs(78000), null),
    budget("demo-budget-food", "Food", rs(12000), "food"),
    budget("demo-budget-transport", "Transport", rs(6000), "transport"),
    budget("demo-budget-shopping", "Shopping", rs(8000), "shopping", true),
    budget("demo-budget-going-out", "Going out", rs(5500), "entertainment"),
    budget("demo-budget-self-care", "Self care", rs(2000), "personal_care")
  ];

  const sipSeries = stamped(
    normaliseRecurring(
      recurringInputSchema.parse({
        id: DEMO_SERIES.sip,
        name: "Monthly SIP",
        type: "transfer",
        amountMinor: rs(8000),
        currency: CURRENCY,
        description: "Monthly SIP · Nifty index fund",
        accountId: bank,
        counterAccountId: invest,
        frequency: "monthly",
        interval: 1,
        dayOfMonth: 3,
        startDate: startDay,
        endDate: null,
        active: true
      }),
      DEMO_SERIES.sip,
      null
    )
  );
  const lastSip = transactions.filter((row) => row.seriesId === DEMO_SERIES.sip).map((row) => row.date).sort().at(-1) ?? null;

  return { accounts, valuations, transactions, budgets, goals, bills, payments, recurring: [{ ...sipSeries, lastGeneratedDate: lastSip }] };
}

/* ------------------------------------------------------------------ */
/* Reading and removing the demo                                      */
/* ------------------------------------------------------------------ */

export interface SeedSummary {
  accounts: number;
  transactions: number;
  bills: number;
  goals: number;
  budgets: number;
}

/** True when the demo ledger is on this device. */
export async function hasDemoData(): Promise<boolean> {
  return (await getDb().accounts.get(DEMO_ACCOUNT.bank)) !== undefined;
}

/**
 * Writes the demo ledger (idempotent) and switches the profile to India so
 * the rupee amounts format correctly. Returns how many rows were written.
 */
export async function seedDemoData(): Promise<SeedSummary> {
  const demo = buildDemoLedger(todayKey());
  const db = getDb();
  await db.transaction(
    "rw",
    [db.accounts, db.valuations, db.transactions, db.recurringSeries, db.budgets, db.goals, db.bills, db.billPayments],
    async () => {
      await db.accounts.bulkPut(demo.accounts);
      await db.valuations.bulkPut(demo.valuations);
      await db.transactions.bulkPut(demo.transactions);
      await db.recurringSeries.bulkPut(demo.recurring);
      await db.budgets.bulkPut(demo.budgets);
      await db.goals.bulkPut(demo.goals);
      await db.bills.bulkPut(demo.bills);
      await db.billPayments.bulkPut(demo.payments);
    }
  );
  await applyCountryProfile("IN");
  await updateSettings({ demoData: true, monthlyIncomeMinor: rs(128000), paydayDay: 1 });
  if ((await getMeta<string | null>("user.name", null)) === null) await setMeta("user.name", DEMO_PERSON.name);
  return { accounts: demo.accounts.length, transactions: demo.transactions.length, bills: demo.bills.length, goals: demo.goals.length, budgets: demo.budgets.length };
}

export interface RemovalSummary {
  transactions: number;
  payments: number;
  /** Demo accounts, goals, bills and series the user's own entries still use; these were archived instead of deleted. */
  archived: string[];
}

/**
 * Takes the demo ledger out. Anything the user created is kept: if their own
 * entries still point at a demo account, goal, bill or series, that row is
 * archived rather than deleted so the entries keep a home.
 */
export async function removeDemoData(): Promise<RemovalSummary> {
  const db = getDb();
  return db.transaction("rw", [db.accounts, db.valuations, db.transactions, db.recurringSeries, db.budgets, db.goals, db.bills, db.billPayments, db.settings], async () => {
    const transactions = await db.transactions.toArray();
    const isDemoRow = (row: Transaction): boolean => row.source === "demo" || isDemoId(row.seriesId) || isDemoId(row.billId) || isDemoId(row.goalId) || isDemoId(row.parentId);
    const demoRows = transactions.filter(isDemoRow);
    const userRows = transactions.filter((row) => !isDemoRow(row));
    await db.transactions.bulkDelete(demoRows.map((row) => row.id));

    const removedIds = new Set(demoRows.map((row) => row.id));
    const payments = await db.billPayments.toArray();
    const billHasUserPayment = new Set(payments.filter((payment) => !removedIds.has(payment.transactionId)).map((payment) => payment.billId));
    const demoPayments = payments.filter((payment) => removedIds.has(payment.transactionId) || (isDemoId(payment.billId) && !billHasUserPayment.has(payment.billId)));
    await db.billPayments.bulkDelete(demoPayments.map((payment) => payment.id));

    const archived: string[] = [];
    const touched = (id: string | null): boolean => userRows.some((row) => row.accountId === id || row.counterAccountId === id || row.goalId === id);

    for (const account of await db.accounts.filter((row) => isDemoId(row.id)).toArray()) {
      if (touched(account.id)) {
        await db.accounts.put({ ...account, archived: true, updatedAt: Date.now() });
        archived.push(account.name);
      } else {
        await db.accounts.delete(account.id);
        await db.valuations.where("accountId").equals(account.id).delete();
      }
    }
    for (const goal of await db.goals.filter((row) => isDemoId(row.id)).toArray()) {
      if (touched(goal.id)) {
        await db.goals.put({ ...goal, archived: true, updatedAt: Date.now() });
        archived.push(goal.name);
      } else await db.goals.delete(goal.id);
    }
    for (const bill of await db.bills.filter((row) => isDemoId(row.id)).toArray()) {
      if (billHasUserPayment.has(bill.id)) {
        await db.bills.put({ ...bill, active: false, note: "Demo bill kept because you recorded a payment for it.", updatedAt: Date.now() });
        archived.push(bill.name);
      } else await db.bills.delete(bill.id);
    }
    for (const series of await db.recurringSeries.filter((row) => isDemoId(row.id)).toArray()) {
      if (userRows.some((row) => row.seriesId === series.id)) {
        await db.recurringSeries.put({ ...series, active: false, updatedAt: Date.now() });
        archived.push(series.name);
      } else await db.recurringSeries.delete(series.id);
    }
    await db.budgets.filter((row) => isDemoId(row.id)).delete();
    await db.valuations.filter((row) => isDemoId(row.id)).delete();
    const settings = await db.settings.get("app");
    if (settings) await db.settings.put({ ...settings, demoData: false, updatedAt: Date.now() });

    return { transactions: demoRows.length, payments: demoPayments.length, archived };
  });
}
