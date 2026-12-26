'use client';
// 회원별 AI API 키 (사용자 요청) — 키는 이 기기(브라우저)에만, 회원 id별로 따로 저장한다.
// 글은 홈페이지 서버를 거치지 않고 브라우저에서 AI 회사로 바로 보낸다.
import { useEffect, useState } from 'react';

export type AiProvider = 'gemini' | 'claude' | 'openai';
export const AI_PROVIDERS: { id: AiProvider; name: string; prefix: string; example: string; where: string; model: string }[] = [
  { id: 'gemini', name: 'Gemini', prefix: 'AIza', example: 'AIzaSy…(39자)', where: 'aistudio.google.com', model: 'gemini-flash-latest' },
  { id: 'claude', name: 'Claude', prefix: 'sk-ant-', example: 'sk-ant-api03-…', where: 'console.anthropic.com', model: 'claude-opus-5-5' },
  { id: 'openai', name: 'ChatGPT', prefix: 'sk-', example: 'sk-proj-…', where: 'platform.openai.com', model: 'gpt-5-mini' },
];

export interface AiConf {
  provider: AiProvider;
  keys: Partial<Record<AiProvider, string>>;
  models?: Partial<Record<AiProvider, string>>;   // 비워 두면 기본 모델
}
const EVT = 'ohome-ai-conf';
const storeKey = (uid: string) => `ohome.ai.v1.${uid || 'guest'}`;

export function loadAi(uid: string): AiConf {
  try {
    const v = JSON.parse(localStorage.getItem(storeKey(uid)) || 'null') as AiConf | null;
    if (v && v.keys) return v;
  } catch { /* 무시 */ }
  return { provider: 'gemini', keys: {} };
}
export function saveAi(uid: string, c: AiConf) {
  try { localStorage.setItem(storeKey(uid), JSON.stringify(c)); } catch { /* 무시 */ }
  window.dispatchEvent(new CustomEvent(EVT));
}

/** 붙여 넣은 키의 앞글자로 어느 회사 키인지 짐작 */
export function guessProvider(key: string): AiProvider | null {
  const k = key.trim();
  if (k.startsWith('AIza')) return 'gemini';
  if (k.startsWith('sk-ant-')) return 'claude';
  if (k.startsWith('sk-')) return 'openai';
  return null;
}
/** 고른 회사와 키 모양이 맞는지 — 안 맞으면 안내 문구 */
export function keyProblem(p: AiProvider, key: string): string | null {
  const k = key.trim();
  if (!k) return null;
  const g = guessProvider(k);
  const info = AI_PROVIDERS.find(x => x.id === p)!;
  if (g && g !== p) return `${AI_PROVIDERS.find(x => x.id === g)!.name} 키 같아요 — ${info.name} 키는 「${info.prefix}」로 시작해요`;
  if (!g) return `${info.name} 키는 보통 「${info.prefix}」로 시작해요`;
  return null;
}

/** 지금 쓸 수 있는 키 (없으면 null) */
export function activeAi(c: AiConf): { provider: AiProvider; key: string; model: string } | null {
  const key = c.keys[c.provider]?.trim();
  if (!key) return null;
  const info = AI_PROVIDERS.find(x => x.id === c.provider)!;
  return { provider: c.provider, key, model: c.models?.[c.provider]?.trim() || info.model };
}

export function useAiConf(uid: string): [AiConf, (c: AiConf) => void] {
  const [c, setC] = useState<AiConf>({ provider: 'gemini', keys: {} });
  useEffect(() => {
    const h = () => setC(loadAi(uid));
    h();
    window.addEventListener(EVT, h);
    window.addEventListener('storage', h);
    return () => { window.removeEventListener(EVT, h); window.removeEventListener('storage', h); };
  }, [uid]);
  return [c, (n: AiConf) => { setC(n); saveAi(uid, n); }];
}

const errMsg = async (r: Response) => {
  let t = '';
  try { const j = await r.json(); t = j?.error?.message ?? j?.message ?? ''; } catch { /* 무시 */ }
  if (r.status === 401 || r.status === 403) return '키가 맞지 않거나 권한이 없어요';
  if (r.status === 429) return '사용량 한도에 걸렸어요 — 잠시 뒤 다시 해 주세요';
  if (r.status === 404) return `모델을 찾지 못했어요${t ? ` (${t})` : ''}`;
  if (r.status === 503 || r.status === 529 || /high demand|overloaded/i.test(t)) return 'AI 쪽이 지금 붐벼요 — 여러 번 다시 시도했는데도 안 됐어요. 잠시 뒤 다시 해 주세요';
  return `${r.status} ${t}`.trim();
};

/* 붐빔·일시 오류는 다시 시도 (사용자 요청 — 「503 high demand」로 자꾸 실패).
   같은 모델로 잠깐 쉬었다 다시 → 그래도 안 되면 Gemini는 다른 가벼운 모델로 넘어간다 */
