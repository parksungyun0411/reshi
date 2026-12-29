import type { Metadata, Viewport } from "next";
import Link from "next/link";
import "./globals.css";
import { Offline } from "./offline";

export const metadata: Metadata = {
  title: "reshi - 일본 영수증 스캐너",
  description: "일본 영수증을 찍으면 한국어로 번역하고 여행 경비를 나눠 줍니다.",
  manifest: "/manifest.webmanifest",
  icons: { apple: "/apple-touch-icon.png" },
  appleWebApp: { capable: true, title: "reshi", statusBarStyle: "default" },
};

export const viewport: Viewport = {
  themeColor: "#0f766e",
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="ko" className="h-full antialiased">
      <body className="min-h-full">
        <header className="sticky top-0 z-10 border-b border-slate-200 bg-white/90 backdrop-blur">
          <div className="mx-auto flex h-12 max-w-md items-center px-4">
            <Link href="/" className="text-lg font-bold tracking-tight text-teal-700">
              reshi
            </Link>
            <span className="ml-2 text-xs text-slate-500">일본 영수증 스캐너</span>
          </div>
        </header>
        <Offline />
        <main className="mx-auto max-w-md px-4 pb-16 pt-4">{children}</main>
      </body>
    </html>
  );
}
