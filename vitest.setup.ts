import "fake-indexeddb/auto";
import { afterEach } from "vitest";
import { resetDbForTests } from "@/lib/db/schema";

// Every test gets an empty database: the singleton is closed and the
// underlying IndexedDB deleted between files.
afterEach(async () => {
  resetDbForTests();
  if (typeof indexedDB !== "undefined" && typeof indexedDB.databases === "function") {
    try {
      for (const db of await indexedDB.databases()) if (db.name) indexedDB.deleteDatabase(db.name);
    } catch {
      // Some environments do not expose databases(); the reset above suffices.
    }
  }
});
