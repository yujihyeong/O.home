'use client';
// 마이페이지 · AI 연결 (사용자 요청) — 회원마다 자기 키. 이 기기에만 저장된다.
import React, { useState } from 'react';
import { useAuth } from '@/lib/auth';
import { AI_PROVIDERS, AiProvider, activeAi, aiPing, guessProvider, keyProblem, useAiConf } from '@/lib/aiKey';
import { KInput } from '@/components/ui/Kit';
import { useToast } from '@/components/ui/Toast';

export function AiKeyPanel() {
  const { user } = useAuth();
  const toast = useToast();
  const [conf, setConf] = useAiConf(user?.id ?? '');
  const [show, setShow] = useState(false);
  const [test, setTest] = useState<{ p: AiProvider; ok: boolean; msg: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const p = conf.provider;
  const info = AI_PROVIDERS.find(x => x.id === p)!;
  const key = conf.keys[p] ?? '';
  const warn = keyProblem(p, key);

  const setKey = (v: string) => {
    const g = guessProvider(v);
    // 다른 회사 키를 붙여 넣으면 그 회사로 옮겨 담는다
    if (g && g !== p && !(conf.keys[p] ?? '').trim()) {
      setConf({ ...conf, provider: g, keys: { ...conf.keys, [g]: v.trim() } });
      toast(`${AI_PROVIDERS.find(x => x.id === g)!.name} 키라서 그쪽에 넣었어요`);
    } else setConf({ ...conf, keys: { ...conf.keys, [p]: v.trim() } });
    setTest(null);
  };

  const check = async () => {
    const ai = activeAi(conf);
    if (!ai) return;
    setBusy(true);
    try { await aiPing(ai); setTest({ p, ok: true, msg: '연결됨' }); }
    catch (e) { setTest({ p, ok: false, msg: e instanceof Error ? e.message : String(e) }); }
    setBusy(false);
  };

  return (
    <div className="panel widget ai-panel">
      <h4>AI 연결</h4>
      <p className="hint" style={{ margin: '0 0 12px' }}>내 API 키를 넣으면 맞춤법 검사 같은 AI 기능이 이 키로 돌아가요 · 키는 <b>이 기기에만</b> 저장되고 서버·다른 회원에게는 보이지 않아요</p>
      <div className="ai-seg" role="tablist">
        {AI_PROVIDERS.map(x => (
          <button key={x.id} type="button" role="tab" aria-selected={p === x.id} className={p === x.id ? 'on' : ''}
            onClick={() => { setConf({ ...conf, provider: x.id }); setTest(null); }}>
            {x.name}{conf.keys[x.id] ? <i>●</i> : null}
          </button>
        ))}
      </div>
      <div className="ai-fmt">
        <span>{info.name} 키는 <code>{info.prefix}</code>로 시작해요</span>
        <small>예: <code>{info.example}</code> · {info.where}에서 만들어요</small>
      </div>
      <div className="ai-key">
        <KInput type={show ? 'text' : 'password'} value={key} placeholder={`${info.prefix}… 붙여 넣기`}
          autoComplete="off" spellCheck={false} onChange={e => setKey(e.target.value)} aria-label={`${info.name} API 키`} />
        <button type="button" className="btn btn-ghost" onClick={() => setShow(v => !v)}>{show ? '가리기' : '보기'}</button>
      </div>
      {warn && <p className="ai-warn">⚠ {warn}</p>}
      <div className="ai-row">
        <span className={`ai-st ${test?.p === p ? (test.ok ? 'ok' : 'bad') : ''}`}>
          {!key ? '키 없음 — 맞춤법 검사는 기본 사전으로' : test?.p === p ? (test.ok ? '● 연결됨' : `✕ ${test.msg}`) : '저장됨 · 연결 확인을 눌러 보세요'}
        </span>
        {key && <button type="button" className="btn btn-ghost" disabled={busy} onClick={check}>{busy ? '확인 중…' : '연결 확인'}</button>}
        {key && <button type="button" className="btn btn-ghost" onClick={() => { setConf({ ...conf, keys: { ...conf.keys, [p]: '' } }); setTest(null); }}>지우기</button>}
      </div>
      <details className="ai-adv">
        <summary>모델 바꾸기 (선택)</summary>
        <KInput value={conf.models?.[p] ?? ''} placeholder={`비워 두면 ${info.model}`} spellCheck={false}
          onChange={e => setConf({ ...conf, models: { ...conf.models, [p]: e.target.value } })} aria-label="모델 이름" />
      </details>
      <div className="ai-feat"><b>키로 켜지는 기능</b> · 맞춤법 검사 (글쓰기 · 발췌기) — 앞으로 추가되는 AI 기능도 자동으로 이 키를 써요</div>
    </div>
  );
}
