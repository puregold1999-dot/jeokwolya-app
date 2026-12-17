import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  reactStrictMode: true,
  // 린트 설정을 아직 넣지 않았으므로 빌드가 ESLint 설치를 요구하지 않게 한다.
  eslint: { ignoreDuringBuilds: true },
};

export default nextConfig;
