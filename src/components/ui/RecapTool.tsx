'use client';
// 줄거리 요약기 (사용자 요청) — 긴 대화 로그를 내 AI 키로 짧게 정리한다.
// AI 채팅에서 대화가 길어져 캐릭터가 앞 내용을 잊을 때, 메모리·노트 칸에 붙여 넣으라고.
// · 지난 요약이 있으면 같이 보내서 「이어서」 고쳐 쓴다
// · 길이(짧게·보통·자세히 또는 글자 수) · 모양(한 문단 / 항목별)
// · 적은 글과 결과는 이 기기에만 남는다 (키와 마찬가지로 서버로 보내지 않는다)
import React, { useEffect, useRef, useState } from 'react';
import { useAuth } from '@/lib/auth';
import { activeAi, AI_PROVIDERS, aiAsk, useAiConf } from '@/lib/aiKey';
import { KInput, KTextarea } from '@/components/ui/Kit';
import { CopyBtn } from '@/components/ui/PromptBackup';
import { useToast } from '@/components/ui/Toast';

type Len = 'short' | 'mid' | 'long' | 'custom';
type Shape = 'para' | 'items';
interface Draft { log: string; prev: string; me: string; you: string; len: Len; n: number; shape: Shape; out: string }
const EMPTY: Draft = { log: '', prev: '', me: '', you: '', len: 'mid', n: 800, shape: 'items', out: '' };
const LENS: [Len, string, number][] = [['short', '짧게', 300], ['mid', '보통', 800], ['long', '자세히', 1500], ['custom', '직접', 0]];
const MAX_LOG = 150000;   // 너무 긴 글은 AI가 거절하거나 오래 걸린다
const storeKey = (uid: string) => `ohome.recap.v1.${uid || 'guest'}`;

const SYSTEM = `당신은 AI 롤플레이·채팅 로그를 정리하는 편집자입니다. 사용자가 보낸 대화 로그를 읽고, 이 대화를 이어 갈 AI가 메모리(장기 기억) 칸에 넣어 쓸 요약을 씁니다.
규칙:
- 한국어로, 3인칭 과거형 서술. 인물은 로그에 나온 이름 그대로 부릅니다. 이름을 지어내지 마세요.
- 로그에 없는 사건·감정·설정을 지어내지 마세요. 확실하지 않으면 쓰지 않습니다.
- 꼭 남길 것: 지금까지 일어난 중요한 사건(순서대로), 두 사람의 관계와 감정의 변화, 서로 부르는 호칭·말투의 특징, 한 약속·비밀·떡밥, 지금 장면(장소·시간·분위기·직전 상황).
- 빼도 되는 것: 인사, 반복되는 행동 묘사, 의미 없는 잡담, OOC(괄호 안 사담)는 설정에 영향을 주는 것만 남깁니다.
- 지난 요약이 함께 오면, 그 내용을 바탕으로 새 로그의 일을 더해 하나의 요약으로 고쳐 씁니다 (겹치는 내용은 한 번만).
- 마크다운 머리글(#)이나 굵게(**)는 쓰지 마세요. 요약 글만 답하세요.`;

