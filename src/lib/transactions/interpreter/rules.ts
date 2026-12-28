import { CATEGORIES, categoryById, subcategoryById } from "@/config/categories";
import { ACCOUNT_HINTS, MERCHANTS } from "@/config/merchants";
import { majorToMinor } from "@/lib/finance/money";
import { parseDatePhrase } from "./resolve";
import type { AmbiguityKind, DateExpr, ExtractedType, Extraction } from "./types";
import type { AccountType, CurrencyCode } from "@/types/finance";

/**
 * Deterministic natural-language transaction parser.
 *
 * This is the no-AI path: every entry can be recorded without a model. It
 * understands Indian English, Hinglish, Indian number formats (2.5k, 1.5
 * lakh, 2 crore), relative dates and common payment phrases. The LLM layer
 * only refines what this parser cannot resolve confidently.
 */

export interface ParseContext {
  today: string;
  accounts?: Array<{ name: string; type: AccountType }>;
  baseCurrency?: CurrencyCode;
}

interface Span {
  start: number;
  end: number;
}

interface Keyword {
  categoryId: string;
  subId: string;
  keyword: string;
  weak: boolean;
}

const KEYWORDS: Keyword[] = CATEGORIES.flatMap((c) =>
  c.subcategories.flatMap((s) => [
    ...s.keywords.map((k) => ({ categoryId: c.id, subId: s.id, keyword: k.toLowerCase(), weak: false })),
    ...s.weak.map((k) => ({ categoryId: c.id, subId: s.id, keyword: k.toLowerCase(), weak: true }))
  ])
).sort((a, b) => b.keyword.length - a.keyword.length);

const NUM_WORDS: Record<string, number> = {
  one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10
};

const HI_WORDS: Record<string, number> = {
  ek: 1, do: 2, teen: 3, char: 4, chaar: 4, paanch: 5, panch: 5, chhe: 6, chh: 6, saat: 7, aath: 8, nau: 9,
  das: 10, dus: 10, bees: 20, tees: 30, chaalis: 40, pachas: 50, saath: 60, sattar: 70, assi: 80, nabbe: 90, sau: 100
};
const HI_MULT: Record<string, number> = { sau: 100, hazaar: 1000, hazar: 1000, lakh: 100000, lakhs: 100000, crore: 10000000, crores: 10000000 };
const EN_MULT: Record<string, number> = { k: 1e3, thousand: 1e3, lakh: 1e5, lakhs: 1e5, lacs: 1e5, lac: 1e5, crore: 1e7, crores: 1e7, cr: 1e7, hazaar: 1e3, hazar: 1e3 };

function maskSpans(text: string, spans: Span[]): string {
  if (spans.length === 0) return text;
  const chars = text.split("");
  for (const { start, end } of spans) for (let i = start; i < end && i < chars.length; i++) chars[i] = " ";
  return chars.join("");
}

function isWordChar(ch: string | undefined): boolean {
  return !!ch && /[a-z0-9]/i.test(ch);
}

/** Substring match on token boundaries (so "hp" does not match "iphone"). */
function keywordAt(text: string, keyword: string): number {
  let from = 0;
  while (from < text.length) {
    const idx = text.indexOf(keyword, from);
    if (idx === -1) return -1;
    const before = text[idx - 1];
    const after = text[idx + keyword.length];
    if (!isWordChar(before) && !isWordChar(after)) return idx;
    from = idx + 1;
  }
  return -1;
}

/* ------------------------------------------------------------------ */
/* Date                                                               */
/* ------------------------------------------------------------------ */

const MONTH_RE = "jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?";
const WEEKDAY_RE = "monday|mon|tuesday|tue|tues|wednesday|wed|thursday|thu|thur|thurs|friday|fri|saturday|sat|sunday|sun";

