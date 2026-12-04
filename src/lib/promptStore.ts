'use client';
/**
 * 프롬프트 게시판 (사용자 요청) — 캐릭터 하나 = 글 하나, 글 안에 복장별 탭(인덱스).
 * 탭마다 이미지 한 장 + 프롬프트 한 덩어리. 글 테이블을 새로 만들지 않고(포크가 SQL을 다시 돌릴 일 없게)
 * 인포·소개처럼 설정 한 칸에 담아 서버에 동기화한다.
 *
 * 게시판 비밀번호 (사용자 요청) — 화면만 가리면 서버의 설정값을 직접 열어 보는 사람에게는 그대로 보인다.
 * 그래서 비밀번호를 걸면 **글 목록 전체를 그 비밀번호로 암호화해서** 저장한다 (PBKDF2 → AES-GCM).
 * 비밀번호를 모르면 관리자도 못 연다 — 잊으면 되돌릴 방법이 없다.
 * 공지는 잠금 화면에도 보여야 하므로 암호화하지 않는다.
 * 이미지 주소 목록(imgs)은 따로 평문으로 둔다 — 「안 쓰는 이미지 정리」가 암호문 속 주소를 못 읽어
 * 글에 쓰인 이미지를 지워 버리지 않게.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { getRawSetting, setSetting } from './settingStore';
import { newId } from './postStore';
import { backend } from './backend';
import { currentUserId } from './currentUser';

const KEY = 'ohome.prompt.v1';

export interface PromptTab { id: string; name: string; img: string | null; prompt: string }
export interface PromptPost { id: string; title: string; tabs: PromptTab[]; date: string }

export const newTab = (name = ''): PromptTab => ({ id: newId(), name, img: null, prompt: '' });
export const newPromptPost = (): PromptPost => ({ id: newId(), title: '', tabs: [newTab('기본')], date: new Date().toISOString() });

const str = (v: unknown) => (typeof v === 'string' ? v : '');

export const DEFAULT_PROMPT_NOTICE = '모든 프롬프트 타인에게 전달 금지\n가중치 및 의상 수정 가능';

interface Lock { salt: string; iv: string; data: string; imgs: string[] }
/** rotated — 비밀번호를 마지막으로 정한 달(한국 시간 'YYYY-MM'). 매달 1일 자동 변경의 기준 (사용자 요청) */
/** kw — 비밀번호 글(일반 게시판 글)용 콘텐츠 키를 게시판 키로 잠근 것 · kOpen — 게시판 비밀번호를 풀었을 때의 날 키
 *  (글마다 다시 잠그지 않고, 비밀번호가 바뀌면 이 키 하나만 새 비밀번호로 다시 잠근다) */
interface Wrapped { iv: string; data: string }
interface Stored { notice?: string; posts?: unknown; lock?: Lock; ordered?: boolean; rotated?: string; kw?: Wrapped; kOpen?: string; pw?: Wrapped }
// pw — 지금 비밀번호 글자 그대로를 게시판 키로 잠가 둔 것 (사용자 요청 — 자동 변경 알림을 놓쳐도 관리자가 다시 볼 수 있게)

/** 처음 한 번 맞춰 둘 글 순서 (사용자 요청) — 관리자가 순서를 한 번이라도 저장하면(ordered) 그 순서를 따른다 */
const PREFERRED_ORDER = ['도브', '시오', '지선우', '춘열망'];
function preferredSort(list: PromptPost[]): PromptPost[] {
  const rank = (p: PromptPost) => { const i = PREFERRED_ORDER.indexOf(p.title.trim()); return i < 0 ? PREFERRED_ORDER.length : i; };
  return list.map((p, i) => ({ p, i })).sort((a, b) => rank(a.p) - rank(b.p) || a.i - b.i).map(x => x.p);
}

function normPosts(list: unknown): PromptPost[] {
  return (Array.isArray(list) ? list : []).map(p => {
    const o = (p ?? {}) as Record<string, unknown>;
    const tabs = (Array.isArray(o.tabs) ? o.tabs : []).map(t => {
      const q = (t ?? {}) as Record<string, unknown>;
      return { id: str(q.id) || newId(), name: str(q.name), img: typeof q.img === 'string' ? q.img : null, prompt: str(q.prompt) };
    });
    return { id: str(o.id) || newId(), title: str(o.title), tabs: tabs.length ? tabs : [newTab('기본')], date: str(o.date) || new Date().toISOString() };
  });
}

