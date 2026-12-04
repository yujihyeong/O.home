'use client';
// 상단 바 — 기획서 3장(계층 메뉴) + 4.0(프로필 드롭다운 · 편집모드 · 그리드 토글)
// 로고 클릭 = 메인 이동 (v1.5) · 상위 메뉴 클릭 = 첫 하위 페이지 이동 (v1.8)
// 편집모드 중 페이지 이동 시도 → 종료 확인 모달 (v1.8)
import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { usePathname, useRouter } from 'next/navigation';
import { boardEntries, useMenuSettings, buildMenu } from '@/lib/menuStore';
import { useBoards } from '@/lib/boardStore';
import { useSections, sectionMenuEntries } from '@/lib/sectionStore';
import { useCustomLinks, linkEntries } from '@/lib/linkStore';
import { useAliases, aliasKey } from '@/lib/aliasStore';
import { useSiteSettings } from '@/lib/siteStore';
import { useAuth } from '@/lib/auth';
import { useMainStore } from '@/lib/mainStore';
import { useBlobUrl } from '@/lib/blobStore';
import { refreshPage } from '@/lib/pageRefresh';
import { useToast } from '@/components/ui/Toast';
import { KToggle } from '@/components/ui/Kit';
import { SceneToggle } from '@/components/shell/SceneLayer';
import { useTheme } from '@/lib/ThemeProvider';
import {
  Notif, NotifType, NOTIF_EVENT, NOTIF_TYPE_LABEL,
  readNotifs, markRead, markAllRead, clearReadNotifs, notifSettings, setNotifSetting, syncNotifs, selfTestNotif,
} from '@/lib/notifStore';
import { subscribeTable } from '@/lib/db';
import { MemberBox } from '@/components/main/MemberBox';
import { useMemberList } from '@/lib/members';
import { PendingMembers } from '@/components/ui/PendingMembers';
import { Modal } from '@/components/ui/Modal';

const BellIcon = () => (
  <svg viewBox="0 0 24 24">
    <path d="M6 9.5a6 6 0 0 1 12 0c0 4.2 1.6 5.6 2.2 6.3H3.8C4.4 15.1 6 13.7 6 9.5Z" />
    <path d="M10 18.8a2.1 2.1 0 0 0 4 0" />
  </svg>
);

/* 모바일 상단바 아이콘 (사용자 요청) — 집(메인으로) · 메뉴(햄버거 ↔ X) */
/** 모바일 메뉴 오른쪽 끝 영어 꼬리표 (사용자 요청) — 메뉴 이름으로 찾는다 (띄어쓰기·대소문자 무시) */
const SIDE_TAGS: Record<string, string> = {
  '스토리': 'LOG', '이야기': 'LOG',
  '어나더': 'OOC', '외전': 'OOC',
  '메모리': 'CM', '사진첩': 'CM',
  'to.seio': 'GUEST', '열망에게': 'GUEST',
  '영': 'INFO', 'beom': 'INFO',
  'story': 'LOG', 'another': 'OOC', 'memory': 'CM',
  'dovsi': 'PROMPT', '선망': 'PROMPT',
  'threads': 'THREADS', '스레드': 'THREADS', '쓰레드': 'THREADS', '감상타래': 'THREADS', '타래': 'THREADS',
};
const sideTag = (label: string) => SIDE_TAGS[label.replace(/\s+/g, '').toLowerCase()];

const HomeIcon = () => (
  <svg viewBox="0 0 24 24" aria-hidden>
    <path d="M4 11.2 12 5l8 6.2" /><path d="M6.2 10v8.3h11.6V10" />
  </svg>
);
const BurgerIcon = ({ open }: { open: boolean }) => (
  <svg viewBox="0 0 24 24" aria-hidden>
    {open
      ? <><path d="M6 6l12 12" /><path d="M18 6 6 18" /></>
      : <><path d="M4 7h16" /><path d="M8 12h12" /><path d="M4 17h16" /></>}
  </svg>
);