const DATE_PATTERNS: Array<{ re: RegExp; phrase: (m: RegExpMatchArray) => string; low?: boolean }> = [
  { re: new RegExp(`\\b(\\d{1,2})(?:st|nd|rd|th)?\\s+(?:of\\s+)?(${MONTH_RE})(?:\\s*,?\\s*(\\d{4}))?\\b`), phrase: (m) => m[0] },
  { re: new RegExp(`\\b(${MONTH_RE})\\s+(\\d{1,2})(?:st|nd|rd|th)?(?:\\s*,?\\s*(\\d{4}))?\\b`), phrase: (m) => m[0] },
  { re: /\b(\d{4})-(\d{1,2})-(\d{1,2})\b/, phrase: (m) => m[0] },
  { re: /(?<![\d-])(\d{1,2})[/-](\d{1,2})(?:[/-](\d{2,4}))(?![\d-])/, phrase: (m) => m[0] },
  { re: /(?<![\d/])(\d{1,2})[/-](\d{1,2})(?![\d/])/, phrase: (m) => m[0] },
  { re: /\b(?:day before yesterday|parso|pairso)\b/, phrase: () => "day before yesterday" },
  { re: /\b(?:today|aaj)\b/, phrase: () => "today" },
  { re: /\b(?:yesterday|kal)\b/, phrase: () => "yesterday" },
  { re: /\b(\d{1,2}|one|two|three|four|five|six|seven|eight|nine|ten)\s+(?:days?|din)\s+(?:ago|pehle|back)\b/, phrase: (m) => `${m[1]} days ago` },
  { re: /\b(?:pichle|last|past)\s+(\d{1,2}|one|two|three)\s+(?:days?|din)\b/, phrase: (m) => `${m[1]} days ago` },
  { re: new RegExp(`\\b(?:last|past|previous|this)\\s+(${WEEKDAY_RE})\\b`), phrase: (m) => `last ${m[1]}` },
  { re: /\b(?:last|past|previous)\s+week\b/, phrase: () => "last week", low: true },
  { re: /\b(?:last|past|previous)\s+month\b/, phrase: () => "last month", low: true },
  { re: /\b(?:on\s+)?(?:the\s+)?(\d{1,2})(?:st|nd|rd|th)\b/, phrase: (m) => m[0].replace(/^(?:on\s+)?(?:the\s+)?/, "") },
  { re: new RegExp(`\\bon\\s+(${WEEKDAY_RE})\\b`), phrase: (m) => `last ${m[1]}` }
];

function findDate(lower: string): { expr: DateExpr; confidence: "high" | "low"; span: Span } | null {
  for (const pattern of DATE_PATTERNS) {
    const match = pattern.re.exec(lower);
    if (!match) continue;
    const expr = parseDatePhrase(pattern.phrase(match));
    if (!expr) continue;
    return { expr, confidence: pattern.low ? "low" : "high", span: { start: match.index, end: match.index + match[0].length } };
  }
  return null;
}

/* ------------------------------------------------------------------ */
/* Amount                                                             */
/* ------------------------------------------------------------------ */

const NUM = "(\\d[\\d,]*(?:\\.\\d+)?)";
const AMOUNT_PATTERNS: RegExp[] = [
  new RegExp(`(?:₹|rs\\.?|inr|rupees?|rupaye|rupaiye)\\s*${NUM}\\s*(lakhs?|lacs?|crores?|cr|k|thousand|hazaar|hazar)?\\b`, "g"),
  new RegExp(`${NUM}\\s*(lakhs?|lacs?|crores?|cr|k|thousand|hazaar|hazar)\\b`, "g"),
  new RegExp(`${NUM}\\s*(?:rs\\.?|rupees?|rupaye|rupaiye)\\b`, "g"),
  new RegExp(`${NUM}\\s*(?:ka|ki|ke)\\b`, "g")
];
const PLAIN_NUMBER = /(?<![\d.:/-])(\d{1,3}(?:,\d{2,3})+(?:\.\d+)?|\d+(?:\.\d+)?)(?![\d:]|\.\d|\/)/g;

function toNumber(raw: string): number {
  return Number(raw.replace(/,/g, ""));
}