/* ---------- 암호화 ---------- */
const enc = new TextEncoder(), dec = new TextDecoder();
const toB64 = (b: ArrayBuffer | Uint8Array) => btoa(String.fromCharCode(...new Uint8Array(b instanceof Uint8Array ? b : new Uint8Array(b))));
const fromB64 = (s: string) => Uint8Array.from(atob(s), c => c.charCodeAt(0));
const SESSION_KEY = 'ohome.prompt.unlock';   // 이 탭에서 한 번 열면 새로고침해도 다시 묻지 않게 (탭을 닫으면 사라짐)
/* 관리자는 비밀번호를 걸어도 그냥 들어가게 (사용자 요청) — 관리자가 이 기기에서 한 번 열거나 비밀번호를 걸면
   키를 이 기기에 남겨 두고, 관리자로 로그인해 있을 때만 그 키로 바로 연다. 서버로는 올라가지 않는다(설정 키 목록 밖) */
const ADMIN_KEY = 'ohome.prompt.adminkey';

async function deriveKey(pw: string, salt: Uint8Array): Promise<CryptoKey> {
  const base = await crypto.subtle.importKey('raw', enc.encode(pw), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey({ name: 'PBKDF2', salt: salt as BufferSource, iterations: 200000, hash: 'SHA-256' },
    base, { name: 'AES-GCM', length: 256 }, true, ['encrypt', 'decrypt']);
}
async function seal(key: CryptoKey, salt: string, posts: PromptPost[]): Promise<Lock> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const data = await crypto.subtle.encrypt({ name: 'AES-GCM', iv: iv as BufferSource }, key, enc.encode(JSON.stringify(posts)));
  const imgs = posts.flatMap(p => p.tabs.map(t => t.img)).filter((v): v is string => !!v);
  return { salt, iv: toB64(iv), data: toB64(data), imgs };
}
async function open(key: CryptoKey, lock: Lock): Promise<PromptPost[]> {
  const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: fromB64(lock.iv) as BufferSource }, key, fromB64(lock.data) as BufferSource);
  return normPosts(JSON.parse(dec.decode(plain)));
}
/* 로그인한 회원은 자동 비밀번호를 몰라도 연다 (사용자 요청) — 관리자 기기가 이달의 키를
   회원 전용 저장소(승인된 회원만 읽음)에 올려 두고, 회원은 그걸로 연다.
   관리자가 직접 정한 비밀번호(게시판·타래의 개별 비밀번호)의 키는 올리지 않는다 */
const MEMBER_SECRET = 'promptkey';
const MOCK_SECRET_KEY = 'ohome.membersecret.v1';   // 서버 없이 쓸 때
const PUB_KEY = 'ohome.prompt.pubkey';             // 관리자 기기 — 마지막으로 올린 값 (같은 값을 또 올리지 않게)
let memberKeyP: { uid: string; p: Promise<string | null> } | null = null;
async function fetchMemberSecret(): Promise<string | null> {
  const be = backend();
  if (be) return be.getMemberSecret(MEMBER_SECRET).catch(() => null);
  try { return (JSON.parse(localStorage.getItem(MOCK_SECRET_KEY) ?? '{}') as Record<string, string>)[MEMBER_SECRET] ?? null; } catch { return null; }
}
function memberSecret(): Promise<string | null> {
  const uid = currentUserId();
  if (!uid) return Promise.resolve(null);
  if (!memberKeyP || memberKeyP.uid !== uid) memberKeyP = { uid, p: fetchMemberSecret() };
  return memberKeyP.p;
}
async function publishMemberKey(v: string) {
  try {
    if (localStorage.getItem(PUB_KEY) === v) return;
    const be = backend();
    if (be) await be.setMemberSecret(MEMBER_SECRET, v);
    else {
      const all = JSON.parse(localStorage.getItem(MOCK_SECRET_KEY) ?? '{}') as Record<string, string>;
      all[MEMBER_SECRET] = v;
      localStorage.setItem(MOCK_SECRET_KEY, JSON.stringify(all));
    }
    localStorage.setItem(PUB_KEY, v);
    memberKeyP = null;
  } catch { /* 스키마가 아직 없거나 권한 문제 — 다음에 다시 */ }
}
async function rememberKey(key: CryptoKey, salt: string, admin: boolean) {
  try {
    const v = JSON.stringify({ salt, k: toB64(await crypto.subtle.exportKey('raw', key)) });
    sessionStorage.setItem(SESSION_KEY, v);
    if (admin) { localStorage.setItem(ADMIN_KEY, v); void publishMemberKey(v); }
  } catch { /* 무시 */ }
}
async function recallKey(salt: string, admin: boolean): Promise<CryptoKey | null> {
  const imp = (k: string) => crypto.subtle.importKey('raw', fromB64(k) as BufferSource, 'AES-GCM', true, ['encrypt', 'decrypt']);
  try {
    const raw = sessionStorage.getItem(SESSION_KEY) ?? (admin ? localStorage.getItem(ADMIN_KEY) : null);
    const r = JSON.parse(raw ?? 'null');
    if (r && r.salt === salt) {
      if (admin && raw) void publishMemberKey(raw);   // 예전부터 열어 둔 관리자 기기도 회원용 키를 올려 둔다
      return await imp(r.k);
    }
  } catch { /* 아래로 */ }
  // 로그인한 회원 — 회원 전용 저장소의 이달 키
  try {
    const m = JSON.parse((await memberSecret()) ?? 'null');
    if (m && m.salt === salt) return await imp(m.k);
  } catch { /* 없음 */ }
  return null;
}

