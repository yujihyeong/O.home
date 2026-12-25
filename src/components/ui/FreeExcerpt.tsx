'use client';
// 직접 쓰는 발췌기 (사용자 요청 — 마이페이지, 관리자·일반 회원 모두).
// 글에서 고르는 대신 문장·제목·저자를 직접 적고, 기존 발췌 카드(꾸미기·페이지 나누기·이미지 저장)로 만든다.
// 적던 내용은 이 브라우저에 남겨 둔다 — 다시 와도 이어서.
import React, { useEffect, useRef, useState } from 'react';
import { KInput, KTextarea } from '@/components/ui/Kit';
import { Modal } from '@/components/ui/Modal';
import { useToast } from '@/components/ui/Toast';
import { ExcerptCard } from '@/components/ui/ExcerptCard';
import { TextTools } from '@/components/ui/WriteTools';

const KEY = 'ohome.freeExcerpt.v1';

/* 빠른 선택 (사용자 확정 A안) — 캐릭터 | 제작자 목록. 제작자가 같으면 한 줄로 묶는다. 목록은 이 브라우저에 */
const PRESET_KEY = 'ohome.excPresets.v1';
interface Preset { char: string; maker: string }
const PRESET_SEED: Preset[] = [
  { char: '도브', maker: '@0104' }, { char: '지선우', maker: '@yorre' },
  { char: '리암', maker: '@happymeal' }, { char: '태너', maker: '@happymeal' }, { char: '메이슨', maker: '@happymeal' },
  { char: '우재경', maker: '@Sizz' }, { char: '류이든', maker: '@Sizz' }, { char: '차기주', maker: '@Sizz' },
];
const atMaker = (m: string) => { const t = m.trim().replace(/^@+/, ''); return t ? `@${t}` : ''; };
/** 제작자별로 묶는다 — 처음 나온 순서대로 */
function groupPresets(list: Preset[]): [string, string[]][] {
  const out: [string, string[]][] = [];
  for (const p of list) {
    const c = p.char.trim(), m = atMaker(p.maker);
    if (!c) continue;
    const g = out.find(x => x[0].toLowerCase() === m.toLowerCase());
    if (g) { if (!g[1].includes(c)) g[1].push(c); } else out.push([m, [c]]);
  }
  return out;
}

function QuickPick({ title, author, onPick, onSelf }: { title: string; author: string; onPick: (char: string, maker: string) => void; onSelf: () => void }) {
  const [list, setList] = useState<Preset[]>(PRESET_SEED);
  const [edit, setEdit] = useState(false);
  const [draft, setDraft] = useState<Preset[]>([]);
  useEffect(() => {
    try { const v = JSON.parse(localStorage.getItem(PRESET_KEY) ?? 'null'); if (Array.isArray(v)) setList(v.filter(x => x && typeof x.char === 'string' && typeof x.maker === 'string')); } catch { /* 무시 */ }
  }, []);
  const save = (n: Preset[]) => {
    const clean = n.map(x => ({ char: x.char.trim(), maker: atMaker(x.maker) })).filter(x => x.char);
    setList(clean);
    try { localStorage.setItem(PRESET_KEY, JSON.stringify(clean)); } catch { /* 무시 */ }
  };
  const groups = groupPresets(list);
  const cur = (c: string, m: string) => title.trim() === c && author.trim().toLowerCase() === m.toLowerCase();

  if (edit) return (
    <div className="qp">
      <div className="qp-h"><span>빠른 선택 목록</span><small>제작자를 같게 적으면 한 줄로 묶여요</small></div>
      <div className="qp-ed">
        {draft.map((x, i) => (
          <div key={i} className="qp-row">
            <KInput value={x.char} placeholder="캐릭터" maxLength={30} aria-label="캐릭터"
              onChange={e => setDraft(d => d.map((y, j) => (j === i ? { ...y, char: e.target.value } : y)))} />
            <span className="qp-bar" aria-hidden>|</span>
            <KInput value={x.maker} placeholder="@제작자" maxLength={40} aria-label="제작자"
              onChange={e => setDraft(d => d.map((y, j) => (j === i ? { ...y, maker: e.target.value } : y)))} />
            <button type="button" className="qp-x" aria-label="빼기" onClick={() => setDraft(d => d.filter((_, j) => j !== i))}>−</button>
          </div>
        ))}
        <button type="button" className="qp-add" onClick={() => setDraft(d => [...d, { char: '', maker: d[d.length - 1]?.maker ?? '' }])}>＋ 추가</button>
      </div>
      <div className="qp-foot">
        <button type="button" className="btn btn-ghost" onClick={() => setEdit(false)}>취소</button>
        <button type="button" className="btn btn-dark" onClick={() => { save(draft); setEdit(false); }}>저장</button>
      </div>
    </div>
  );

  return (
    <div className="qp">
      <div className="qp-h"><span>빠른 선택</span>
        <button type="button" className="qp-edit" onClick={() => { setDraft(list.length ? list : [{ char: '', maker: '' }]); setEdit(true); }}>✎ 목록 고치기</button>
      </div>
      {groups.map(([m, cs]) => (
        <div key={m || '-'} className="qp-g">
          <small>{m || '제작자 없음'}</small>
          <div className="qp-c">
            {cs.map(c => (
              <button key={c} type="button" className={`qp-chip ${cur(c, m) ? 'on' : ''}`} aria-pressed={cur(c, m)} onClick={() => onPick(c, m)}>{c}</button>
            ))}
          </div>
        </div>
      ))}
      <div className="qp-g"><small /><div className="qp-c"><button type="button" className="qp-chip self" onClick={onSelf}>직접 입력</button></div></div>
    </div>
  );
}
interface Draft { text: string; title: string; author: string }

