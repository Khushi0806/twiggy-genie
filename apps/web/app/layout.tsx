import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = { title: "Twiggy Genie · Food, figured out", description: "A diet-aware food ordering companion with live menus and clear order confirmation." };

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="en"><body>{children}</body></html>;
}