export interface PromptBoard {
  loaded: boolean;
  notice: string;
  setNotice: (s: string) => void;
  /** 비밀번호가 걸려 있는가 */
  locked: boolean;
  /** 걸려 있는데 아직 못 열었는가 — 이때 posts는 빈 배열 */
  sealed: boolean;
  posts: PromptPost[];
  savePosts: (next: PromptPost[]) => void;
  unlock: (pw: string) => Promise<boolean>;
  /** 비밀번호 걸기·바꾸기(문자열) / 풀기(null) — 열린 상태에서만 */
  setPassword: (pw: string | null) => Promise<void>;
  /** 지금 비밀번호 (관리자 · 열린 상태에서만) — 모르면 null */
  currentPassword: () => Promise<string | null>;
}

interface Cur { notice: string; posts: PromptPost[]; lock: Lock | null; ordered: boolean; rotated?: string }

export function usePromptBoard(isAdmin = false, member = false): PromptBoard {
  const [loaded, setLoaded] = useState(false);
  const [notice, setNoticeS] = useState(DEFAULT_PROMPT_NOTICE);
  const [lock, setLock] = useState<Lock | null>(null);
  const [posts, setPosts] = useState<PromptPost[]>([]);
  const [sealed, setSealed] = useState(false);
  const keyRef = useRef<CryptoKey | null>(null);
  // 저장은 항상 최신 값을 모아서 — 공지·글·잠금을 한 칸에 같이 쓴다
  const cur = useRef<Cur>({ notice: DEFAULT_PROMPT_NOTICE, posts: [], lock: null, ordered: false });
  const adminRef = useRef(isAdmin);
  adminRef.current = isAdmin;
  const arrange = (list: PromptPost[]) => (cur.current.ordered ? list : preferredSort(list));

  useEffect(() => {
    let alive = true;
    const load = async () => {
      let st: Stored = {};
      try { const raw = getRawSetting(KEY); if (raw) st = JSON.parse(raw) ?? {}; } catch { /* 기본값 */ }
      const n = typeof st.notice === 'string' ? st.notice : DEFAULT_PROMPT_NOTICE;
      const lk = st.lock && typeof st.lock.data === 'string' ? st.lock : null;
      cur.current.ordered = st.ordered === true;
      cur.current.rotated = typeof st.rotated === 'string' ? st.rotated : undefined;
      let list: PromptPost[] = [], isSealed = false;
      if (lk) {
        const key = await recallKey(lk.salt, adminRef.current);
        if (key) {
          try { list = await open(key, lk); keyRef.current = key; } catch { isSealed = true; }
        } else isSealed = true;
      } else list = normPosts(st.posts);
      if (!alive) return;
      list = arrange(list);
      cur.current = { ...cur.current, notice: n, posts: list, lock: lk };
      if (!lk) keyRef.current = null;
      setNoticeS(n); setLock(lk); setPosts(list); setSealed(isSealed); setLoaded(true);
    };
    void load();
    // 매달 자동 변경이 일어나면 새 잠금·새 키로 다시 읽는다 — 옛 키로 저장해 되돌리지 않게
    const onRot = () => { keyRef.current = null; void load(); };
    window.addEventListener(ROTATED_EVT, onRot);
    return () => { alive = false; window.removeEventListener(ROTATED_EVT, onRot); };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // 로그인 확인이 늦게 끝나 관리자·회원으로 판정되면, 기억된 키(회원은 회원 전용 키)로 바로 연다
  useEffect(() => {
    if (!(isAdmin || member) || !loaded || !sealed) return;
    const lk = cur.current.lock;
    if (!lk) return;
    let alive = true;
    (async () => {
      const key = await recallKey(lk.salt, isAdmin);
      if (!key) return;
      try {
        const list = arrange(await open(key, lk));
        if (!alive) return;
        keyRef.current = key;
        cur.current = { ...cur.current, posts: list };
        setPosts(list); setSealed(false);
      } catch { /* 옛 키 — 비밀번호를 넣어야 한다 */ }
    })();
    return () => { alive = false; };
  }, [isAdmin, member, loaded, sealed]); // eslint-disable-line react-hooks/exhaustive-deps

  const write = useCallback((c: Cur, keys?: Pick<Stored, 'kw' | 'kOpen' | 'pw'>) => {
    cur.current = c;
    const out: Stored = c.lock ? { notice: c.notice, lock: c.lock } : { notice: c.notice, posts: c.posts };
    if (c.ordered) out.ordered = true;
    if (c.lock && c.rotated) out.rotated = c.rotated;
    // 비밀번호 글 키는 따로 붙는다 — 바꾸지 않을 때는 저장돼 있던 것을 그대로 (같은 잠금일 때만)
    const prev = readStored();
    const kw = keys ? keys.kw : (c.lock && prev.lock?.salt === c.lock.salt ? prev.kw : undefined);
    const kOpen = keys ? keys.kOpen : (!c.lock ? prev.kOpen : undefined);
    const pw = keys ? keys.pw : (c.lock && prev.lock?.salt === c.lock.salt ? prev.pw : undefined);
    if (kw) out.kw = kw;
    if (kOpen) out.kOpen = kOpen;
    if (pw) out.pw = pw;
    try { setSetting(KEY, out); } catch { /* 무시 */ }
  }, []);

  const setNotice = useCallback((s: string) => {
    setNoticeS(s);
    write({ ...cur.current, notice: s });
  }, [write]);

  const savePosts = useCallback((next: PromptPost[]) => {
    setPosts(next);
    const c = { ...cur.current, ordered: true };   // 글을 저장하면 지금 보이는 순서가 곧 정해진 순서
    if (c.lock && keyRef.current) {
      const key = keyRef.current, salt = c.lock.salt;
      cur.current = { ...c, posts: next };
      void seal(key, salt, next).then(lk => { setLock(lk); write({ ...cur.current, lock: lk }); });
    } else if (!c.lock) write({ ...c, posts: next });
  }, [write]);

  const unlock = useCallback(async (pw: string) => {
    const lk = cur.current.lock;
    if (!lk) return true;
    try {
      const key = await deriveKey(pw, fromB64(lk.salt));
      const list = arrange(await open(key, lk));
      keyRef.current = key;
      await rememberKey(key, lk.salt, adminRef.current);
      cur.current = { ...cur.current, posts: list };
      setPosts(list); setSealed(false);
      return true;
    } catch { return false; }
  }, []);

  const setPassword = useCallback(async (pw: string | null) => {
    const c = cur.current;
    if (c.lock && !keyRef.current) throw new Error('먼저 잠금을 풀어 주세요');
    // 비밀번호 글 키 — 지금 비밀번호로 풀어 두었다가 새 비밀번호로 다시 잠근다 (같은 비밀번호를 쓰므로)
    const content = await contentKeyFrom(readStored(), keyRef.current);
    if (pw === null) {
      keyRef.current = null;
      try { sessionStorage.removeItem(SESSION_KEY); localStorage.removeItem(ADMIN_KEY); } catch { /* 무시 */ }
      setLock(null);
      write({ notice: c.notice, posts: c.posts, lock: null, ordered: true },
        { kOpen: content ? await rawB64(content) : undefined });
      return;
    }
    const saltB = crypto.getRandomValues(new Uint8Array(16));
    const salt = toB64(saltB);
    const key = await deriveKey(pw, saltB);
    const lk = await seal(key, salt, c.posts);
    keyRef.current = key;
    await rememberKey(key, salt, adminRef.current);
    setLock(lk);
    // 직접 바꾼 달은 그 달의 비밀번호로 친다 — 다음 자동 변경은 다음 달 1일
    write({ notice: c.notice, posts: c.posts, lock: lk, ordered: true, rotated: monthKst() },
      { kw: content ? await wrapKey(key, content) : undefined, pw: await sealPw(key, pw) });
  }, [write]);

  const currentPassword = useCallback(async () => {
    const st = readStored();
    if (!st.pw || !keyRef.current || st.lock?.salt !== cur.current.lock?.salt) return null;
    return openPw(keyRef.current, st.pw);
  }, []);

  return { loaded, notice, setNotice, locked: !!lock, sealed, posts, savePosts, unlock, setPassword, currentPassword };
}

/* ---------- 매달 1일 자동 변경 (사용자 요청) ----------
   비밀번호로 잠근 글은 비밀번호 없이는 다시 잠글 수 없으므로, 서버가 아니라 **관리자 기기**가 한다:
   관리자가 이 기기에서 한 번 연 키(ohome.prompt.adminkey)로 열어 새 4글자로 다시 잠근다.
   달이 바뀐 뒤 관리자가 홈에 처음 들어올 때 한 번 — 그 전에는 지난달 비밀번호가 그대로 통한다. */
export const ROTATED_EVT = 'ohome-prompt-rotated';
const ROTATE_CHARS = 'abcdefghjkmnpqrstuvwxyz23456789';   // 헷갈리는 0·o·1·l·i 빼고
export const monthKst = () => new Date(Date.now() + 9 * 3600_000).toISOString().slice(0, 7);
async function sealPw(boardKey: CryptoKey, pw: string): Promise<Wrapped> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const data = await crypto.subtle.encrypt({ name: 'AES-GCM', iv: iv as BufferSource }, boardKey, enc.encode(pw));
  return { iv: toB64(iv), data: toB64(data) };
}
async function openPw(boardKey: CryptoKey, w: Wrapped): Promise<string | null> {
  try {
    return dec.decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: fromB64(w.iv) as BufferSource }, boardKey, fromB64(w.data) as BufferSource));
  } catch { return null; }
}
function randomPassword(n = 4): string {
  const b = crypto.getRandomValues(new Uint8Array(n));
  return Array.from(b, x => ROTATE_CHARS[x % ROTATE_CHARS.length]).join('');
}

