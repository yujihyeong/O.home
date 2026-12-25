'use client';
// 마이페이지 (v1.9) — 내 정보 수정(닉네임·프로필 이미지·비밀번호) +
// 일반 회원: 나에게 연동된 캐릭터 리스트 · 내가 쓴 글/댓글 리스트 (관리자는 기본정보만) · 모두: 직접 쓰는 발췌기
import React, { useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useAuth } from '@/lib/auth';
import {
  useLocalList, BOARD_SEED, GUEST_SEED, Post, GuestEntry, fmtDate,
  CommentRow, COMMENT_KEY, COMMENT_SEED,
} from '@/lib/postStore';
import { RoadItem, ROAD_SEED } from '@/lib/galleryStore';
import { useBoards } from '@/lib/boardStore';
import { collectMyItems, MyItem } from '@/lib/myActivity';
import { putBlob, useBlobUrl, promoteToStorage } from '@/lib/blobStore';
import { KInput } from '@/components/ui/Kit';
import { Modal } from '@/components/ui/Modal';
import { ColorField } from '@/components/ui/ColorField';
import { fileDrop } from '@/lib/dnd';
import { useToast } from '@/components/ui/Toast';
import { PageTitle, EditableDesc } from '@/components/ui/PageText';
import { PushSettings } from '@/components/shell/PushSettings';
import { FreeExcerpt } from '@/components/ui/FreeExcerpt';
import { MetaStrip } from '@/components/ui/MetaStrip';
import { PromptBackup, MYPROMPT_KEY, PB_PREFILL_EVT } from '@/components/ui/PromptBackup';
import { PromptReader } from '@/components/ui/PromptReader';
import { TextReader } from '@/components/ui/TextReader';
import { OocBackup } from '@/components/ui/OocBackup';
import { TagRoll } from '@/components/ui/TagRoll';
import { AiKeyPanel } from '@/components/ui/AiKeyPanel';
import { RecapTool } from '@/components/ui/RecapTool';

/* ---------- 마이페이지 C안 (사용자 확정) — 위에 도구 바로가기 한 줄 · 그 밑에 백업 한 칸 · 내 정보는 「정보 수정」 안으로 ---------- */
type ToolId = 'excerpt' | 'recap' | 'reader' | 'ocr' | 'meta' | 'tags';
const ICON: Record<string, React.ReactNode> = {
  excerpt: <><path d="M6 4h9l3 3v13H6z" /><path d="M9 11h6M9 15h4" /></>,
  recap: <><path d="M5 5h14v10H9l-4 4z" /><path d="M9 9h6M9 12h4" /></>,
  reader: <><rect x="4" y="4" width="16" height="16" rx="3" /><path d="M8 15l3-3 2 2 3-4" /></>,
  ocr: <path d="M5 6h14M12 6v12M8 18h8" />,
  meta: <path d="M5 7h14M10 11v6M14 11v6M7 7l1 12h8l1-12M9 7V4h6v3" />,
  tags: <><rect x="4" y="4" width="16" height="16" rx="3.5" /><circle cx="9" cy="9" r="1.1" /><circle cx="15" cy="15" r="1.1" /><circle cx="15" cy="9" r="1.1" /><circle cx="9" cy="15" r="1.1" /></>,
  html: <path d="M8 8l-4 4 4 4M16 8l4 4-4 4M13 6l-2 12" />,
  collage: <><rect x="4" y="4" width="7" height="9" rx="1.5" /><rect x="13" y="4" width="7" height="6" rx="1.5" /><rect x="4" y="15" width="7" height="5" rx="1.5" /><rect x="13" y="12" width="7" height="8" rx="1.5" /></>,
};
const TOOLS: { id: ToolId | 'html' | 'collage'; name: string; desc: string; href?: string }[] = [
  { id: 'excerpt', name: '발췌기', desc: '문장을 카드 이미지로 · 로그 정리' },
  { id: 'recap', name: '줄거리 요약', desc: '긴 대화 로그를 AI가 짧게 정리 · 메모리·노트에 붙여 넣기' },
  { id: 'reader', name: '프롬프트 읽기', desc: '생성 그림 속 프롬프트를 꺼내 복사 · 백업에 담기' },
  { id: 'ocr', name: '글자 읽기', desc: '글이 적힌 그림을 복사할 글로' },
  { id: 'meta', name: '메타데이터', desc: '사진 속 위치·기기·생성 정보 지우기 — 여러 장 한꺼번에' },
  { id: 'tags', name: '태그 뽑기', desc: '배경·포즈·의상·분위기 태그를 무작위로' },
  { id: 'html', name: 'HTML 편집기', desc: '', href: '/mypage/html' },
  { id: 'collage', name: '사진 콜라주', desc: '', href: '/mypage/collage' },
];
type BackupTab = 'prompt' | 'admin' | 'ooc';
const BK_KEY = 'ohome.mypage.bk';

