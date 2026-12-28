/**
 * ARTHA local database (IndexedDB through Dexie).
 *
 * Everything financial lives here and only here. Nothing in this database is
 * ever sent to a server, and no financial value is written to localStorage
 * (localStorage holds only UI preferences that contain no amounts).
 *
 * Schema changes follow Dexie's versioned migrations: add a new `version(n)`
 * block below with an `upgrade` callback instead of editing older versions.
 */
import Dexie, { type EntityTable } from "dexie";
import type {
  Account,
  AppSettings,
  AuditEntry,
  Bill,
  BillPayment,
  Budget,
  Conversation,
  Goal,
  ImportBatch,
  Message,
  RecurringSeries,
  Transaction,
  ValuationEntry
} from "@/types/finance";

export const DB_NAME = "artha";
export const DB_VERSION = 1;

/** Non-financial metadata (schema version, model download state, flags). */
export interface MetaEntry {
  key: string;
  value: unknown;
}

export class ArthaDatabase extends Dexie {
  accounts!: EntityTable<Account, "id">;
  valuations!: EntityTable<ValuationEntry, "id">;
  transactions!: EntityTable<Transaction, "id">;
  recurringSeries!: EntityTable<RecurringSeries, "id">;
  budgets!: EntityTable<Budget, "id">;
  goals!: EntityTable<Goal, "id">;
  bills!: EntityTable<Bill, "id">;
  billPayments!: EntityTable<BillPayment, "id">;
  importBatches!: EntityTable<ImportBatch, "id">;
  audit!: EntityTable<AuditEntry, "id">;
  settings!: EntityTable<AppSettings, "id">;
  conversations!: EntityTable<Conversation, "id">;
  messages!: EntityTable<Message, "id">;
  meta!: EntityTable<MetaEntry, "key">;

  constructor(name = DB_NAME) {
    super(name);
    this.version(DB_VERSION).stores({
      accounts: "id, type, archived, name",
      valuations: "id, accountId, date, [accountId+date]",
      transactions:
        "id, date, type, accountId, counterAccountId, categoryId, subcategoryId, merchant, parentId, seriesId, billId, goalId, importId, dedupeKey, source, [date+accountId], [accountId+date], [categoryId+date], [type+date], [merchant+date], [parentId]",
      recurringSeries: "id, active, lastGeneratedDate",
      budgets: "id, active, categoryId, [active+categoryId]",
      goals: "id, archived",
      bills: "id, active, startDate",
      billPayments: "id, billId, transactionId, dueDate, [billId+dueDate]",
      importBatches: "id, importedAt",
      audit: "id, at, entity, entityId, [entity+entityId], [at+entity]",
      settings: "id",
      conversations: "id, updatedAt",
      messages: "id, conversationId, createdAt, [conversationId+createdAt]",
      meta: "key"
    });
  }
}

let instance: ArthaDatabase | null = null;

export function getDb(): ArthaDatabase {
  if (!instance) instance = new ArthaDatabase();
  return instance;
}

/** Test helper: close and forget the singleton so a fresh database can be opened. */
export function resetDbForTests(): void {
  if (instance) {
    instance.close();
    instance = null;
  }
}

export async function getMeta<T>(key: string, fallback: T): Promise<T> {
  const entry = await getDb().meta.get(key);
  return entry ? (entry.value as T) : fallback;
}

export async function setMeta(key: string, value: unknown): Promise<void> {
  await getDb().meta.put({ key, value });
}

/** Ask the browser to keep the data from being evicted under storage pressure. */
export async function requestPersistentStorage(): Promise<boolean> {
  if (typeof navigator === "undefined" || !navigator.storage?.persist) return false;
  try {
    return await navigator.storage.persist();
  } catch {
    return false;
  }
}

export async function persistentStorageStatus(): Promise<{ persisted: boolean; estimateBytes: number | null }> {
  let persisted = false;
  let estimateBytes: number | null = null;
  try {
    if (typeof navigator !== "undefined" && navigator.storage) {
      persisted = await navigator.storage.persisted();
      const estimate = await navigator.storage.estimate();
      estimateBytes = estimate.usage ?? null;
    }
  } catch {
    // Storage APIs can be unavailable (private mode); the app still works.
  }
  return { persisted, estimateBytes };
}
