import type { Metadata } from "next";
import { GeistSans } from "geist/font/sans";
import { GeistMono } from "geist/font/mono";
import { ThemeProvider } from "next-themes";
import { ChatWidget } from "@/components/chat/chat-widget";
import { ShopProvider } from "@/context/shop";
import "./globals.css";

export const metadata: Metadata = {
  metadataBase: new URL("https://shop.pawa.my.id"),
  title: "PAWA Shop — Produk Digital",
  description: "Langganan AI, kredit API, aplikasi desain, VPN, dan streaming di PAWA Shop.",
  alternates: { canonical: "/" },
  robots: { index: false, follow: false },
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="id" className={`${GeistSans.variable} ${GeistMono.variable}`} suppressHydrationWarning>
      <body>
        <ThemeProvider attribute="class" defaultTheme="light" enableSystem={false} storageKey="pawa-shop-theme">
          <ShopProvider>{children}<ChatWidget /></ShopProvider>
        </ThemeProvider>
      </body>
    </html>
  );
}