export function TopBar() {
  const { user, isAdmin, logout } = useAuth();
  const { editOn, editAvailable, gridOn, setGridOn, toggleEdit, requestExit, guardNav } = useMainStore();
  const router = useRouter();
  const pathname = usePathname();
  const toast = useToast();
  const [aliases] = useAliases();
  const [menuOpen, setMenuOpen] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const [mOpen, setMOpen] = useState(false);   // 모바일 메뉴 창 (사용자 요청)
  // 가입 신청 (사용자 요청) — 관리자에게만, 모바일 메뉴·계정 메뉴에서 바로 수락
  const [members, reloadMembers] = useMemberList(true, isAdmin);
  const pendingN = isAdmin ? members.filter(m => m.pending).length : 0;
  const [pendOpen, setPendOpen] = useState(false);
  useEffect(() => { if (isAdmin && (mOpen || menuOpen)) reloadMembers(); }, [isAdmin, mOpen, menuOpen, reloadMembers]);
  const [menuSet, , menuLoaded] = useMenuSettings(); // 메뉴 관리 (5.2) — 노출·순서·이름
  const { boards, loaded: boardsLoaded } = useBoards(); // 다중 게시판 (5.2) — 게시판 그룹에 동적 반영
  const { map: secMap } = useSections();
  const { links } = useCustomLinks();                    // 커스텀 링크 (v2.0 사용자 요청)                 // 여러 개로 만든 섹션 (v2.0) — 갤러리·다이어리 등
  // 저장 설정 로드 전에는 메뉴·로고를 그리지 않음 — 새로고침 시 기본 구성이 깜빡이는 것 방지 (v1.9)
  const ready = menuLoaded && boardsLoaded;
  const { scene } = useTheme();   // 낮/밤마다 다른 메뉴 (장면 모드일 때)
  const menu = ready
    ? buildMenu(menuSet, [...boardEntries(boards), ...sectionMenuEntries(secMap), ...linkEntries(links)], { loggedIn: !!user, isAdmin, id: user?.id }, scene)
    : [];
  const [site, , siteLoaded] = useSiteSettings();    // 로고 텍스트/서브/정렬 (5.2)
  const avatarSrc = useBlobUrl(user?.avatarUrl);     // 프로필 이미지 (마이페이지, v1.9)
  const userRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!menuOpen && !notifOpen) return;
    const close = (e: MouseEvent) => {
      if (!userRef.current?.contains(e.target as Node)) { setMenuOpen(false); setNotifOpen(false); }
    };
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, [menuOpen, notifOpen]);

  // 알림 (4.13) — 발생 지점의 커스텀 이벤트로 갱신
  const [notifs, setNotifs] = useState<Notif[]>([]);
  const [showPast, setShowPast] = useState(false);
  const [notifVer, setNotifVer] = useState(0); // 설정 토글 리렌더용
  useEffect(() => {
    const load = () => { setNotifs(readNotifs()); setNotifVer(v => v + 1); };
    load();
    window.addEventListener(NOTIF_EVENT, load);
    window.addEventListener('storage', load); // 다른 탭
    return () => { window.removeEventListener(NOTIF_EVENT, load); window.removeEventListener('storage', load); };
  }, []);
  /* 서버에 쌓인 내 알림 받아 오기 (v2.0 포크 제보 — 기기 보관이라 남이 남긴 알림이 안 왔다).
     접속할 때 한 번 + 실시간 신호(새 행) + 창에 돌아올 때(30초 간격 제한은 syncNotifs가 건다) */
  useEffect(() => {
    if (!user) return;
    void syncNotifs(user.id, true);
    const off = subscribeTable('notifications', () => void syncNotifs(user.id, true));
    const onFocus = () => void syncNotifs(user.id);
    window.addEventListener('focus', onFocus);
    return () => { off(); window.removeEventListener('focus', onFocus); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.id]);
  const myNotifs = user ? notifs.filter(n => n.toUserId === user.id) : [];
  const unread = myNotifs.filter(n => !n.read);
  // 메뉴 점 — 안 읽은 알림이 가리키는 페이지 (해당 메뉴 뱃지, 4.13)
  const dotHrefs = new Set(unread.map(n => n.href));
  const fmtNd = (iso: string) => {
    const d = new Date(iso);
    return `${String(d.getMonth() + 1).padStart(2, '0')}.${String(d.getDate()).padStart(2, '0')} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  };
  const mySet = user ? notifSettings(user.id) : null;
  void notifVer;

  // 편집모드 중에는 이동 전에 종료 확인 (v1.8)
  // 지금 보고 있는 메뉴를 다시 누르면 그 페이지를 새로 불러옴 — 다시 접속하는 느낌 (v1.9 사용자 요청)
  const nav = (href: string) => {
    // 커스텀 링크에 다른 사이트 풀주소를 걸 수 있다 (v2.0) — 외부는 새 창으로
    if (/^https?:\/\//.test(href)) { window.open(href, '_blank'); return; }
    if (guardNav(href)) return;
    // 같은 메뉴 재클릭 — 브라우저 새로고침 대신 페이지만 처음 상태로 다시 그림 (BGM이 끊기지 않게, v1.9).
    // **쿼리까지 비교해야 한다** (v2.0 사용자 문의로 발견) — 경로만 보면 /board?b=2 에서 /board 를
    // 눌렀을 때 '같은 메뉴'로 착각해 이동이 통째로 막힌다. 여러 개로 만든 게시판·갤러리·다이어리가
    // 전부 같은 경로에 쿼리로 갈리므로, 기본 항목으로 돌아갈 수가 없었다.
    const cur = pathname + window.location.search;
    if (href === cur) { refreshPage(); return; }
    router.push(href);
  };

  // 모바일 메뉴 창 — 페이지가 바뀌면 닫고, 열려 있는 동안 Esc로도 닫는다
  useEffect(() => { setMOpen(false); }, [pathname]);
  useEffect(() => {
    if (!mOpen) return;
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') setMOpen(false); };
    window.addEventListener('keydown', esc);
    return () => window.removeEventListener('keydown', esc);
  }, [mOpen]);
  const mNav = (href: string) => { setMOpen(false); nav(href); };
  const curHref = typeof window === 'undefined' ? pathname : pathname + window.location.search;

  // 상위 메뉴 개수 무제한 (v1.9) — 바 폭을 넘치는 항목은 「⋯」 드롭다운으로 자동 이동 (priority+)
  const gnbRef = useRef<HTMLElement>(null);
  const measureRef = useRef<HTMLDivElement>(null);
  const [visCount, setVisCount] = useState(menu.length);
  const menuKey = menu.map(m => m.label).join('|') + (scene ?? '');
  useEffect(() => {
    const gnbEl = gnbRef.current, mEl = measureRef.current;
    if (!gnbEl || !mEl) return;
    const GAP = 2;
    const compute = () => {
      const avail = gnbEl.clientWidth;
      const kids = Array.from(mEl.children) as HTMLElement[];
      if (avail <= 0) {                            // gnb 숨김(모바일)·미표시 상태 — 측정 불가 시 전체 표시
        setVisCount(kids.length - 1);
        return;
      }
      const moreW = kids[kids.length - 1]?.offsetWidth ?? 40;   // 마지막 = ⋯ 측정용
      const widths = kids.slice(0, -1).map(k => k.offsetWidth);
      const total = widths.reduce((a, w) => a + w, 0) + GAP * Math.max(0, widths.length - 1);
      let count = widths.length;
      if (total > avail) {
        const limit = avail - moreW - GAP;
        let used = 0; count = 0;
        for (const w of widths) {
          if (used + w > limit) break;
          used += w + GAP; count++;
        }
      }
      setVisCount(c => (c === count ? c : count));
    };
    compute();
    const ro = new ResizeObserver(compute);
    ro.observe(gnbEl); ro.observe(mEl);
    window.addEventListener('resize', compute);
    return () => { ro.disconnect(); window.removeEventListener('resize', compute); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [menuKey]);
  const visMenu = menu.slice(0, visCount);
  const moreMenu = menu.slice(visCount);

  return (
    <header className="topbar">
      {/* 로고 — 텍스트·서브타이틀·정렬은 환경설정 > 디자인 (5.2) */}
      <div className="brand" onClick={() => nav('/')}>
        {siteLoaded && site.title}
        {siteLoaded && site.subtitle && <small className={`al-${site.align}`}>{site.subtitle}</small>}
      </div>

      <nav className="gnb" ref={gnbRef}>
        {visMenu.map(item =>
          item.children ? (
            <div className="grp" key={item.label}>
              {/* 상위 클릭 → 첫 하위 페이지 (v1.8) · 안 읽은 알림이 있는 메뉴에 점 (4.13) */}
              <button onClick={() => nav(item.children![0].href)}>
                {item.label}{item.children.some(c => dotHrefs.has(c.href)) && <small className="nd">●</small>}
              </button>
              <div className="sub">
                {item.children.map(c => (
                  <button key={c.href} onClick={() => nav(c.href)}>
                    {c.label}{dotHrefs.has(c.href) && <small className="nd">●</small>}
                  </button>
                ))}
              </div>
            </div>
          ) : (
            <button
              key={item.label}
              className={pathname === item.href ? 'on' : ''}
              onClick={() => nav(item.href!)}
            >
              {item.label}{dotHrefs.has(item.href!) && <small className="nd">●</small>}
            </button>
          )
        )}
        {/* 넘친 상위 메뉴 — ⋯ 드롭다운 (그룹은 캡션+하위, 단독은 바로 이동) */}
        {moreMenu.length > 0 && (
          <div className="grp more">
            <button aria-label="더보기">
              ⋯{moreMenu.some(m => (m.children ?? [{ href: m.href! }]).some(c => dotHrefs.has(c.href!))) && <small className="nd">●</small>}
            </button>
            <div className="sub">
              {moreMenu.map(item =>
                item.children ? (
                  <div className="sub-grp" key={item.label}>
                    <div className="sub-cap">{item.label}</div>
                    {item.children.map(c => (
                      <button key={c.href} onClick={() => nav(c.href)}>
                        {c.label}{dotHrefs.has(c.href) && <small className="nd">●</small>}
                      </button>
                    ))}
                  </div>
                ) : (
                  <button key={item.label} onClick={() => nav(item.href!)}>
                    {item.label}{dotHrefs.has(item.href!) && <small className="nd">●</small>}
                  </button>
                ))}
            </div>
          </div>
        )}
        {/* 폭 측정용 사본 (보이지 않음) — 마지막 항목은 ⋯ 버튼 폭 */}
        <div className="gnb gnb-measure" ref={measureRef} aria-hidden>
          {menu.map(item => <button key={item.label} tabIndex={-1}>{item.label}{item.children && <span> ▾</span>}</button>)}
          <button tabIndex={-1}>⋯</button>
        </div>
      </nav>

      {/* 위젯 추가 — 그리드 토글 왼쪽 (v1.9 사용자 확정: 본문 하단 버튼 대체) */}
      {editOn && pathname === '/' && (
        <button className="btn btn-ghost" style={{ height: 27, padding: '0 11px', fontSize: 10.5, whiteSpace: 'nowrap' }}
          onClick={() => window.dispatchEvent(new Event('ohome-add-widget'))}>＋ 위젯</button>
      )}
      {/* 그리드 토글 — 메인에서 편집모드 켰을 때만 (v1.9) */}
      <KToggle
        className={`grid-chip ${editOn && pathname === '/' ? 'show' : ''}`}
        label="그리드"
        checked={gridOn}
        onChange={setGridOn}
      />
      {/* 편집중 표시 — 클릭 시 종료 확인 (v1.8) */}
      <span className={`edit-flag ${editOn ? 'show' : ''}`} onClick={() => requestExit()}>
        ✎ 편집중
      </span>

      {/* 모바일 — 홈 제목 대신 집 모양 (누르면 메인으로, 사용자 요청) */}
      <button type="button" className="m-ico m-home" aria-label="메인으로" onClick={() => mNav('/')}><HomeIcon /></button>

      {/* 낮/밤 스위치 — 누르면 배경색과 메뉴가 함께 바뀐다 (사이트 모드가 낮·밤일 때만) */}
      <SceneToggle />

      {/* 사용자 영역 — 비로그인: 로그인 버튼 / 로그인: 프로필 드롭다운 (3장 주석, 4.0) */}
      {user ? (
        <div className="user-wrap" ref={userRef}>
          <div className="user-chip" onClick={() => setMenuOpen(o => !o)}>
            {/* 알림 종 (4.13) — 클릭 시 알림 드롭다운 (프로필 메뉴와 별개) */}
            <span className="badge-dot" data-n={String(Math.min(9, unread.length))}
              onClick={e => { e.stopPropagation(); setMenuOpen(false); setNotifOpen(o => !o); }}>
              <BellIcon />
            </span>
            {/* 기본 아바타는 이니셜 없이 단색/그라데이션 (v1.9) */}
            <div className="avatar" style={!avatarSrc && user.avatarColor ? { background: user.avatarColor } : undefined}>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              {avatarSrc && <img src={avatarSrc} alt="" style={{ width: '100%', height: '100%', objectFit: 'cover' }} />}
            </div>
            {user.nickname} <span style={{ fontSize: 9, color: '#8d939d' }}>▾</span>
          </div>
          {/* 알림 드롭다운 — 목록 + 모두 읽음 + 항목별 on/off (4.13) */}
          <div className={`user-menu notif-menu ${notifOpen ? 'open' : ''}`}>
            <div className="nh">
              <b>알림</b>
              {unread.length > 0 && (
                <button className="all" onClick={() => markAllRead(user.id)}>모두 읽음</button>
              )}
              {/* 읽은 알림은 저절로 사라지지 않는다 (사용자 요청) — 치우고 싶을 때만 손으로 */}
              {myNotifs.some(n => n.read) && (
                <button className="all" onClick={() => clearReadNotifs(user.id)}>읽은 알림 정리</button>
              )}
            </div>
            {myNotifs.length === 0 && <p className="empty">알림이 없습니다</p>}
            {(showPast ? myNotifs : myNotifs.slice(0, 12)).map(n => (
              <button key={n.id} className={`nt ${n.read ? 'rd' : ''}`}
                onClick={() => { markRead(n.id); setNotifOpen(false); nav(n.href); }}>
                <b>{n.title}</b>
                {n.body && <span>{n.body}</span>}
                <small>{fmtNd(n.date)}</small>
              </button>
            ))}
            {/* 지난 알림 보기 (사용자 요청) — 12개 넘게 쌓인 것도 전부 */}
            {myNotifs.length > 12 && (
              <button className="nt more" onClick={e => { e.stopPropagation(); setShowPast(v => !v); }}>
                {showPast ? '접기 ▲' : `지난 알림 ${myNotifs.length - 12}개 더 보기 ▼`}
              </button>
            )}
            {mySet && (
              <div className="nset">
                {(Object.keys(NOTIF_TYPE_LABEL) as NotifType[])
                  .filter(k => (k !== 'guest' && k !== 'prompt') || isAdmin) // 방명록·프롬프트 알림은 관리자 항목
                  .map(k => (
                    <label key={k} className="row">
                      <span>{NOTIF_TYPE_LABEL[k]}</span>
                      <KToggle checked={mySet[k]} onChange={v => setNotifSetting(user.id, k, v)} />
                    </label>
                  ))}
                {/* 전달 자가진단 (v2.0) — 서버 저장→읽기를 실제로 해 보고 결과를 알려 준다 */}
                <button className="all" style={{ marginTop: 2 }}
                  onClick={async () => { toast(await selfTestNotif(user.id)); void syncNotifs(user.id, true); }}>
                  알림 전달 확인
                </button>
              </div>
            )}
          </div>
          <div className={`user-menu ${menuOpen ? 'open' : ''}`}>
            <button onClick={() => { setMenuOpen(false); nav('/mypage'); }}>정보수정</button>
            {isAdmin && (
              <>
                {/* 편집모드 항목은 지원 페이지에서만 노출 (편집 중이면 끄기 위해 항상 표시) */}
                {(editAvailable || editOn) && (
                  <button onClick={() => { setMenuOpen(false); toggleEdit(); }}>
                    편집모드 {editOn ? '끄기' : '켜기'}
                  </button>
                )}
                <button onClick={() => { setMenuOpen(false); nav('/settings'); }}>환경설정</button>
                {pendingN > 0 && (
                  <button className="um-pend" onClick={() => { setMenuOpen(false); setPendOpen(true); }}>가입 신청 {pendingN}</button>
                )}
              </>
            )}
            <button onClick={() => { setMenuOpen(false); logout(); }}>로그아웃</button>
          </div>
        </div>
      ) : (
        <button className="login-link" onClick={() => nav('/login')}>로그인</button>
      )}

      {/* 모바일 메뉴 (사용자 요청) — 누르면 창이 열리며 메뉴·게시판이 차례로 나타난다 */}
      <button type="button" className="m-ico m-burger" aria-label={mOpen ? '메뉴 닫기' : '메뉴 열기'} aria-expanded={mOpen}
        onClick={() => setMOpen(o => !o)}><BurgerIcon open={mOpen} /></button>
      {/* 상단바의 흐림(backdrop-filter)이 fixed 자식을 가둬서, 창은 body에 직접 그린다 */}
      {mOpen && createPortal(
        <div className="m-menu" role="dialog" aria-label="메뉴" onClick={e => { if (e.target === e.currentTarget) setMOpen(false); }}>
          {/* 회원정보창 — 메인 위젯과 같은 모양·기능(낮/밤 손님 그림까지), 제목만 빼고 맨 위에 (사용자 요청) */}
          <div className="mm-member"><MemberBox noTitle onNav={() => setMOpen(false)} /></div>
          {/* 가입 신청 (사용자 요청) — 휴대폰에서도 바로 수락 */}
          {pendingN > 0 && (
            <button type="button" className="mm-pend" onClick={() => { setMOpen(false); setPendOpen(true); }}>
              가입 신청 <b>{pendingN}</b>
            </button>
          )}
          <div className="mm-head"><span>MENU</span><i />{siteLoaded && <small>{site.title}</small>}</div>
          {(() => {
            let n = 0;   // 차례로 나타나는 순서
            // 이름표가 없어도 스레드 게시판으로 가는 메뉴(짧은 주소 포함)엔 THREADS (사용자 요청)
            const isThreads = (href: string) => {
              const to = href.startsWith('/threads') ? href : aliases[aliasKey(href.split('?')[0])];
              return !!to && to.startsWith('/threads');
            };
            const row = (href: string, label: string, side = sideTag(label) ?? (isThreads(href) ? 'THREADS' : undefined)) => {
              const on = href === curHref || (href === '/' && pathname === '/');
              return (
                <button key={href} type="button" className={`mm-row ${on ? 'on' : ''}`} style={{ '--i': n++ } as React.CSSProperties}
                  onClick={() => mNav(href)}>
                  <span className="mm-l">{label}{dotHrefs.has(href) && <small className="nd">●</small>}</span>
                  <i className="mm-dots" />
                  {side && <span className="mm-r">{side}</span>}
                </button>
              );
            };
            return (
              <>
                {row('/', '메인', 'MAIN')}
                {menu.map(item => item.children
                  ? (
                    <div className="mm-grp" key={item.label}>
                      <div className="mm-cap" style={{ '--i': n++ } as React.CSSProperties}>
                        <span>{item.label}</span>{sideTag(item.label) && <span className="mm-r">{sideTag(item.label)}</span>}
                      </div>
                      {item.children.map(c => row(c.href, c.label))}
                    </div>
                  )
                  : row(item.href!, item.label))}
              </>
            );
          })()}
        </div>,
        document.body,
      )}
      {isAdmin && (
        <Modal open={pendOpen} onClose={() => setPendOpen(false)} small title="가입 신청"
          desc="수락하면 회원이 되고, 거절하면 신청이 사라져요"
          actions={<button className="btn btn-ghost" onClick={() => setPendOpen(false)}>CLOSE</button>}>
          <PendingMembers list={members} reload={reloadMembers} />
        </Modal>
      )}
    </header>
  );
}
