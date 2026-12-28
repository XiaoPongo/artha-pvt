import { describe, expect, it } from "vitest";
import type { Account } from "@/types/finance";
import { draftFromExtraction, draftIssues, draftToInput, emptyDraft, findCounterAccount, resolveAccountHint } from "./entry";
import { parseWithRules } from "@/lib/transactions/interpreter/rules";

const account = (id: string, name: string, type: Account["type"]): Account => ({
  id,
  name,
  type,
  currency: "INR",
  openingMinor: 0,
  creditLimitMinor: null,
  institution: null,
  billingDay: null,
  note: null,
  includeInNetWorth: true,
  archived: false,
  valuationMode: "ledger",
  createdAt: 1,
  updatedAt: 1
});

const accounts = [
  account("hdfc", "HDFC Bank", "savings"),
  account("cash", "Cash", "cash"),
  account("card", "SBI Card", "credit_card"),
  account("groww", "Groww", "investment"),
  account("car-loan", "Car loan", "loan"),
  account("old", "Closed wallet", "wallet")
];
accounts[5]!.archived = true;

const ctx = { accounts, today: "2026-03-15", defaultAccountId: "hdfc", baseCurrency: "INR" as const, originalText: "" };

function parse(text: string) {
  return draftFromExtraction(parseWithRules(text, { today: ctx.today, accounts, baseCurrency: "INR" }), { ...ctx, originalText: text });
}

describe("entry draft helpers", () => {
  it("falls back to the default account and never picks an archived one", () => {
    expect(resolveAccountHint(null, accounts, "hdfc")).toBe("hdfc");
    expect(resolveAccountHint("Paytm", accounts, "hdfc")).toBe("hdfc");
    expect(resolveAccountHint("cash", accounts, "hdfc")).toBe("cash");
    expect(resolveAccountHint("credit card", accounts, "hdfc")).toBe("card");
  });

  it("prefers an account the user named", () => {
    expect(resolveAccountHint("HDFC", accounts, "cash")).toBe("hdfc");
    expect(resolveAccountHint("SBI Card", accounts, "hdfc")).toBe("card");
  });

  it("resolves the second account for card payments, withdrawals and EMIs", () => {
    expect(findCounterAccount("paid my credit card bill", "transfer", accounts, null)).toBe("card");
    expect(findCounterAccount("withdrew 2000 from ATM", "transfer", accounts, null)).toBe("cash");
    expect(findCounterAccount("paid car loan EMI", "loan_repayment", accounts, null)).toBe("car-loan");
    expect(findCounterAccount("transferred 500 to Groww", "transfer", accounts, null)).toBe("groww");
    expect(findCounterAccount("bought groceries", "expense", accounts, null)).toBeNull();
  });

  it("builds a draft from a Hinglish entry", () => {
    const draft = parse("Kal 450 ka petrol liya");
    expect(draft.type).toBe("expense");
    expect(draft.amountMinor).toBe(45000);
    expect(draft.date).toBe("2026-03-14");
    expect(draft.categoryId).toBe("transport");
    expect(draft.accountId).toBe("hdfc");
    expect(draft.counterAccountId).toBeNull();
  });

  it("keeps money returned by a friend out of income until confirmed", () => {
    const draft = parse("Got 500 back from my friend");
    expect(draft.type).toBe("reimbursement");
    expect(draft.amountMinor).toBe(50000);
    expect(draftIssues(draft)).toEqual([]);
  });

  it("flags what is missing before anything is saved", () => {
    const draft = emptyDraft({ defaultAccountId: "", baseCurrency: "INR", today: "2026-03-15" });
    expect(draftIssues(draft)).toEqual(["Enter an amount", "Pick an account"]);
    const transfer = { ...draft, amountMinor: 100, accountId: "hdfc", type: "transfer" as const };
    expect(draftIssues(transfer)).toEqual(["Pick where the money went"]);
  });

  it("produces a ledger input that passes validation", () => {
    const draft = parse("Swiggy se 620 ka khana order kiya, HDFC se");
    const input = draftToInput(draft, "companion");
    expect(input.accountId).toBe("hdfc");
    expect(input.source).toBe("companion");
    expect(input.counterAccountId).toBeNull();
    expect(input.description.length).toBeGreaterThan(0);
  });
});
