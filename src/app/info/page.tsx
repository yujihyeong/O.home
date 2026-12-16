'use client';
/**
 * 인포 페이지 (사용자 요청) — 목록 없이 **자기소개 글 하나**만 보이는 페이지.
 *
 * 글은 정해진 템플릿이다 — 편집 화면에서 고른다 (사용자 요청):
 *  · 기본: 닉네임 · 아이디 · 플랫폼 · LIST(접기) · 공지 · PLAYING · NG · 페어 · ETC.
 *  · 카드 블록: 프로필(이미지 · 닉네임 · 아이디) · INFO · LIST(접기) · NOTICE · NG · ACCOUNT · DREAM · ETC.
 * 내용(칸)은 둘이 함께 쓴다 — 템플릿을 바꿔도 적어 둔 것은 그대로.
 * 관리자는 EDIT을 누르면 **같은 카드 모양 그대로** 칸이 입력창으로 바뀌어, 칸만 채우고 저장한다.
 * 카드 색은 홈의 낮/밤 장면을 따라 저절로 바뀐다.
 */
import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useAuth } from '@/lib/auth';
import { useInfo, InfoDoc, normInfo, handleOf, profileUrl, hrefOf, INFO_TEMPLATES, INFO_PLATFORMS, INFO_AGES, INFO_COUPLINGS, INFO_TASTES, INFO_ACCOUNT } from '@/lib/infoStore';
import { putBlob, useBlobUrl } from '@/lib/blobStore';
import { useToast } from '@/components/ui/Toast';

/** 사진 주소 — 사이트에 든 그림(/…)은 그대로, 올린 사진은 저장소에서 */
function usePic(img?: string | null) {
  const fixed = img?.startsWith('/') ? img : undefined;
  const blob = useBlobUrl(fixed ? undefined : img ?? undefined);
  return fixed ?? blob;
}

/** 페어명의 「&」만 포인트 색 필기체로 */
function PairName({ name }: { name: string }) {
  const parts = name.split('&');
  return (
    <>
      {parts.map((p, i) => (
        <React.Fragment key={i}>
          {i > 0 && <em>&amp;</em>}
          {p.trim()}
        </React.Fragment>
      ))}
    </>
  );
}

function PairPic({ img, editing, onSet, onOpen }: { img: string | null; editing: boolean; onSet: (ref: string | null) => void; onOpen?: () => void }) {
  const toast = useToast();
  const src = usePic(img);
  const fileRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  return (
    <div className={`if-pic ${editing ? 'edit' : ''} ${!editing && onOpen ? 'open' : ''}`}
      role={!editing && onOpen ? 'button' : undefined} tabIndex={!editing && onOpen ? 0 : undefined}
      onKeyDown={e => { if (!editing && onOpen && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); onOpen(); } }}
      onClick={() => { if (editing) { if (!busy) fileRef.current?.click(); } else onOpen?.(); }}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      {src ? <img src={src} alt="" draggable={false} /> : <span className="if-pic-empty">{editing ? (busy ? '올리는 중…' : '＋ 이미지') : ''}</span>}
      {editing && src && <span className="if-pic-hint">{busy ? '올리는 중…' : '눌러서 바꾸기'}</span>}
      {editing && img && (
        <button type="button" className="if-pic-x" aria-label="이미지 빼기"
          onClick={e => { e.stopPropagation(); onSet(null); }}>✕</button>
      )}
      {editing && (
        <input ref={fileRef} type="file" accept="image/*" data-crop="4:3" style={{ display: 'none' }}
          onChange={async e => {
            const f = e.target.files?.[0]; e.target.value = '';
            if (!f) return;
            setBusy(true);
            try { onSet(await putBlob(f)); } catch (err) { toast(`이미지를 올리지 못했습니다 — ${err instanceof Error ? err.message : String(err)}`); }
            setBusy(false);
          }} />
      )}
    </div>
  );
}

/** **굵게** — 별표 두 개로 감싼 부분만 굵게 (리스트 위 글, 사용자 요청) */
function BoldText({ text }: { text: string }) {
  return <>{text.split(/(\*\*[^*\n]+?\*\*)/g).map((t, i) =>
    /^\*\*[^*\n]+?\*\*$/.test(t) ? <b key={i}>{t.slice(2, -2)}</b> : t)}</>;
}

/** 리스트 위 글 입력칸 — 글자를 드래그하고 B를 누르면 **로 감싼다 */
function BoldArea({ value, onChange, placeholder, cls = 'if-lnote' }: { value: string; onChange: (v: string) => void; placeholder?: string; cls?: string }) {
  const ref = useRef<HTMLTextAreaElement>(null);
  const bold = () => {
    const el = ref.current;
    if (!el) return;
    const a = el.selectionStart, b = el.selectionEnd;
    const sel = value.slice(a, b);
    // 이미 굵게면 풀고, 아니면 감싼다
    const on = /^\*\*[\s\S]*\*\*$/.test(sel) && sel.length >= 4;
    const done = on ? sel.slice(2, -2) : `**${sel || '굵게'}**`;
    onChange(value.slice(0, a) + done + value.slice(b));
    requestAnimationFrame(() => { el.focus(); el.setSelectionRange(a, a + done.length); });
  };
  return (
    <div className="if-bold-wrap">
      <button type="button" className="if-bold-btn" onMouseDown={e => e.preventDefault()} onClick={bold}
        title="드래그한 글자를 굵게 — **글자** 로 감싸져요"><b>B</b> 굵게</button>
      <textarea ref={ref} className={`if-in if-notice ${cls}`} value={value} rows={2}
        placeholder={placeholder ?? '목록 위에 쓸 글 (비워 두면 안 보여요) — 굵게는 **글자**'}
        onChange={e => onChange(e.target.value)} />
    </div>
  );
}

/** 줄 순서 바꾸기 — i번째를 d(−1 위 / +1 아래)만큼 */
function moveRow<T>(arr: T[], i: number, d: number): T[] {
  const j = i + d;
  if (j < 0 || j >= arr.length) return arr;
  const n = [...arr];
  [n[i], n[j]] = [n[j], n[i]];
  return n;
}

