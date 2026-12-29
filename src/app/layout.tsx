import type { Metadata, Viewport } from "next";
import { Inter, JetBrains_Mono, Newsreader } from "next/font/google";
import "katex/dist/katex.min.css";
import "./globals.css";
import { PwaProvider } from "@/components/pwa/pwa-register";
import { FirebaseAnalyticsProvider } from "@/components/analytics/firebase-analytics-provider";

const samSans = Inter({
  subsets: ["latin"],
  variable: "--font-sam-sans",
  display: "swap",
});

const samSerif = Newsreader({
  subsets: ["latin"],
  variable: "--font-sam-serif",
  display: "swap",
});

const samMono = JetBrains_Mono({
  subsets: ["latin"],
  variable: "--font-sam-mono",
  display: "swap",
});

export const metadata: Metadata = {
  title: "SAM — Sistema de Anotações e Mapeamento",
  description:
    "Sistema de Anotações e Mapeamento com pastas, conexões, quadros visuais e Assistente de IA.",
  manifest: "/manifest.webmanifest",
  icons: {
    icon: [
      { url: "/icons/favicon-32.png", sizes: "32x32", type: "image/png" },
      { url: "/icons/icon-192.png", sizes: "192x192", type: "image/png" },
    ],
    apple: [{ url: "/icons/apple-touch-icon.png", sizes: "180x180", type: "image/png" }],
  },
  appleWebApp: {
    capable: true,
    statusBarStyle: "default",
    title: "SAM",
  },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  maximumScale: 1,
  viewportFit: "cover",
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#FAF5ED" },
    { media: "(prefers-color-scheme: dark)", color: "#141312" },
  ],
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="pt-BR"
      className={`${samSans.variable} ${samSerif.variable} ${samMono.variable}`}
      suppressHydrationWarning
    >
      <body className="font-sans">
        <FirebaseAnalyticsProvider />
        <PwaProvider>{children}</PwaProvider>
      </body>
    </html>
  );
}