function findHindiAmount(masked: string): { minor: number; span: Span } | null {
  const re = /\b(ek|do|teen|char|chaar|paanch|panch|chhe|chh|saat|aath|nau|das|dus|bees|tees|chaalis|pachas|saath|sattar|assi|nabbe|sau)\s+(sau|hazaar|hazar|lakh|crore)\b/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(masked))) {
    const base = HI_WORDS[m[1]!];
    const mult = HI_MULT[m[2]!];
    const minor = base && mult ? majorToMinor(base * mult) : null;
    if (minor !== null) return { minor, span: { start: m.index, end: m.index + m[0].length } };
  }
  const simple = /\b(sau|hazaar|hazar)\b/.exec(masked);
  if (simple) {
    const mult = HI_MULT[simple[1]!];
    const minor = mult !== undefined ? majorToMinor(mult) : null;
    if (minor !== null) return { minor, span: { start: simple.index, end: simple.index + simple[0].length } };
  }
  return null;
}

function findAmount(masked: string): { minor: number; span: Span } | null {
  let best: { minor: number; span: Span } | null = null;
  for (const re of AMOUNT_PATTERNS) {
    re.lastIndex = 0;
    let m: RegExpExecArray | null;
    while ((m = re.exec(masked))) {
      const raw = m[1] ?? m[2];
      const unit = m[2] && EN_MULT[m[2].toLowerCase()] ? m[2] : m[1] && EN_MULT[m[1].toLowerCase()] ? m[1] : undefined;
      const value = toNumber(raw!);
      const mult = unit ? EN_MULT[unit.toLowerCase()] ?? 1 : 1;
      const span = { start: m.index, end: m.index + m[0].length };
      const minor = majorToMinor(value * mult);
      // Unrepresentable amounts (beyond 2^53 paise) are skipped, never truncated.
      if (minor === null) continue;
      if (!best || span.start < best.span.start) best = { minor, span };
    }
  }
  if (best) return best;
  PLAIN_NUMBER.lastIndex = 0;
  let m: RegExpExecArray | null;
  const candidates: Array<{ minor: number; span: Span }> = [];
  while ((m = PLAIN_NUMBER.exec(masked))) {
    const raw = m[1]!;
    if (raw.replace(/[.,]/g, "").length === 0) continue;
    const minor = majorToMinor(toNumber(raw));
    if (minor === null) continue;
    candidates.push({ minor, span: { start: m.index, end: m.index + m[0].length } });
  }
  if (candidates.length === 0) return findHindiAmount(masked);
  // "3 shirts for 1500" → the largest plain number is the money amount.
  return candidates.reduce((a, b) => (b.minor > a.minor ? b : a));
}

/* ------------------------------------------------------------------ */
/* Type                                                               */
/* ------------------------------------------------------------------ */

const LOAN_DISBURSEMENT = /\b(?:loan (?:money |amount )?(?:disbursed|credited|received|approved|sanctioned)|(?:received|got|sanctioned|approved) (?:the |my |our )?(?:\w+ )?loan\b|took (?:a |an )?(?:\w+ )?loan|loan from (?:the )?bank|disbursed (?:my |the |our )?loan|(?:home|personal|car|education|vehicle|bike|gold|business) loan\b.*\b(?:sanctioned|approved|disbursed)|borrowed|udhaar liya|karza liya|kaarza liya)\b/;
const LOAN_REPAYMENT = /\b(?:emi|loan (?:repayment|installment|instalment|emi)|repaid|repayment|paid (?:off )?(?:my |the |our )?loan|prepaid (?:my |the )?loan|closed (?:my |the )?loan|(?:home|personal|car|education|vehicle|bike|gold) loan|towards (?:my |the )?(?:\w+ )?loan)\b/;
const CARD_PAYMENT = /\b(?:credit card (?:bill|payment|due|outstanding)|card bill|card payment|paid (?:my |the )?card|(?:paid|towards|to) (?:my |the |our )?(?:\w+ )?credit card)\b/;
const REFUND = /\b(?:refund(?:ed|s)?|money back|chargeback)\b/;
const REIMBURSEMENT = /\b((?:got|received) .{0,30}? back from|(?:got|received) back\b|paid me back|returned my|reimburs\w*|settled (?:up|it|the)|gave (?:me )?back|back from (?:my |him|her|a friend))\b/;
const OWES_ME = /\bowes? me\b/;
const PERSON_WORD = /\b(?:friend|roommate|flatmate|colleague|mate|sister|brother|him|her)\b/;
const INVESTMENT = /\b(?:sip|ppf|fd|rd|mutual fund|index fund|stocks?|shares?|fixed deposit|recurring deposit|broker|demat|elp|nps|investment)\b/;
const INCOME = /\b(?:received|receive|got|credited|earned|sold|selling|salary|income|stipend|bonus|cashback|reward|aaya|aayi|aa gayi|aa gaya|mila|mile|paya|kamaye|paid me|paid us)\b/;
const INCOME_CATEGORY_HINT = /\b(?:salary|stipend|freelance|client|cashback|reward|interest|dividend|rent received|gift|bonus|incentive|paycheck|income)\b/;
const GOAL = /\b(?:saved|saving|set aside|kept aside|towards (?:my )?(?:goal|fund|trip|vacation)|emergency fund|sinking fund|vacation fund|trip fund|added to (?:my )?(?:savings|fund))\b/;
const TRANSFER_VERB = /\b(?:transferred|transfer|moved|sent|send|bheja|bheje|bhej diya|deposited|deposit)\b/;
const WITHDRAW = /\b(?:withdrew|withdraw(?:al)?|cash out|atm)\b/;
const EXPENSE_VERB = /\b(?:spent|spend|paid|pay|bought|buy|purchased|purchase|gave|give|given|ordered|order|booked|charged|recharged|recharge|topped|kharcha|kharch|kharch kiya|liya|liya tha|li|li thi|kharida|khareeda|khareedi|kharide|diya|di|bhara|bhari|karwaya|daala|cost|came to|went on|blew|udhaar)\b/;