/** 이번 달 변경이 남았으면 바꾸고 새 비밀번호를 돌려준다 (할 일이 없거나 못 하면 null) */
export async function rotatePromptPasswordIfDue(): Promise<string | null> {
  const read = (raw: string | null): Stored => { try { return (raw ? JSON.parse(raw) : {}) ?? {}; } catch { return {}; } };
  let st = read(getRawSetting(KEY));
  if (!st.lock?.data) return null;
  const m = monthKst();
  if (st.rotated && st.rotated >= m) return null;
  // 서버 모드면 바꾸기 직전에 최신 값을 다시 받는다 — 다른 기기에서 고친 글을 옛 사본으로 덮지 않게
  const be = backend();
  if (be) {
    try { const all = await be.fetchAllSettings(); const v = all[KEY]; st = typeof v === 'string' ? read(v) : ((v ?? {}) as Stored); }
    catch { return null; }
    if (!st.lock?.data || (st.rotated && st.rotated >= m)) return null;
  }
  const lk = st.lock as Lock;
  // 기능이 생기기 전에 걸어 둔 비밀번호 — 이번 달은 그대로 두고 다음 달부터 바꾼다
  if (!st.rotated) { setSetting(KEY, { ...st, rotated: m }); return null; }
  const key = await recallKey(lk.salt, true);
  if (!key) return null;   // 이 기기엔 키가 없다 — 비밀번호로 한 번 연 기기에서 바뀐다
  let posts: PromptPost[];
  try { posts = await open(key, lk); } catch { return null; }
  const pw = randomPassword();
  const saltB = crypto.getRandomValues(new Uint8Array(16));
  const salt = toB64(saltB);
  const nk = await deriveKey(pw, saltB);
  const nlk = await seal(nk, salt, posts);
  // 비밀번호 글 키도 새 비밀번호로 (못 풀면 그대로 두지 않고 빼서, 옛 비밀번호로 열리는 일이 없게)
  const content = await contentKeyFrom(st, key);
  await rememberKey(nk, salt, true);
  const next: Stored = { ...st, lock: nlk, rotated: m, pw: await sealPw(nk, pw) };
  delete next.kw;
  if (content) next.kw = await wrapKey(nk, content);
  setSetting(KEY, next);
  try { window.dispatchEvent(new Event(ROTATED_EVT)); } catch { /* 무시 */ }
  return pw;
}

