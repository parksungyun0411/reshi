import type { Metadata } from "next";

// The page is a client component, which cannot export metadata itself.
export const metadata: Metadata = { title: "영수증 내용 수정 - reshi" };

export default function Layout({ children }: { children: React.ReactNode }) {
  return children;
}