const RECURRING = /\b(?:every (?:week|month|year)|(?:per|a) (?:week|month|year)|monthly|weekly|yearly|annually|annual)\b/;

function detectType(rest: string, accountDestination: boolean, hasMerchant: boolean, hasExpenseCategory: boolean): { type: ExtractedType; counterHint: string | null; ambiguous: AmbiguityKind; question: string | null } {
  if (LOAN_DISBURSEMENT.test(rest)) return { type: "loan_disbursement", counterHint: null, ambiguous: null, question: null };
  if (CARD_PAYMENT.test(rest)) return { type: "transfer", counterHint: "Credit card", ambiguous: null, question: null };
  if (LOAN_REPAYMENT.test(rest)) return { type: "loan_repayment", counterHint: null, ambiguous: null, question: null };
  if (OWES_ME.test(rest)) return { type: "unclear", counterHint: null, ambiguous: "type", question: "Has the money actually been received yet?" };
  if (REFUND.test(rest) || (/\breturned\b/.test(rest) && hasMerchant)) return { type: "refund", counterHint: null, ambiguous: null, question: null };
  if (/\b(?:got|received) .{0,30}? back from\b/.test(rest) && !PERSON_WORD.test(rest)) return { type: "refund", counterHint: null, ambiguous: null, question: null };
  if (/\bsettled\b/.test(rest) && PERSON_WORD.test(rest)) return { type: "reimbursement", counterHint: null, ambiguous: null, question: null };
  if (REIMBURSEMENT.test(rest) || /\breturned\b/.test(rest)) return { type: "reimbursement", counterHint: null, ambiguous: null, question: null };
  if (WITHDRAW.test(rest)) return { type: "transfer", counterHint: "Cash", ambiguous: null, question: null };
  if (/\bdeposited?\b/.test(rest)) return { type: "transfer", counterHint: null, ambiguous: null, question: null };
  if (GOAL.test(rest)) return { type: "goal_contribution", counterHint: null, ambiguous: null, question: null };
  if (INVESTMENT.test(rest) && !/\bprofit\b|\binterest\b|\bdividend\b|\bmatur|\bsold\b|\bselling\b/i.test(rest)) {
    return { type: "transfer", counterHint: "Investment", ambiguous: null, question: null };
  }
  if (/\btransferred\b|\btransfer\b|\bmoved\b/.test(rest)) return { type: "transfer", counterHint: null, ambiguous: null, question: null };
  if (/\bsent\b|\bsend\b|\bbheja\b|\bbheje\b|\bbhej diya\b/.test(rest)) {
    if (accountDestination) return { type: "transfer", counterHint: null, ambiguous: null, question: null };
    // Hinglish "Client ne 20000 bheje": the sender is the client, so money came in.
    if (/\b(?:client|company|employer|boss|office)\s+ne\b/.test(rest) && !EXPENSE_VERB.test(rest.replace(/\bdiya\b|\bdi\b/g, ""))) {
      return { type: "income", counterHint: null, ambiguous: null, question: null };
    }
    return { type: "expense", counterHint: null, ambiguous: null, question: null };
  }
  if (/\bpaid me\b|\bpaid us\b/.test(rest)) return { type: "income", counterHint: null, ambiguous: null, question: null };
  if (INCOME.test(rest)) {
    // "Got petrol for 500" is a spend; "received rent", "sold my phone" and
    // "YouTube se kamaye" are income even when an expense keyword is present.
    const onlyGot = /^\s*(?:i\s+)?(?:got|have got)\b/.test(rest);
    const incomeLike = INCOME_CATEGORY_HINT.test(rest) || (!EXPENSE_VERB.test(rest) && !(hasExpenseCategory && onlyGot));
    if (incomeLike) return { type: "income", counterHint: null, ambiguous: null, question: null };
    if (hasExpenseCategory) return { type: "expense", counterHint: null, ambiguous: null, question: null };
    return { type: "unclear", counterHint: null, ambiguous: "type", question: "Was this money received or spent?" };
  }
  if (EXPENSE_VERB.test(rest)) return { type: "expense", counterHint: null, ambiguous: null, question: null };
  return { type: "unclear", counterHint: null, ambiguous: "type", question: "Was this money spent or received?" };
}