/** 빈 줄로 문단을 나눈다 — 빈 줄이 하나도 없으면 줄마다 한 문단 */
function toParas(text: string): string[] {
  const t = text.replace(/\r\n?/g, '\n').trim();
  if (!t) return [];
  const parts = /\n\s*\n/.test(t) ? t.split(/\n\s*\n+/) : t.split('\n');
  return parts.map(p => p.trim()).filter(Boolean);
}

export function FreeExcerpt() {
  const toast = useToast();
  const [d, setD] = useState<Draft>({ text: '', title: '', author: '' });
  const [view, setView] = useState(false);
  const titleRef = useRef<HTMLInputElement>(null);
  const [snap, setSnap] = useState<{ paras: string[]; title: string; source: string } | null>(null);

  useEffect(() => {
    try { const v = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Draft | null; if (v) setD(v); } catch { /* 무시 */ }
  }, []);
  const set = (p: Partial<Draft>) => setD(o => {
    const n = { ...o, ...p };
    try { localStorage.setItem(KEY, JSON.stringify(n)); } catch { /* 무시 */ }
    return n;
  });

  const open = () => {
    const paras = toParas(d.text);
    if (!paras.length) { toast('발췌할 문장을 적어 주세요'); return; }
    const title = d.title.trim(), author = d.author.trim();
    // 출처 줄 — 있는 것만: — 「제목」 · 저자
    const source = title || author ? `— ${[title && `「${title}」`, author].filter(Boolean).join(' · ')}` : '';
    setSnap({ paras, title, source });
    setView(true);
  };

  return (
    <div className="panel" style={{ padding: 24 }}>
      <h4 style={{ fontSize: 11.5, letterSpacing: '.12em', color: 'var(--faint)', marginBottom: 16 }}>EXCERPT</h4>
      <div style={{ display: 'grid', gap: 9 }}>
        {/* 로그 정리 · 맞춤법 검사 (사용자 요청) — 글쓰기와 같은 정리: 마크다운이 없는 문장은 ""로 감싸고 줄마다 문단으로 */}
        <TextTools value={d.text} onChange={v => set({ text: v })} log subParen>
          <KTextarea value={d.text} onChange={e => set({ text: e.target.value })} style={{ minHeight: 150 }}
            placeholder={'발췌할 문장을 적거나 붙여 넣어 주세요\n빈 줄로 문단을 나눠요 · **굵게** *기울임* ==형광펜== 같은 마크다운도 돼요'} aria-label="발췌할 문장" />
        </TextTools>
        <QuickPick title={d.title} author={d.author} onPick={(c, m) => set({ title: c, author: m })}
          onSelf={() => { set({ title: '', author: '' }); setTimeout(() => titleRef.current?.focus(), 0); }} />
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <input ref={titleRef} className="k-input" value={d.title} onChange={e => set({ title: e.target.value })} placeholder="제목" aria-label="제목"
            style={{ flex: 2, minWidth: 160 }} />
          <KInput value={d.author} onChange={e => set({ author: e.target.value })} placeholder="저자" aria-label="저자"
            style={{ flex: 1, minWidth: 120 }} />
        </div>
        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
          {(d.text || d.title || d.author) && (
            <button className="btn btn-ghost" onClick={() => set({ text: '', title: '', author: '' })}>비우기</button>
          )}
          <button className="btn btn-dark" onClick={open}>발췌하기</button>
        </div>
      </div>

      <Modal open={view} onClose={() => setView(false)} title="발췌"
        desc="배경·글씨를 꾸며 이미지로 저장할 수 있어요">
        {view && snap && (
          <ExcerptCard paras={snap.paras} source={snap.source} title={snap.title}
            fileName={`${snap.title || '발췌'}${snap.title ? ' 발췌' : ''}`} />
        )}
        <div className="form-actions" style={{ marginTop: 8 }}>
          <button className="btn btn-ghost" onClick={() => setView(false)}>CLOSE</button>
        </div>
      </Modal>
    </div>
  );
}