export default function MyPage() {
  const router = useRouter();
  const toast = useToast();
  const { user, isAdmin, updateProfile } = useAuth();
  const [posts] = useLocalList<Post>('ohome.board.v1', BOARD_SEED);
  const [roads] = useLocalList<RoadItem>('ohome.road.v1', ROAD_SEED);
  const [guestEntries] = useLocalList<GuestEntry>('ohome.guest.v1', GUEST_SEED);
  // 댓글은 글과 따로 저장된다 (v2.0)
  const [cmtRows] = useLocalList<CommentRow>(COMMENT_KEY, COMMENT_SEED);
  const { boards } = useBoards();
  // 백업 개수 (탭에 표시) — 같은 표에 프롬프트 · 관리자 전용 · OOC가 같이 들어 있다
  const [bkRows] = useLocalList<{ id: string; kind?: string; adminOnly?: boolean }>(MYPROMPT_KEY, []);
  const [meOpen, setMeOpen] = useState(false);
  const [tool, setTool] = useState<ToolId | null>(null);
  const [bk, setBkS] = useState<BackupTab>('prompt');
  const setBk = (t: BackupTab) => { setBkS(t); try { localStorage.setItem(BK_KEY, t); } catch { /* 무시 */ } };
  useEffect(() => {
    try { const v = localStorage.getItem(BK_KEY); if (v === 'prompt' || v === 'admin' || v === 'ooc') setBkS(v); } catch { /* 무시 */ }
  }, []);
  // 프롬프트 읽기에서 「백업에 담기」 — 도구 창을 닫고 담을 백업 탭으로
  useEffect(() => {
    const h = (e: Event) => {
      const d = (e as CustomEvent<{ adminOnly?: boolean }>).detail;
      setTool(null);
      setBkS(d?.adminOnly ? 'admin' : 'prompt');
    };
    window.addEventListener(PB_PREFILL_EVT, h);
    return () => window.removeEventListener(PB_PREFILL_EVT, h);
  }, []);

  const [nick, setNick] = useState('');
  const [nickInit, setNickInit] = useState(false);
  const [curPw, setCurPw] = useState('');
  const [newPw, setNewPw] = useState('');
  const [newPw2, setNewPw2] = useState('');
  const fileRef = useRef<HTMLInputElement>(null);
  const avatarSrc = useBlobUrl(user?.avatarUrl);
  // 프로필 이미지 선택 모달 (v1.9) — 단색 / 이미지 업로드 / 기본
  const [avOpen, setAvOpen] = useState(false);
  const [avColor, setAvColor] = useState('#6b7280');

  // 백엔드를 붙이기 전에 올린 프로필 사진은 참조가 이 브라우저의 파일 id라 다른 데서 로그인하면
  // 안 보인다 (v2.0 사용자 발견). 원본이 여기 남아 있으면 저장소로 올리고 주소로 바꿔 둔다.
  //
  // 처음엔 조용히 처리했는데, 안 될 때 아무 말이 없어서 「올렸는데 왜 안 보이지」에서 막혔다
  // (v2.0 사용자 지적). 못 옮겼으면 **왜** 못 옮겼는지 사진 밑에 그대로 적어 준다.
  const avatarRef = user?.avatarUrl;
  const [avNote, setAvNote] = useState('');
  useEffect(() => {
    if (!avatarRef) { setAvNote(''); return; }
    let alive = true;
    void (async () => {
      const r = await promoteToStorage(avatarRef);
      if (!alive) return;
      if (r.kind === 'uploaded') {
        const up = await updateProfile({ avatarUrl: r.url });
        if (!alive) return;
        setAvNote(up.ok ? '' : `저장소에는 올렸지만 프로필에 반영하지 못했습니다 — ${up.error}`);
      } else if (r.kind === 'no-origin') {
        setAvNote('이 사진의 원본이 이 브라우저에 없어 저장소로 옮길 수 없습니다 — 사진을 다시 올려 주세요');
      } else if (r.kind === 'local-mode') {
        setAvNote('서버에 연결되어 있지 않아 이 사진은 이 브라우저에만 저장됩니다');
      } else if (r.kind === 'failed') {
        setAvNote(`저장소로 올리지 못했습니다 — ${r.error}`);
      } else {
        setAvNote('');
      }
    })();
    return () => { alive = false; };
  }, [avatarRef, updateProfile]);

  // 닉네임 초기값 — user 로드 후 한 번
  if (user && !nickInit) { setNick(user.nickname); setNickInit(true); }

  if (!user) {
    return (
      <section className="page">
        <div className="page-head"><PageTitle>MY PAGE</PageTitle><p>로그인 후 이용할 수 있습니다</p></div>
      </section>
    );
  }

  const saveNick = async () => {
    if (!nick.trim()) { toast('닉네임을 입력해 주세요'); return; }
    const r = await updateProfile({ nickname: nick });
    toast(r.ok ? '저장되었습니다 — 이전에 쓴 글의 표시 이름은 그대로 남습니다' : r.error!);
  };
  const changeAvatar = async (f: File | undefined) => {
    if (!f) return;
    // 올리기가 실패하면 예전엔 여기서 그냥 튕겨서 **아무 말도 없이** 끝났다 — 모달만 열린 채라
    // 저장된 줄 알고 넘어가게 된다 (v2.0 사용자 지적: 「저장 안 됐는지 다른 브라우저에서 안 보인다」).
    // 저장소 규칙을 안 붙였거나 버킷 설정이 없으면 여기서 걸리므로, 이유를 그대로 보여 준다.
    let id: string;
    try {
      id = await putBlob(f);
    } catch (e) {
      toast(`이미지를 저장소에 올리지 못했습니다 — ${e instanceof Error ? e.message : String(e)}`);
      return;
    }
    const r = await updateProfile({ avatarUrl: id });
    setAvOpen(false);
    toast(r.ok ? '프로필 이미지가 변경되었습니다' : r.error!);
  };
  const changePw = async () => {
    if (!curPw || !newPw) { toast('현재 비밀번호와 새 비밀번호를 입력해 주세요'); return; }
    if (newPw !== newPw2) { toast('새 비밀번호가 서로 다릅니다'); return; }
    const r = await updateProfile({ currentPassword: curPw, newPassword: newPw });
    if (r.ok) { setCurPw(''); setNewPw(''); setNewPw2(''); }
    toast(r.ok ? '비밀번호가 변경되었습니다' : r.error!);
  };

  // 내가 쓴 글/댓글 (일반 회원) — 6개까지만, 나머지는 전체 리스트에서 (v1.9)
  const myItems: MyItem[] = collectMyItems(user.id, posts, roads, guestEntries, boards, cmtRows);

  return (
    <section className="page">
      <div className="page-head">
        <PageTitle>MY PAGE</PageTitle>
        <EditableDesc k="mypage-desc" def="내 정보 · 도구 · 백업" />
      </div>

      <div className="mp-wrap">
        {/* 내 정보 한 줄 — 프로필·비밀번호·알림은 「정보 수정」을 눌러야 펼쳐진다 */}
        <div className="mp-me">
          <div className="mp-av" style={!avatarSrc ? { background: user.avatarColor ?? 'linear-gradient(135deg,#8b9a7a,#5d6b4c)' } : undefined}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            {avatarSrc && <img src={avatarSrc} alt="" />}
          </div>
          <div className="mp-me-t"><b>{user.nickname}</b><small>{user.id}</small></div>
          <button type="button" className={`mp-edit ${meOpen ? 'on' : ''}`} onClick={() => setMeOpen(v => !v)} aria-expanded={meOpen}>
            정보 수정 {meOpen ? '▴' : '›'}
          </button>
        </div>

        {meOpen && (<>
        {/* 기본 정보 */}
        <div className="panel" style={{ padding: 24 }}>
          <h4 style={{ fontSize: 11.5, letterSpacing: '.12em', color: 'var(--faint)', marginBottom: 16 }}>PROFILE</h4>
          <div style={{ display: 'flex', gap: 18, alignItems: 'flex-start', flexWrap: 'wrap' }}>
            {/* 프로필 이미지 — 클릭하면 단색/이미지 선택 모달 (v1.9, 이니셜 표시 없음) */}
            <div style={{ display: 'grid', gap: 8, justifyItems: 'center' }}>
              <div style={{
                width: 84, height: 84, borderRadius: '50%', overflow: 'hidden', cursor: 'var(--cur-pointer,pointer)',
                background: avatarSrc ? undefined : (user.avatarColor ?? 'linear-gradient(135deg,#6b7280,#3c434d)'),
                border: '1px solid var(--line)',
              }} onClick={() => { setAvColor(user.avatarColor ?? '#6b7280'); setAvOpen(true); }} data-tip="프로필 이미지 변경"
                data-crop="1:1" {...fileDrop(fl => changeAvatar(fl[0]))}>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                {avatarSrc && <img src={avatarSrc} alt="" style={{ width: '100%', height: '100%', objectFit: 'cover' }} />}
              </div>
              <input data-crop="1:1" ref={fileRef} type="file" accept="image/*" style={{ display: 'none' }}
                onChange={e => { changeAvatar(e.target.files?.[0]); e.target.value = ''; }} />
              {/* 이 사진이 다른 곳에서 안 보이는 이유 — 있을 때만 (v2.0 사용자 지적) */}
              {avNote && (
                <p className="hint" style={{ margin: 0, maxWidth: 190, textAlign: 'center', lineHeight: 1.5 }}>
                  {avNote}
                </p>
              )}
            </div>
            <div style={{ flex: 1, minWidth: 220, display: 'grid', gap: 10 }}>
              <div>
                <label className="k-label" style={{ marginBottom: 5 }}>아이디</label>
                <KInput value={user.id} disabled style={{ opacity: 0.6 }} />
              </div>
              <div>
                <label className="k-label" style={{ marginBottom: 5 }}>닉네임</label>
                <div style={{ display: 'flex', gap: 8 }}>
                  <KInput value={nick} onChange={e => setNick(e.target.value)} style={{ flex: 1 }} />
                  <button className="btn btn-dark" onClick={saveNick}>SAVE</button>
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* 비밀번호 변경 */}
        <div className="panel" style={{ padding: 24 }}>
          <h4 style={{ fontSize: 11.5, letterSpacing: '.12em', color: 'var(--faint)', marginBottom: 16 }}>PASSWORD</h4>
          <div style={{ display: 'grid', gap: 9 }}>
            <KInput type="password" placeholder="현재 비밀번호" value={curPw} onChange={e => setCurPw(e.target.value)} />
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              <KInput type="password" placeholder="새 비밀번호" value={newPw} onChange={e => setNewPw(e.target.value)} style={{ flex: 1, minWidth: 140 }} />
              <KInput type="password" placeholder="새 비밀번호 확인" value={newPw2} onChange={e => setNewPw2(e.target.value)} style={{ flex: 1, minWidth: 140 }} />
            </div>
            <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
              <button className="btn btn-dark" onClick={changePw}>CHANGE</button>
            </div>
          </div>
        </div>

        {/* 웹푸시 알림 받기 (자놀 이식) — PC·모바일 체크, 처음에는 둘 다 해제 */}
        <PushSettings />
        {/* AI 연결 — 회원마다 자기 API 키 (사용자 요청) */}
        <AiKeyPanel />
        </>)}

        {/* 자주 쓰는 도구 — 누르면 창으로 연다 (HTML·콜라주는 넓은 화면이 따로 있다) */}
        <div className="mp-grp">자주 쓰는 도구</div>
        <div className="mp-tools">
          {TOOLS.map(t => (
            <button key={t.id} type="button" className="mp-tool-btn"
              onClick={() => (t.href ? router.push(t.href) : setTool(t.id as ToolId))}>
              <i><svg viewBox="0 0 24 24" aria-hidden>{ICON[t.id]}</svg></i>
              <b>{t.name}</b>
            </button>
          ))}
        </div>

        {/* 백업 한 칸 — 프롬프트 · 관리자 전용 · OOC. 안 보는 탭도 붙여 둔다(프롬프트 읽기에서 담기가 바로 되게) */}
        <div className="panel mp-bk">
          <div className="mp-bk-head">
            <h4>BACKUP</h4>
            <div className="mp-seg" role="tablist">
              {([['prompt', '프롬프트'], ...(isAdmin ? [['admin', '관리자 🔒']] : []), ['ooc', 'OOC']] as [BackupTab, string][]).map(([k, l]) => (
                <button key={k} type="button" role="tab" aria-selected={bk === k} className={bk === k ? 'on' : ''} onClick={() => setBk(k)}>
                  {l}<i>{bkRows.filter(r => (k === 'ooc' ? r.kind === 'ooc' : r.kind !== 'ooc' && !!r.adminOnly === (k === 'admin'))).length}</i>
                </button>
              ))}
            </div>
          </div>
          <div className="mp-bk-body" hidden={bk !== 'prompt'}><PromptBackup /></div>
          {isAdmin && <div className="mp-bk-body" hidden={bk !== 'admin'}><PromptBackup adminOnly /></div>}
          <div className="mp-bk-body" hidden={bk !== 'ooc'}><OocBackup /></div>
        </div>

        {/* 내가 쓴 글/댓글 — 일반 회원만 */}
        {!isAdmin && (
          <div className="panel" style={{ padding: 24 }}>
            <h4 style={{ fontSize: 11.5, letterSpacing: '.12em', color: 'var(--faint)', marginBottom: 14 }}>
              MY POSTS {myItems.length > 0 && <span style={{ color: 'var(--accent)' }}>{myItems.length}</span>}
              {myItems.length > 6 && (
                <span style={{ float: 'right', fontSize: 11, color: 'var(--accent)', cursor: 'var(--cur-pointer,pointer)', letterSpacing: 0 }}
                  onClick={() => router.push('/mypage/posts')}>더보기 ›</span>
              )}
            </h4>
            {myItems.length === 0 && <p className="hint" style={{ margin: 0 }}>작성한 글이 없습니다</p>}
            <div style={{ display: 'grid', gap: 2 }}>
              {myItems.slice(0, 6).map((it, i) => (
                <div key={i} style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '7px 0', borderBottom: '1px solid var(--line)', cursor: 'var(--cur-pointer,pointer)' }}
                  onClick={() => router.push(it.href)}>
                  <span className="pill" style={{ flexShrink: 0 }}>{it.kind}</span>
                  <span style={{ flex: 1, minWidth: 0, fontSize: 12.5, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{it.text}</span>
                  <small style={{ color: 'var(--faint)', flexShrink: 0 }}>{fmtDate(it.date)}</small>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* 도구 창 */}
      <Modal open={!!tool} onClose={() => setTool(null)} title={TOOLS.find(t => t.id === tool)?.name}
        desc={TOOLS.find(t => t.id === tool)?.desc}>
        <div className="mp-tool">
          {tool === 'excerpt' && <FreeExcerpt />}
          {tool === 'recap' && <RecapTool />}
          {tool === 'reader' && <PromptReader />}
          {tool === 'ocr' && <TextReader />}
          {tool === 'meta' && <MetaStrip />}
          {tool === 'tags' && <TagRoll />}
        </div>
        <div className="form-actions" style={{ marginTop: 8 }}>
          <button className="btn btn-ghost" onClick={() => setTool(null)}>CLOSE</button>
        </div>
      </Modal>

      {/* 프로필 이미지 선택 (v1.9) — 단색 또는 이미지 업로드(드래그앤드롭 포함) */}
      <Modal open={avOpen} onClose={() => setAvOpen(false)} small title="프로필 이미지"
        actions={<button className="btn btn-ghost" onClick={() => setAvOpen(false)}>CANCEL</button>}>
        <div style={{ display: 'grid', gap: 12 }}>
          <div style={{ display: 'flex', gap: 10, alignItems: 'center' }}>
            <span className="cp-lb">단색</span>
            <ColorField value={avColor} onChange={setAvColor} />
            <button className="btn btn-dark" style={{ marginLeft: 'auto', padding: '5px 14px', fontSize: 11 }}
              onClick={async () => {
                const r = await updateProfile({ avatarColor: avColor, avatarUrl: null });
                setAvOpen(false);
                toast(r.ok ? '단색 프로필로 변경되었습니다' : r.error!);
              }}>적용</button>
          </div>
          <div className="upzone" style={{ padding: '18px 14px', textAlign: 'center' }}
            onClick={() => fileRef.current?.click()}
            data-crop="1:1" {...fileDrop(fl => changeAvatar(fl[0]))}>
            <b style={{ display: 'block', marginBottom: 3 }}>이미지를 끌어다 놓거나 클릭</b>
          </div>
          {(user.avatarUrl || user.avatarColor) && (
            <button className="btn btn-ghost" style={{ padding: '6px 12px', fontSize: 11, justifySelf: 'end' }}
              onClick={async () => {
                const r = await updateProfile({ avatarUrl: null, avatarColor: null });
                setAvOpen(false);
                toast(r.ok ? '기본 프로필로 되돌렸습니다' : r.error!);
              }}>기본으로</button>
          )}
        </div>
      </Modal>
    </section>
  );
}