/* ------------------------------------------------------------------ */
/* Category / merchant / payment                                      */
/* ------------------------------------------------------------------ */

function findCategory(text: string, kind: "expense" | "income" | "both"): Keyword | null {
  for (const kw of KEYWORDS) {
    if (kind !== "both") {
      const cat = CATEGORIES.find((c) => c.id === kw.categoryId);
      if (cat && cat.kind !== kind) continue;
    }
    if (!kw.weak && keywordAt(text, kw.keyword) !== -1) return kw;
  }
  for (const kw of KEYWORDS) {
    if (!kw.weak) continue;
    if (kind !== "both") {
      const cat = CATEGORIES.find((c) => c.id === kw.categoryId);
      if (cat && cat.kind !== kind) continue;
    }
    if (keywordAt(text, kw.keyword) !== -1) return kw;
  }
  return null;
}

/**
 * Distinct categories whose keyword is joined to another category's keyword by
 * a connector ("rent and food"), so a multi-purpose input can be offered as a
 * split. Collisions inside one phrase ("ice cream", "flight book") do not count.
 */
function findSplitCandidates(text: string, kind: "expense" | "income"): Keyword[] {
  const hits: Array<{ kw: Keyword; index: number }> = [];
  for (const kw of KEYWORDS) {
    const cat = CATEGORIES.find((c) => c.id === kw.categoryId);
    if (!cat || cat.kind !== kind) continue;
    const index = keywordAt(text, kw.keyword);
    if (index !== -1) hits.push({ kw, index });
  }
  const connector = /\b(?:and|aur|or|ya|plus|\+)\b/;
  const found = new Map<string, Keyword>();
  for (const a of hits) {
    for (const b of hits) {
      if (a.kw.categoryId === b.kw.categoryId || a.index === b.index) continue;
      const [lo, hi] = a.index < b.index ? [a, b] : [b, a];
      const between = text.slice(lo.index + lo.kw.keyword.length, hi.index);
      if (!connector.test(between)) continue;
      found.set(a.kw.categoryId, a.kw);
      found.set(b.kw.categoryId, b.kw);
    }
  }
  return [...found.values()];
}

function findMerchant(text: string): { name: string; span: Span } | null {
  let best: { name: string; span: Span } | null = null;
  for (const merchant of MERCHANTS) {
    for (const alias of merchant.match) {
      const idx = keywordAt(text, alias.toLowerCase());
      if (idx !== -1 && (!best || idx < best.span.start)) {
        best = { name: merchant.name, span: { start: idx, end: idx + alias.length } };
      }
    }
  }
  return best;
}

