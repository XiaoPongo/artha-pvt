/**
 * India-first spending taxonomy.
 *
 * `keywords` power the deterministic (no-AI) transaction interpreter and the
 * suggested-category lookup. They mix Indian English, brand names and Hinglish
 * so that ordinary entries like "bijli bill" or "450 ka petrol" resolve locally.
 * `weak` keywords (people, generic verbs) are only considered when no strong
 * keyword matches, so "gift for my sister" stays a gift.
 */

export interface SubcategoryConfig {
  id: string;
  label: string;
  keywords: string[];
  weak: string[];
}

export interface CategoryConfig {
  id: string;
  label: string;
  kind: "expense" | "income";
  essential: boolean;
  icon: string;
  subcategories: SubcategoryConfig[];
}

const sub = (id: string, label: string, keywords: string[], weak: string[] = []): SubcategoryConfig => ({
  id,
  label,
  keywords,
  weak
});

export const CATEGORIES: CategoryConfig[] = [
  {
    id: "food",
    label: "Food",
    kind: "expense",
    essential: true,
    icon: "Utensils",
    subcategories: [
      sub("groceries", "Groceries", [
        "grocery", "groceries", "kirana", "kirane", "supermarket", "super market", "vegetables", "veggies", "sabzi", "fruits", "fruit",
        "milk", "doodh", "bread", "eggs", "anda", "dmart", "bigbasket", "big basket", "blinkit", "zepto", "instamart",
        "reliance smart", "spencer", "jiomart", "daily needs", "ration", "rashan", "provisions", "amazon fresh", "sabzi mandi", "bazar", "bazaar", "mandi"
      ]),
      sub("dining_out", "Eating out", [
        "dinner", "lunch", "breakfast", "brunch", "restaurant", "cafe", "café", "coffee shop", "coffee", "pizza", "burger",
        "biryani", "dosa", "idli", "chole", "food court", "eat out", "eating out", "ate out", "chai", "tea", "snacks", "snack",
        "street food", "poha", "vada", "samosa", "ice cream", "dessert", "cake", "pastry", "brownie", "waffles", "pancake", "chocolate", "chocolates", "barbeque", "barbecue", "bbq", "kfc", "mcdonald", "dominos", "pizza hut", "starbucks",
        "cafe coffee day", "chaayos", "third wave", "blue tokai", "parota", "paratha", "thali", "nihari", "kulfi", "shake"
      ], ["food", "khana", "khane", "meal", "eat"]),
      sub("food_delivery", "Food delivery", [
        "swiggy", "zomato", "food delivery", "ordered food", "order food", "online food", "eatfit", "freshmenu", "box8", "magicpin"
      ]),
      sub("drinks", "Drinks & nightlife", [
        "beer", "wine", "alcohol", "liquor", "bar", "pub", "nightclub", "whisky", "whiskey", "vodka", "rum", "daru", "sharab",
        "theka", "wine shop", "liquor shop", "cocktail", "brewery", "microbrewery", "hookah"
      ])
    ]
  },
  {
    id: "transport",
    label: "Transport",
    kind: "expense",
    essential: true,
    icon: "Car",
    subcategories: [
      sub("fuel", "Fuel", [
        "petrol", "diesel", "cng", "fuel", "gas station", "filling station", "petrol pump", "petrol bunk", "fuel up", "refuel",
        "tank full", "tankup", "indian oil", "indianoil", "iocl", "hpcl", "hindustan petroleum", "bharat petroleum", "bpcl",
        "shell", "nayara", "essar", "fuel point", "bunk"
      ], ["tank"]),
      sub("ride_hailing", "Cabs & autos", [
        "uber", "ola", "rapido", "auto rickshaw", "rickshaw", "cab", "taxi", "bike ride", "cab ride", "quick ride", "blusmart",
        "indrive", "ola auto", "uber auto", "cab booking", "auto fare", "taxi ride"
      ], ["auto"]),
      sub("public_transport", "Public transport", [
        "metro", "bus", "local train", "metro card", "metro recharge", "delhi metro", "namm metro",
        "bmtc", "best bus", "bus pass", "metro fare", "bus fare", "bus ticket", "subway", "transport card", "rapid metro", "bus stand"
      ]),
      sub("parking_tolls", "Parking & tolls", ["toll", "toll charges", "toll tax", "toll plaza", "fastag", "fast tag", "parking", "parking fee", "parking lot", "valet"]),
      sub("vehicle_care", "Vehicle care", [
        "car service", "bike service", "servicing", "car repair", "bike repair", "vehicle repair", "tyre", "tire", "battery", "car wash",
        "bike wash", "car accessories", "spare parts", "puncture", "engine oil", "car care", "vehicle repair", "workshop", "garage",
        "mechanic", "detailing", "service center", "service centre"
      ], ["service", "washing"])
    ]
  },
  {
    id: "housing",
    label: "Housing",
    kind: "expense",
    essential: true,
    icon: "Home",
    subcategories: [
      sub("rent", "Rent", [
        "rent", "kiraya", "kiranaya", "landlord", "monthly rent", "room rent", "rent paid", "flat rent", "house rent", "rent for"
      ], ["ghar", "house"]),
      sub("maintenance", "Society maintenance", [
        "maintenance", "society", "society charges", "society fee", "apartment charges", "society maintenance", "building charges",
        "amenity", "amenities", "clubhouse"
      ]),
      sub("home_services", "Home services", [
        "maid", "cook", "cleaning", "plumber", "electrician", "carpenter", "home repair", "repair", "repairs", "housekeeping", "domestic help",
        "kaamwali", "bai", "sweeper", "pest control", "painter", "painting", "deep cleaning", "mason", "handyman", "urban company"
      ]),
      sub("home_goods", "Home & furniture", [
        "furniture", "appliance", "appliances", "home decor", "decor", "curtains", "mattress", "sofa", "table", "chair", "ikea", "pressure cooker", "cooker", "microwave", "oven", "fridge", "refrigerator", "washing machine", "water purifier", "mixer", "grinder", "chimney", "air conditioner", "geyser", "heater", "cooler", "cooktop", "stove",
        "home centre", "homecentre", "lighting", "lights", "kitchenware", "cookware", "utensils", "furnishing", "cushions",
        "household items", "home goods", "home essentials", "pepperfry", "urban ladder", "damro", "blanket", "pillow"
      ])
    ]
  },
  {
    id: "utilities",
    label: "Utilities & telecom",
    kind: "expense",
    essential: true,
    icon: "Zap",
    subcategories: [
      sub("electricity", "Electricity", [
        "electricity", "electricity bill", "bijli", "power bill", "light bill", "energy bill", "bescom", "mseb", "msedcl",
        "tata power", "adani electricity", "cesc", "torrent power", "kseb", "pgvcl", "uppcl", "dgvcl", "mpeb", "cspdcl", "jspdl",
        "bses", "ndpl", "tpddl", "bypl", "brpl", "kedl", "apdcl", "tsnpdcl", "electricity board", "power corp"
      ], ["electric", "power"]),
      sub("water", "Water", ["water bill", "water tank", "tanker", "water supply", "drinking water", "can water", "bisleri", "water can"]),
      sub("cooking_gas", "Cooking gas", [
        "gas cylinder", "lpg", "cooking gas", "indane", "bharat gas", "hp gas", "hpgas", "cylinder", "gas agency", "gas booking"
      ], ["gas"]),
      sub("mobile", "Mobile", [
        "mobile recharge", "recharge", "prepaid", "postpaid", "mobile bill", "phone bill", "phone recharge", "airtel", "jio",
        "reliance jio", "vodafone", "idea", "bsnl", "vodafone idea", "sim", "data pack", "mobile plan", "plan recharge"
      ], ["mobile", "vi"]),
      sub("broadband", "Internet", [
        "broadband", "internet", "wifi", "wi-fi", "internet bill", "fiber", "fibre", "hathway", "act fiber", "act fibernet",
        "airtel fiber", "jio fiber", "jiofiber", "tata play fiber", "excitel", "you broadband", "spectra"
      ]),
      sub("tv", "Cable & DTH", ["dth", "cable", "tata play", "tata sky", "dish tv", "dishtv", "d2h", "airtel dth", "sun direct", "cable tv", "set top box"])
    ]
  },
  {
    id: "health",
    label: "Health",
    kind: "expense",
    essential: true,
    icon: "HeartPulse",
    subcategories: [
      sub("pharmacy", "Pharmacy", [
        "medicines", "medicine", "meds", "medical store", "pharmacy", "chemist", "dawai", "dawaai", "tablet", "tablets",
        "capsule", "syrup", "prescription", "apollo pharmacy", "medplus", "netmeds", "pharmeasy", "1mg", "tata 1mg",
        "first aid", "thermometer", "medical shop", "bandage"
      ]),
      sub("doctor", "Doctor & clinic", [
        "doctor", "doctor fee", "consultation", "consult", "clinic", "physician", "dentist", "dental", "dermatologist",
        "checkup", "check-up", "general physician", "pediatrician", "eye check", "eye test", "physiotherapy", "therapy session"
      ]),
      sub("hospital", "Hospital", [
        "hospital", "surgery", "operation", "admission", "admitted", "emergency", "treatment", "ipd", "hospital bill",
        "nursing home", "procedure"
      ]),
      sub("diagnostics", "Diagnostics", [
        "lab test", "blood test", "xray", "x-ray", "mri", "ct scan", "scan", "ultrasound", "health checkup", "health check",
        "diagnostic", "diagnostics", "pathology", "lal path", "metropolis", "thyrocare", "blood work", "urine test"
      ], ["test"]),
      sub("fitness", "Fitness", [
        "gym", "yoga", "fitness", "cult", "cultfit", "gold's gym", "anytime fitness", "trainer", "personal trainer", "swimming", "zumba"
      ], ["sports"])
    ]
  },
  {
    id: "shopping",
    label: "Shopping",
    kind: "expense",
    essential: false,
    icon: "ShoppingBag",
    subcategories: [
      sub("clothing", "Clothing & footwear", [
        "clothes", "clothing", "shirt", "shirts", "jeans", "trousers", "pants", "kurta", "saree", "sari", "sneakers", "shoes",
        "footwear", "sandals", "chappal", "slippers", "jacket", "hoodie", "t-shirt", "tshirt", "dress", "outfit", "zara", "h&m",
        "myntra", "ajio", "nike", "adidas", "puma", "bata", "woodland", "campus", "zudio", "westside", "lifestyle", "shoppers stop",
        "pantaloons", "max fashion", "fabindia", "biba", "van heusen", "allen solly", "levis", "levi's", "joote", "joota", "kapde"
      ]),
      sub("electronics", "Electronics", [
        "laptop", "macbook", "mobile phone", "smartphone", "tv", "television", "headphones", "earbuds", "earphones", "buds",
        "camera", "tablet", "ipad", "smartwatch", "speaker", "charger", "power bank", "monitor", "keyboard", "mouse", "playstation",
        "ps5", "xbox", "gaming laptop", "reliance digital", "croma", "vijay sales", "apple store", "oneplus", "mi store", "xiaomi",
        "boat", "noise", "gadgets", "gadget", "electronics", "electronic", "dell", "lenovo", "asus", "printer", "smart tv", "ac ", "ac,"
      ], ["phone", "mobile", "watch", "console", "new phone", "new mobile"]),
      sub("gifts", "Gifts", ["gift", "gifts", "present", "birthday gift", "anniversary gift", "wedding gift", "return gift", "flowers", "bouquet", "fern", "archies"]),
      sub("general", "General shopping", [
        "shopping", "amazon", "flipkart", "amazon purchase", "online shopping", "meesho", "snapdeal", "sale", "departmental", "gold", "jewellery", "jewelry", "jeweller",
        "decathlon", " supermarket", "store"
      ], ["bought", "purchase", "purchased", "ordered", "order"])
    ]
  },
  {
    id: "personal_care",
    label: "Personal care",
    kind: "expense",
    essential: false,
    icon: "Scissors",
    subcategories: [
      sub("salon", "Salon & grooming", [
        "haircut", "hair cut", "salon", "parlour", "parlor", "spa", "grooming", "beard", "trim", "shave", "shaving", "facial",
        "manicure", "pedicure", "hair colour", "hair color", "hair spa", "styling", "barber", "naturals", "lakme salon"
      ]),
      sub("cosmetics", "Beauty & cosmetics", [
        "cosmetics", "makeup", "skincare", "skin care", "perfume", "deodorant", "cream", "shampoo", "lotion", "serum",
        "sunscreen", "nykaa", "beauty products", "personal hygiene", "toiletries", "toothpaste", "toothbrush", "paste", "soap", "body wash"
      ])
    ]
  },
  {
    id: "entertainment",
    label: "Entertainment",
    kind: "expense",
    essential: false,
    icon: "Clapperboard",
    subcategories: [
      sub("streaming", "Streaming & subscriptions", [
        "netflix", "prime video", "amazon prime", "disney", "hotstar", "jiocinema", "spotify", "youtube", "zee5", "sony liv",
        "sonyliv", "subscription", "subscribe", "apple tv", "hbo", "crunchyroll", "ott", "gaana", "wynk", "audible"
      ], ["prime"]),
      sub("movies", "Movies & events", [
        "movie", "movies", "film", "cinema", "pvr", "inox", "cinepolis", "carnival", "bookmyshow", "book my show", "movie ticket",
        "movie tickets", "film ticket", "concert", "standup", "stand-up", "comedy show", "live show", "play", "drama", "event",
        "exhibition", "cricket", "ipl", "show"
      ], ["tickets", "ticket", "match"]),
      sub("hobbies", "Hobbies & games", [
        "steam", "gaming", "in-app purchase", "pubg", "bgmi", "hobby", "craft", "art supplies", "instrument", "guitar",
        "photography", "board game", "puzzle"
      ], ["game", "games", "music"])
    ]
  },
  {
    id: "education",
    label: "Education",
    kind: "expense",
    essential: true,
    icon: "GraduationCap",
    subcategories: [
      sub("fees", "Fees", [
        "fees", "fee", "tuition", "school fees", "college fees", "semester", "exam fee", "admission", "coaching", "hostel fees",
        "course fee", "nursery", "playgroup", "tuition fee", "exam fees", "university"
      ], ["school", "college", "tution"]),
      sub("courses", "Courses & learning", [
        "course", "courses", "udemy", "coursera", "upgrad", "scaler", "unacademy", "byju", "byjus", "vedantu", "whitehat",
        "coding", "online course", "training", "workshop", "certification", "classes", "masterclass", "skillshare"
      ], ["class", "exam"]),
      sub("supplies", "Books & supplies", [
        "stationery", "notebook", "notebooks", "pens", "books", "book", "school bag", "uniform", "textbook", "kindle book",
        "study material", "school supplies", "exam pad", "pencil box"
      ])
    ]
  },
  {
    id: "travel",
    label: "Travel",
    kind: "expense",
    essential: false,
    icon: "Plane",
    subcategories: [
      sub("flights", "Flights", [
        "flight", "flights", "air ticket", "airline", "airlines", "air india", "indigo", "spicejet", "vistara", "akasa",
        "makemytrip", "make my trip", "ixigo", "cleartrip", "goibibo", "yatra", "plane", "airfare", "air fare", "boarding"
      ]),
      sub("stay", "Hotels & stays", [
        "hotel", "hotels", "stay", "resort", "airbnb", "oyo", "homestay", "hostel", "lodge", "guest house", "checkin",
        "accommodation", "treebo", "fabhotels"
      ], ["booking"]),
      sub("train", "Train travel", [
        "train", "trains", "irctc", "tatkal", "railway", "rail", "shatabdi", "rajdhani", "vande bharat", "duronto", "2ac", "3ac",
        "sleeper", "train ticket", "train fare", "railway ticket"
      ]),
      sub("vacation", "Vacation & trips", [
        "vacation", "holiday", "trip", "tour", "package", "visa", "itinerary", "sightseeing", "safari", "cruise", "trek",
        "camping", "goa", "manali", "kashmir", "rajasthan", "kerala", "ladakh", "pondicherry", "andaman", "shimla", "darjeeling"
      ], ["yatra", "safar"])
    ]
  },
  {
    id: "insurance",
    label: "Insurance",
    kind: "expense",
    essential: true,
    icon: "ShieldCheck",
    subcategories: [
      sub("health", "Health insurance", ["health insurance", "mediclaim", "medical insurance", "family floater", "star health", "hdfc ergo", "care health", "niva bupa"]),
      sub("life", "Life insurance", ["life insurance", "term insurance", "term plan", "lic", "lic premium", "hdfc life", "icici prudential", "max life", "sbi life", "tata aia", "bajaj allianz"]),
      sub("vehicle", "Vehicle insurance", ["car insurance", "bike insurance", "vehicle insurance", "motor insurance", "third party insurance", "zero dep", "own damage"]),
      sub("general", "Other insurance", ["insurance", "premium", "policy premium", "travel insurance", "home insurance", "accident insurance", "beema", "bima"], ["policy"])
    ]
  },
  {
    id: "family",
    label: "Family & giving",
    kind: "expense",
    essential: true,
    icon: "Users",
    subcategories: [
      sub("kids", "Kids", [
        "kids", "kid", "child", "baby", "diapers", "diaper", "toys", "toy", "school bus", "daycare", "creche", "baby food",
        "children", "baby products", "first cry", "firstcry", "mothercare"
      ], ["son", "daughter"]),
      sub("family_support", "Family support", [
        "family support", "allowance", "pocket money", "household help", "in-laws", "in laws"
      ], ["parents", "mother", "father", "mom", "dad", "mummy", "papa", "sister", "brother", "wife", "husband", "relative", "bhai", "behen"]),
      sub("charity", "Charity & offerings", [
        "donation", "donate", "charity", "temple", "offering", "daan", "dhaan", "ngo", "church", "mosque", "gurudwara",
        "seva", "prasad", "fundraiser", "crowdfunding", "old age home", "anna", "chadhava", "chadhawa"
      ], ["trust", "foundation", "fund"])
    ]
  },
  {
    id: "pets",
    label: "Pets",
    kind: "expense",
    essential: true,
    icon: "PawPrint",
    subcategories: [
      sub("pet_food", "Pet food", ["pet food", "dog food", "cat food", "dog treats", "pedigree", "royal canin", "whiskas", "drools", "kutte ka khana", "billi ka khana"]),
      sub("vet", "Vet & healthcare", ["vet", "veterinary", "vaccination", "dog grooming", "pet grooming", "kennel", "pet clinic"]),
      sub("pet_supplies", "Pet supplies", ["pet supplies", "leash", "collar", "litter", "aquarium", "fish food", "cage", "bird feed", "pet accessories", "harness"], ["pet", "pets", "dog", "cat"])
    ]
  },
  {
    id: "finance_costs",
    label: "Fees & taxes",
    kind: "expense",
    essential: true,
    icon: "Receipt",
    subcategories: [
      sub("bank_charges", "Bank charges", [
        "bank charge", "bank charges", "charges", "atm fee", "atm charges", "minimum balance", "penalty", "fine", "late fee",
        "late fees", "processing fee", "convenience fee", "platform fee", "service charge", "annual fee", "joining fee",
        "forex", "markup", "sms charge", "imps charge", "neft charge"
      ]),
      sub("interest", "Interest", ["interest", "loan interest", "credit card interest", "emi interest", "finance charges", "interest paid"]),
      sub("taxes", "Taxes", ["income tax", "tax", "taxes", "gst", "tds", "professional tax", "advance tax", "self assessment", "capital gains tax", "property tax", "itr", "cess", "customs duty"])
    ]
  },
  {
    id: "other",
    label: "Other",
    kind: "expense",
    essential: false,
    icon: "Sparkles",
    subcategories: [
      sub("cash", "Cash withdrawal", ["cash withdrawal", "withdrew", "atm withdrawal", "cash out"]),
      sub("misc", "Miscellaneous", [], ["misc", "miscellaneous", "stuff", "things", "something", "various", "expense"])
    ]
  },
  /* ---------------- Income ---------------- */
  {
    id: "income_salary",
    label: "Salary",
    kind: "income",
    essential: true,
    icon: "Briefcase",
    subcategories: [
      sub("salary", "Salary", [
        "salary", "paycheck", "pay cheque", "wages", "stipend", "tankhwah", "vetan", "salary credited", "payday", "in-hand",
        "in hand", " credited", "salary advance", "advance from work"
      ], ["pay", "income", "advance"]),
      sub("bonus", "Bonus & incentives", [
        "bonus", "incentive", "incentives", "appraisal", "performance pay", "variable pay", "joining bonus", "commission",
        "overtime", "arrears", "leave encashment", "rsu", "esop"
      ])
    ]
  },
  {
    id: "income_freelance",
    label: "Freelance & business",
    kind: "income",
    essential: false,
    icon: "Laptop",
    subcategories: [
      sub("freelance", "Freelance", [
        "freelance", "freelancing", "client", "client payment", "project payment", "gig", "consulting", "consultancy",
        "contract payment", "invoice", "upwork", "fiverr", "side project", "side hustle"
      ], ["project"]),
      sub("business", "Business income", [
        "business", "business income", "store sales", "sales", "revenue", "trade", "business payment", "service payment",
        "shop income"
      ], [])
    ]
  },
  {
    id: "income_investment",
    label: "Investment returns",
    kind: "income",
    essential: false,
    icon: "TrendingUp",
    subcategories: [
      sub("interest", "Interest earned", ["interest received", "interest earned", "savings interest", "fd interest", "fixed deposit interest", "rd interest", "bank interest"], ["interest"]),
      sub("dividend", "Dividends", ["dividend", "dividends", "mutual fund dividend", "stock dividend", "payout"]),
      sub("capital_gains", "Capital gains & maturity", ["capital gain", "capital gains", "maturity", "maturity amount", "matured", "redemption", "stocks sold", "shares sold", "bonus shares", "buyback"], ["profit"])
    ]
  },
  {
    id: "income_other",
    label: "Other income",
    kind: "income",
    essential: false,
    icon: "HandCoins",
    subcategories: [
      sub("cashback", "Cashback & rewards", [
        "cashback", "cash back", "reward", "rewards", "reward points", "scratch card", "coupon", "voucher", "loyalty", "offer"
      ], ["points"]),
      sub("gift", "Gifts received", ["gift", "gifts", "cash gift", "birthday gift", "shagun", "wedding gift", "token", "blessing", "inheritance"]),
      sub("rental", "Rental income", ["rent received", "rental", "rent income", "tenant", "rent from", "rental income", "lease", "sublet"], ["rent"]),
      sub("other", "Other income", ["income", "payment received", "money received", "cash prize", "prize", "winning", "lottery", "tournament"])
    ]
  }
];

