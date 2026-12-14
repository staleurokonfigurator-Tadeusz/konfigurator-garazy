import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Konfigurator Garaży 3D",
  description: "Zbuduj swój własny garaż w 3D i poproś o wycenę online.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="pl" className="antialiased">
      <body>{children}</body>
    </html>
  );
}
