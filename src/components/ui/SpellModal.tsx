'use client';
// 맞춤법 검사 결과 창 (사용자 요청) — 누르면 바로 검사해 창을 띄우고,
// 왼쪽 글에 번호로 표시 · 오른쪽 목록에서 체크한 것만 바꾼다.
import React, { useEffect, useRef, useState } from 'react';
import { Modal } from '@/components/ui/Modal';
import { useAuth } from '@/lib/auth';
import { activeAi, AI_PROVIDERS, useAiConf } from '@/lib/aiKey';
import { checkSpelling, CheckedIssue, SpellResult } from '@/lib/aiSpell';

export function SpellModal({ open, text, scope, onApply, onClose }: {
  open: boolean;
  text: string;                       // 검사할 글 (평문)
  scope: 'all' | 'sel';
  onApply: (picked: CheckedIssue[]) => number;   // 실제로 바꾼 개수를 돌려준다
  onClose: () => void;
}) {
  const { user } = useAuth();
  const [conf] = useAiConf(user?.id ?? '');
  const ai = activeAi(conf);
  const aiName = ai ? AI_PROVIDERS.find(p => p.id === ai.provider)!.name : '';
  const [res, setRes] = useState<SpellResult | null>(null);
  const [off, setOff] = useState<Set<string>>(new Set());
  const [cur, setCur] = useState<string | null>(null);
  const run = useRef(0);
  const txtRef = useRef<HTMLDivElement>(null);
  const listRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const n = ++run.current;
    setRes(null); setOff(new Set()); setCur(null);
    checkSpelling(text, ai).then(r => { if (run.current === n) setRes(r); });
    // 열 때 한 번만 검사한다
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const issues = res?.issues ?? [];
  const picked = issues.filter(i => !off.has(i.id));
  const toggle = (id: string) => setOff(s => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const focus = (id: string, from: 'txt' | 'list') => {
    setCur(id);
    const box = from === 'txt' ? listRef.current : txtRef.current;
    box?.querySelector(`[data-sc="${CSS.escape(id)}"]`)?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  };

  // 왼쪽 글 — 고칠 곳마다 번호 표시
  const body: React.ReactNode[] = [];
  let at = 0;
  issues.forEach((i, k) => {
    if (i.from > at) body.push(text.slice(at, i.from));
    body.push(
      <mark key={i.id} data-sc={i.id} className={`${off.has(i.id) ? 'off' : ''} ${cur === i.id ? 'cur' : ''}`}
        onClick={() => focus(i.id, 'txt')}>{text.slice(i.from, i.to)}<sup>{k + 1}</sup></mark>,
    );
    at = i.to;
  });
  body.push(text.slice(at));

  return (
    <Modal open={open} onClose={onClose} wide>
      <div className="sc-head">
        <b>가✓ 맞춤법 검사</b>
        {res && <span className="sc-badge">{res.source === 'ai' ? `${aiName}로 검사` : '기본 사전'}</span>}
        {res && <span className="sc-badge n">{issues.length ? `${issues.length}곳` : '고칠 곳 없음'}</span>}
        <span className="sc-scope">{scope === 'sel' ? '드래그한 부분' : '글 전체'}</span>
      </div>
      {res?.note && <p className="sc-note">{res.note}</p>}
      {res && !ai && <p className="sc-tip">마이페이지 › 정보 수정 › AI 연결에서 키를 넣으면 AI가 문맥까지 보고 더 꼼꼼하게 찾아요</p>}

      {!res ? (
        <div className="sc-wait"><span className="sc-spin" />{ai ? `${aiName}가 글을 읽고 있어요…` : '검사하는 중…'}</div>
      ) : !issues.length ? (
        <div className="sc-wait">고칠 곳을 찾지 못했어요 ✨</div>
      ) : (
        <div className="sc-cols">
          <div className="sc-txt" ref={txtRef}>{body}</div>
          <div className="sc-list" ref={listRef}>
            <div className="sc-top">
              <span>고칠 곳 {issues.length}개 · {picked.length}개 선택됨</span>
              <button type="button" onClick={() => setOff(picked.length ? new Set(issues.map(i => i.id)) : new Set())}>
                {picked.length ? '전체 선택 해제' : '전체 선택'}
              </button>
            </div>
            {issues.map((i, k) => (
              <label key={i.id} data-sc={i.id} className={`sc-it ${off.has(i.id) ? 'off' : ''} ${cur === i.id ? 'cur' : ''}`}
                onMouseEnter={() => setCur(i.id)}>
                <input type="checkbox" checked={!off.has(i.id)} onChange={() => { toggle(i.id); focus(i.id, 'list'); }} />
                <span>
                  <span className="sc-ch"><em>{k + 1}</em><s>{i.wrong}</s> → <b>{i.fix}</b><i>{i.kind}</i></span>
                  {i.why && <small>{i.why}</small>}
                </span>
              </label>
            ))}
          </div>
        </div>
      )}

      <div className="sc-foot">
        <small>{issues.length ? '체크 해제한 곳은 그대로 남아요' : ''}</small>
        <span>
          <button type="button" className="btn btn-ghost" onClick={onClose}>닫기</button>
          {issues.length > 0 && (
            <button type="button" className="btn btn-dark" disabled={!picked.length}
              onClick={() => { onApply(picked); onClose(); }}>선택한 {picked.length}곳 바꾸기</button>
          )}
        </span>
      </div>
    </Modal>
  );
}
