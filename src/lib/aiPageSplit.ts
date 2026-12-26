'use client';
// AI 페이지 나누기 (사용자 요청) — AI가 글의 맥락(장면·대화·생각의 흐름)을 읽고 끊을 자리를 고른다.
// 글은 문장 덩이로 번호를 매겨 보내고, AI는 새 장이 시작될 덩이 번호만 돌려준다 — 글자는 바뀌지 않는다.
import { aiAsk, AiProvider } from '@/lib/aiKey';
import { pagesFromCuts, Seg, splitUnits } from '@/lib/pageSplit';

const SYSTEM = `당신은 소설·로그 편집자입니다. 번호가 붙은 문장 덩이들을 정확히 N장의 페이지로 나눌 자리를 고릅니다.
기준 (중요한 순서):
1. 맥락이 끊기지 않게 — 한 장면, 주고받는 대화, 한 생각·행동의 흐름은 한 장에 둡니다. 장면이 바뀌거나 시간·장소가 넘어가거나 화제가 바뀌는 자리에서 나눕니다.
2. 앞 내용에 기대는 문장(그러나, 그리고, 그 말에 … 로 시작하는 문장)이나 대사의 대답 앞에서는 나누지 않습니다.
3. 가능하면 같은 문단(¶ 번호가 같은 덩이) 한가운데에서는 나누지 않습니다.
4. 그 안에서 장마다 분량이 너무 차이 나지 않게 합니다 (가장 긴 장이 가장 짧은 장의 2배를 넘지 않게).
반드시 다음 JSON만 답하세요: {"cuts":[새 장이 시작되는 덩이 번호, 오름차순, 정확히 N-1개]}`;

export async function aiSplitPages(paras: string[], want: number, ai: { provider: AiProvider; key: string; model: string }): Promise<Seg[][]> {
  const units = splitUnits(paras);
  const m = units.length;
  const n = Math.max(1, Math.min(want, m));
  if (n === 1) return pagesFromCuts(paras, units, [0, m]);
  // 덩이는 앞부분만 보낸다 — 흐름만 읽으면 되니 짧을수록 빨리 답한다 (사용자 요청: 너무 오래 걸림)
  const clip = (t: string) => (t.length > 70 ? `${t.slice(0, 70)}… (${t.length}자)` : t);
  const list = units.map((u, i) => `[${i}] (¶${u.p + 1}) ${clip(paras[u.p].slice(u.from, u.to).replace(/\s+/g, ' ').trim())}`).join('\n');
  const ask = async () => {
    const raw = await aiAsk(ai, SYSTEM, `N = ${n}\n덩이 수 = ${m} (번호 0 ~ ${m - 1})\n\n${list}`, true, true);
    const s = raw.trim().replace(/^```(?:json)?\s*|\s*```$/g, '');
    const a = s.indexOf('{'), b = s.lastIndexOf('}');
    const j = JSON.parse(a >= 0 && b > a ? s.slice(a, b + 1) : s);
    return [...new Set<number>((Array.isArray(j?.cuts) ? j.cuts : []).map(Number))]
      .filter(x => Number.isInteger(x) && x > 0 && x < m)
      .sort((x, y) => x - y);
  };
  // 답이 깨져 왔으면 한 번 더 묻는다
  let cuts: number[];
  try { cuts = await ask(); } catch (e) { if (e instanceof SyntaxError) cuts = await ask(); else throw e; }
  if (!cuts.length && n > 1) cuts = await ask();
  // 장 수가 조금 어긋나면 AI가 고른 자리를 살려 맞춘다 (사용자 요청 — 길면 자꾸 「못 나눴다」)
  const len = units.map(u => u.to - u.from);
  const size = (a: number, b: number) => len.slice(a, b).reduce((x, y) => x + y, 0);
  while (cuts.length > n - 1) {
    // 빼도 가장 긴 장이 가장 덜 길어지는 자리를 뺀다
    let best = 0, bestMax = Infinity;
    cuts.forEach((_, i) => {
      const c = [0, ...cuts.filter((__, k) => k !== i), m];
      const mx = Math.max(...c.slice(1).map((b, k) => size(c[k], b)));
      if (mx < bestMax) { bestMax = mx; best = i; }
    });
    cuts.splice(best, 1);
  }
  while (cuts.length < n - 1) {
    // 가장 긴 장을 분량 가운데에서 한 번 더 나눈다
    const c = [0, ...cuts, m];
    let li = -1, lmax = -1;
    for (let k = 0; k < c.length - 1; k++) if (c[k + 1] - c[k] > 1 && size(c[k], c[k + 1]) > lmax) { lmax = size(c[k], c[k + 1]); li = k; }
    if (li < 0) break;
    let acc = 0, at = c[li] + 1;
    for (let x = c[li]; x < c[li + 1] - 1; x++) { acc += len[x]; if (acc >= lmax / 2) { at = x + 1; break; } }
    cuts = [...cuts, at].sort((x, y) => x - y);
  }
  return pagesFromCuts(paras, units, [0, ...cuts, m]);
}