function findPaymentHint(text: string, accountNames: string[]): { name: string; span: Span; fromAccount: boolean } | null {
  let best: { name: string; span: Span; fromAccount: boolean } | null = null;
  for (const name of accountNames) {
    if (name.length < 3) continue;
    const idx = keywordAt(text, name.toLowerCase());
    if (idx !== -1 && (!best || idx < best.span.start)) best = { name, span: { start: idx, end: idx + name.length }, fromAccount: true };
  }
  if (best) return best;
  for (const hint of ACCOUNT_HINTS) {
    for (const alias of hint.match) {
      const trimmed = alias.trim();
      const idx = keywordAt(text, trimmed.toLowerCase());
      if (idx !== -1 && (!best || idx < best.span.start)) {
        best = { name: hint.name, span: { start: idx, end: idx + trimmed.length }, fromAccount: false };
      }
    }
  }
  return best;
}

/** Pull a merchant out of "at Socials", "from TCS", "on Blinkit" style phrases. */
function findProperNounMerchant(original: string): string | null {
  const m = /\b(?:at|from|on|via|through|to)\s+([A-Z][\p{L}\p{M}&'’.\-]+(?:\s+[A-Z][\p{L}\p{M}&'’.\-]+){0,2})/u.exec(original);
  if (!m) return null;
  const name = m[1]!.replace(/[.,;:]$/, "");
  const stop = new Set(["My", "The", "A", "An", "I", "We", "Myself", "Cash", "UPI", "Hdfc", "Icici"]);
  if (stop.has(name)) return null;
  return name;
}

/* ------------------------------------------------------------------ */
/* Description                                                        */
/* ------------------------------------------------------------------ */

const LEADING_VERB = /^(?:(?:i|we|main|hum|yesterday|today|kal|aaj)\s+)?(?:spent|spend|paid|pay|bought|buy|purchased|purchase|gave|given|gave|ordered|order|booked|got|received|receive|earned|collected|was charged|got charged|kharcha kiya|liya|liya tha|kharida|khareeda|khareedi|saved|deposited|withdrew|withdrew|transferred|sent|moved)\s*(?:for|on|in|at|from|to|towards|back)?\s*/i;
const PAYMENT_PHRASE = /\b(?:using|via|through|from|with|by|paid (?:from|via|using|by)|through my)\s+[^,]+$/i;
const FILLER = /^(?:for|on|in|at|towards|toward|of|the|my|a|an|some)\s+/i;

