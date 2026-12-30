import Dexie, { type EntityTable } from "dexie";
import type { ParsedReceipt } from "../parser/types";
import type { Category } from "../stats/category";

export interface Member {
  id: string;
  name: string;
}

export interface Trip {
  id: string;
  name: string;
  startDate?: string;
  endDate?: string;
  members: Member[];
  /** Won per 100 yen for this trip, typed by the user or loaded from the reference rate. */
  krwPer100Jpy?: number;
  /** Date of the reference rate. Missing when the rate was typed by hand. */
  krwRateDate?: string;
  createdAt: number;
}

export interface ReceiptSplit {
  mode: "equal" | "items";
  /** Member who paid at the register. */
  paidBy?: string;
  /** Item index -> members sharing that item. A missing entry means everyone. */
  assignments: Record<number, string[]>;
  /** Yen owed per member, computed when the split was saved. */
  shares: Record<string, number>;
}

export interface ReceiptRecord {
  id: string;
  tripId: string;
  /** Empty when the receipt was typed in by hand. */
  imageDataUrl: string;
  parsed: ParsedReceipt;
  /** Original Japanese text -> Korean. */
  translated: Record<string, string>;
  split?: ReceiptSplit;
  /** Set when the user overrides the category guessed from the store name. */
  category?: Category;
  /** When the user last corrected the recognized data. */
  editedAt?: number;
  createdAt: number;
}

// Import this module from client components only: IndexedDB does not exist on the server.
export const db = new Dexie("reshi") as Dexie & {
  trips: EntityTable<Trip, "id">;
  receipts: EntityTable<ReceiptRecord, "id">;
};

db.version(1).stores({
  trips: "id, createdAt",
  receipts: "id, tripId, createdAt",
});

/** Shown when IndexedDB refuses a write, for example because the phone is out of space. */
export const SAVE_FAILED = "저장하지 못했습니다. 기기의 저장 공간을 확인한 뒤 다시 시도해 주세요.";

/** `crypto.randomUUID` needs a secure context, which a phone on the LAN dev server (http) is not. */
export function newId(): string {
  if (typeof crypto.randomUUID === "function") return crypto.randomUUID();
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}
