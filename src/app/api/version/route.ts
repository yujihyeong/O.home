// 지금 배포된 판 번호 — 열어 둔 옛 화면이 새 판을 알아채는 데 쓴다 (VersionWatch)
export const dynamic = 'force-dynamic';

export function GET() {
  return Response.json({ v: process.env.NEXT_PUBLIC_BUILD ?? '' }, { headers: { 'cache-control': 'no-store' } });
}