/** 낮/밤 장식 — 기본 템플릿용. 둘 다 그려 두고 CSS가 지금 장면 것만 보인다 */
function Deco() {
  const leaf = (
    <g fill="none" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round">
      <path d="M4 70 Q40 40 90 30 T146 8" />
      <path d="M30 52 q-4-14 8-20 q4 12-8 20z" className="lf" />
      <path d="M62 38 q2-14 16-16 q-2 14-16 16z" className="lf" />
      <path d="M98 27 q-2-12 10-17 q2 12-10 17z" className="lf" />
    </g>
  );
  const stars: [number, number, number][] = [[40, 30, 1.2], [90, 70, .8], [150, 22, 1], [520, 40, 1.3], [580, 96, .9], [610, 24, .7], [470, 18, .8], [200, 60, .6]];
  const petal = 'M0,-6 C4.5,-6 6,0 0,6 C-6,0 -4.5,-6 0,-6Z';
  return (
    <>
      <svg className="if-deco if-day if-d-tl" width="150" height="90" viewBox="0 0 150 90" aria-hidden>
        {leaf}
        <g transform="translate(118,22)"><circle r="5" className="fl" /><circle r="2" className="fc" /></g>
        <g transform="translate(46,48)"><circle r="4" className="fl2" /><circle r="1.6" className="fc" /></g>
      </svg>
      <svg className="if-deco if-day if-d-br" width="150" height="90" viewBox="0 0 150 90" aria-hidden>
        {leaf}
        <g transform="translate(110,26)"><circle r="5" className="fl" /><circle r="2" className="fc" /></g>
      </svg>
      <svg className="if-deco if-night if-n-top" viewBox="0 0 640 150" preserveAspectRatio="xMidYMin slice" aria-hidden>
        {stars.map(([x, y, r], i) => <circle key={i} className="if-star" cx={x} cy={y} r={r} style={{ animationDelay: `${i * 0.5}s` }} />)}
        <path d="M70 40 l1.4 4 4 1.4 -4 1.4 -1.4 4 -1.4 -4 -4 -1.4 4 -1.4z" fill="#f7d6e2" />
        <g transform="translate(560,58)">
          <mask id="ifMoon"><circle r="11" fill="#fff" /><circle r="11" cx="5" cy="-3" fill="#000" /></mask>
          <circle r="16" fill="#fff4c4" opacity=".12" />
          <circle r="11" fill="#fff1c9" mask="url(#ifMoon)" />
        </g>
      </svg>
      <svg className="if-deco if-night if-n-br" width="70" height="40" viewBox="0 0 70 40" aria-hidden>
        <g fill="#e7a8bf" opacity=".75">
          <path transform="translate(12,24) rotate(-20)" d={petal} />
          <path transform="translate(40,12) rotate(30) scale(.7)" d={petal} />
          <path transform="translate(58,30) rotate(70) scale(.55)" d={petal} />
        </g>
      </svg>
    </>
  );
}

/** 줄 순서 바꾸기 — i번째를 d(−1 위 / +1 아래)만큼 */