export function RecapTool() {
  const { user } = useAuth();
  const uid = user?.id ?? '';
  const toast = useToast();
  const [aiConf] = useAiConf(uid);
  const ai = activeAi(aiConf);
  const aiName = AI_PROVIDERS.find(p => p.id === aiConf.provider)?.name ?? 'AI';
  const [d, setD] = useState<Draft>(EMPTY);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [prevOpen, setPrevOpen] = useState(false);
  const loaded = useRef(false);
  const run = useRef(0);

  // 적던 글은 이 기기에 남겨 둔다
  useEffect(() => {
    try {
      const v = JSON.parse(localStorage.getItem(storeKey(uid)) || 'null');
      if (v && typeof v === 'object') { setD({ ...EMPTY, ...v }); if (v.prev) setPrevOpen(true); }
    } catch { /* 무시 */ }
    loaded.current = true;
  }, [uid]);
  useEffect(() => {
    if (!loaded.current) return;
    try { localStorage.setItem(storeKey(uid), JSON.stringify(d)); } catch { /* 무시 */ }
  }, [d, uid]);
  const set = (p: Partial<Draft>) => setD(v => ({ ...v, ...p }));

  const target = d.len === 'custom' ? Math.max(100, Math.min(5000, d.n || 800)) : LENS.find(x => x[0] === d.len)![2];
  const tooLong = d.log.length > MAX_LOG;

  const go = async () => {
    if (!ai) { toast('먼저 위 「AI 연결」에 내 키를 넣어 주세요'); return; }
    if (!d.log.trim()) { toast('요약할 대화 로그를 붙여 넣어 주세요'); return; }
    if (tooLong) { toast(`글이 너무 길어요 — ${MAX_LOG.toLocaleString()}자까지 돼요`); return; }
    const n = ++run.current;
    setBusy(true); setErr('');
    const who = [d.me.trim() && `내 캐릭터(사용자 쪽): ${d.me.trim()}`, d.you.trim() && `상대 캐릭터(AI 쪽): ${d.you.trim()}`].filter(Boolean).join('\n');
    const shape = d.shape === 'items'
      ? '모양: 항목별 — 다음 머리말을 그대로 쓰고 각 항목 아래에 짧은 문장이나 「- 」 목록으로.\n[줄거리]\n[관계·감정]\n[호칭·말투]\n[약속·비밀·떡밥]\n[지금 장면]\n(해당 내용이 없는 항목은 「- 없음」)'
      : '모양: 줄글 — 문단 몇 개로 이어서. 마지막 문단은 지금 장면(직전 상황).';
    const msg = [
      `분량: 공백 포함 약 ${target}자 (넘지 않게)`,
      shape,
      who,
      d.prev.trim() && `지난 요약:\n${d.prev.trim()}`,
      `대화 로그:\n${d.log.trim()}`,
    ].filter(Boolean).join('\n\n');
    try {
      const out = (await aiAsk(ai, SYSTEM, msg, false)).trim().replace(/^```\w*\s*|\s*```$/g, '');
      if (run.current !== n) return;
      if (!out) throw new Error('AI가 빈 답을 보냈어요');
      set({ out });
    } catch (e) {
      if (run.current !== n) return;
      const m = e instanceof Error ? e.message : String(e);
      setErr(/load failed|failed to fetch|network/i.test(m) ? '연결이 끊겼어요 — 글이 아주 길면 나눠서 요약하거나, 잠시 뒤 다시 해 주세요' : m);
    } finally {
      if (run.current === n) setBusy(false);
    }
  };

  // 이 요약을 「지난 요약」으로 넘기고 새 로그를 받을 준비
  const carry = () => { set({ prev: d.out, log: '', out: '' }); setPrevOpen(true); toast('지난 요약으로 옮겼어요 — 이어진 로그를 붙여 넣어 주세요'); };

  return (
    <div className="panel rc" style={{ padding: 24 }}>
      <h4 style={{ fontSize: 11.5, letterSpacing: '.12em', color: 'var(--faint)', margin: '0 0 6px' }}>RECAP</h4>
      <p className="hint" style={{ margin: '0 0 12px' }}>
        {ai ? `대화 로그를 붙여 넣으면 ${aiName}가 줄거리·관계·약속·지금 장면을 짧게 정리해요 · 메모리나 노트 칸에 붙여 넣어 쓰세요`
          : '마이페이지 위 「AI 연결」에 내 키를 넣으면 쓸 수 있어요'}
      </p>

      <div className="rc-who">
        <KInput value={d.me} onChange={e => set({ me: e.target.value })} placeholder="내 캐릭터 이름 (선택)" maxLength={40} aria-label="내 캐릭터 이름" />
        <KInput value={d.you} onChange={e => set({ you: e.target.value })} placeholder="상대 캐릭터 이름 (선택)" maxLength={40} aria-label="상대 캐릭터 이름" />
      </div>

      <div className="rc-lab"><b>대화 로그</b><small className={tooLong ? 'over' : ''}>{d.log.length.toLocaleString()}자{tooLong && ` · ${MAX_LOG.toLocaleString()}자까지`}</small></div>
      <KTextarea value={d.log} onChange={e => set({ log: e.target.value })} style={{ minHeight: 160 }}
        placeholder="요약할 대화를 그대로 붙여 넣어 주세요" aria-label="대화 로그" />

      <button type="button" className="rc-fold" aria-expanded={prevOpen} onClick={() => setPrevOpen(o => !o)}>
        {prevOpen ? '▾' : '▸'} 지난 요약에 이어서 {d.prev.trim() && <i>· 들어 있음</i>}
      </button>
      {prevOpen && (
        <KTextarea value={d.prev} onChange={e => set({ prev: e.target.value })} style={{ minHeight: 90 }}
          placeholder="전에 만든 요약을 넣으면, 새 로그 내용을 더해 하나로 고쳐 써요 (비우면 새로)" aria-label="지난 요약" />
      )}

      <div className="rc-opts">
        <span>길이 <div className="mini-seg">{LENS.map(([k, l]) => (
          <button key={k} type="button" className={d.len === k ? 'on' : ''} onClick={() => set({ len: k })}>{l}</button>))}</div>
          {d.len === 'custom'
            ? <><input className="k-input rc-n" type="number" inputMode="numeric" min={100} max={5000} step={50} value={d.n}
              onChange={e => set({ n: Math.round(Number(e.target.value)) || 0 })} aria-label="글자 수" />자</>
            : <em>약 {target}자</em>}
        </span>
        <span>모양 <div className="mini-seg">
          <button type="button" className={d.shape === 'items' ? 'on' : ''} onClick={() => set({ shape: 'items' })}>항목별</button>
          <button type="button" className={d.shape === 'para' ? 'on' : ''} onClick={() => set({ shape: 'para' })}>줄글</button></div></span>
      </div>

      <div className="rc-go">
        {(d.log || d.prev || d.out) && !busy && (
          <button type="button" className="btn btn-ghost" onClick={() => { setD(v => ({ ...EMPTY, me: v.me, you: v.you, len: v.len, n: v.n, shape: v.shape })); setErr(''); }}>비우기</button>
        )}
        <button type="button" className="btn btn-dark" disabled={busy || !ai} onClick={go}>
          {busy ? `${aiName}가 읽는 중…` : d.out ? '다시 요약하기' : '요약하기'}
        </button>
      </div>
      {err && <p className="rc-err">요약하지 못했어요 — {err}</p>}

      {d.out && (
        <div className="rc-out">
          <div className="rc-lab"><b>요약</b><small className={d.out.length > target * 1.25 ? 'over' : ''}>{d.out.length.toLocaleString()}자</small></div>
          <KTextarea value={d.out} onChange={e => set({ out: e.target.value })} style={{ minHeight: 220 }} aria-label="요약 결과" />
          <div className="rc-act">
            <button type="button" className="btn btn-ghost" onClick={carry}>이 요약에 이어서 ›</button>
            <CopyBtn text={d.out} label="요약" />
          </div>
          <p className="hint" style={{ margin: 0 }}>틀린 데가 있으면 위에서 바로 고쳐서 복사하세요 · 다음에 이어진 로그가 생기면 「이 요약에 이어서」</p>
        </div>
      )}
    </div>
  );
}