/* ---------- 비밀번호 글 (사용자 요청) — 게시판 비밀번호와 같은 비밀번호·같은 방식 ----------
   글 본문은 콘텐츠 키 하나(K)로 암호화하고, K는 프롬프트 게시판 키로 잠가 프롬프트 설정에 둔다(kw).
   그래서 프롬프트 비밀번호 하나로 게시판과 비밀번호 글이 같이 열리고, 비밀번호가 바뀌어도 K만 다시 잠그면 된다. */
export interface SealedBody { iv: string; data: string }

function readStored(): Stored {
  try { const raw = getRawSetting(KEY); return (raw ? JSON.parse(raw) : {}) ?? {}; } catch { return {}; }
}
const importContent = (raw: Uint8Array) => crypto.subtle.importKey('raw', raw as BufferSource, 'AES-GCM', true, ['encrypt', 'decrypt']);
async function rawB64(k: CryptoKey) { return toB64(await crypto.subtle.exportKey('raw', k)); }
async function wrapKey(boardKey: CryptoKey, k: CryptoKey): Promise<Wrapped> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const data = await crypto.subtle.encrypt({ name: 'AES-GCM', iv: iv as BufferSource }, boardKey, await crypto.subtle.exportKey('raw', k));
  return { iv: toB64(iv), data: toB64(data) };
}
/** 저장본에서 콘텐츠 키 꺼내기 — 게시판 키(boardKey)로 kw를 풀거나, 비밀번호가 풀린 게시판이면 kOpen */
async function contentKeyFrom(st: Stored, boardKey: CryptoKey | null): Promise<CryptoKey | null> {
  try {
    if (st.kOpen && !st.lock) return await importContent(fromB64(st.kOpen));
    if (!st.kw || !boardKey) return null;
    const raw = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: fromB64(st.kw.iv) as BufferSource }, boardKey, fromB64(st.kw.data) as BufferSource);
    return await importContent(new Uint8Array(raw));
  } catch { return null; }
}