export function buildDescription(original: string, spans: Span[], merchantName: string | null): string {
  let text = maskSpans(original, spans);
  text = text.replace(PAYMENT_PHRASE, " ");
  text = text.replace(LEADING_VERB, " ");
  text = text.replace(/^(?:for|on|towards|toward)\s+/i, "");
  text = text.replace(/\s+/g, " ").trim().replace(/^[,.\-:;]+|[,.\-:;]+$/g, "").trim();
  for (let i = 0; i < 2 && FILLER.test(text); i++) text = text.replace(FILLER, "");
  text = text.replace(/\s+/g, " ").trim();
  if (!text) text = merchantName ?? "Transaction";
  if (merchantName && text.toLowerCase().includes(merchantName.toLowerCase())) {
    text = text.replace(new RegExp(merchantName.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i"), merchantName);
  }
  const sentence = text.charAt(0).toUpperCase() + text.slice(1);
  return merchantName && sentence.toLowerCase() === merchantName.toLowerCase() ? sentence : sentence;
}

/* ------------------------------------------------------------------ */
/* Entry point                                                        */
/* ------------------------------------------------------------------ */

export function parseWithRules(raw: string, ctx: ParseContext): Extraction {
  const original = raw.trim().replace(/\s+/g, " ");
  const lower = original.toLowerCase();
  const spans: Span[] = [];

  const date = findDate(lower);
  if (date) spans.push(date.span);
  let masked = maskSpans(lower, spans);

  const amount = findAmount(masked);
  if (amount) spans.push(amount.span);
  masked = maskSpans(lower, spans);

  const accountNames = (ctx.accounts ?? []).map((a) => a.name);
  const payment = findPaymentHint(masked, accountNames);
  if (payment) spans.push(payment.span);
  const rest = maskSpans(lower, spans);
  const restWithType = masked;

  const merchant = findMerchant(rest);
  const preliminary = findCategory(rest, "both");
  const preliminaryIsExpense = !!preliminary && CATEGORIES.some((c) => c.id === preliminary.categoryId && c.kind === "expense");
  const detected = detectType(restWithType, !!payment && !/cash/i.test(payment.name), !!merchant, preliminaryIsExpense);
  const kind: "expense" | "income" | "both" =
    detected.type === "income" || detected.type === "loan_disbursement" ? "income" : detected.type === "unclear" ? "both" : "expense";
  const category = findCategory(rest, kind) ?? (kind === "expense" ? preliminary : null);
  const deliveryApps: Record<string, string> = { Swiggy: "food_delivery", Zomato: "food_delivery", "Swiggy Instamart": "groceries", "Blinkit": "groceries", "Zepto": "groceries", "BigBasket": "groceries", "JioMart": "groceries" };
  const overrideSub = merchant ? deliveryApps[merchant.name] : undefined;

  let merchantName: string | null = merchant?.name ?? null;
  if (!merchantName) merchantName = findProperNounMerchant(original);

  let type = detected.type;
  let ambiguity: AmbiguityKind = detected.ambiguous;
  let question: string | null = detected.question;
  if (type === "unclear" && category) {
    const cat = CATEGORIES.find((c) => c.id === category.categoryId);
    type = cat?.kind === "income" ? "income" : "expense";
    ambiguity = null;
    question = null;
  }
  // "2000 for rent and food": two different purposes and no verb, so ask
  // whether to split instead of silently filing the whole amount under one.
  if (type === "expense" && category && !EXPENSE_VERB.test(rest)) {
    const parents = findSplitCandidates(rest, "expense");
    if (parents.length >= 2) {
      ambiguity = "split";
      const names = parents.map((p) => categoryById(p.categoryId)?.label ?? p.categoryId);
      question = `Should this be split between ${names.slice(0, 3).join(" and ")}, or does it belong to one of them?`;
    }
  }
  if (!amount && type !== "unclear") {
    ambiguity = "amount";
    question = `How much was the ${category ? subcategoryById(category.subId)?.sub.label.toLowerCase() ?? "amount" : "amount"}?`;
  } else if (!amount && type === "unclear") {
    ambiguity = "amount";
    question = "What amount are we talking about, and was it spent or received?";
  }
  if (type === "transfer" && !payment && !detected.counterHint && !/to\s+\w+/.test(original)) {
    ambiguity = "account";
    question = "Which account did the money move to?";
  }

  let confidence = 0.3;
  if (type !== "unclear") confidence += 0.25;
  if (amount) confidence += 0.2;
  if (category) confidence += 0.15;
  if (date) confidence += 0.05;
  if (payment || detected.counterHint) confidence += 0.05;
  confidence = Math.min(0.95, confidence);

  const description = buildDescription(original, spans, merchantName);
  const tags: string[] = [];
  if (/\b(?:with (?:my )?(?:friends?|colleagues?|team|roommate)|split)\b/.test(lower)) tags.push("shared");
  const recurringMatch = RECURRING.exec(lower);
  const recurringHint = recurringMatch
    ? /week/.test(recurringMatch[0])
      ? "weekly"
      : /year|annual/.test(recurringMatch[0])
        ? "yearly"
        : "monthly"
    : null;

  return {
    source: "rules",
    type,
    amountMinor: amount?.minor ?? null,
    currency: ctx.baseCurrency ?? "INR",
    dateExpr: date?.expr ?? { kind: "today" },
    dateConfidence: date?.confidence ?? "low",
    merchant: merchantName,
    description,
    categoryId: type === "income" || type === "loan_disbursement" ? (category?.categoryId ?? "income_other") : type === "transfer" || type === "adjustment" ? null : (category?.categoryId ?? null),
    subcategoryId: type === "transfer" || type === "adjustment" ? null : (overrideSub && category?.categoryId === "food" ? overrideSub : (category?.subId ?? null)),
    paymentHint: payment?.name ?? null,
    tags,
    recurringHint,
    confidence,
    ambiguous: ambiguity !== null,
    ambiguity,
    question
  };
}
