/**
 * Model Lab benchmark dataset.
 *
 * Hand-labelled transaction inputs written to cover the ways people in India
 * actually describe money: plain English, Indian English with brand names,
 * Hinglish, ambiguous entries, every transaction type, recurring commitments,
 * relative dates and Indian number formats. Labels follow the ARTHA taxonomy
 * in `src/config/categories.ts`.
 *
 * Every label is a human judgement about what a correct interpretation would
 * be; the scoring harness compares a parser's output against them field by
 * field. The reference "today" for relative dates is fixed so results are
 * reproducible.
 */

export const BENCHMARK_TODAY = "2026-03-18"; // A Wednesday.
export const BENCHMARK_ACCOUNTS = ["HDFC", "SBI", "Cash", "HDFC Credit Card", "Paytm"];

export type Group =
  | "simple"
  | "indian"
  | "hinglish"
  | "ambiguous"
  | "income"
  | "refund"
  | "transfer"
  | "reimbursement"
  | "loan"
  | "recurring"
  | "dates"
  | "numbers";

export interface Expected {
  type: string;
  /** Major units (rupees), or null when the input omits the amount. */
  amount: number | null;
  category: string | null;
  subcategory: string | null;
  merchant: string | null;
  /** Date phrase resolved against BENCHMARK_TODAY. */
  date: string;
  payment: string | null;
  recurring: string | null;
  ambiguous: boolean;
}

export interface BenchmarkRow {
  id: string;
  group: Group;
  input: string;
  expected: Expected;
}

type Extra = Partial<{ t: string; m: string; d: string; p: string; r: string; x: "amb" }>;
type Row = [input: string, amount: number | null, category?: string | null, sub?: string | null, extra?: Extra];

function rows(group: Group, defaultType: string, list: Row[]): BenchmarkRow[] {
  return list.map(([input, amount, category, sub, extra], i) => ({
    id: `${group}-${String(i + 1).padStart(2, "0")}`,
    group,
    input,
    expected: {
      type: extra?.t ?? defaultType,
      amount,
      category: category ?? null,
      subcategory: sub ?? null,
      merchant: extra?.m ?? null,
      date: extra?.d ?? "today",
      payment: extra?.p ?? null,
      recurring: extra?.r ?? null,
      ambiguous: amount === null || extra?.x === "amb"
    }
  }));
}