/** 비밀번호 글을 걸 수 있는가 — 프롬프트 게시판에 비밀번호가 걸려 있어야 한다 */
export function postLockAvailable(): boolean { return !!readStored().lock?.data; }

/** 글을 여는 키 — pw가 있으면 그 비밀번호로, 없으면 이 탭·관리자 기기에 기억된 키로.
 *  비밀번호로 열면 이 탭에서는 프롬프트 게시판도 같이 열린다 (같은 비밀번호) */
export async function postContentKey(admin: boolean, pw?: string): Promise<CryptoKey | null> {
  const st = readStored();
  if (!st.lock) return contentKeyFrom(st, null);
  try {
    const boardKey = pw ? await deriveKey(pw, fromB64(st.lock.salt)) : await recallKey(st.lock.salt, admin);
    const k = await contentKeyFrom(st, boardKey);
    if (k && pw && boardKey) await rememberKey(boardKey, st.lock.salt, admin);
    return k;
  } catch { return null; }
}

/** 글을 잠글 키 (관리자) — 아직 없으면 새로 만들어 게시판 키로 잠가 둔다. 못 하면 null */
export async function ensurePostContentKey(): Promise<CryptoKey | null> {
  const st = readStored();
  if (!st.lock?.data) return null;
  const boardKey = await recallKey(st.lock.salt, true);
  if (!boardKey) return null;
  const have = await contentKeyFrom(st, boardKey);
  if (have) return have;
  const k = await importContent(crypto.getRandomValues(new Uint8Array(32)));
  setSetting(KEY, { ...readStored(), kw: await wrapKey(boardKey, k) });
  return k;
}

export async function sealBody(k: CryptoKey, value: unknown): Promise<SealedBody> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const data = await crypto.subtle.encrypt({ name: 'AES-GCM', iv: iv as BufferSource }, k, enc.encode(JSON.stringify(value)));
  return { iv: toB64(iv), data: toB64(data) };
}
export async function openBody<T>(k: CryptoKey, s: SealedBody): Promise<T> {
  const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: fromB64(s.iv) as BufferSource }, k, fromB64(s.data) as BufferSource);
  return JSON.parse(dec.decode(plain)) as T;
}
