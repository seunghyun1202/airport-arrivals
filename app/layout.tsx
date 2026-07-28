import type { Metadata, Viewport } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "인천공항 도착 실시간 보드",
  description:
    "인천공항 도착편 전체를 편명 입력 없이 한 화면에서. 지연·결항 실시간 반영, 출구·수하물수취대 안내. 콜밴·주차대행·픽업 대기용 실시간 도착 정보.",
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="ko" className="h-full antialiased">
      <body className="min-h-full flex flex-col bg-neutral-100 text-neutral-900">
        {children}
      </body>
    </html>
  );
}