export const BENCHMARK_ROWS: BenchmarkRow[] = [
  /* ------------------------- Simple English ------------------------- */
  ...rows("simple", "expense", [
    ["Spent 450 on dinner with friends.", 450, "food", "dining_out"],
    ["Paid 1200 for electricity.", 1200, "utilities", "electricity"],
    ["Bought groceries for 2.5k.", 2500, "food", "groceries"],
    ["Yesterday I paid 800 for medicines.", 800, "health", "pharmacy", { d: "yesterday" }],
    ["Paid rent of 18000.", 18000, "housing", "rent"],
    ["Bought a movie ticket for 250.", 250, "entertainment", "movies"],
    ["Spent 999 on a new jacket.", 999, "shopping", "clothing"],
    ["Paid 200 for parking.", 200, "transport", "parking_tolls"],
    ["Spent 150 on a haircut.", 150, "personal_care", "salon"],
    ["Bought a book for 499.", 499, "education", "supplies"],
    ["Paid 2500 for my gym membership.", 2500, "health", "fitness"],
    ["Spent 80 on a bus ticket.", 80, "transport", "public_transport"],
    ["Bought vegetables for 320.", 320, "food", "groceries"],
    ["Paid 450 for a doctor consultation.", 450, "health", "doctor"],
    ["Spent 1200 on a hotel booking.", 1200, "travel", "stay"],
    ["Bought a laptop for 60000.", 60000, "shopping", "electronics"],
    ["Paid 350 for a pizza.", 350, "food", "dining_out"],
    ["Spent 75 on chai and snacks.", 75, "food", "dining_out"],
    ["Bought shampoo and soap for 340.", 340, "personal_care", "cosmetics"],
    ["Spent 220 on toll charges.", 220, "transport", "parking_tolls"],
    ["Bought a birthday gift for 750.", 750, "shopping", "gifts"],
    ["Paid 1500 for my internet bill.", 1500, "utilities", "broadband"],
    ["Spent 600 at the pharmacy.", 600, "health", "pharmacy"],
    ["Bought fruits for 280.", 280, "food", "groceries"],
    ["Paid 3000 for my daughter's school fees.", 3000, "education", "fees"],
    ["Spent 90 on an auto ride.", 90, "transport", "ride_hailing"],
    ["Bought a phone case for 450.", 450, "shopping"],
    ["Paid 120 for a car wash.", 120, "transport", "vehicle_care"],
    ["Spent 2500 on a flight ticket.", 2500, "travel", "flights"],
    ["Bought milk and bread for 120.", 120, "food", "groceries"],
    ["Paid 4500 for a dentist appointment.", 4500, "health", "doctor"],
    ["Spent 1700 on groceries.", 1700, "food", "groceries"],
    ["Bought a train ticket for 850.", 850, "travel", "train"],
    ["Paid 2000 for my mobile recharge.", 2000, "utilities", "mobile"],
    ["Spent 460 on lunch.", 460, "food", "dining_out"],
    ["Bought a pressure cooker for 1800.", 1800, "housing", "home_goods"],
    ["Paid 350 for a lab test.", 350, "health", "diagnostics"],
    ["Spent 1100 on a new mouse.", 1100, "shopping", "electronics"],
    ["Paid 900 for the society maintenance.", 900, "housing", "maintenance"],
    ["Bought a dress for 2200.", 2200, "shopping", "clothing"],
    ["Spent 130 on a coffee.", 130, "food", "dining_out"],
    ["Paid 650 for a plumber.", 650, "housing", "home_services"],
    ["Bought a cake for 550.", 550, "food", "dining_out"],
    ["Spent 240 on ice cream.", 240, "food", "dining_out"],
    ["Paid 500 for a charity donation.", 500, "family", "charity"],
    ["Bought dog food for 1200.", 1200, "pets", "pet_food"],
    ["Spent 649 on a Netflix subscription.", 649, "entertainment", "streaming", { m: "Netflix" }],
    ["Paid 15000 as advance rent.", 15000, "housing", "rent"],
    ["Spent 4500 on a new pair of shoes.", 4500, "shopping", "clothing"],
    ["Spent 450.", 450, null],
    ["Paid 12 for a chocolate.", 12, "food", "dining_out"]
  ]),

  /* ---------------------- Indian English / brands --------------------- */
  ...rows("indian", "expense", [
    ["Paid 2499 for Airtel broadband.", 2499, "utilities", "broadband", { m: "Airtel" }],
    ["Ordered dinner from Swiggy for 620.", 620, "food", "food_delivery", { m: "Swiggy" }],
    ["Zomato order 480.", 480, "food", "food_delivery", { m: "Zomato" }],
    ["Bought vegetables at DMart for 1350.", 1350, "food", "groceries", { m: "DMart" }],
    ["Paid 1500 for petrol at Indian Oil.", 1500, "transport", "fuel", { m: "Indian Oil" }],
    ["Uber ride to the airport 420.", 420, "transport", "ride_hailing", { m: "Uber" }],
    ["Ola auto fare 95.", 95, "transport", "ride_hailing", { m: "Ola" }],
    ["Got medicines from Apollo Pharmacy for 560.", 560, "health", "pharmacy", { m: "Apollo Pharmacy" }],
    ["Paid 2000 to the electrician.", 2000, "housing", "home_services"],
    ["Bought groceries from BigBasket for 2100.", 2100, "food", "groceries", { m: "BigBasket" }],
    ["Paid my Jio recharge of 239.", 239, "utilities", "mobile", { m: "Jio" }],
    ["Spent 1300 at Cafe Coffee Day.", 1300, "food", "dining_out", { m: "Café Coffee Day" }],
    ["Paid 3000 for LIC premium.", 3000, "insurance", "life", { m: "LIC" }],
    ["Booked a flight on MakeMyTrip for 5200.", 5200, "travel", "flights", { m: "MakeMyTrip" }],
    ["Bought medicine from MedPlus for 430.", 430, "health", "pharmacy", { m: "MedPlus" }],
    ["Paid 1200 for Tata Play recharge.", 1200, "utilities", "tv", { m: "Tata Play" }],
    ["Spent 890 at Barbeque Nation.", 890, "food", "dining_out", { m: "Barbeque Nation" }],
    ["Paid 2500 for car insurance.", 2500, "insurance", "vehicle"],
    ["Bought shoes from Bata for 1900.", 1900, "shopping", "clothing", { m: "Bata" }],
    ["Paid 550 for an OYO booking.", 550, "travel", "stay", { m: "OYO" }],
    ["Spent 499 on Amazon Prime.", 499, "entertainment", "streaming", { m: "Amazon Prime" }],
    ["Paid 650 for a PVR ticket.", 650, "entertainment", "movies", { m: "PVR" }],
    ["Bought a shirt from Myntra for 1299.", 1299, "shopping", "clothing", { m: "Myntra" }],
    ["Paid 3500 for society charges.", 3500, "housing", "maintenance"],
    ["Spent 150 at a tea stall.", 150, "food", "dining_out"],
    ["Paid 1200 for gas cylinder booking.", 1200, "utilities", "cooking_gas"],
    ["Spent 2400 on Metro card recharge.", 2400, "transport", "public_transport"],
    ["Paid 450 for a Rapido ride.", 450, "transport", "ride_hailing", { m: "Rapido" }],
    ["Bought a microwave for 8999.", 8999, "housing", "home_goods"],
    ["Paid 20000 to the landlord.", 20000, "housing", "rent"],
    ["Spent 1300 at a petrol pump.", 1300, "transport", "fuel"],
    ["Paid 1100 for a cooking gas refill.", 1100, "utilities", "cooking_gas"],
    ["Bought a saree for 3500.", 3500, "shopping", "clothing"],
    ["Spent 999 on a course.", 999, "education", "courses"],
    ["Paid 12000 for a family dinner.", 12000, "food", "dining_out"],
    ["Spent 3000 on the builder for repairs.", 3000, "housing", "home_services"],
    ["Bought a water can for 40.", 40, "utilities", "water"],
    ["Paid 4500 for a visa application.", 4500, "travel", "vacation"],
    ["Spent 1800 at a wine shop.", 1800, "food", "drinks"],
    ["Paid 150 for a shave at the salon.", 150, "personal_care", "salon"],
    ["Bought a toothbrush and paste for 180.", 180, "personal_care", "cosmetics"],
    ["Paid 600 for the electricity bill.", 600, "utilities", "electricity"],
    ["Spent 4500 on a new mattress.", 4500, "housing", "home_goods"],
    ["Paid 2500 for a health checkup package.", 2500, "health", "diagnostics"],
    ["Bought a toy for my son for 650.", 650, "family", "kids"],
    ["Paid 1200 for a car service.", 1200, "transport", "vehicle_care"],
    ["Spent 900 on a cake for my daughter's birthday.", 900, "food", "dining_out"],
    ["Paid 2400 for a quarterly gym fee.", 2400, "health", "fitness"],
    ["Spent 2200 on Metro rides this week.", 2200, "transport", "public_transport"],
    ["Paid 5000 for my mother's medicines.", 5000, "health", "pharmacy"],
    ["Ordered groceries on Blinkit for 850.", 850, "food", "groceries", { m: "Blinkit" }],
    ["Bought a phone from Croma for 18999.", 18999, "shopping", "electronics", { m: "Croma" }]
  ]),

  /* ----------------------------- Hinglish ---------------------------- */
  ...rows("hinglish", "expense", [
    ["Kal 450 ka petrol liya.", 450, "transport", "fuel", { d: "yesterday" }],
    ["Aaj 300 ka khana khaya.", 300, "food", "dining_out"],
    ["Bijli ka bill 1200 bhara.", 1200, "utilities", "electricity"],
    ["2000 ka mobile recharge kiya.", 2000, "utilities", "mobile"],
    ["Kirane ka saman 850 ka.", 850, "food", "groceries"],
    ["Dawai ke 450 rupaye kharch kiye.", 450, "health", "pharmacy"],
    ["250 ka auto ka bhada diya.", 250, "transport", "ride_hailing"],
    ["1500 ka movie ticket liya.", 1500, "entertainment", "movies"],
    ["Maid ko 3000 diya.", 3000, "housing", "home_services"],
    ["400 ki chai coffee.", 400, "food", "dining_out"],
    ["Kal shaam ko 1200 ka dinner.", 1200, "food", "dining_out", { d: "yesterday" }],
    ["600 ka shaving kit liya.", 600, "personal_care", "salon"],
    ["2000 ka school fee bhara.", 2000, "education", "fees"],
    ["Gaadi ka service 3500 ka karwaya.", 3500, "transport", "vehicle_care"],
    ["700 ka Netflix subscription liya.", 700, "entertainment", "streaming", { m: "Netflix" }],
    ["500 rupaye ka petrol daala.", 500, "transport", "fuel"],
    ["Dosto ke saath 2000 ka khana.", 2000, "food", "dining_out"],
    ["90 ka bus ka ticket.", 90, "transport", "public_transport"],
    ["Room rent 15000 bhara.", 15000, "housing", "rent"],
    ["1200 ka gas cylinder liya.", 1200, "utilities", "cooking_gas"],
    ["Chemist se 350 ki dawai li.", 350, "health", "pharmacy"],
    ["Kapde kharide 3000 ke.", 3000, "shopping", "clothing"],
    ["Salon se 500 ka haircut.", 500, "personal_care", "salon"],
    ["GPay se 250 ka taxi bhada diya.", 250, "transport", "ride_hailing", { p: "Google Pay" }],
    ["3000 ka sofa cover liya.", 3000, "housing", "home_goods"],
    ["Hospital ka bill 7000 bhara.", 7000, "health", "hospital"],
    ["450 ka burger pizza khaya.", 450, "food", "dining_out"],
    ["Bhai ko 2000 bheje.", 2000, "family", "family_support"],
    ["2500 ka flight book kiya.", 2500, "travel", "flights"],
    ["150 ki haircut karwai.", 150, "personal_care", "salon"],
    ["Mandir mein 500 ka chadhava.", 500, "family", "charity"],
    ["800 ka daru.", 800, "food", "drinks"],
    ["999 ka online course liya.", 999, "education", "courses"],
    ["Petrol pump pe 2000 bhar aaye.", 2000, "transport", "fuel"],
    ["WiFi ka bill 1600 bhara.", 1600, "utilities", "broadband"],
    ["2500 ka inverter repair.", 2500, "housing", "home_services"],
    ["350 ka ice cream khaya.", 350, "food", "dining_out"],
    ["School bus fee 1200 bhari.", 1200, "family", "kids"],
    ["4500 ka mobile phone repair.", 4500, "shopping"],
    ["600 ka juice shake liya.", 600, "food", "dining_out"],
    ["1500 ki taxi airport tak.", 1500, "transport", "ride_hailing"],
    ["3000 ki saree blouse.", 3000, "shopping", "clothing"],
    ["250 ka toothpaste aur soap.", 250, "personal_care", "cosmetics"],
    ["2200 ka bazar.", 2200, "food", "groceries"],
    ["1700 ka kutte ka khana.", 1700, "pets", "pet_food"],
    ["700 ki medicine pharmacy se.", 700, "health", "pharmacy"],
    ["1250 ke joote.", 1250, "shopping", "clothing"],
    ["200 ka cold coffee.", 200, "food", "dining_out"],
    ["1500 ka broadband recharge.", 1500, "utilities", "broadband"],
    ["Salary aa gayi 52000.", 52000, "income_salary", "salary", { t: "income" }],
    ["Subah 60 ki chai.", 60, "food", "dining_out"],
    ["450 ka petrol HDFC se.", 450, "transport", "fuel", { p: "HDFC" }]
  ]),

  /* ----------------------------- Ambiguous --------------------------- */
  ...rows("ambiguous", "unclear", [
    ["Bought groceries.", null, "food"],
    ["Dinner.", null, "food"],
    ["Paid for the movie.", null, "entertainment"],
    ["1200 from Rahul.", null, null],
    ["Spent something at the mall.", null, null],
    ["5000.", null, null],
    ["Got some money.", null, null, null, { t: "income" }],
    ["Uber ride yesterday.", null, "transport", "ride_hailing", { d: "yesterday" }],
    ["Recharged my phone.", null, "utilities"],
    ["Grocery shopping this week.", null, "food"],
    ["Gave some money to the watchman.", null, null],
    ["Transferred funds between accounts.", null, null, null, { t: "transfer" }],
    ["Paid the electricity bill online.", null, "utilities"],
    ["2000 for rent and food.", 2000, null, null, { x: "amb" }],
    ["Salary came in.", null, "income_salary", "salary", { t: "income" }],
    ["Bought petrol.", null, "transport"],
    ["Went shopping with friends.", null, null],
    ["Need to pay rent soon.", null, null],
    ["Rahul owes me 300.", 300, null, null, { x: "amb" }],
    ["Paid him.", null, null],
    ["Half of the dinner.", null, "food"],
    ["Subscriptions are getting expensive.", null, null],
    ["Refund.", null, null, null, { t: "refund" }],
    ["Received a refund.", null, null, null, { t: "refund" }],
    ["Sent money home.", null, "family", "family_support"]
  ]),

  /* ------------------------------- Income ---------------------------- */
  ...rows("income", "income", [
    ["Received my salary of 35,000.", 35000, "income_salary", "salary"],
    ["Salary credited 62000.", 62000, "income_salary", "salary"],
    ["Got 500 as a cashback.", 500, "income_other", "cashback"],
    ["Received 15000 from a freelance client.", 15000, "income_freelance", "freelance"],
    ["Interest credited 1200.", 1200, "income_investment", "interest"],
    ["Received 5000 as a Diwali bonus.", 5000, "income_salary", "bonus"],
    ["Got 2000 rent from my tenant.", 2000, "income_other", "rental"],
    ["Received 8000 as a gift.", 8000, "income_other", "gift"],
    ["Sold my old phone for 12000.", 12000, "income_other"],
    ["Earned 4500 from a side project.", 4500, "income_freelance", "freelance"],
    ["Stipend received 25000.", 25000, "income_salary", "salary"],
    ["Dividend received 3200.", 3200, "income_investment", "dividend"],
    ["Got 15000 as an advance from work.", 15000, "income_salary", "salary"],
    ["Received 10000 from a business order.", 10000, "income_freelance", "business"],
    ["Maturity amount received 50000.", 50000, "income_investment", "capital_gains"],
    ["Got 1200 interest on my savings account.", 1200, "income_investment", "interest"],
    ["Got my paycheck 48000.", 48000, "income_salary", "salary"],
    ["Received 3000 for a consulting call.", 3000, "income_freelance", "freelance"],
    ["Birthday money 5000 received.", 5000, "income_other", "gift"],
    ["Monthly income 75000 credited.", 75000, null],
    ["Profit of 25000 from selling shares.", 25000, "income_investment", "capital_gains"],
    ["Got 1500 as cashback on my credit card.", 1500, "income_other", "cashback"],
    ["Received 9000 as rent.", 9000, "income_other", "rental"],
    ["Client ne 20000 bheje.", 20000, "income_freelance", "freelance"],
    ["Tip mila 300.", 300, "income_other"],
    ["YouTube se 4000 kamaye.", 4000, "income_other"],
    ["Received 2500 from my uncle as a gift.", 2500, "income_other", "gift"]
  ]),

  /* ------------------------------- Refund ---------------------------- */
  ...rows("refund", "refund", [
    ["Got a refund of 1200 from Amazon.", 1200, "shopping", null, { m: "Amazon" }],
    ["Amazon refunded 2500 for the headphones.", 2500, "shopping", "electronics", { m: "Amazon" }],
    ["Received a refund from Flipkart for 999.", 999, "shopping", null, { m: "Flipkart" }],
    ["Money back from Zomato 450.", 450, "food", null, { m: "Zomato" }],
    ["Got 300 back from Swiggy.", 300, "food", null, { m: "Swiggy" }],
    ["Chargeback of 2000 from the bank.", 2000, null],
    ["Refund received for the cancelled train ticket 1500.", 1500, "travel", "train"],
    ["Got my money back from MakeMyTrip 4300.", 4300, "travel", "flights", { m: "MakeMyTrip" }],
    ["Refund of 150 for the movie ticket.", 150, "entertainment", "movies"],
    ["Uber refunded 120 for a cancelled ride.", 120, "transport", "ride_hailing", { m: "Uber" }],
    ["Received a refund of 8000 from the hospital.", 8000, "health", "hospital"],
    ["Myntra returned 1299 to my account.", 1299, "shopping", null, { m: "Myntra" }],
    ["Got 2500 back from Paytm.", 2500, null, null, { m: "Paytm" }],
    ["The electricity board refunded 340.", 340, "utilities", "electricity"],
    ["Refund for the defective speaker 4999.", 4999, "shopping", "electronics"]
  ]),

  /* ------------------------------ Transfer --------------------------- */
  ...rows("transfer", "transfer", [
    ["Transferred 5000 from HDFC to SBI.", 5000],
    ["Moved 10000 to my savings account.", 10000],
    ["Sent 3000 to my ICICI account.", 3000],
    ["Withdrew 2000 from the ATM.", 2000],
    ["Deposited 5000 in cash at the bank.", 5000],
    ["Transferred 15000 to my fixed deposit.", 15000],
    ["Paid my credit card bill of 12000.", 12000],
    ["Credit card payment 8500.", 8500],
    ["Sent 10000 from Kotak to Paytm.", 10000],
    ["Moved 20000 to my investment account.", 20000],
    ["Transferred 7000 to my wife's account.", 7000],
    ["Withdrew 500 from HDFC.", 500],
    ["Cash withdrawal of 3000.", 3000],
    ["Transferred 2500 to my wallet.", 2500],
    ["Moved 1500 from savings to current account.", 1500],
    ["Sent 2000 to my SBI account.", 2000],
    ["Paid 6000 towards my HDFC credit card.", 6000],
    ["Transferred 8000 to my PPF account.", 8000],
    ["Moved 12000 into fixed deposit.", 12000],
    ["Sent 5000 to my father.", 5000, "family", "family_support", { t: "expense" }],
    ["UPI transfer 1500 to my own account.", 1500],
    ["Deposited 2000 into my PPF.", 2000],
    ["Transferred 30000 to my broker.", 30000],
    ["Transferred 9000 to my SIP.", 9000],
    ["Withdrew 1000 from Kotak.", 1000]
  ]),

  /* --------------------------- Reimbursement ------------------------- */
  ...rows("reimbursement", "reimbursement", [
    ["Got 500 back from my friend.", 500],
    ["Rahul paid me back 1200.", 1200],
    ["Received a reimbursement from office for 7000.", 7000],
    ["My roommate returned 1500 for the groceries.", 1500, "food", "groceries"],
    ["Got back 800 from my colleague.", 800],
    ["Ankit returned my 300.", 300],
    ["Reimbursed 450 for the team lunch.", 450, "food", "dining_out"],
    ["Got 2500 back from my sister.", 2500],
    ["He paid me back the 600 he owed.", 600],
    ["Roommate settled 1200 for the electricity bill.", 1200, "utilities", "electricity"]
  ]),

  /* -------------------------------- Loan ---------------------------- */
  ...rows("loan", "loan_repayment", [
    ["Paid my home loan EMI 18500.", 18500],
    ["EMI of 12000 debited.", 12000],
    ["Loan disbursed 500000 to my account.", 500000, null, null, { t: "loan_disbursement" }],
    ["Took a personal loan of 200000.", 200000, null, null, { t: "loan_disbursement" }],
    ["Paid 9500 towards my personal loan.", 9500],
    ["Received the car loan amount 800000.", 800000, null, null, { t: "loan_disbursement" }],
    ["5000 ka udhaar liya.", 5000, null, null, { t: "loan_disbursement" }],
    ["Paid the education loan installment 7800.", 7800],
    ["Personal loan EMI 13500 paid.", 13500],
    ["Bank approved and disbursed my loan of 1500000.", 1500000, null, null, { t: "loan_disbursement" }]
  ]),

  /* ----------------------------- Recurring --------------------------- */
  ...rows("recurring", "expense", [
    ["Paid 18000 rent every month.", 18000, "housing", "rent", { r: "monthly" }],
    ["Monthly salary 65000 received.", 65000, "income_salary", "salary", { t: "income", r: "monthly" }],
    ["Paid 239 for my monthly Jio recharge.", 239, "utilities", "mobile", { r: "monthly", m: "Jio" }],
    ["Netflix subscription 649 monthly.", 649, "entertainment", "streaming", { r: "monthly", m: "Netflix" }],
    ["Yearly insurance premium 12000 paid.", 12000, "insurance", "general", { r: "yearly" }],
    ["Weekly grocery run 2000.", 2000, "food", "groceries", { r: "weekly" }],
    ["Every month I transfer 10000 to my savings.", 10000, null, null, { t: "transfer", r: "monthly" }],
    ["Pay 4500 for broadband every month.", 4500, "utilities", "broadband", { r: "monthly" }],
    ["Annual gym membership 15000.", 15000, "health", "fitness", { r: "yearly" }],
    ["Weekly maid payment 1500.", 1500, "housing", "home_services", { r: "weekly" }],
    ["Electricity bill 1300 every month.", 1300, "utilities", "electricity", { r: "monthly" }],
    ["Paid 1200 for Amazon Prime yearly.", 1200, "entertainment", "streaming", { r: "yearly", m: "Amazon Prime" }],
    ["SIP of 5000 every month.", 5000, null, null, { t: "transfer", r: "monthly" }],
    ["Spotify 119 per month.", 119, "entertainment", "streaming", { r: "monthly", m: "Spotify" }],
    ["Paid 4500 quarterly for the society maintenance.", 4500, "housing", "maintenance"]
  ]),

  /* --------------------------- Relative dates ------------------------ */
  ...rows("dates", "expense", [
    ["Paid 1200 for electricity yesterday.", 1200, "utilities", "electricity", { d: "yesterday" }],
    ["Spent 450 on dinner last Friday.", 450, "food", "dining_out", { d: "last friday" }],
    ["Bought groceries 2 days ago for 900.", 900, "food", "groceries", { d: "2 days ago" }],
    ["Received my salary of 40000 on the 1st.", 40000, "income_salary", "salary", { t: "income", d: "1st" }],
    ["Paid rent on 5th March 18000.", 18000, "housing", "rent", { d: "5 March" }],
    ["Spent 300 on petrol the day before yesterday.", 300, "transport", "fuel", { d: "day before yesterday" }],
    ["Parso 600 ka khana khaya.", 600, "food", "dining_out", { d: "parso" }],
    ["Paid 2000 for the bill on 12/03.", 2000, null, null, { d: "12/03" }],
    ["Last Monday's lunch cost 350.", 350, "food", "dining_out", { d: "last monday" }],
    ["Three days ago I bought a jacket for 2200.", 2200, "shopping", "clothing", { d: "3 days ago" }],
    ["Got my bonus on 28 February 15000.", 15000, "income_salary", "bonus", { t: "income", d: "28 February" }],
    ["Spent 1500 on 3rd March for a doctor visit.", 1500, "health", "doctor", { d: "3 March" }],
    ["Aaj 250 ka chai coffee liya.", 250, "food", "dining_out", { d: "today" }],
    ["Paid the electricity bill last week 1400.", 1400, "utilities", "electricity", { d: "last week" }],
    ["Movie ticket on 15 March 320.", 320, "entertainment", "movies", { d: "15 March" }],
    ["Last Saturday we spent 4000 on shopping.", 4000, "shopping", null, { d: "last saturday" }],
    ["Paid EMI on the 5th 12500.", 12500, null, null, { t: "loan_repayment", d: "5th" }],
    ["Bought a phone on 2026-03-10 for 25999.", 25999, "shopping", "electronics", { d: "2026-03-10" }],
    ["Uber ride 2 days back 320.", 320, "transport", "ride_hailing", { d: "2 days ago", m: "Uber" }],
    ["Salary aaya 3 din pehle 55000.", 55000, "income_salary", "salary", { t: "income", d: "3 days ago" }],
    ["Paid 750 for the plumber on Monday.", 750, "housing", "home_services", { d: "last monday" }],
    ["Spent 450 on lunch today.", 450, "food", "dining_out", { d: "today" }],
    ["Refund from Amazon 2 days ago 1299.", 1299, "shopping", null, { t: "refund", d: "2 days ago", m: "Amazon" }],
    ["Transferred 5000 to savings yesterday.", 5000, null, null, { t: "transfer", d: "yesterday" }],
    ["Bought vegetables for 450 on the 2nd.", 450, "food", "groceries", { d: "2nd" }]
  ]),

  /* ------------------------ Indian number formats -------------------- */
  ...rows("numbers", "expense", [
    ["Spent 1.5 lakh on gold jewellery.", 150000, "shopping"],
    ["Paid 20k rent.", 20000, "housing", "rent"],
    ["Received salary of 1.2 lakh.", 120000, "income_salary", "salary", { t: "income" }],
    ["Bought a laptop for 85k.", 85000, "shopping", "electronics"],
    ["Home loan of 50 lakh sanctioned.", 5000000, null, null, { t: "loan_disbursement" }],
    ["Spent 1500 rupees on lunch.", 1500, "food", "dining_out"],
    ["Paid ₹450 for petrol.", 450, "transport", "fuel"],
    ["Spent 2.5k on snacks.", 2500, "food", "dining_out"],
    ["Paid INR 1200 for the electricity bill.", 1200, "utilities", "electricity"],
    ["Bought a phone for 25,999.", 25999, "shopping", "electronics"],
    ["Spent ₹1,200 on a bus pass.", 1200, "transport", "public_transport"],
    ["Received 35,000 rs salary.", 35000, "income_salary", "salary", { t: "income" }],
    ["Paid 12,500 as the society maintenance.", 12500, "housing", "maintenance"],
    ["Grocery bill 2,349.50.", 2349.5, "food", "groceries"],
    ["Spent 1.25 lakh on the trip.", 125000, "travel", "vacation"],
    ["FD interest 8400 credited.", 8400, "income_investment", "interest", { t: "income" }],
    ["Paid 75k for the course.", 75000, "education", "courses"],
    ["Spent 5k on dinner.", 5000, "food", "dining_out"],
    ["Paid 450 rupaye for the haircut.", 450, "personal_care", "salon"],
    ["3k ka petrol.", 3000, "transport", "fuel"],
    ["Paid 2 lakhs towards the home loan principal.", 200000, null, null, { t: "loan_repayment" }],
    ["Investment matured at 2.5 lakh.", 250000, "income_investment", "capital_gains", { t: "income" }],
    ["Spent 50K on a weekend trip.", 50000, "travel", "vacation"],
    ["Paid ₹2,00,000 towards my home loan.", 200000, null, null, { t: "loan_repayment" }],
    ["Bought gold worth 1.5 lakh.", 150000, "shopping"]
  ])
];

export const GROUP_LABELS: Record<Group, string> = {
  simple: "Simple English",
  indian: "Indian English & brands",
  hinglish: "Hinglish",
  ambiguous: "Ambiguous (expects a question)",
  income: "Income",
  refund: "Refunds",
  transfer: "Transfers",
  reimbursement: "Reimbursements",
  loan: "Loan disbursement & repayment",
  recurring: "Recurring commitments",
  dates: "Relative dates",
  numbers: "Indian number formats"
};