/** 기본 템플릿 (처음 만든 인포 디자인) */
function ClassicCard({ doc, editing, set }: { doc: InfoDoc; editing: boolean; set: (p: Partial<InfoDoc>) => void }) {
  // 인포 글씨는 전부 나눔명조 (사용자 요청) — 이 페이지에서만 불러온다
  useEffect(() => {
    if (document.getElementById('if-font')) return;
    const l = document.createElement('link');
    l.id = 'if-font'; l.rel = 'stylesheet';
    l.href = 'https://fonts.googleapis.com/css2?family=Nanum+Myeongjo:wght@400;700;800&display=swap';
    document.head.appendChild(l);
  }, []);
  const [pop, setPop] = useState<number | null>(null);   // 페어 사진을 눌러 연 글
  useEffect(() => {
    if (pop === null) return;
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape') setPop(null); };
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [pop]);
  const popPair = pop !== null && !editing ? doc.pairs[pop] : null;
  // NG는 이제 줄글로 저장한다 — 기본 템플릿은 줄마다 칸 하나로 편집
  const ngAll = doc.ng.split('\n');
  const ng = editing ? ngAll : ngAll.map(s => s.trim()).filter(Boolean);
  const showPairs = editing || doc.pairs.some(p => p.img || p.name.trim());
  const etc = editing ? doc.etc : doc.etc.filter(a => handleOf(a.handle));
  const plays = editing ? doc.plays : doc.plays.filter(a => a.maker.trim() || a.char.trim());
  const list = doc.list.filter(a => a.genre.trim() || a.char.trim());
  return (
    <article className={`if-card ${editing ? 'editing' : ''}`}>
      <Deco />
      <div className="if-eyebrow">INFORMATION</div>
      {editing
        ? <input className="if-in if-nick" value={doc.nick} placeholder="닉네임" onChange={e => set({ nick: e.target.value })} />
        : doc.nick.trim() && <h2 className="if-nick">{doc.nick}</h2>}
      {editing
        ? (<>
          <div className="if-id"><span>@ <input className="if-in" value={doc.uid} placeholder="아이디" onChange={e => set({ uid: e.target.value.replace(/^@\s*/, '') })} /></span></div>
          <div className="if-id-link"><input className="if-in" value={doc.uidLink} placeholder="아이디를 누르면 갈 주소 (비우면 링크 없음)" onChange={e => set({ uidLink: e.target.value })} /></div>
        </>)
        : doc.uid.trim() && (
          <div className="if-id">
            {hrefOf(doc.uidLink)
              ? <a href={hrefOf(doc.uidLink)} target="_blank" rel="noopener noreferrer">@ {doc.uid}<i aria-hidden>↗</i></a>
              : <span>@ {doc.uid}</span>}
          </div>
        )}
      <div className="if-orn" aria-hidden><span className="if-day">❀</span><span className="if-night">✦</span></div>

      {(editing || doc.platforms.length > 0) && (
        <section className="if-sec">
          <div className="if-sh"><b>PLATFORM</b></div>
          <div className="if-plat">
            {editing
              ? INFO_PLATFORMS.map(p => {
                const on = doc.platforms.includes(p);
                return (
                  <button key={p} type="button" className={on ? 'on' : ''} aria-pressed={on}
                    onClick={() => set({ platforms: on ? doc.platforms.filter(x => x !== p) : INFO_PLATFORMS.filter(x => x === p || doc.platforms.includes(x)) })}>
                    {on && <i aria-hidden>✓</i>}{p}
                  </button>
                );
              })
              : doc.platforms.map(p => <span key={p}>{p}</span>)}
          </div>
          {editing && <p className="if-hint">쓰는 플랫폼을 눌러 골라 주세요 — 고르지 않은 것은 보이지 않아요</p>}
        </section>
      )}

      {/* LIST — 접어 둔 항목, 누르면 펼쳐진다 (사용자 요청) · 장르 | 캐릭터 */}
      {(editing || list.length > 0 || doc.listNote.trim()) && (
        <section className="if-sec">
          {editing ? (<>
            <div className="if-sh"><b>LIST</b><small>보는 사람에게는 접힌 채로 보여요</small></div>
            <BoldArea value={doc.listNote} onChange={v => set({ listNote: v })} />
            <div className="if-play">
              {doc.list.map((a, i) => (
                <div key={i} className="if-prow edit if-lrow">
                  <input className="if-in if-lgenre" value={a.genre} placeholder="장르"
                    onChange={e => { const n = [...doc.list]; n[i] = { ...a, genre: e.target.value }; set({ list: n }); }} />
                  <span className="if-lbar" aria-hidden />
                  <input className="if-in if-pchar" value={a.char} placeholder="캐릭터"
                    onChange={e => { const n = [...doc.list]; n[i] = { ...a, char: e.target.value }; set({ list: n }); }} />
                  <span className="if-move">
                    <button type="button" aria-label="위로" disabled={i === 0} onClick={() => set({ list: moveRow(doc.list, i, -1) })}>▲</button>
                    <button type="button" aria-label="아래로" disabled={i === doc.list.length - 1} onClick={() => set({ list: moveRow(doc.list, i, 1) })}>▼</button>
                  </span>
                  <button type="button" aria-label="빼기" onClick={() => set({ list: doc.list.filter((_, j) => j !== i) })}>−</button>
                </div>
              ))}
              <button type="button" className="if-ng-add" onClick={() => set({ list: [...doc.list, { genre: '', char: '' }] })}>＋ 추가</button>
            </div>
          </>) : (
            <details className="if-fold">
              <summary className="if-sh"><b>LIST</b><span className="if-fold-ic" aria-hidden>▾</span></summary>
              {doc.listNote.trim() && <div className="if-notice if-lnote"><BoldText text={doc.listNote} /></div>}
              <div className="if-play">
                {list.map((a, i) => (
                  <div key={i} className="if-prow if-lrow">
                    <span className="if-lgenre">{a.genre}</span>
                    <span className="if-lbar" aria-hidden />
                    <span className="if-pchar">{a.char}</span>
                  </div>
                ))}
              </div>
            </details>
          )}
        </section>
      )}

      {(editing || doc.notice.trim()) && (
        <section className="if-sec">
          <div className="if-sh"><b>NOTICE</b></div>
          {editing
            ? <textarea className="if-in if-notice" value={doc.notice} rows={4} placeholder={'공지를 적어 주세요 — 줄을 바꾸면 그대로 줄바꿈돼요'}
              onChange={e => set({ notice: e.target.value })} />
            : <div className="if-notice">{doc.notice}</div>}
        </section>
      )}

      {(editing || plays.length > 0) && (
        <section className="if-sec">
          <div className="if-sh"><b>PLAYING</b></div>
          <div className="if-play">
            {editing ? doc.plays.map((a, i) => (
              <div key={i} className="if-prow edit">
                <span className="if-pmaker">@<input className="if-in" value={a.maker} placeholder="제작자 아이디"
                  onChange={e => { const n = [...doc.plays]; n[i] = { ...a, maker: e.target.value }; set({ plays: n }); }} /></span>
                <input className="if-in if-pchar" value={a.char} placeholder="캐릭터 이름"
                  onChange={e => { const n = [...doc.plays]; n[i] = { ...a, char: e.target.value }; set({ plays: n }); }} />
                <button type="button" aria-label="빼기" onClick={() => set({ plays: doc.plays.filter((_, j) => j !== i) })}>−</button>
              </div>
            )) : plays.map((a, i) => (
              <div key={i} className="if-prow">
                {a.maker && <span className="if-pmaker">@{a.maker}</span>}
                <span className="if-pchar">{a.char}</span>
              </div>
            ))}
            {editing && <button type="button" className="if-ng-add" onClick={() => set({ plays: [...doc.plays, { maker: '', char: '' }] })}>＋ 추가</button>}
          </div>
        </section>
      )}

      {(editing || ng.length > 0) && (
        <section className="if-sec">
          <div className="if-sh"><b>NG</b></div>
          <div className="if-ng">
            {ng.map((s, i) => editing ? (
              <span key={i} className="edit">
                <i>✕</i>
                <input className="if-in" value={s} placeholder="항목" size={Math.max(4, s.length + 1)}
                  onChange={e => { const n = [...ngAll]; n[i] = e.target.value; set({ ng: n.join('\n') }); }} />
                <button type="button" aria-label="항목 빼기" onClick={() => set({ ng: ngAll.filter((_, j) => j !== i).join('\n') })}>−</button>
              </span>
            ) : <span key={i}><i>✕</i>{s}</span>)}
            {editing && <button type="button" className="if-ng-add" onClick={() => set({ ng: [...ngAll, ''].join('\n') })}>＋ 항목 추가</button>}
          </div>
        </section>
      )}

      {showPairs && (
        <section className="if-sec">
          <div className="if-sh"><b>PAIR</b>{!editing && doc.pairs.some(p => p.desc.trim()) && <small>클릭 시 자세한 성향</small>}</div>
          <div className="if-pairs">
            {doc.pairs.map((p, i) => (editing || p.img || p.name.trim()) && (
              <div key={i} className="if-pair">
                <PairPic img={p.img} editing={editing}
                  onOpen={p.desc.trim() ? () => setPop(i) : undefined}
                  onSet={ref => set({ pairs: doc.pairs.map((q, j) => (j === i ? { ...q, img: ref } : q)) })} />
                {editing
                  ? <input className="if-in if-pn" value={p.name} placeholder="페어명 (예: 도브 & 시오)"
                    onChange={e => set({ pairs: doc.pairs.map((q, j) => (j === i ? { ...q, name: e.target.value } : q)) })} />
                  : p.name.trim() && <div className="if-pn"><PairName name={p.name} /></div>}
                {editing && (
                  <BoldArea value={p.desc} cls="if-pdesc" placeholder="사진을 누르면 뜨는 글 (비워 두면 안 떠요)"
                    onChange={v => set({ pairs: doc.pairs.map((q, j) => (j === i ? { ...q, desc: v } : q)) })} />
                )}
              </div>
            ))}
          </div>
        </section>
      )}

      {/* 페어 사진을 누르면 뜨는 글 (사용자 요청) */}
      {popPair && createPortal(
        <div className="if-pop" role="dialog" aria-modal="true" onClick={() => setPop(null)}>
          <div className="if-pop-box" onClick={e => e.stopPropagation()}>
            <button type="button" className="if-pop-x" aria-label="닫기" onClick={() => setPop(null)}>✕</button>
            {popPair.name.trim() && <div className="if-pn"><PairName name={popPair.name} /></div>}
            <div className="if-pop-body"><BoldText text={popPair.desc} /></div>
          </div>
        </div>,
        // 페이지 쪽 transform 안에 있으면 화면 전체를 덮지 못한다 — body에 바로 띄운다
        document.body,
      )}

      {(editing || etc.length > 0) && (
        <section className="if-sec">
          <div className="if-sh"><b>ETC.</b></div>
          <div className="if-etc">
            {editing ? doc.etc.map((a, i) => (
              <div key={i} className="if-acct edit">
                <span className="if-acct-h">@<input className="if-in" value={a.handle} placeholder="아이디 또는 프로필 주소"
                  onChange={e => { const n = [...doc.etc]; n[i] = { ...a, handle: e.target.value }; set({ etc: n }); }} /></span>
                <input className="if-in if-acct-d" value={a.desc} placeholder="짧은 계정 설명"
                  onChange={e => { const n = [...doc.etc]; n[i] = { ...a, desc: e.target.value }; set({ etc: n }); }} />
                <button type="button" aria-label="계정 빼기" onClick={() => set({ etc: doc.etc.filter((_, j) => j !== i) })}>−</button>
              </div>
            )) : etc.map((a, i) => (
              <a key={i} className="if-acct" href={profileUrl(a.handle)} target="_blank" rel="noopener noreferrer">
                <span className="if-acct-h">@{handleOf(a.handle)}</span>
                {a.desc.trim() && <span className="if-acct-d">{a.desc}</span>}
                <span className="if-acct-go" aria-hidden>↗</span>
              </a>
            ))}
            {editing && <button type="button" className="if-ng-add" onClick={() => set({ etc: [...doc.etc, { handle: '', desc: '' }] })}>＋ 계정 추가</button>}
          </div>
        </section>
      )}
    </article>
  );
}


/** 동그란 프로필 — 편집 중엔 눌러서 이미지 고르기 (정사각형으로 자르기) */
function Avatar({ img, editing, onSet, cls = '' }: { img: string | null; editing: boolean; onSet: (ref: string | null) => void; cls?: string }) {
  const toast = useToast();
  const src = usePic(img);
  const fileRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  return (
    <div className={`ib-av ${cls} ${editing ? 'edit' : ''}`} onClick={() => { if (editing && !busy) fileRef.current?.click(); }}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      {src ? <img src={src} alt="" draggable={false} /> : editing && <span>{busy ? '…' : '＋'}</span>}
      {editing && img && (
        <button type="button" className="ib-av-x" aria-label="프로필 빼기" onClick={e => { e.stopPropagation(); onSet(null); }}>✕</button>
      )}
      {editing && (
        <input ref={fileRef} type="file" accept="image/*" data-crop="1:1" style={{ display: 'none' }}
          onChange={async e => {
            const f = e.target.files?.[0]; e.target.value = '';
            if (!f) return;
            setBusy(true);
            try { onSet(await putBlob(f)); } catch (err) { toast(`이미지를 올리지 못했습니다 — ${err instanceof Error ? err.message : String(err)}`); }
            setBusy(false);
          }} />
      )}
    </div>
  );
}

/** 낮 · 밤 프로필 (사용자 요청) — 밤 사진이 있으면 밤 장면에서 그걸, 없으면 낮 사진을 그대로 */
function DnAvatar({ doc, editing, set, cls }: { doc: InfoDoc; editing: boolean; set: (p: Partial<InfoDoc>) => void; cls?: string }) {
  if (editing) return (
    <div className="ib-dn">
      <div className="ib-dn-it"><Avatar img={doc.avatar} editing onSet={ref => set({ avatar: ref })} cls={cls} /><small>☀ 낮</small></div>
      <div className="ib-dn-it"><Avatar img={doc.avatarNight} editing onSet={ref => set({ avatarNight: ref })} cls={cls} /><small>☾ 밤</small></div>
    </div>
  );
  if (!doc.avatarNight) return <Avatar img={doc.avatar} editing={false} onSet={() => {}} cls={cls} />;
  return (
    <>
      <span className="if-day"><Avatar img={doc.avatar} editing={false} onSet={() => {}} cls={cls} /></span>
      <span className="if-night"><Avatar img={doc.avatarNight} editing={false} onSet={() => {}} cls={cls} /></span>
    </>
  );
}

/** 편집 중 고르기 버튼 묶음 — multi면 여러 개, 아니면 하나만(다시 누르면 해제) */
function Picks({ all, value, multi, onChange }: { all: string[]; value: string[]; multi?: boolean; onChange: (v: string[]) => void }) {
  return (
    <div className="ib-picks">
      {all.map(a => {
        const on = value.includes(a);
        return (
          <button key={a} type="button" className={on ? 'on' : ''} aria-pressed={on}
            onClick={() => onChange(multi
              ? (on ? value.filter(x => x !== a) : all.filter(x => x === a || value.includes(x)))
              : (on ? [] : [a]))}>{a}</button>
        );
      })}
    </div>
  );
}

const linesOf = (s: string) => s.split('\n').map(l => l.trim()).filter(Boolean);

function Sec({ title, hint, children }: { title: string; hint?: React.ReactNode; children: React.ReactNode }) {
  return (
    <section className="if-sec">
      <div className="if-sh"><b>{title}</b>{hint}</div>
      {children}
    </section>
  );
}

/** 고른 템플릿으로 그린다 — 내용(칸)은 둘이 함께 쓴다 */
function InfoCard(props: { doc: InfoDoc; editing: boolean; set: (p: Partial<InfoDoc>) => void }) {
  if (props.doc.template === 'night') return props.editing ? <BlockCard {...props} /> : <NightCard doc={props.doc} />;
  return props.doc.template === 'block' ? <BlockCard {...props} /> : <ClassicCard {...props} />;
}

/**
 * 카드 블록형 템플릿 (사용자 확정 시안) — 프로필 · INFO(성별·연령·커플링·성향·플랫폼) · NOTICE(♡) · NG(✕)
 * · ACCOUNT(고른 것만 네모칸) · DREAM(이미지 + 커플명, 누르면 글) · LIST(접기) · ETC.
 */
function BlockCard({ doc, editing, set }: { doc: InfoDoc; editing: boolean; set: (p: Partial<InfoDoc>) => void }) {
  // 인포 글씨는 전부 나눔명조 (사용자 요청) — 이 페이지에서만 불러온다
  useEffect(() => {
    if (document.getElementById('if-font')) return;
    const l = document.createElement('link');
    l.id = 'if-font'; l.rel = 'stylesheet';
    l.href = 'https://fonts.googleapis.com/css2?family=Nanum+Myeongjo:wght@400;700;800&display=swap';
    document.head.appendChild(l);
  }, []);
  const [pop, setPop] = useState<number | null>(null);   // DREAM 사진을 눌러 연 글
  useEffect(() => {
    if (pop === null) return;
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape') setPop(null); };
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [pop]);
  const popPair = pop !== null && !editing ? doc.pairs[pop] : null;
  const notice = linesOf(doc.notice), ng = linesOf(doc.ng);
  const showPairs = editing || doc.pairs.some(p => p.img || p.name.trim());
  const etc = editing ? doc.etc : doc.etc.filter(a => handleOf(a.handle));
  const list = doc.list.filter(a => a.genre.trim() || a.char.trim());
  const hasInfo = !!(doc.gender.trim() || doc.age || doc.couplings.length || doc.taste || doc.platforms.length);
  return (
    <article className={`if-card ib-card ${editing ? 'editing' : ''}`}>
      {/* 프로필 — 동그란 이미지 · 닉네임 · 아이디(링크) */}
      <div className="ib-head">
        <DnAvatar doc={doc} editing={editing} set={set} />
        <div className="ib-who">
          {editing
            ? <input className="if-in ib-nick" value={doc.nick} placeholder="닉네임" onChange={e => set({ nick: e.target.value })} />
            : doc.nick.trim() && <h2 className="ib-nick">{doc.nick}</h2>}
          {editing
            ? (<>
              <div className="if-id"><span>@ <input className="if-in" value={doc.uid} placeholder="아이디" onChange={e => set({ uid: e.target.value.replace(/^@\s*/, '') })} /></span></div>
              <div className="if-id-link"><input className="if-in" value={doc.uidLink} placeholder="아이디를 누르면 갈 주소 (비우면 링크 없음)" onChange={e => set({ uidLink: e.target.value })} /></div>
              {doc.template === 'night' && (
                <div className="if-id-link"><input className="if-in" value={doc.tagline} maxLength={40} placeholder="아이디 밑 한 줄 (예: open for DM · 비우면 안 보여요)" onChange={e => set({ tagline: e.target.value })} /></div>
              )}
            </>)
            : doc.uid.trim() && (
              <div className="if-id">
                {hrefOf(doc.uidLink)
                  ? <a href={hrefOf(doc.uidLink)} target="_blank" rel="noopener noreferrer">@ {doc.uid}<i aria-hidden>↗</i></a>
                  : <span>@ {doc.uid}</span>}
              </div>
            )}
        </div>
      </div>
      {editing && doc.template === 'night' && (
        <p className="if-hint ib-night-hint">하늘 템플릿 — 칸은 여기서 채우고, 저장하면 하늘 모양으로 보여요. 낮엔 아침 하늘, 밤엔 밤하늘 (PROFILE · NG · LIST · DREAM 별자리 메뉴)</p>
      )}

      {(editing || hasInfo) && (
        <Sec title="INFO">
          <div className="ib-grid">
            {(editing || doc.gender.trim()) && (
              <div className="ib-cell"><small>GENDER</small>
                {editing ? <input className="if-in" value={doc.gender} placeholder="성별" onChange={e => set({ gender: e.target.value })} /> : <b>{doc.gender}</b>}
              </div>
            )}
            {(editing || doc.age) && (
              <div className="ib-cell"><small>AGE</small>
                {editing ? <Picks all={INFO_AGES} value={doc.age ? [doc.age] : []} onChange={v => set({ age: v[0] ?? '' })} /> : <b>{doc.age}</b>}
              </div>
            )}
            {(editing || doc.couplings.length > 0) && (
              <div className="ib-cell"><small>COUPLING</small>
                {editing ? <Picks all={INFO_COUPLINGS} value={doc.couplings} multi onChange={v => set({ couplings: v })} /> : <b>{doc.couplings.join(' · ')}</b>}
              </div>
            )}
            {(editing || doc.taste) && (
              <div className="ib-cell"><small>TASTE</small>
                {editing ? <Picks all={INFO_TASTES} value={doc.taste ? [doc.taste] : []} onChange={v => set({ taste: v[0] ?? '' })} /> : <b>{doc.taste}</b>}
              </div>
            )}
            {(editing || doc.platforms.length > 0) && (
              <div className="ib-cell full"><small>PLATFORM</small>
                {editing
                  ? <Picks all={INFO_PLATFORMS} value={doc.platforms} multi onChange={v => set({ platforms: v })} />
                  : <div className="ib-plat">{doc.platforms.map(p => <i key={p}>{p}</i>)}</div>}
              </div>
            )}
          </div>
        </Sec>
      )}

      {/* LIST — INFO 밑 · NOTICE 위 (사용자 요청) · 보는 사람에게는 늘 접힌 채 · 장르 | 캐릭터 */}
      {(editing || list.length > 0 || doc.listNote.trim()) && (
        <section className="if-sec">
          {editing ? (<>
            <div className="if-sh"><b>LIST</b><small>보는 사람에게는 접힌 채로 보여요</small></div>
            <BoldArea value={doc.listNote} onChange={v => set({ listNote: v })} />
            <div className="if-play">
              {doc.list.map((a, i) => (
                <div key={i} className="if-prow edit if-lrow">
                  <input className="if-in if-lgenre" value={a.genre} placeholder="장르"
                    onChange={e => { const n = [...doc.list]; n[i] = { ...a, genre: e.target.value }; set({ list: n }); }} />
                  <span className="if-lbar" aria-hidden />
                  <input className="if-in if-pchar" value={a.char} placeholder="캐릭터"
                    onChange={e => { const n = [...doc.list]; n[i] = { ...a, char: e.target.value }; set({ list: n }); }} />
                  <span className="if-move">
                    <button type="button" aria-label="위로" disabled={i === 0} onClick={() => set({ list: moveRow(doc.list, i, -1) })}>▲</button>
                    <button type="button" aria-label="아래로" disabled={i === doc.list.length - 1} onClick={() => set({ list: moveRow(doc.list, i, 1) })}>▼</button>
                  </span>
                  <button type="button" aria-label="빼기" onClick={() => set({ list: doc.list.filter((_, j) => j !== i) })}>−</button>
                </div>
              ))}
              <button type="button" className="if-ng-add" onClick={() => set({ list: [...doc.list, { genre: '', char: '' }] })}>＋ 추가</button>
            </div>
          </>) : (
            <details className="if-fold ib-fold">
              <summary className="if-sh"><b>LIST</b><span className="if-fold-ic" aria-hidden>▾</span><small className="ib-fold-hint">눌러서 펼치기</small></summary>
              <div className="ib-fold-bd">
                {doc.listNote.trim() && <div className="if-notice if-lnote"><BoldText text={doc.listNote} /></div>}
                <div className="if-play">
                  {list.map((a, i) => (
                    <div key={i} className="if-prow if-lrow">
                      <span className="if-lgenre">{a.genre}</span>
                      <span className="if-lbar" aria-hidden />
                      <span className="if-pchar">{a.char}</span>
                    </div>
                  ))}
                </div>
              </div>
            </details>
          )}
        </section>
      )}

      {(editing || notice.length > 0) && (
        <Sec title="NOTICE">
          {editing
            ? <textarea className="if-in ib-lines-in" value={doc.notice} rows={3} placeholder={'한 줄에 하나씩 — 줄마다 앞에 ♡가 붙어요'} onChange={e => set({ notice: e.target.value })} />
            : <div className="ib-lines nt">{notice.map((l, i) => <p key={i}>{l}</p>)}</div>}
        </Sec>
      )}

      {(editing || ng.length > 0) && (
        <Sec title="NG">
          {editing
            ? <textarea className="if-in ib-lines-in" value={doc.ng} rows={3} placeholder={'한 줄에 하나씩 — 줄마다 앞에 ✕가 붙어요'} onChange={e => set({ ng: e.target.value })} />
            : <div className="ib-lines ngl">{ng.map((l, i) => <p key={i}>{l}</p>)}</div>}
        </Sec>
      )}

      {(editing || doc.account.length > 0) && (
        <Sec title="ACCOUNT" hint={editing ? <small>고른 것만 보여요</small> : undefined}>
          {editing
            ? <Picks all={INFO_ACCOUNT} value={doc.account} multi onChange={v => set({ account: v })} />
            : <div className="ib-sq">{doc.account.map(a => <span key={a}>{a}</span>)}</div>}
        </Sec>
      )}

      {/* PLAYING — 하늘 템플릿 프로필에만 보여서, 하늘로 편집할 때만 칸을 연다 (사용자 요청) */}
      {editing && doc.template === 'night' && (
        <Sec title="PLAYING" hint={<small>하늘 템플릿 프로필에 보여요 · ★ 메인 / ☆ 서브 눌러서 바꾸기</small>}>
          <div className="if-play">
            {doc.plays.map((a, i) => (
              <div key={i} className="if-prow edit">
                <button type="button" className={`ib-ms ${a.sub ? 'sub' : ''}`} aria-pressed={!a.sub} title={a.sub ? '서브 — 누르면 메인' : '메인 — 누르면 서브'}
                  onClick={() => { const n = [...doc.plays]; n[i] = { ...a, sub: !a.sub }; set({ plays: n }); }}>{a.sub ? '☆ 서브' : '★ 메인'}</button>
                <span className="if-pmaker">@<input className="if-in" value={a.maker} placeholder="제작자 아이디"
                  onChange={e => { const n = [...doc.plays]; n[i] = { ...a, maker: e.target.value }; set({ plays: n }); }} /></span>
                <input className="if-in if-pchar" value={a.char} placeholder="캐릭터 이름"
                  onChange={e => { const n = [...doc.plays]; n[i] = { ...a, char: e.target.value }; set({ plays: n }); }} />
                <button type="button" aria-label="빼기" onClick={() => set({ plays: doc.plays.filter((_, j) => j !== i) })}>−</button>
              </div>
            ))}
            <button type="button" className="if-ng-add" onClick={() => set({ plays: [...doc.plays, { maker: '', char: '' }] })}>＋ 추가</button>
          </div>
        </Sec>
      )}

      {showPairs && (
        <Sec title="DREAM" hint={!editing && doc.pairs.some(p => p.desc.trim()) ? <small>클릭 시 자세한 성향</small> : undefined}>
          {editing && doc.template === 'night' && (
            <BoldArea value={doc.dreamNote} placeholder="DREAM 맨 위에 덧붙일 글 (하늘 템플릿 · 비우면 안 보여요)" onChange={v => set({ dreamNote: v })} />
          )}
          <div className="if-pairs">
            {doc.pairs.map((p, i) => (editing || p.img || p.name.trim()) && (
              <div key={i} className="if-pair">
                <PairPic img={p.img} editing={editing}
                  onOpen={p.desc.trim() ? () => setPop(i) : undefined}
                  onSet={ref => set({ pairs: doc.pairs.map((q, j) => (j === i ? { ...q, img: ref } : q)) })} />
                {editing
                  ? <input className="if-in if-pn" value={p.name} placeholder="커플명 (예: 도브 & 시오)"
                    onChange={e => set({ pairs: doc.pairs.map((q, j) => (j === i ? { ...q, name: e.target.value } : q)) })} />
                  : p.name.trim() && <div className="if-pn"><PairName name={p.name} /></div>}
                {editing && (
                  <BoldArea value={p.desc} cls="if-pdesc" placeholder="사진을 누르면 뜨는 글 (비워 두면 안 떠요)"
                    onChange={v => set({ pairs: doc.pairs.map((q, j) => (j === i ? { ...q, desc: v } : q)) })} />
                )}
              </div>
            ))}
          </div>
        </Sec>
      )}

      {/* DREAM 사진을 누르면 뜨는 글 (사용자 요청) */}
      {popPair && createPortal(
        <div className="if-pop" role="dialog" aria-modal="true" onClick={() => setPop(null)}>
          <div className="if-pop-box" onClick={e => e.stopPropagation()}>
            <button type="button" className="if-pop-x" aria-label="닫기" onClick={() => setPop(null)}>✕</button>
            {popPair.name.trim() && <div className="if-pn"><PairName name={popPair.name} /></div>}
            <div className="if-pop-body"><BoldText text={popPair.desc} /></div>
          </div>
        </div>,
        // 페이지 쪽 transform 안에 있으면 화면 전체를 덮지 못한다 — body에 바로 띄운다
        document.body,
      )}

      {(editing || etc.length > 0) && (
        <Sec title="ETC.">
          <div className="if-etc">
            {editing ? doc.etc.map((a, i) => (
              <div key={i} className="if-acct edit">
                <span className="if-acct-h">@<input className="if-in" value={a.handle} placeholder="아이디 또는 프로필 주소"
                  onChange={e => { const n = [...doc.etc]; n[i] = { ...a, handle: e.target.value }; set({ etc: n }); }} /></span>
                <input className="if-in if-acct-d" value={a.desc} placeholder="짧은 계정 설명"
                  onChange={e => { const n = [...doc.etc]; n[i] = { ...a, desc: e.target.value }; set({ etc: n }); }} />
                <button type="button" aria-label="계정 빼기" onClick={() => set({ etc: doc.etc.filter((_, j) => j !== i) })}>−</button>
              </div>
            )) : etc.map((a, i) => (
              <a key={i} className="if-acct" href={profileUrl(a.handle)} target="_blank" rel="noopener noreferrer">
                <span className="if-acct-h">@{handleOf(a.handle)}</span>
                {a.desc.trim() && <span className="if-acct-d">{a.desc}</span>}
                <span className="if-acct-go" aria-hidden>↗</span>
              </a>
            ))}
            {editing && <button type="button" className="if-ng-add" onClick={() => set({ etc: [...doc.etc, { handle: '', desc: '' }] })}>＋ 계정 추가</button>}
          </div>
        </Sec>
      )}
    </article>
  );
}

/** 하늘 템플릿 왼쪽 위 — 글자 대신 그림 (사용자 확정 A안 자리) */
function InFav() {
  // 사용자 요청 — 낮엔 1번, 밤엔 2번 그림 (장면에 따라 CSS로 한쪽만)
  return (
    <span className="in-logo">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img className="if-day" src="/info/logo-day.png" alt="" draggable={false} />
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img className="if-night" src="/info/logo-night.png" alt="" draggable={false} />
    </span>
  );
}

/** 캐릭터 칸 나누기 — 쉼표·슬래시로 나누되, 괄호 안은 나누지 않는다 (사용자 요청: 「에덴(예냐이, 예준이)」는 하나) */
function splitNames(raw: string): string[] {
  const out: string[] = [];
  let depth = 0, cur = '';
  for (const ch of raw) {
    if ('(（[［'.includes(ch)) depth++;
    else if (')）]］'.includes(ch)) depth = Math.max(0, depth - 1);
    if (depth === 0 && ',，/·'.includes(ch)) { out.push(cur); cur = ''; continue; }
    cur += ch;
  }
  out.push(cur);
  return out.map(t => t.trim()).filter(Boolean);
}

/** 페어명 — 「&」나 「×」만 금빛으로 (밤하늘) */
function NightPair({ name }: { name: string }) {
  return <>{name.split(/\s*([&×xX])\s*/).map((t, i) => (i % 2 ? <em key={i}> × </em> : <React.Fragment key={i}>{t}</React.Fragment>))}</>;
}

/** 드림 사진 (밤하늘) — 한 줄에 하나, 누르면 글 */
function NightDream({ img, name, onOpen }: { img: string | null; name: string; onOpen?: () => void }) {
  const src = usePic(img);
  return (
    <div className={`in-dm ${onOpen ? 'open' : ''}`} role={onOpen ? 'button' : undefined} tabIndex={onOpen ? 0 : undefined}
      onClick={onOpen} onKeyDown={e => { if (onOpen && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); onOpen(); } }}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      {src ? <img src={src} alt="" draggable={false} /> : <span className="in-dm-empty" />}
      {name.trim() && <p><NightPair name={name} /></p>}
    </div>
  );
}

/**
 * 밤하늘 템플릿 (사용자 확정 시안) — 별자리 메뉴(PROFILE · NG · LIST · DREAM)를 누르면 아래가 바뀐다.
 * PROFILE: 행성 고리 사진 · 이름 · 아이디 · 한 줄 · 성별/연령/커플링/성향 · 플랫폼/공지/계정/플레이/ETC.
 * 늘 어두운 밤 카드 — 프로필 사진만 홈의 낮/밤 장면을 따른다.
 */
function NightCard({ doc }: { doc: InfoDoc }) {
  useEffect(() => {
    if (document.getElementById('in-font')) return;
    const l = document.createElement('link');
    l.id = 'in-font'; l.rel = 'stylesheet';
    l.href = 'https://fonts.googleapis.com/css2?family=Cormorant+Garamond:ital,wght@0,400;0,500;1,300;1,400&family=JetBrains+Mono:wght@400;500&display=swap';
    document.head.appendChild(l);
  }, []);
  const [pop, setPop] = useState<number | null>(null);
  useEffect(() => {
    if (pop === null) return;
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape') setPop(null); };
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [pop]);
  // 공지 칸에 「X」 줄 아래로 NG를 적어 둔 경우 (사용자 요청) — 그 아래는 공지가 아니라 NG 탭으로
  const noticeAll = linesOf(doc.notice);
  const cut = noticeAll.findIndex(l => /^(x|✕|×|❌|✖|ng|no|n\.g\.?)\s*[:：]?$/i.test(l));
  const notice = cut < 0 ? noticeAll : noticeAll.slice(0, cut);
  const ng = [...new Set([...linesOf(doc.ng), ...(cut < 0 ? [] : noticeAll.slice(cut + 1))])];
  const list = doc.list.filter(a => a.genre.trim() || a.char.trim());
  // 같은 장르끼리 묶는다 — 캐릭터 칸에 쉼표·슬래시로 여럿 적어도 나눠서
  const groups: { genre: string; names: string[] }[] = [];
  for (const a of list) {
    const g = a.genre.trim();
    let row = groups.find(x => x.genre === g);
    if (!row) { row = { genre: g, names: [] }; groups.push(row); }
    row.names.push(...splitNames(a.char));
  }
  const pairs = doc.pairs.map((p, i) => ({ ...p, i })).filter(p => p.img || p.name.trim());
  const plays = doc.plays.filter(a => a.maker.trim() || a.char.trim());
  const etc = doc.etc.filter(a => handleOf(a.handle));
  const tabs = (['PROFILE', 'NG', 'LIST', 'DREAM'] as const).filter(t =>
    t === 'PROFILE' || (t === 'NG' ? ng.length > 0 : t === 'LIST' ? groups.length > 0 || !!doc.listNote.trim() : pairs.length > 0 || !!doc.dreamNote.trim()));
  const [tab, setTab] = useState<string>('PROFILE');
  const cur = tabs.includes(tab as never) ? tab : 'PROFILE';
  const [open, setOpen] = useState<Record<string, boolean>>({});
  const quad = [doc.gender.trim(), doc.age, doc.couplings.join('·'), doc.taste].filter(Boolean);
  const popPair = pop !== null ? doc.pairs[pop] : null;
  // 별자리 — 고르게 놓고 위아래로 엇갈리게
  const pts = tabs.map((_, i) => [tabs.length === 1 ? 50 : 10 + (80 * i) / (tabs.length - 1), i % 2 ? 26 : 64] as const);
  const title = cur === 'NG' ? 'NG' : cur.charAt(0) + cur.slice(1).toLowerCase();
  return (
    <article className="if-card in-card">
      <div className="in-bar"><InFav /><span className="in-tag">INFORMATION</span></div>
      {tabs.length > 1 && (
        <nav className="in-sky" aria-label="인포 메뉴">
          <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden>
            <polyline points={pts.map(([x, y]) => `${x},${y}`).join(' ')} />
          </svg>
          {tabs.map((t, i) => (
            <button key={t} type="button" className={`in-st ${cur === t ? 'on' : ''}`} aria-pressed={cur === t}
              style={{ left: `${pts[i][0]}%`, top: `${pts[i][1]}%` }} onClick={() => setTab(t)}>
              <i /><span>{t}</span>
            </button>
          ))}
        </nav>
      )}
      <h2 className="in-ttl">{title}</h2>

      {cur === 'PROFILE' && (<>
        <div className="in-orb">
          <DnAvatar doc={doc} editing={false} set={() => {}} cls="in-av" />
          {/* 고리 — 사진 뒤로 넘어가는 쪽은 가린다 (사용자 확정 A안): 사진 원 밖 + 앞쪽 절반만 보이게 */}
          <svg viewBox="0 0 150 150" aria-hidden>
            <defs><mask id="in-ring" maskUnits="userSpaceOnUse" x="0" y="0" width="150" height="150">
              <rect width="150" height="150" fill="#fff" /><circle cx="75" cy="75" r="53.5" fill="#000" />
              <rect x="-40" y="75" width="230" height="120" fill="#fff" transform="rotate(-18 75 75)" />
            </mask></defs>
            <circle cx="75" cy="75" r="72" className="c" />
            <ellipse cx="75" cy="75" rx="74" ry="26" className="e" transform="rotate(-18 75 75)" mask="url(#in-ring)" />
            <circle cx="141" cy="56" r="2.6" className="d" />
          </svg>
        </div>
        <div className="in-who">
          {doc.nick.trim() && <b>{doc.nick}</b>}
          {doc.uid.trim() && (hrefOf(doc.uidLink)
            ? <a href={hrefOf(doc.uidLink)} target="_blank" rel="noopener noreferrer">@{doc.uid}</a>
            : <div>@{doc.uid}</div>)}
          {doc.tagline.trim() && <em>— {doc.tagline.trim()}</em>}
        </div>
        {quad.length > 0 && <div className="in-quad" style={{ gridTemplateColumns: `repeat(${quad.length},1fr)` }}>{quad.map((q, i) => <span key={i}>{q}</span>)}</div>}
        {(doc.platforms.length > 0 || notice.length > 0 || doc.account.length > 0 || plays.length > 0 || etc.length > 0) && (
          <div className="in-panel">
            {doc.platforms.length > 0 && <div className="in-it"><div className="k">Platform</div><div className="v">{doc.platforms.map((p, i) => <React.Fragment key={p}>{i > 0 && <i>/</i>}{p}</React.Fragment>)}</div></div>}
            {notice.length > 0 && <div className="in-it"><div className="k">Notice</div><div className="v">{notice.map((l, i) => <p key={i}><span className="sp">✦</span>{l}</p>)}</div></div>}
            {doc.account.length > 0 && <div className="in-it"><div className="k">Account</div><div className="v">{doc.account.map((a, i) => <React.Fragment key={a}>{i > 0 && <i>·</i>}{a}</React.Fragment>)}</div></div>}
            {plays.length > 0 && <div className="in-it"><div className="k">Playing</div><div className="v">
              {plays.filter(a => !a.sub).map((a, i) => <p key={i} className="in-main"><span className="st">★</span>{a.char}{a.maker && <span className="dim">@{a.maker}</span>}</p>)}
              {plays.filter(a => a.sub).map((a, i) => <p key={`s${i}`} className="in-sub"><span className="st">☆</span>{a.char}{a.maker && <span className="dim">@{a.maker}</span>}</p>)}
            </div></div>}
            {etc.length > 0 && <div className="in-it"><div className="k">Etc.</div><div className="v">{etc.map((a, i) => (
              <p key={i}><a href={profileUrl(a.handle)} target="_blank" rel="noopener noreferrer">@{handleOf(a.handle)}</a>{a.desc.trim() && <span className="dim"> {a.desc}</span>}</p>
            ))}</div></div>}
          </div>
        )}
      </>)}

      {cur === 'NG' && (
        <div className="in-panel">{ng.map((l, i) => <div key={i} className="in-ng"><i>✕</i>{l}</div>)}</div>
      )}

      {cur === 'LIST' && (
        <div className="in-panel">
          {doc.listNote.trim() && <div className="in-lead"><BoldText text={doc.listNote} /></div>}
          {groups.map(g => {
            const on = !!open[g.genre];
            return (
              <div key={g.genre} className={`in-gen ${on ? 'open' : ''}`}>
                <button type="button" className="hd" aria-expanded={on} onClick={() => setOpen(o => ({ ...o, [g.genre]: !on }))}>
                  <b>{g.genre || '—'}</b><small>{g.names.length}</small>
                  <svg viewBox="0 0 12 12" aria-hidden><path d="M4 2.5 7.5 6 4 9.5" /></svg>
                </button>
                {on && <div className="nm">{g.names.map((n, i) => <span key={i}>{n}</span>)}</div>}
              </div>
            );
          })}
        </div>
      )}

      {cur === 'DREAM' && doc.dreamNote.trim() && (
        <div className="in-panel in-dnote"><div className="in-lead"><BoldText text={doc.dreamNote} /></div></div>
      )}
      {cur === 'DREAM' && (
        <div className="in-dreams">
          {pairs.map(p => <NightDream key={p.i} img={p.img} name={p.name} onOpen={p.desc.trim() ? () => setPop(p.i) : undefined} />)}
        </div>
      )}

      <div className="in-ft">everlasting.you</div>

      {popPair && createPortal(
        <div className="if-pop in-pop" role="dialog" aria-modal="true" onClick={() => setPop(null)}>
          <div className="if-pop-box" onClick={e => e.stopPropagation()}>
            <button type="button" className="if-pop-x" aria-label="닫기" onClick={() => setPop(null)}>✕</button>
            {popPair.name.trim() && <div className="if-pn"><NightPair name={popPair.name} /></div>}
            <div className="if-pop-body"><BoldText text={popPair.desc} /></div>
          </div>
        </div>,
        document.body,
      )}
    </article>
  );
}

export default function InfoPage() {
  const { isAdmin } = useAuth();
  const toast = useToast();
  const [doc, save, loaded] = useInfo();
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState<InfoDoc>(doc);

  // 저장본이 늦게 도착해도(서버 모드) 편집 중이 아니면 화면 값을 맞춰 둔다
  useEffect(() => { if (!editing) setDraft(doc); }, [doc, editing]);

  const start = () => { setDraft(doc); setEditing(true); };
  const done = () => {
    save(normInfo({
      ...draft,
      notice: linesOf(draft.notice).join('\n'),
      ng: linesOf(draft.ng).join('\n'),
      plays: draft.plays.map(a => ({ maker: a.maker.trim().replace(/^@+/, ''), char: a.char.trim(), ...(a.sub ? { sub: true } : {}) })).filter(a => a.maker || a.char),
      etc: draft.etc.map(a => ({ handle: handleOf(a.handle), desc: a.desc.trim() })).filter(a => a.handle),
    }));
    setEditing(false);
    toast('저장되었습니다');
  };

  const empty = !doc.avatar && !doc.avatarNight && !doc.nick.trim() && !doc.uid.trim() && !doc.gender.trim() && !doc.age && !doc.couplings.length && !doc.taste
    && !doc.platforms.length && !doc.notice.trim() && !doc.ng.trim() && !doc.account.length
    && !doc.list.some(a => a.genre.trim() || a.char.trim()) && !doc.listNote.trim() && !doc.dreamNote.trim()
    && !doc.pairs.some(p => p.img || p.name.trim()) && !doc.etc.some(a => handleOf(a.handle))
    && !doc.plays.some(a => a.maker.trim() || a.char.trim());

  return (
    <section className="page">
      {/* 큰 제목(INFO · 자기소개)은 두지 않는다 (사용자 요청) — 관리자 버튼만 카드 위 오른쪽에 */}
      {isAdmin && (
        <div className="if-actions">
          {editing ? (
            <>
              <div className="mini-seg if-tpl" role="group" aria-label="템플릿">
                {INFO_TEMPLATES.map(t => (
                  <button key={t.id} type="button" className={draft.template === t.id ? 'on' : ''}
                    onClick={() => setDraft(d => ({ ...d, template: t.id }))}>{t.label}</button>
                ))}
              </div>
              <button className="btn btn-dark" onClick={done}>SAVE</button>
              <button className="btn btn-ghost" onClick={() => { setDraft(doc); setEditing(false); }}>CANCEL</button>
            </>
          ) : (
            <button className="btn btn-dark" onClick={start}>✎ EDIT</button>
          )}
        </div>
      )}

      {editing
        ? <InfoCard doc={draft} editing set={p => setDraft(d => ({ ...d, ...p }))} />
        /* 저장본이 아직 안 왔을 때 「비어 있습니다」가 잠깐 스치지 않게 loaded를 본다 */
        : loaded && empty
          ? (
            <div className="panel" style={{ padding: 26 }}>
              <p className="hint" style={{ margin: 0, textAlign: 'center', padding: '38px 0' }}>
                {isAdmin ? '아직 비어 있습니다 — 오른쪽 위 EDIT으로 칸을 채워 주세요' : '아직 준비 중입니다'}
              </p>
            </div>
          )
          : loaded && <InfoCard doc={doc} editing={false} set={() => {}} />}
    </section>
  );
}
