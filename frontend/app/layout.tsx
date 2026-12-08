import type { Metadata, Viewport } from "next";
import { Geist, Geist_Mono, Instrument_Serif, Space_Mono } from "next/font/google";
import "./globals.css";

// Fonts are downloaded at build time and served with the app (no runtime requests).
const geistSans = Geist({ variable: "--font-geist-sans", subsets: ["latin"] });
const geistMono = Geist_Mono({ variable: "--font-geist-mono", subsets: ["latin"] });
const serif = Instrument_Serif({
  variable: "--font-serif",
  subsets: ["latin"],
  weight: "400",
  style: ["normal", "italic"],
});

// Brand wordmark only: the letter tiles of the Unscramble name.
const tile = Space_Mono({ variable: "--font-tile", subsets: ["latin"], weight: "700" });

export const metadata: Metadata = {
  title: "Unscramble: reads the CAPTCHAs built to defeat OCR",
  description:
    "Decodes 6-character distorted CAPTCHAs in a single forward pass with a fine-tuned ResNet-18, with a confidence score for every character.",
};

export const viewport: Viewport = {
  themeColor: "#0f1b33",
  colorScheme: "dark",
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en" className={`${geistSans.variable} ${geistMono.variable} ${serif.variable} ${tile.variable} h-full antialiased`}>
      <body className="min-h-full flex flex-col">{children}</body>
    </html>
  );
}
