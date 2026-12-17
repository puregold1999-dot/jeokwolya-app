import type { Metadata, Viewport } from "next";
import "./globals.css";

export const metadata: Metadata = {
  metadataBase: new URL(process.env.NEXT_PUBLIC_SITE_URL || "http://localhost:3000"),
  title: "적월야 · 이헌 — 유폐된 적통 대군",
  description:
    "〈적월야(赤月夜)〉 유폐된 적통 대군 이헌과 별궁 의녀의 금기 로맨스. 컷신으로 이어지는 사극 성인 캐릭터 채팅.",
  applicationName: "적월야",
  appleWebApp: { capable: true, statusBarStyle: "black-translucent", title: "적월야" },
  openGraph: {
    title: "적월야 · 이헌",
    description: "낮엔 얼음 같은 적통 대군, 밤엔 선을 넘는 집착남",
    images: ["/cutscenes/cold.png"],
    type: "website",
  },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: "#0e0f14",
};

export default function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="ko">
      <head>
        <link rel="preconnect" href="https://cdn.jsdelivr.net" crossOrigin="" />
        <link
          rel="stylesheet"
          href="https://cdn.jsdelivr.net/gh/orioncactus/pretendard@v1.3.9/dist/web/variable/pretendardvariable-dynamic-subset.min.css"
        />
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="anonymous" />
        <link
          rel="stylesheet"
          href="https://fonts.googleapis.com/css2?family=Noto+Serif+KR:wght@400;600&display=swap"
        />
      </head>
      <body className="min-h-dvh bg-[#07080b] text-ink-text antialiased">{children}</body>
    </html>
  );
}
