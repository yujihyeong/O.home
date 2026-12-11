'use client';
// 게시판 글쓰기/수정 (4.2 / 5.2 다중 게시판) — 게시판 형태(갤러리/로그)대로 · MD/HTML 모드 + 실시간 미리보기 + 접기/비밀글
// ?edit=<글 id> 로 진입하면 수정 모드 (작성자·관리자만)
import { LockIcon } from '@/components/ui/Icons';
import { boardKey, type SealedPost } from '@/lib/boardLock';
import React, { Suspense, useEffect, useMemo, useRef, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { useAuth } from '@/lib/auth';
import { useLocalList, BOARD_SEED, Post, newId, FoldType, PostKind, kindOf, nextPostNo, postHref } from '@/lib/postStore';
import { putBlob } from '@/lib/blobStore';
import { stripImageMetaInfo } from '@/lib/imageMeta';
import { useBoards, boardHref, MAIN_BOARD_ID } from '@/lib/boardStore';
import { renderBody } from '@/lib/sanitize';
import { withStatusTemplate, dropEmptyTemplates } from '@/lib/statusCard';
import { DovePaste } from '@/components/status/DovePaste';
import { saveModeOf, modeOf, type WriteMode } from '@/components/ui/BodyEditor';
import { KInput, KTextarea, KCheck, KSelect } from '@/components/ui/Kit';
import { CropEditor, CropImg, CropValue } from '@/components/ui/CropEditor';
import { ConfirmModal } from '@/components/ui/Modal';
import { RichEditor } from '@/components/ui/RichEditor';
import { TextTools, WholeFont, wholeFontStyle } from '@/components/ui/WriteTools';
import { useFonts } from '@/lib/fontStore';
import { useToast } from '@/components/ui/Toast';
import { PageTitle, EditableDesc } from '@/components/ui/PageText';
import { postLockAvailable, postContentKey, ensurePostContentKey, sealBody, openBody } from '@/lib/promptStore';

/** 로컬 모드용 — 올릴 서버가 없으면 이미지를 본문에 그대로 심는다 (에디터와 같은 규칙) */
function toDataUrl(f: Blob): Promise<string> {
  return new Promise((res, rej) => {
    const r = new FileReader();
    r.onload = () => res(String(r.result));
    r.onerror = () => rej(r.error);
    r.readAsDataURL(f);
  });
}

const escAttr = (s: string) => s.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');

/** 갤러리 글 본문 — 이미지를 차례로 + 설명(마크다운). 목록 썸네일·위젯이 본문 첫 이미지를 그대로 쓴다 */
const galleryBody = (images: string[], caption: string) =>
  images.map(src => `<p><img src="${escAttr(src)}" alt=""></p>`).join('')
  + (caption.trim() ? renderBody('md', caption) : '');

/** 에디터가 다루지 못해 정리될 만한 태그·속성이 있는가 — 전환 경고 판단 (인트로와 같은 기준) */
const hasRichHtml = (html: string) =>
  /<(table|thead|tbody|tr|td|th|div|span|section|article|video|audio|details|summary|font|center)\b/i.test(html)
  || /\s(style|class|id)\s*=/i.test(html);

function WriteInner() {
  const router = useRouter();
  const { user, isAdmin } = useAuth();
  const toast = useToast();
  const params = useSearchParams();
  const editPid = params.get('edit');
  const [posts, setPosts, postsLoaded] = useLocalList<Post>('ohome.board.v1', BOARD_SEED);
  const editing = editPid ? posts.find(p => p.id === editPid) : undefined;
  // 공유로 들어온 글 (사용자 요청) — 사파리에서 글을 드래그 → 공유 → 단축어가 ?share=1#text=… 로 연다.
  // 게시판은 여기서 고른다 (pickB)
  /* 글은 주소의 # 뒤로 받는다 (사용자 제보 — 긴 로그를 공유하면 URI_TOO_LONG).
     ?text= 로 보내면 주소 전체가 서버로 가서 길이 제한(약 14KB, 한글은 글자당 9바이트)에 걸려 페이지가 아예 안 열린다.
     # 뒤는 서버로 가지 않고 브라우저 안에서만 읽히니 길어도 된다. 예전 ?text= 주소도 짧으면 그대로 받는다 */
  const [hashQ, setHashQ] = useState<URLSearchParams | null>(null);
  useEffect(() => {
    if (!/(^|[#&])(text|url|title)=/.test(window.location.hash)) return;
    setHashQ(new URLSearchParams(window.location.hash.slice(1)));
    // 긴 주소가 남아 있지 않게 # 뒤를 지운다
    history.replaceState(history.state, '', window.location.pathname + window.location.search);
  }, []);
  const sharedParam = (k: string) => hashQ?.get(k) ?? params.get(k);
  /* 클립보드로 받기 (사용자 제보 — 긴 로그는 단축어가 주소로 못 바꿔 「URL 열기」가 실패했다).
     단축어가 글을 클립보드에 복사하고 ?share=clip 으로 열면, 버튼 한 번으로 붙여 넣는다.
     아이폰은 버튼을 눌렀을 때만 클립보드를 읽게 해 줘서 자동으로는 못 넣는다 */
  const clipMode = !editPid && params.get('share') === 'clip';
  const shared = !editPid && (params.get('share') === '1' || clipMode || !!sharedParam('text') || !!sharedParam('url'));
  const [pickB, setPickB] = useState<string | null>(null);
  const bid = pickB ?? editing?.boardId ?? params.get('b') ?? MAIN_BOARD_ID;
  const { boards, patchBoard } = useBoards();
  const board = boards.find(b => b.id === bid) ?? boards[0];
  const boardLocked = !!board?.locked;   // 게시판 비밀번호 (사용자 요청)
  /** 머리말 (사용자 요청) — 제목 앞 [머리말]. 종류는 게시판마다 직접 써서 추가 */
  const [cat, setCat] = useState('');
  const [catNew, setCatNew] = useState('');
  const [title, setTitle] = useState('');
  // 에디터가 기본 · log = 로그 정리 모드 (마크다운 + 앞뒤에 마크다운이 없는 문장을 ""로) — 저장은 마크다운으로
  const [writeMode, setWriteMode] = useState<WriteMode>('log');
  // 글 종류 — 게시판을 만들 때 정한 형태(갤러리/로그)를 따른다. 고치는 글은 원래 종류 그대로
  const kind: PostKind = editing ? kindOf(editing) : (board.kind ?? 'log');
  const [images, setImages] = useState<string[]>([]);
  const [caption, setCaption] = useState('');
  const [upBusy, setUpBusy] = useState(false);
  const imgRef = useRef<HTMLInputElement>(null);
  const isLog = writeMode === 'log' || writeMode === 'teapot' || writeMode === 'dove';
  const isMd = writeMode === 'md' || isLog;
  const [body, setBody] = useState('');
  // HTML 모드 안의 보기 (v2.0 사용자 요청) — 코드 그대로 / 미리보기에서 바로 편집
  const [htmlView, setHtmlView] = useState<'code' | 'preview'>('code');
  const [askRich, setAskRich] = useState<null | (() => void)>(null);   // 정리 경고 후 실행할 전환
  const [secret, setSecret] = useState(false);
  const [pinned, setPinned] = useState(false);   // 목록 맨 위 고정 (관리자)
  /** 비밀번호 글 (사용자 요청) — 프롬프트 게시판과 같은 비밀번호로 본문을 암호화한다 (관리자) */
  const [lockOn, setLockOn] = useState(false);
  // 글 전체 글씨체·크기 — 드래그 없이 고르면 여기에 (드래그한 부분은 본문 안에 직접)
  const [whole, setWhole] = useState<WholeFont>({});
  const { familyOf } = useFonts();
  const font = { whole, setWhole };
  // 태그 (v2.0 사용자 요청) — 「#단어 #단어」 또는 쉼표로 구분해 입력, 저장할 때 배열로
  const [tagsText, setTagsText] = useState('');
  const parseTags = (s: string) =>
    [...new Set((s.includes('#') ? s.split('#') : s.split(','))
      .map(t => t.replace(/,/g, ' ').trim()).filter(Boolean))];
  const [foldType, setFoldType] = useState<FoldType | 'none'>('none');
  const [foldLabel, setFoldLabel] = useState('');
  // 티켓 스킨 대표 이미지 (v1.9) — 본문에 삽입한 이미지 중 선택 + 16:9 썸네일 크롭
  const [thumbSrc, setThumbSrc] = useState<string | undefined>(undefined);
  const [thumbCrop, setThumbCrop] = useState<CropValue | undefined>(undefined);
  const [cropOpen, setCropOpen] = useState(false);
  // 본문 이미지 목록 — HTML <img> + Markdown 이미지
  const bodyImages = useMemo(() => {
    if (kind === 'gallery') return images;
    const out: string[] = [];
    for (const m of body.matchAll(/<img[^>]*src=["']([^"']+)["']/gi)) out.push(m[1]);
    for (const m of body.matchAll(/!\[[^\]]*\]\(([^)\s]+)/g)) out.push(m[1]);
    return [...new Set(out)];
  }, [body, kind, images]);
  // 대표로 지정한 이미지가 본문에서 삭제되면 해제
  useEffect(() => {
    if (thumbSrc && !bodyImages.includes(thumbSrc)) { setThumbSrc(undefined); setThumbCrop(undefined); }
  }, [bodyImages, thumbSrc]);

  // 공유로 받은 글을 본문에 한 번 채운다 (안드로이드 공유 대상은 title·url도 함께 온다)
  const sharedIn = useRef(false);
  useEffect(() => {
    if (editPid || sharedIn.current) return;
    const text = [sharedParam('text'), sharedParam('url')].filter(Boolean).join('\n').trim();
    const t = sharedParam('title')?.trim();
    if (!text && !t) return;
    sharedIn.current = true;
    if (text) setBody(text);
    if (t && t !== text) setTitle(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editPid, params, hashQ]);

  // 수정 모드 — 저장본 로드가 끝나면 폼을 한 번 채움 (본문은 저장 모드 그대로: md→Markdown, html→HTML)
  const hydrated = useRef(false);
  useEffect(() => {
    if (!editPid || !postsLoaded || hydrated.current) return;
    const p = posts.find(x => x.id === editPid);
    if (!p) return;
    hydrated.current = true;
    setTitle(p.title); setBody(p.body);
    setImages(p.images ?? []); setCaption(p.caption ?? '');
    // 에디터로 쓴 글은 에디터로 다시 연다 — 예전에는 무조건 HTML 소스가 떠서
    // 에디터로 쓴 글을 수정하면 갑자기 태그가 보였다 (authored 없는 옛 글은 지금까지대로 HTML)
    setWriteMode(modeOf(p.mode, p.authored));
    setSecret(p.secret); setPinned(!!p.notice);
    setWhole({ fontId: p.fontId, fontSize: p.fontSize });
    setFoldType(p.fold?.type ?? 'none'); setFoldLabel(p.fold?.label ?? '');
    setTagsText((p.tags ?? []).map(t => `#${t}`).join(' '));
    setCat(p.category ?? '');
    setThumbSrc(p.thumbSrc); setThumbCrop(p.thumbCrop);
    if (p.locked) {
      // 잠긴 글 — 이 기기에 기억된 비밀번호 키로 풀어 폼을 채운다
      setLockOn(!p.boardSealed);   // 게시판 잠금으로 봉한 글은 「글 비밀번호」가 아니다
      const sealed = p.locked;
      void (async () => {
        const pb = boards.find(b => b.id === (p.boardId ?? MAIN_BOARD_ID));
        const k = p.boardSealed && pb ? await boardKey(pb, isAdmin) : await postContentKey(isAdmin);
        if (!k) { toast('잠긴 글을 열지 못했습니다 — 비밀번호를 먼저 입력해 주세요'); return; }
        try {
          const o = await openBody<SealedPost>(k, sealed);
          setBody(o.body ?? ''); setImages(o.images ?? []); setCaption(o.caption ?? '');
          if (o.thumbSrc) { setThumbSrc(o.thumbSrc); setThumbCrop(o.thumbCrop); }
        } catch { toast('잠긴 글을 열지 못했습니다'); }
      })();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editPid, postsLoaded, posts]);

  const preview = useMemo(() => renderBody(isMd ? 'md' : 'html', body, true), [isMd, body]);

  if (!user) {
    return (
      <section className="page post-read">
        <div className="page-head"><PageTitle>WRITE</PageTitle><p>글쓰기는 로그인 후 이용할 수 있습니다</p></div>
      </section>
    );
  }

  /** 이미지 올리기 — 서버가 있으면 주소, 없으면(로컬) 본문에 심을 data URL */
  const uploadImages = async (files: File[]) => {
    const added: string[] = [];
    let removed = 0;
    for (const f of files) {
      const { blob: clean, removed: rm } = await stripImageMetaInfo(f);   // 메타데이터 없이 (보안 강화)
      if (rm) removed += 1;
      const ref = await putBlob(clean);
      added.push(/^https?:/.test(ref) ? ref : await toDataUrl(clean));
    }
    // 지운 게 있으면 위쪽에 짧게 알린다 (사용자 요청)
    if (removed) toast(`이미지 메타데이터를 지웠어요${files.length > 1 ? ` (${removed}장)` : ''}`, { top: true });
    return added;
  };
  const addImages = async (files: FileList | null) => {
    if (!files?.length) return;
    setUpBusy(true);
    try {
      const added = await uploadImages(Array.from(files));
      setImages(l => [...l, ...added]);
    } catch (e) {
      toast(`이미지를 올리지 못했습니다 — ${e instanceof Error ? e.message : String(e)}`);
    }
    setUpBusy(false);
  };

  const post = async () => {
    const isGal = kind === 'gallery';
    if (!title.trim()) { toast('제목을 입력해 주세요'); return; }
    if (isGal && images.length === 0) { toast('이미지를 한 장 이상 올려 주세요'); return; }
    if (!isGal && !body.trim()) { toast('내용을 입력해 주세요'); return; }
    // 갤러리는 이미지+설명으로 본문(HTML)을 만든다 — 목록·위젯·상세가 지금처럼 본문을 읽는다
    const content = isGal
      ? { body: galleryBody(images, caption), mode: 'html' as const, authored: undefined, images, caption }
      : {
        body, mode: (isMd ? 'md' : 'html') as 'md' | 'html',
        authored: saveModeOf(writeMode).authored,
        images: undefined, caption: undefined,
      };
    // 비밀번호 글 — 본문·이미지·설명을 암호화해 locked에 넣고 겉에는 비워 둔다 (대표 썸네일도 숨김)
    // 잠긴 게시판(사용자 요청)의 글은 자동으로 봉한다 — 게시판 잠금을 풀면 같이 풀린다(boardSealed)
    const ownLock = lockOn && isAdmin;
    let lockPart: Pick<Post, 'locked' | 'boardSealed'> = { locked: undefined, boardSealed: undefined };
    if (ownLock || boardLocked) {
      // 글 비밀번호는 자동 비밀번호 키, 게시판 잠금은 그 게시판 키(직접 정한 비밀번호면 그 키)
      const k = ownLock ? await ensurePostContentKey() : await boardKey(board, isAdmin);
      if (!k) {
        toast(!isAdmin ? '게시판 비밀번호를 먼저 입력해 주세요'
          : postLockAvailable() ? '이 기기에서 프롬프트 게시판을 한 번 열어 주세요 (비밀번호 입력)' : '먼저 프롬프트 게시판에 비밀번호를 걸어 주세요');
        return;
      }
      lockPart = {
        locked: await sealBody(k, { body: content.body, images: content.images, caption: content.caption, thumbSrc, thumbCrop } satisfies SealedPost),
        boardSealed: !ownLock || undefined,
      };
      Object.assign(content, { body: '', images: undefined, caption: undefined });
    }
    const thumb = lockPart.locked ? { thumbSrc: undefined, thumbCrop: undefined } : { thumbSrc, thumbCrop };
    if (editing) {
      // 수정 — 작성자 본인만 (관리자도 타인 글은 삭제만, v1.9). 작성자/날짜/댓글은 유지, 게시판은 옮길 수 있다 (사용자 요청)
      if (editing.authorId !== user.id) { toast('수정은 작성자 본인만 할 수 있습니다'); return; }
      setPosts(posts.map(p => (p.id === editing.id ? {
        ...p,
        title: title.trim(), ...content, kind, category: cat,
        fontId: whole.fontId, fontSize: whole.fontSize,
        secret, notice: isAdmin ? pinned : p.notice,
        tags: parseTags(tagsText),
        fold: foldType === 'none' ? null : { type: foldType, label: foldType === 'custom' ? foldLabel : undefined },
        ...thumb, ...lockPart,
        boardId: board.id,
      } : p)));
      toast('수정되었습니다');
      router.push(postHref(editing));
      return;
    }
    const p: Post = {
      id: newId(), no: nextPostNo(posts), title: title.trim(), ...content, kind, category: cat, fontId: whole.fontId, fontSize: whole.fontSize,
      author: user.nickname, authorId: user.id, date: new Date().toISOString(),
      secret, notice: isAdmin && pinned,
      tags: parseTags(tagsText),
      fold: foldType === 'none' ? null : { type: foldType, label: foldType === 'custom' ? foldLabel : undefined },
      comments: [],
      boardId: board.id,   // 소속 게시판 (5.2 다중 게시판)
      ...thumb, ...lockPart,
    };
    setPosts([p, ...posts]);
    toast('등록되었습니다');
    router.push(postHref(p));
  };

  return (
    <section className="page post-read">
      {/* 큰 글씨 — 추가 게시판이면 그 이름(메뉴 관리 타이틀·이름이 우선), 누르면 그 게시판으로 복귀
          (v2.0 사용자 제보 — 「글쓰기에서 큰제목을 눌러도 안 돌아가고, 제목도 원래 것이 뜬다」) */}
      <div className="page-head"><PageTitle href={boardHref(board.id)}>{board.id === MAIN_BOARD_ID ? (editing ? 'EDIT' : 'WRITE') : board.name}</PageTitle><EditableDesc k="board-write-desc" def="갤러리(이미지) / 로그(글) — 에디터 · Markdown · 로그 정리 · HTML, 스크립트는 저장 시 자동 제거" /></div>
      {/* 저장 버튼은 위에 — 글이 길어져도 내려가지 않고 바로 누를 수 있게 (화면에 붙어 따라온다) */}
      <div className="write-actions">
        <div className="form-actions">
          <button className="btn btn-onbk"
            onClick={() => router.push(editing ? postHref(editing) : boardHref(board.id))}>CANCEL</button>
          <button className="btn btn-accent" onClick={post}>{editing ? 'SAVE' : 'POST'}</button>
        </div>
      </div>
      <div className="write-grid">
        {/* 좌: 본문 */}
        <div className="panel" style={{ padding: 24 }}>
          {/* 게시판 고르기 — 새 글·수정 모두 (사용자 요청). 공유로 들어온 글은 글 게시판만,
              수정하는 글은 같은 종류(글/갤러리) 게시판으로만 옮길 수 있다 */}
          {clipMode && !body.trim() && (
            <button type="button" className="btn btn-accent" style={{ width: '100%', marginBottom: 14, padding: '12px 0' }}
              onClick={async () => {
                try {
                  const t = (await navigator.clipboard.readText()).trim();
                  if (!t) { toast('클립보드가 비어 있어요'); return; }
                  setBody(t);
                  toast('공유한 글을 붙여 넣었어요');
                } catch {
                  toast('본문 칸을 길게 눌러 붙여넣기 해 주세요');
                }
              }}>공유한 로그 붙여넣기</button>
          )}
          {(!editPid || editing) && (
            <div className="form-row">
              <label className="k-label" style={{ width: 60 }}>게시판</label>
              <KSelect value={board.id} onChange={setPickB} minWidth={180}
                options={boards.filter(b => editing ? (b.kind ?? 'log') === kind : !shared || (b.kind ?? 'log') === 'log').map(b => ({ value: b.id, label: b.name }))} />
            </div>
          )}
          {(isAdmin || (board.cats ?? []).length > 0) && (
            <div className="form-row">
              <label className="k-label" style={{ width: 60 }}>머리말</label>
              <div className="ph-pick">
                <button type="button" className={`ph-chip ${!cat ? 'on' : ''}`} onClick={() => setCat('')}>없음</button>
                {(board.cats ?? []).map(c => (
                  <button type="button" key={c.id} className={`ph-chip ${cat === c.label ? 'on' : ''}`} onClick={() => setCat(c.label)}>
                    {c.label}
                    {isAdmin && (
                      <i role="button" aria-label="머리말 지우기" onClick={e => {
                        e.stopPropagation();
                        patchBoard(board.id, { cats: board.cats.filter(x => x.id !== c.id) });
                        if (cat === c.label) setCat('');
                      }}>✕</i>
                    )}
                  </button>
                ))}
                {/* 이 게시판에 없는 머리말로 쓴 옛 글 — 고를 수 있게 그대로 보인다 */}
                {cat && !(board.cats ?? []).some(c => c.label === cat) && <button type="button" className="ph-chip on">{cat}</button>}
                {isAdmin && (
                  <input className="ph-add" value={catNew} maxLength={12} placeholder="＋ 새 머리말"
                    onChange={e => setCatNew(e.target.value)}
                    onKeyDown={e => {
                      if (e.key !== 'Enter' || e.nativeEvent.isComposing) return;
                      e.preventDefault();
                      const v = catNew.trim().replace(/^\[|\]$/g, '');
                      if (!v) return;
                      if (!(board.cats ?? []).some(c => c.label === v)) {
                        patchBoard(board.id, { cats: [...(board.cats ?? []), { id: newId(), label: v, bg: '#eef0f2', border: '#d7dae0', fg: '#5d636d' }] });
                      }
                      setCat(v); setCatNew('');
                    }} />
                )}
              </div>
            </div>
          )}
          {/* 설정 — 머리말 바로 아래 (사용자 요청) */}
          <div className="write-set">
            <h4>설정</h4>
            {/* 태그 (v2.0 사용자 요청) — 목록의 작성자 왼쪽에 나열되고 검색에 걸린다 */}
            <div className="form-row">
              <label className="k-label" style={{ width: 60 }}>태그</label>
              <KInput value={tagsText} onChange={e => setTagsText(e.target.value)}
                placeholder="#단어 #단어 (쉼표로 나눠도 돼요)" style={{ flex: 1 }} />
            </div>
            <div style={{ display: 'grid', gap: 9 }}>
              <KCheck label="비밀글 (관리자와 나만 열람)" checked={secret} onChange={setSecret} />
              {isAdmin && <KCheck label="♡ 목록 맨 위에 고정" checked={pinned} onChange={setPinned} />}
              {isAdmin && <KCheck label={<><LockIcon className="ic-gap" />비밀번호 걸기 (프롬프트 게시판과 같은 비밀번호 · 매달 함께 바뀜)</>} checked={lockOn} onChange={setLockOn} />}
              {boardLocked && <p className="hint" style={{ margin: 0 }}><LockIcon className="ic-gap" />잠긴 게시판이라 이 글도 비밀번호로 잠겨요</p>}
            </div>
          </div>
          <div className="form-row">
            <label className="k-label" style={{ width: 60 }}>제목</label>
            <KInput value={title} onChange={e => setTitle(e.target.value)} style={{ flex: 1 }} />
          </div>
          {kind === 'gallery' ? (
            <>
              <label className="k-label" style={{ marginBottom: 7 }}>이미지 — 올린 차례대로 보입니다 · 첫 장이 목록 썸네일</label>
              <div className="gw-grid">
                {images.map((src, i) => (
                  <div key={`${i}-${src.slice(-24)}`} className="gw-item">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={src} alt="" />
                    <div className="gw-acts">
                      {i > 0 && <button type="button" data-tip="앞으로" onClick={() => setImages(l => { const n = [...l]; [n[i - 1], n[i]] = [n[i], n[i - 1]]; return n; })}>‹</button>}
                      <button type="button" data-tip="빼기" onClick={() => setImages(l => l.filter((_, j) => j !== i))}>✕</button>
                    </div>
                  </div>
                ))}
                <button type="button" className="gw-add" onClick={() => { if (!upBusy) imgRef.current?.click(); }}>
                  {upBusy ? '올리는 중…' : '＋ 이미지'}
                </button>
              </div>
              <input ref={imgRef} type="file" accept="image/*" multiple style={{ display: 'none' }}
                onChange={e => { const f = e.target.files; void addImages(f).then(() => { e.target.value = ''; }); }} />
              <label className="k-label" style={{ margin: '14px 0 7px' }}>설명 (선택) — 마크다운</label>
              <TextTools value={caption} onChange={setCaption} font={font}>
                <KTextarea style={{ minHeight: 90 }} placeholder="그림에 대한 설명을 적어 주세요"
                  value={caption} onChange={e => setCaption(e.target.value)} />
              </TextTools>
            </>
          ) : (<>
          <div className="form-row">
            <label className="k-label" style={{ width: 60 }}>모드</label>
            <div className="mini-seg">
              {/* HTML로 쓴 글을 에디터로 열면 다루지 못하는 태그가 정리된다 — 되돌릴 수 없어 물어본다 (v2.0) */}
              <button className={writeMode === 'editor' ? 'on' : ''} onClick={() => {
                if (writeMode === 'html' && hasRichHtml(body)) { setAskRich(() => () => setWriteMode('editor')); return; }
                setWriteMode('editor');
              }}>에디터</button>
              <button className={writeMode === 'md' ? 'on' : ''} onClick={() => { setWriteMode('md'); setHtmlView('code'); }}>Markdown</button>
              <button className={writeMode === 'log' ? 'on' : ''} onClick={() => { setWriteMode('log'); setHtmlView('code'); }}
                data-tip="로그를 붙여넣고 [로그 정리] — 마크다운으로 저장">로그 정리</button>
              <button className={writeMode === 'teapot' ? 'on' : ''} onClick={() => {
                setWriteMode('teapot'); setHtmlView('code');
                // 티팟 상태창 (사용자 요청) — 누르면 맨 밑에 빈 상태창을 미리 넣어 둔다. 플랫폼마다 상태창이 달라 따로 둔다
                setBody(b => withStatusTemplate(b));
              }}
                data-tip="로그 정리 + 맨 밑에 지선우 상태창 — 티팟 상태창 태그를 붙여넣으면 칸마다 채워져요">지선우(티팟, 본서사) 정리</button>
              <button className={writeMode === 'dove' ? 'on' : ''} onClick={() => { setWriteMode('dove'); setHtmlView('code'); }}
                data-tip="로그 정리 + 로판 트래커를 붙여 넣으면 맨 밑에 DOVSI ARCHIVE 상태창">도브(본서사) 정리</button>
              <button className={writeMode === 'html' ? 'on' : ''} onClick={() => setWriteMode('html')}>HTML</button>
            </div>
            {/* HTML 모드 안 보기 전환 (v2.0 사용자 요청) — 코드 그대로 / 미리보기에서 바로 편집 */}
            {writeMode === 'html' && (
              <div className="mini-seg">
                <button className={htmlView === 'code' ? 'on' : ''} onClick={() => setHtmlView('code')}>코드</button>
                <button className={htmlView === 'preview' ? 'on' : ''} onClick={() => {
                  if (htmlView === 'preview') return;
                  if (hasRichHtml(body)) { setAskRich(() => () => setHtmlView('preview')); return; }
                  setHtmlView('preview');
                }}>미리보기 (편집 가능)</button>
              </div>
            )}
          </div>
          {writeMode === 'dove' && <DovePaste value={body} onChange={setBody} />}
          {writeMode === 'editor' || (writeMode === 'html' && htmlView === 'preview') ? (
            <RichEditor value={body} onChange={setBody} font={font} placeholder='내용을 작성하세요 — 이미지 삽입 가능 (스크립트 불허 6.3)' />
          ) : (
            <>
              {(() => {
                const ta = (
                  <KTextarea
                    style={{ minHeight: 220, fontFamily: writeMode === 'html' ? 'ui-monospace, Consolas, monospace' : undefined }}
                    placeholder={isLog
                      ? '로그를 붙여넣고 [로그 정리]를 누르세요 — *지문*처럼 마크다운이 있는 줄은 그대로, 나머지 문장은 ""로 감쌉니다'
                      : writeMode === 'md' ? '마크다운으로 작성...' : '<div>HTML 코드를 작성/붙여넣기...</div>'}
                    value={body}
                    // 채워진 상태창을 붙여 넣으면 미리 넣어 둔 빈 상태창은 빠진다 (사용자 요청)
                    onChange={e => setBody(writeMode === 'teapot' ? dropEmptyTemplates(e.target.value) : e.target.value)}
                  />
                );
                // HTML 코드에는 맞춤법 검사를 걸지 않는다 — 태그가 걸린다 (미리보기 편집은 에디터 쪽 검사를 쓴다)
                return isMd
                  ? <TextTools value={body} onChange={setBody} log={isLog} font={font} upload={uploadImages}>{ta}</TextTools>
                  : <TextTools value={body} onChange={setBody} spell={false} font={{ ...font, html: true }}>{ta}</TextTools>;
              })()}
              <div className="preview-box" style={{ marginTop: 14 }}>
                <div className="pv-label">PREVIEW — 실시간 미리보기</div>
                <div className="post-body" style={wholeFontStyle(familyOf, whole)} dangerouslySetInnerHTML={{ __html: preview }} />
              </div>
            </>
          )}
          </>)}
          {/* 티켓 스킨 대표 이미지 — 본문에 삽입한 이미지 리스트에서 선택, 클릭 시 16:9 썸네일 위치 지정 (v1.9) */}
          {board.skin === 'ticket' && bodyImages.length > 0 && (
            <div style={{ marginTop: 14 }}>
              <label className="k-label" style={{ marginBottom: 7 }}>대표 이미지 (티켓 썸네일)</label>
              <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
                {bodyImages.map(src => (
                  <div key={src}
                    data-tip={thumbSrc === src ? '썸네일 위치 조정' : '대표로 선택'}
                    onClick={() => { if (thumbSrc !== src) { setThumbSrc(src); setThumbCrop(undefined); } setCropOpen(true); }}
                    style={{
                      width: 104, aspectRatio: '16/9', borderRadius: 8, overflow: 'hidden', cursor: 'var(--cur-pointer,pointer)',
                      position: 'relative', flexShrink: 0,
                      outline: thumbSrc === src ? '2px solid var(--accent)' : '1px solid var(--line)', outlineOffset: 2,
                    }}>
                    <CropImg src={src} crop={thumbSrc === src ? thumbCrop : undefined} />
                    {thumbSrc === src && (
                      <span style={{
                        position: 'absolute', right: 4, top: 4, fontSize: 9, fontWeight: 700, letterSpacing: '.08em',
                        background: 'var(--accent)', color: '#fff', padding: '2px 6px', borderRadius: 999,
                      }}>대표</span>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
        {/* 우: 접기 */}
        <div>
          <div className="panel widget" style={{ marginBottom: 14 }}>
            <h4>접기 (6.2)</h4>
            <div style={{ display: 'grid', gap: 9 }}>
              <KCheck label="스포일러 접기" checked={foldType === 'spoiler'}
                onChange={v => setFoldType(v ? 'spoiler' : 'none')} />
              <KCheck label="수위 주의 접기" checked={foldType === 'adult'}
                onChange={v => setFoldType(v ? 'adult' : 'none')} />
              <KCheck label="직접 입력 문구" checked={foldType === 'custom'}
                onChange={v => setFoldType(v ? 'custom' : 'none')} />
              {foldType === 'custom' && (
                <KInput placeholder="접기 문구" value={foldLabel} onChange={e => setFoldLabel(e.target.value)} />
              )}
            </div>
          </div>
        </div>
      </div>

      {/* HTML → 에디터/편집 미리보기 전환 경고 (v2.0) — 다루지 못하는 태그는 편집 순간 정리된다 */}
      <ConfirmModal open={askRich !== null} title="여기서 편집하면 일부 태그가 정리됩니다"
        body="에디터는 굵게·목록·제목·이미지 같은 기본 서식만 다룹니다. 표·div·style·class 등은 편집하는 순간 정리되며 되돌릴 수 없습니다. HTML을 그대로 두려면 취소하세요."
        onClose={() => setAskRich(null)}
        buttons={[
          { label: 'CANCEL', kind: 'ghost', onClick: () => setAskRich(null) },
          { label: '계속', kind: 'accent', onClick: () => { askRich?.(); setAskRich(null); } },
        ]} />

      {/* 대표 썸네일 위치 지정 — 16:9 (티켓 스킨) */}
      {cropOpen && thumbSrc && (
        <CropEditor open src={thumbSrc} aspect="16:9" initial={thumbCrop}
          onClose={() => setCropOpen(false)}
          onApply={c => { setThumbCrop(c); setCropOpen(false); }} />
      )}
    </section>
  );
}

export default function BoardWritePage() {
  // useSearchParams는 Suspense 경계 필요 (Next App Router)
  return <Suspense fallback={<section className="page post-read" />}><WriteInner /></Suspense>;
}
