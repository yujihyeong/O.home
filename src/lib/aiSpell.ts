'use client';
// 맞춤법 검사 — AI 키가 있으면 AI가 문맥까지 보고, 없으면 기본 사전(findSpelling)으로.
// AI 결과에 사전이 찾은 것 중 겹치지 않는 것도 더한다.
import { findSpelling, SpellIssue } from '@/lib/writeTools';
import { aiAsk, AiProvider } from '@/lib/aiKey';

export interface CheckedIssue extends SpellIssue { kind: string }
export interface SpellResult { issues: CheckedIssue[]; source: 'ai' | 'dict'; note?: string }

const SYSTEM = `당신은 한국어 맞춤법·띄어쓰기 교정자입니다. 사용자가 보낸 글에서 틀린 맞춤법, 띄어쓰기, 문법 오류만 찾으세요.
규칙:
- 말투·문체·어휘 선택·내용은 바꾸지 마세요. 확실히 틀린 것만.
- 인물 이름, 고유명사, 영어, 마크다운 기호(*, **, ==, #, >, [], 등), 따옴표, 이모티콘은 건드리지 마세요.
- "wrong"은 원문에 글자 그대로 들어 있는 가장 짧은 구간(보통 한 어절)이어야 합니다. 원문을 한 글자도 바꾸지 말고 복사하세요.
- "fix"는 wrong을 대신할 올바른 글, "why"는 한국어로 짧은 이유(25자 안), "type"은 맞춤법·띄어쓰기·문법 중 하나.
- 글에 나오는 순서대로.
반드시 다음 JSON만 답하세요: {"issues":[{"wrong":"","fix":"","why":"","type":""}]} — 고칠 곳이 없으면 {"issues":[]}`;

/** 긴 글은 줄 단위로 나눠 보낸다 */
function chunks(text: string, max = 3500): [number, string][] {
  const out: [number, string][] = [];
  let start = 0;
  while (start < text.length) {
    let end = Math.min(text.length, start + max);
    if (end < text.length) {
      const nl = text.lastIndexOf('\n', end);
      if (nl > start + max / 3) end = nl + 1;
    }
    out.push([start, text.slice(start, end)]);
    start = end;
  }
  return out;
}

function parseIssues(raw: string): { wrong: string; fix: string; why?: string; type?: string }[] {
  const s = raw.trim().replace(/^```(?:json)?\s*|\s*```$/g, '');
  const a = s.indexOf('{'), b = s.lastIndexOf('}');
  const j = JSON.parse(a >= 0 && b > a ? s.slice(a, b + 1) : s);
  const list = Array.isArray(j) ? j : j?.issues;
  if (!Array.isArray(list)) return [];
  return list.filter((x: unknown): x is { wrong: string; fix: string } =>
    !!x && typeof (x as { wrong?: unknown }).wrong === 'string' && typeof (x as { fix?: unknown }).fix === 'string');
}

const overlaps = (a: SpellIssue, list: SpellIssue[]) => list.some(b => a.from < b.to && b.from < a.to);

export async function checkSpelling(text: string, ai: { provider: AiProvider; key: string; model: string } | null): Promise<SpellResult> {
  const dict: CheckedIssue[] = findSpelling(text).map(i => ({ ...i, kind: /띄어|한 칸|붙여/.test(i.why) ? '띄어쓰기' : '맞춤법' }));
  if (!ai || !text.trim()) return { issues: dict, source: 'dict' };
  try {
    const found: CheckedIssue[] = [];
    for (const [base, part] of chunks(text)) {
      const list = parseIssues(await aiAsk(ai, SYSTEM, part));
      let cur = 0;
      for (const x of list) {
        const wrong = x.wrong;
        if (!wrong || wrong === x.fix) continue;
        // 앞에서부터 차례대로 찾고, 못 찾으면 처음부터 — 이미 잡은 자리와 겹치면 다음 자리
        let at = part.indexOf(wrong, cur);
        const taken = (p: number) => overlaps({ from: base + p, to: base + p + wrong.length } as SpellIssue, found);
        while (at >= 0 && taken(at)) at = part.indexOf(wrong, at + 1);
        if (at < 0) {
          at = part.indexOf(wrong);
          while (at >= 0 && taken(at)) at = part.indexOf(wrong, at + 1);
        }
        if (at < 0) continue;
        cur = at + wrong.length;
        found.push({
          id: `ai-${base + at}-${wrong}`, from: base + at, to: base + at + wrong.length,
          wrong, fix: x.fix, why: (x.why ?? '').slice(0, 60), kind: x.type || '맞춤법',
        });
      }
    }
    const merged = [...found, ...dict.filter(d => !overlaps(d, found))].sort((a, b) => a.from - b.from);
    return { issues: merged, source: 'ai' };
  } catch (e) {
    return { issues: dict, source: 'dict', note: `AI 검사를 하지 못해 기본 사전으로 검사했어요 — ${e instanceof Error ? e.message : String(e)}` };
  }
}
