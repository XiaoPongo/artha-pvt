import { transactionInputSchema } from "../src/lib/validation/schemas";
const r = transactionInputSchema.safeParse({ amountMinor: 45000, currency: "INR", type: "expense", categoryId: "transport", subcategoryId: "fuel", merchant: "Indian Oil", description: "Petrol", date: "2026-03-18", accountId: "bank", source: "manual" });
console.log(r.success ? "ok" : JSON.stringify(r.error.issues, null, 1));
