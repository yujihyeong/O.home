'use client';
// 태그 뽑기 — 배경·포즈·의상·분위기 태그를 무작위로 골라 한 줄로 (마음에 드는 건 눌러서 고정)
import React, { useCallback, useEffect, useState } from 'react';
import { TAG_CATS, TAG_POOL, TagCat } from '@/lib/tagPool';
import { CopyBtn, PB_PREFILL_EVT } from '@/components/ui/PromptBackup';

type Picks = Record<TagCat, string[]>;
const OPT_KEY = 'ohome.tagroll.v1';
const KO: Record<string, string> = Object.fromEntries(Object.values(TAG_POOL).flat());
const empty = (): Picks => ({ bg: [], pose: [], outfit: [], mood: [] });

function pick(cat: TagCat, keep: string[], n: number): string[] {
  const out = [...keep];
  const rest = TAG_POOL[cat].map(x => x[0]).filter(x => !out.includes(x));
  while (out.length < n && rest.length) out.push(rest.splice(Math.floor(Math.random() * rest.length), 1)[0]);
  return out;
}

export function TagRoll() {
  const [n, setN] = useState(2);
  const [ko, setKo] = useState(true);
  const [on, setOn] = useState<Record<TagCat, boolean>>({ bg: true, pose: true, outfit: true, mood: true });
  const [picks, setPicks] = useState<Picks>(empty);
  const [lock, setLock] = useState<Picks>(empty);

  // 고른 설정은 기억해 둔다
  useEffect(() => {
    try {
      const o = JSON.parse(localStorage.getItem(OPT_KEY) || '{}');
      if ([1, 2, 3].includes(o.n)) setN(o.n);
      if (typeof o.ko === 'boolean') setKo(o.ko);
      if (o.on && typeof o.on === 'object') setOn(v => ({ ...v, ...o.on }));
    } catch { /* 무시 */ }
  }, []);
  useEffect(() => {
    try { localStorage.setItem(OPT_KEY, JSON.stringify({ n, ko, on })); } catch { /* 무시 */ }
  }, [n, ko, on]);

  const rollOne = useCallback((c: TagCat) => setPicks(p => ({ ...p, [c]: pick(c, lock[c], Math.max(n, lock[c].length)) })), [lock, n]);
  const rollAll = useCallback(() => setPicks(() => {
    const p = empty();
    for (const [c] of TAG_CATS) p[c] = pick(c, lock[c], Math.max(n, lock[c].length));
    return p;
  }), [lock, n]);
  // 처음 열 때, 개수를 바꿀 때 새로 뽑는다 (고정한 건 남는다)
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { rollAll(); }, [n]);

  const toggleLock = (c: TagCat, tag: string) =>
    setLock(l => ({ ...l, [c]: l[c].includes(tag) ? l[c].filter(x => x !== tag) : [...l[c], tag] }));

  const line = TAG_CATS.filter(([c]) => on[c]).flatMap(([c]) => picks[c]).join(', ');

  const toBackup = () => {
    if (!line) return;
    window.dispatchEvent(new CustomEvent(PB_PREFILL_EVT, { detail: { prompt: line, negative: '', cat: 'pose' } }));
  };

  return (
    <div className="panel tg" style={{ padding: 24 }}>
      <h4 style={{ fontSize: 11.5, letterSpacing: '.12em', color: 'var(--faint)', margin: '0 0 6px' }}>TAG ROLL</h4>
      <p className="hint" style={{ margin: '0 0 12px' }}>뽑을 칸만 체크하고 🎲 · 마음에 드는 태그는 눌러서 고정 🔒</p>

      <div className="tg-opts">
        <span>줄마다 <div className="mini-seg">{[1, 2, 3].map(k => (
          <button key={k} type="button" className={n === k ? 'on' : ''} onClick={() => setN(k)}>{k}개</button>))}</div></span>
        <span>한글 뜻 <div className="mini-seg">
          <button type="button" className={ko ? 'on' : ''} onClick={() => setKo(true)}>ON</button>
          <button type="button" className={!ko ? 'on' : ''} onClick={() => setKo(false)}>OFF</button></div></span>
      </div>

      <div className="tg-rows">
        {TAG_CATS.map(([c, name]) => (
          <div key={c} className={`tg-row ${on[c] ? '' : 'off'}`}>
            <label className="tg-cat">
              <input type="checkbox" checked={on[c]} onChange={e => setOn(v => ({ ...v, [c]: e.target.checked }))} />{name}
            </label>
            <div className="tg-tags">
              {picks[c].map(tag => {
                const locked = lock[c].includes(tag);
                return (
                  <button key={tag} type="button" className={`tg-tag ${locked ? 'lock' : ''}`} aria-pressed={locked}
                    title={locked ? '고정 풀기' : '눌러서 고정'} onClick={() => toggleLock(c, tag)}>
                    {locked && '🔒 '}{tag}{ko && <em>{KO[tag]}</em>}
                  </button>
                );
              })}
            </div>
            <button type="button" className="tg-dice" aria-label={`${name}만 다시 뽑기`} onClick={() => rollOne(c)}>🎲</button>
          </div>
        ))}
      </div>

      <div className="tg-out">{line || <span className="hint">체크한 칸이 없어요</span>}</div>
      <div className="tg-foot">
        <button type="button" className="btn btn-dark tg-all" onClick={rollAll}>🎲 전부 뽑기</button>
        <span className="tg-act">
          <CopyBtn text={line} label="태그" />
          <button type="button" className="btn btn-ghost" disabled={!line} onClick={toBackup}>프롬프트 백업으로 ›</button>
        </span>
      </div>
    </div>
  );
}
