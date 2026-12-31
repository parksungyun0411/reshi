import type { Metadata } from "next";

// The page is a client component, which cannot export metadata itself.
export const metadata: Metadata = { title: "지출 통계 - reshi" };

export default function Layout({ children }: { children: React.ReactNode }) {
  return children;
}
