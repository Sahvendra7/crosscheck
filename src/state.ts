import { DatabaseSync } from "node:sqlite";
import { SqliteByteStore } from "@future-agi/omega-core";

export interface State {
  get<T>(key: string): Promise<T | undefined>;
  set<T>(key: string, value: T): Promise<void>;
  close(): void;
}

const encoder = new TextEncoder();
const decoder = new TextDecoder();

export function openState(dbPath: string): State {
  const db = new DatabaseSync(dbPath);
  const store = new SqliteByteStore(db, { table: "cc_state" });
  return {
    async get<T>(key: string): Promise<T | undefined> {
      const [bytes] = await store.mget([key]);
      return bytes === undefined ? undefined : (JSON.parse(decoder.decode(bytes)) as T);
    },
    async set<T>(key: string, value: T): Promise<void> {
      const json = JSON.stringify(value);
      if (json === undefined) throw new TypeError("state value is not JSON-serializable");
      await store.mset([[key, encoder.encode(json)]]);
    },
    close() {
      db.close();
    },
  };
}