const BUSY = new Set([429, 500, 502, 503, 504, 529]);
const wait = (ms: number) => new Promise(res => setTimeout(res, ms));
class HttpErr extends Error { constructor(public status: number, msg: string) { super(msg); } }
async function call(make: () => Promise<Response>, tries = 3): Promise<Response> {
  let last: unknown;
  for (let i = 0; i < tries; i++) {
    if (i) await wait(1200 * 2 ** (i - 1) + Math.random() * 400);
    try {
      const r = await make();
      if (r.ok) return r;
      if (!BUSY.has(r.status) || i === tries - 1) throw new HttpErr(r.status, await errMsg(r));
      last = new HttpErr(r.status, await errMsg(r));
    } catch (e) {
      if (e instanceof HttpErr) throw e;
      last = e;   // 연결 끊김 — 다시
      if (i === tries - 1) throw e;
    }
  }
  throw last;
}
/** Gemini가 붐빌 때 차례로 넘어갈 모델 — 고른 모델이 먼저 */
const GEMINI_FALLBACK = ['gemini-flash-latest', 'gemini-2.5-flash', 'gemini-flash-lite-latest', 'gemini-2.5-flash-lite'];

/** AI에게 한 번 묻고 글로 돌려받는다 — json이면 JSON만 답하게 한다 */
/** fast: 깊이 생각하지 말고 바로 — 페이지 나누기처럼 답이 짧은 일 (사용자 요청: 너무 오래 걸림) */
export async function aiAsk(ai: { provider: AiProvider; key: string; model: string }, system: string, user: string, json = true, fast = false): Promise<string> {
  if (ai.provider === 'gemini') {
    // 붐비면 기다리지 않고 바로 다음 모델로 — 한 바퀴 다 붐비면 잠깐 쉬고 한 바퀴 더
    const models = [...new Set([ai.model, ...GEMINI_FALLBACK])];
    let err: unknown;
    let think = fast;   // 생각 줄이기 설정을 모르는 모델이면(400) 빼고 다시
    for (let round = 0; round < 2; round++) {
      if (round) await wait(1500);
      for (const [k, model] of models.entries()) {
        const req = (t: boolean) => call(() => fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`, {
          method: 'POST',
          headers: { 'content-type': 'application/json', 'x-goog-api-key': ai.key },
          body: JSON.stringify({
            systemInstruction: { parts: [{ text: system }] },
            contents: [{ role: 'user', parts: [{ text: user }] }],
            generationConfig: {
              ...(json ? { responseMimeType: 'application/json' } : {}),
              ...(t ? { thinkingConfig: { thinkingBudget: 0 } } : {}),
            },
          }),
        }), 1);
        try {
          let r: Response;
          try { r = await req(think); } catch (e) {
            if (think && e instanceof HttpErr && e.status === 400) { think = false; r = await req(false); } else throw e;
          }
          const j = await r.json();
          return (j?.candidates?.[0]?.content?.parts ?? []).map((p: { text?: string }) => p.text ?? '').join('');
        } catch (e) {
          // 붐빔·연결 끊김(또는 대신 쓰는 모델이 없음)일 때만 다음 모델로 — 키 오류 등은 바로 알린다
          const st = e instanceof HttpErr ? e.status : 0;
          if (e instanceof HttpErr && !(BUSY.has(st) || (k > 0 && st === 404))) throw e;
          err = e;
        }
      }
    }
    throw err;
  }
  if (ai.provider === 'claude') {
    const r = await call(() => fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-api-key': ai.key,
        'anthropic-version': '2023-06-01',
        'anthropic-dangerous-direct-browser-access': 'true',
      },
      body: JSON.stringify({
        model: ai.model, max_tokens: 16000, system,
        output_config: { effort: 'low' },
        messages: [{ role: 'user', content: user }],
      }),
    }));
    const j = await r.json();
    if (j?.stop_reason === 'refusal') throw new Error('AI가 이 글은 검사하지 않겠다고 했어요');
    return (j?.content ?? []).filter((b: { type: string }) => b.type === 'text').map((b: { text: string }) => b.text).join('');
  }
  const r = await call(() => fetch('https://api.openai.com/v1/chat/completions', {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${ai.key}` },
    body: JSON.stringify({
      model: ai.model,
      messages: [{ role: 'system', content: system }, { role: 'user', content: user }],
      ...(json ? { response_format: { type: 'json_object' } } : {}),
    }),
  }));
  const j = await r.json();
  return j?.choices?.[0]?.message?.content ?? '';
}

/** 연결 확인 — 짧게 한 번 물어본다 */
export async function aiPing(ai: { provider: AiProvider; key: string; model: string }) {
  await aiAsk(ai, 'Reply with the single word OK.', 'ping', false);
}
