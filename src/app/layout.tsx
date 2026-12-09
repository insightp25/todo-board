import type { Metadata } from "next";
import { Inter } from "next/font/google";
import "./globals.css";

// Open-source stand-in for Airbnb Cereal (not licensed here); the font stack in globals.css
// still lists Cereal and Circular first, so they win wherever they are installed.
const inter = Inter({
  variable: "--font-sans",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: "할 일 보드",
  description: "일일·주간·1년 목표를 보드로 관리하는 할 일 앱",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="ko" className={inter.variable}>
      <body>{children}</body>
    </html>
  );
}
