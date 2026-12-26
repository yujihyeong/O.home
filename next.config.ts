import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // 배포마다 바뀌는 번호 — 열어 둔 옛 화면이 새 배포를 알아채게 (사용자 요청: 새 기능이 가끔 안 보임)
  env: { NEXT_PUBLIC_BUILD: process.env.VERCEL_GIT_COMMIT_SHA || String(Date.now()) },
};

export default nextConfig;