/* ------------------------------------------------------------------ */
/* Lookup helpers                                                     */
/* ------------------------------------------------------------------ */

const byId = new Map<string, CategoryConfig>();
const subIndex = new Map<string, { parent: CategoryConfig; sub: SubcategoryConfig }>();
for (const c of CATEGORIES) {
  byId.set(c.id, c);
  for (const s of c.subcategories) subIndex.set(s.id, { parent: c, sub: s });
}

export function allCategories(): CategoryConfig[] {
  return CATEGORIES;
}

export function expenseCategories(): CategoryConfig[] {
  return CATEGORIES.filter((c) => c.kind === "expense");
}

export function incomeCategories(): CategoryConfig[] {
  return CATEGORIES.filter((c) => c.kind === "income");
}

export function categoryById(id: string | null | undefined): CategoryConfig | undefined {
  return id ? byId.get(id) : undefined;
}

export function subcategoryById(id: string | null | undefined): { parent: CategoryConfig; sub: SubcategoryConfig } | undefined {
  return id ? subIndex.get(id) : undefined;
}

/** Resolve a category/subcategory pair to display labels. */
export function categoryLabels(categoryId: string | null, subcategoryId: string | null): { category: string; subcategory: string | null } {
  const resolved = subcategoryById(subcategoryId);
  if (resolved && (!categoryId || resolved.parent.id === categoryId)) {
    return { category: resolved.parent.label, subcategory: resolved.sub.label };
  }
  const c = categoryById(categoryId);
  return { category: c?.label ?? "Uncategorised", subcategory: null };
}

/** Parent category for a subcategory id. */
export function parentOfSubcategory(subcategoryId: string | null | undefined): CategoryConfig | undefined {
  return subcategoryId ? subIndex.get(subcategoryId)?.parent : undefined;
}
