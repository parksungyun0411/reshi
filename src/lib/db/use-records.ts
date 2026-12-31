"use client";

import { useLiveQuery } from "dexie-react-hooks";
import { useEffect, useState } from "react";
import { db } from "./db";

/**
 * `useLiveQuery` that throws to error.tsx when the browser refuses to open IndexedDB, for example with all cookies
 * blocked. `useLiveQuery` alone stays undefined then, and the page would say "불러오는 중..." forever.
 */
export function useRecords<T>(query: () => Promise<T>, deps: unknown[]): T | undefined {
  const [failure, setFailure] = useState<Error>();
  useEffect(() => {
    db.open().catch(setFailure);
  }, []);
  const records = useLiveQuery(query, deps);
  if (failure) throw failure;
  return records;
}
