import Link from "next/link";
import type { ReactNode } from "react";

/** Shown instead of a page whose trip or receipt is not in this browser. */
export function Missing({ children }: { children: ReactNode }) {
  return (
    <div className="space-y-3">
      <h1>{children}</h1>
      <Link href="/" className="text-teal-700 underline">
        여행 목록으로
      </Link>
    </div>
  );
}
