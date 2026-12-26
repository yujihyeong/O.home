'use client';
// 발췌 카드 — 고른 문단을 이미지로 저장한다.
// 배경: 색 또는 이미지(기본 8장 + 직접 올리기) · 이미지는 밝기·블러 조절 / 글씨: 글씨체·색·크기.
// 미리보기도 저장본과 같은 캔버스로 그린다 — 보이는 그대로 저장된다.
// 고른 꾸밈은 이 브라우저에 기억해 두고 다음 발췌에도 쓴다.
// 사진 따로 넣기 (사용자 요청): 배경과 별개로 사진 한 장 (가로 띠 3.4:1 · 세로 띠 1:2.5) — 가로 띠는 글 위에, 세로 띠는 글 왼쪽에.
// 배경 이미지와 같이 쓰면 흐린 배경 위에 사진과 글이 올라간다 (시안 B · E).
// 거리측정 HUD 배경 (사용자 요청 — 저격수 테마, 어두운 색) · 트위터식 발췌 (한 트윗에 길게, 사용자 요청)
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useFonts } from '@/lib/fontStore';
import { KSelect } from '@/components/ui/Kit';
import { ColorField } from '@/components/ui/ColorField';
import { useToast } from '@/components/ui/Toast';
import { stripImageMeta } from '@/lib/imageMeta';
import { gaussBlur } from '@/lib/blur';
import { splitPages, maxPages, Seg } from '@/lib/pageSplit';
import { aiSplitPages } from '@/lib/aiPageSplit';
import { useAuth } from '@/lib/auth';
import { activeAi, AI_PROVIDERS, useAiConf } from '@/lib/aiKey';
import { mdToRuns, hasMd } from '@/lib/mdRuns';

export const EXCERPT_BGS = [1, 2, 3, 4, 5, 6, 7, 8].map(n => ({
  src: `/excerpt-bg/${n}.webp`, thumb: `/excerpt-bg/t${n}.webp`,
}));

interface CardStyle {
  bg: string;              // 배경색
  img: string | null;      // 배경 이미지 (기본 이미지 주소 또는 올린 이미지 data URL)
  bright: number;          // 밝기 % (30~150)
  blur: number;            // 블러 0~20
  fontId: string;          // 폰트 라이브러리 id ('' = 기본)
  color: string;           // 글씨색
  size: number;            // 글씨 크기 (1080px 폭 기준)
  hl: string;              // 형광펜 색
  photoDir?: 'none' | 'h' | 'v';   // 따로 넣는 사진 — 없음 / 가로 띠(글 위) / 세로 띠(글 옆)
  photo?: string | null;   // 그 사진 (올린 이미지 data URL)
  speakers?: Speaker[];    // 대사 말풍선의 발화자 (사용자 요청)
  kind?: 'card' | 'tweet' | 'book' | 'lyric' | 'letter' | 'comm' | 'jersey'; // 모양 — 카드 / 트위터식 / 책 / 가사 / 편지 / 교신 기록 / 저지(미식축구)
  deco?: 'hud' | 'ascii' | null;  // 그려 넣는 꾸밈 배경 — 거리측정 HUD / 아스키 그림
  ascii?: Partial<AsciiConf>;      // 아스키 그림 배경 (사용자 요청) — 올린 사진의 인물만 글자로, 바탕은 흰색
  hud?: string[];          // HUD 네 귀퉁이 작은 글씨 (왼쪽 위 · 오른쪽 위 · 왼쪽 아래 · 오른쪽 아래, 비우면 숨김)
  tw?: Partial<TweetConf>;
  book?: Partial<BookConf>;
  lyric?: Partial<LyricConf>;
  letter?: Partial<LetterConf>;
  comm?: Partial<CommConf>;
  jersey?: Partial<JerseyConf>;
  ann?: Partial<AnnConf>;   // 주석 (사용자 요청)
}
/** 트위터식 발췌 — 이름 자리는 글 제목, 나머지는 직접 고친다 */
interface TweetConf {
  handle: string; time: string; dark: boolean;
  av: string | null;       // 프로필 사진 (올린 이미지 data URL)
  avColor: string;         // 사진이 없을 때 동그라미 색
  n: string[];             // 답글 · 리트윗 · 마음 · 조회수
}
const TW_DEF: TweetConf = { handle: 'yujihyeong', time: '2시', dark: false, av: null, avColor: '#9aa7b4', n: ['1', '', '5', '81'] };
export const HUD_DEF = ['RNG 812M', 'WIND 3.2 ←', 'ELEV +2.4', 'REC'];
const HUD_INK = '#e4e6e3';

/* ---------- 대사 말풍선 (사용자 요청 — 시안 A: 이름이 말풍선 위) ----------
   앞뒤가 따옴표인 문단은 발화자를 고르면 그 사람 색의 파스텔 말풍선으로, 왼쪽·오른쪽에 붙여 그린다 */
export interface Speaker { id: string; name: string; color: string }
export const DEFAULT_SPEAKERS: Speaker[] = [
  { id: 'dove', name: '도브', color: '#d9606b' },
  { id: 'sio', name: '시오', color: '#5b8fd9' },
  { id: 'jsw', name: '지선우', color: '#55a560' },
  { id: 'cym', name: '춘열망', color: '#9070d0' },
];
export interface Talk { who: string | null; side: 'l' | 'r' }
const OPEN_Q = /^\s*["“「『'‘]/, CLOSE_Q = /["”」』'’]\s*$/;
/** 문단 전체가 따옴표로 감싸여 있는가 — 대사 */
export const isQuote = (t: string) => OPEN_Q.test(t) && CLOSE_Q.test(t) && t.trim().length > 2;
/** 색 섞기 — 파스텔(흰색과) · 이름 글씨(검정과) */
function mix(hex: string, to: number, k: number) {
  const n = parseInt(hex.replace('#', '').padEnd(6, '0').slice(0, 6), 16);
  const c = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map(v => Math.round(v + (to - v) * k));
  return `rgb(${c.join(',')})`;
}
export const pastelOf = (hex: string) => mix(hex, 255, 0.72);
export const nameInkOf = (hex: string) => mix(hex, 0, 0.18);
/** 말풍선 안에는 따옴표 없이 */
function stripQuotes(runs: Run[]): Run[] {
  const out = runs.map(r => ({ ...r }));
  if (out.length) out[0].t = out[0].t.replace(OPEN_Q, '');
  if (out.length) out[out.length - 1].t = out[out.length - 1].t.replace(CLOSE_Q, '');
  return out;
}
const DEF: CardStyle = { bg: '#f7f3ea', img: null, bright: 70, blur: 0, fontId: '', color: '#2c3037', size: 38, hl: '#ffe066' };

/* ---------- 주석 (사용자 요청) — 문장에 밑줄을 긋고 내 생각을 단다 ----------
   보이는 곳: 아래에 모아서(각주처럼 번호) / 문장 아래(들여쓴 한 줄 ↳ · 가는 선) / 숨기기. 색은 밑줄·화살표·선에 같이 */
export interface AnnConf { mode: 'foot' | 'under' | 'off'; shape: 'arrow' | 'line'; color: string; foot?: 'book' | 'circle' }
export const ANN_DEF: AnnConf = { mode: 'foot', shape: 'arrow', color: '#c9725f', foot: 'book' };
export const ANN_SWATCHES = ['#c9725f', '#d9a441', '#7f9c6a', '#6f8fb8', '#9a7bb5', '#5b5048'];
export interface AnnNote { id: string; no: number; text: string; color?: string }   // color = 아래에 모아서일 때 주석별 색
const CIRCLED = '①②③④⑤⑥⑦⑧⑨⑩⑪⑫⑬⑭⑮⑯⑰⑱⑲⑳';
const circled = (n: number) => (n >= 1 && n <= 20 ? CIRCLED[n - 1] : `(${n})`);

/* ---------- 문장 꾸미기 — 굵게 · 기울임 · 형광펜 (사용자 요청) ----------
   문단마다 글 조각(run)의 목록으로 들고 있는다. 드래그한 범위에 켜고/끄고, 캔버스는 조각마다 글꼴을 바꿔 그린다 */
export interface Run { t: string; b?: boolean; i?: boolean; h?: boolean; n?: string; s?: boolean; sm?: boolean }   // n = 주석 id, s = 주석 번호 표시, sm = 작은 글(<sub>)

/** 작은 글(<sub>, 사용자 요청) — 글꼴 크기만 줄인다 */
const SM = 0.78;
const smallFont = (r: Run, f: string) => (r.sm ? f.replace(/(\d+(?:\.\d+)?)px/, (_, n: string) => `${Math.round(Number(n) * SM)}px`) : f);
type Mark = 'b' | 'i' | 'h';
const same = (a: Run, b: Run) => !!a.b === !!b.b && !!a.i === !!b.i && !!a.h === !!b.h && a.n === b.n && !!a.s === !!b.s && !!a.sm === !!b.sm;
function merge(runs: Run[]): Run[] {
  const out: Run[] = [];
  for (const r of runs) {
    if (!r.t) continue;
    const last = out[out.length - 1];
    if (last && same(last, r)) last.t += r.t; else out.push({ ...r });
  }
  return out.length ? out : [{ t: '' }];
}
/** from~to 글자 범위가 조각 경계가 되게 쪼갠다 */
function splitAt(runs: Run[], from: number, to: number): Run[] {
  const out: Run[] = [];
  let pos = 0;
  for (const r of runs) {
    const a = pos, b = pos + r.t.length;
    const cuts = [a, Math.max(a, Math.min(b, from)), Math.max(a, Math.min(b, to)), b];
    for (let k = 0; k < 3; k++) if (cuts[k + 1] > cuts[k]) out.push({ ...r, t: r.t.slice(cuts[k] - a, cuts[k + 1] - a) });
    pos = b;
  }
  return out;
}
/** 범위 안이 모두 켜져 있으면 끄고, 아니면 켠다 */
function toggleMark(runs: Run[], from: number, to: number, m: Mark): Run[] {
  const parts = splitAt(runs, from, to);
  let pos = 0;
  const inRange: Run[] = [];
  parts.forEach(r => { if (pos >= from && pos + r.t.length <= to && r.t) inRange.push(r); pos += r.t.length; });
  const on = !inRange.every(r => r[m]);
  pos = 0;
  return merge(parts.map(r => {
    const hit = pos >= from && pos + r.t.length <= to;
    pos += r.t.length;
    return hit ? { ...r, [m]: on || undefined } : r;
  }));
}

/** from~to에 주석 id를 건다 (그 자리에 있던 다른 주석은 덮는다) — id가 없으면 지운다 */
function setNote(runs: Run[], from: number, to: number, id: string | undefined): Run[] {
  let pos = 0;
  return merge(splitAt(runs, from, to).map(r => {
    const hit = pos >= from && pos + r.t.length <= to;
    pos += r.t.length;
    return hit ? { ...r, n: id } : r;
  }));
}
/** 글에 나오는 차례대로 주석 id */
export function noteOrder(paras: Run[][]): string[] {
  const out: string[] = [];
  for (const p of paras) for (const r of p) if (r.n && !out.includes(r.n)) out.push(r.n);
  return out;
}

/** 조각 목록에서 from~to 글자만 — 페이지 나누기에서 문단을 문장 끝에서 자를 때 */
function sliceRuns(runs: Run[], from: number, to: number): Run[] {
  const out: Run[] = [];
  let pos = 0;
  for (const r of splitAt(runs, from, to)) {
    if (pos >= from && pos + r.t.length <= to && r.t) out.push({ ...r });
    pos += r.t.length;
  }
  if (out.length) { out[0].t = out[0].t.replace(/^\s+/, ''); out[out.length - 1].t = out[out.length - 1].t.replace(/\s+$/, ''); }
  return merge(out);
}

const KEY = 'ohome.excerptCard.v1';
const W = 1080;
const PAD = 96;
/* 따로 넣는 사진 — 가로 띠 3.4:1 / 세로 띠 1:2.5.
   가로 띠는 글 위를 너무 많이 차지해 납작하게 줄였다 (사용자 요청, 예전 2.5:1) */
const PHOTO_RATIO = 2.5;
const PHOTO_RATIO_H = 3.4;
const PM = 72;          // 사진 바깥 여백
const PGAP_H = 64;      // 가로 띠와 글 사이
const PGAP_V = 56;      // 세로 띠와 글 사이
const PW_V = 300;       // 세로 띠 폭

/** 둥근 모서리로 잘라 꽉 채워(cover) 그린다 */
function drawCover(ctx: CanvasRenderingContext2D, im: HTMLImageElement, x: number, y: number, w: number, h: number, r: number) {
  const k = Math.max(w / im.width, h / im.height);
  const sw = w / k, sh = h / k;
  ctx.save();
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, r);
  ctx.clip();
  ctx.drawImage(im, (im.width - sw) / 2, (im.height - sh) / 2, sw, sh, x, y, w, h);
  ctx.restore();
}

const loadStyle = (): CardStyle => {
  try { return { ...DEF, ...(JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<CardStyle>) }; } catch { return DEF; }
};
const saveStyle = (s: CardStyle) => {
  try { localStorage.setItem(KEY, JSON.stringify(s)); } catch {
    // 올린 이미지가 커서 못 담으면 이미지만 빼고 기억한다
    try { localStorage.setItem(KEY, JSON.stringify({ ...s, img: s.img?.startsWith('data:') ? null : s.img, photo: null, tw: { ...s.tw, av: null }, lyric: { ...s.lyric, art: null } })); } catch { /* 무시 */ }
  }
};

/** CSS 변수(var(--sans-base) 등)는 캔버스가 모른다 — 실제 글꼴 이름으로 풀어 준다 */
function canvasFamily(fam: string | undefined): string {
  const css = getComputedStyle(document.documentElement);
  let f = fam || 'var(--sans-base)';
  for (let i = 0; i < 4 && f.includes('var('); i++) {
    f = f.replace(/var\((--[\w-]+)\)/g, (_, v: string) => css.getPropertyValue(v).trim() || 'sans-serif');
  }
  return f;
}

const imgCache = new Map<string, Promise<HTMLImageElement>>();
function loadImg(src: string): Promise<HTMLImageElement> {
  let p = imgCache.get(src);
  if (!p) {
    p = new Promise((res, rej) => {
      const im = new Image();
      im.onload = () => res(im);
      im.onerror = () => rej(new Error('이미지를 불러오지 못했습니다'));
      im.src = src;
    });
    imgCache.set(src, p);
  }
  return p;
}

/** 글자 단위 줄바꿈 (한글은 띄어쓰기 없이도 끊긴다 — 영어 단어는 되도록 통째로) */
interface Piece { t: string; r: Run }
/** 글자 단위 줄바꿈 — 조각마다 글꼴이 달라 조각별로 잰다 (한글은 띄어쓰기 없이도 끊긴다 — 영어 단어는 되도록 통째로) */
function wrap(ctx: CanvasRenderingContext2D, runs: Run[], max: number, fontOf: (r: Run) => string): Piece[][] {
  const lines: Piece[][] = [];
  let line: Piece[] = [], w = 0;
  const m = (t: string, r: Run) => { ctx.font = fontOf(r); return ctx.measureText(t).width; };
  const push = () => {
    // 줄 끝 공백은 떼어 낸다
    while (line.length && !line[line.length - 1].t.trimEnd()) line.pop();
    if (line.length) line[line.length - 1] = { ...line[line.length - 1], t: line[line.length - 1].t.trimEnd() };
    lines.push(line); line = []; w = 0;
  };
  const add = (t: string, r: Run) => {
    if (!line.length) t = t.trimStart();
    if (!t) return;
    line.push({ t, r }); w += m(t, r);
  };
  for (const r of runs) {
    const parts = r.t.split('\n');
    parts.forEach((raw, pi) => {
      if (pi) push();
      const tokens = raw.match(/[A-Za-z0-9'’.,!?-]+\s*|\s+|./gu) ?? [];
      for (const t of tokens) {
        const tw = m(t, r);
        // 쉼표·마침표·닫는 따옴표는 줄 맨 앞으로 넘기지 않는다 — 살짝 넘쳐도 앞 줄에 붙인다
        if (line.length && (r.s || /^[,.!?;:、。」』)\]}"'”’…~\u2460-\u2473]/.test(t)) && w + m(t.trimEnd(), r) <= max + m('，，', r)) { add(t, r); continue; }
        if (w + tw <= max || !line.length) {
          if (tw > max) {   // 혼자서도 넘치는 긴 단어 — 글자씩
            for (const ch of t) { if (w + m(ch, r) > max && line.length) push(); add(ch, r); }
          } else add(t, r);
        } else { push(); add(t, r); }
      }
    });
  }
  push();
  return lines;
}

/** 한 줄 그리기 — 형광펜 먼저(글자 아래쪽 2/3쯤만 칠해 손으로 그은 느낌), 그 위에 글자.
 *  이어진 형광펜 조각은 한 번에 칠한다 — 조각마다 칠하면 겹친 곳이 진해져 줄무늬가 생긴다 */
function paintLine(ctx: CanvasRenderingContext2D, l: Piece[], textX: number, y: number, lh: number, size: number,
  fontOf: (r: Run) => string, hl: string, ink: string, nc?: (id: string) => string) {
  let x = textX, hs: number | null = null;
  // 주석 밑줄 — 글자 아래쪽 1/3쯤을 주석 색으로 옅게 (이어진 조각은 한 번에)
  if (nc) {
    let ns: number | null = null, nx = textX, nid = '';
    const band = (from: number, to: number) => {
      const sh0 = ctx.shadowBlur;
      ctx.shadowBlur = 0; ctx.globalAlpha = 0.32; ctx.fillStyle = nc(nid);
      const top = y + (lh - size) / 2;
      ctx.fillRect(from - 1, top + size * 0.66, to - from + 2, size * 0.4);
      ctx.globalAlpha = 1; ctx.shadowBlur = sh0;
    };
    for (const pc of l) {
      ctx.font = fontOf(pc.r);
      const w = ctx.measureText(pc.t).width;
      const on = !!pc.r.n && !pc.r.s;
      if (ns !== null && (!on || pc.r.n !== nid)) { band(ns, nx); ns = null; }
      if (on && ns === null) { ns = nx; nid = pc.r.n!; }
      nx += w;
    }
    if (ns !== null) band(ns, nx);
  }
  const sh = ctx.shadowBlur;
  const stroke = (from: number, to: number) => {
    ctx.shadowBlur = 0; ctx.globalAlpha = 0.6; ctx.fillStyle = hl;
    ctx.fillRect(from - 3, y + lh * 0.38, to - from + 6, lh * 0.46);
    ctx.globalAlpha = 1; ctx.shadowBlur = sh;
  };
  for (const pc of l) {
    ctx.font = fontOf(pc.r);
    const w = ctx.measureText(pc.t).width;
    if (pc.r.h && hs === null) hs = x;
    if (!pc.r.h && hs !== null) { stroke(hs, x); hs = null; }
    x += w;
  }
  if (hs !== null) stroke(hs, x);
  x = textX;
  ctx.fillStyle = ink;
  for (const pc of l) {
    ctx.font = fontOf(pc.r);
    if (pc.r.s && nc) {   // 주석 번호 — 작게, 주석 색으로, 살짝 위에
      ctx.fillStyle = nc(pc.r.n ?? '');
      ctx.fillText(pc.t, x + size * 0.04, y + (lh - size) / 2 - size * 0.02);
      ctx.fillStyle = ink;
      x += ctx.measureText(pc.t).width + size * 0.04;
      continue;
    }
    if (pc.r.sm) {   // 작은 글 — 줄 가운데에, 살짝 옅게
      const a0 = ctx.globalAlpha; ctx.globalAlpha = a0 * 0.72;
      ctx.fillText(pc.t, x, y + (lh - size * SM) / 2);
      ctx.globalAlpha = a0;
    } else ctx.fillText(pc.t, x, y + (lh - size) / 2);
    x += ctx.measureText(pc.t).width;
  }
}

/** 주석 화살표 ↳ — s 크기 상자 안에 가는 선으로 */
function drawHook(ctx: CanvasRenderingContext2D, x: number, y: number, s: number, color: string) {
  ctx.save();
  ctx.shadowBlur = 0;
  ctx.strokeStyle = color; ctx.lineWidth = Math.max(1.5, s * 0.095); ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  ctx.beginPath();
  ctx.moveTo(x + s * 0.19, y + s * 0.12);
  ctx.lineTo(x + s * 0.19, y + s * 0.53);
  ctx.quadraticCurveTo(x + s * 0.19, y + s * 0.69, x + s * 0.35, y + s * 0.69);
  ctx.lineTo(x + s * 0.81, y + s * 0.69);
  ctx.moveTo(x + s * 0.62, y + s * 0.49);
  ctx.lineTo(x + s * 0.82, y + s * 0.69);
  ctx.lineTo(x + s * 0.62, y + s * 0.89);
  ctx.stroke();
  ctx.restore();
}

const MONO = 'ui-monospace, "SFMono-Regular", Menlo, Consolas, "DejaVu Sans Mono", monospace';
/* 거리측정 HUD (사용자 확정 — 어두운 색) — 네 모서리 표시 · 위 가운데 작은 십자 · 오른쪽 눈금(5칸마다 긴 눈금, 글 길이만큼) · 귀퉁이 작은 글씨 */
const HUD = { bg: '#1d2124', sub: '#7d8588', acc: '#d0575f', padL: 137, padR: 170, padY: 210 };
function drawHud(ctx: CanvasRenderingContext2D, H: number, labels: string[]) {
  ctx.save();
  ctx.fillStyle = HUD.bg; ctx.fillRect(0, 0, W, H);
  ctx.strokeStyle = HUD_INK; ctx.lineCap = 'butt';
  // 모서리 표시
  const o = 58, L = 58;
  ctx.globalAlpha = 0.75; ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.moveTo(o, o + L); ctx.lineTo(o, o); ctx.lineTo(o + L, o);
  ctx.moveTo(W - o - L, o); ctx.lineTo(W - o, o); ctx.lineTo(W - o, o + L);
  ctx.moveTo(o, H - o - L); ctx.lineTo(o, H - o); ctx.lineTo(o + L, H - o);
  ctx.moveTo(W - o - L, H - o); ctx.lineTo(W - o, H - o); ctx.lineTo(W - o, H - o - L);
  ctx.stroke();
  // 위 가운데 작은 십자
  ctx.globalAlpha = 0.6; ctx.lineWidth = 3.6;
  const cy = 95;
  ctx.beginPath(); ctx.moveTo(W / 2, cy - 16); ctx.lineTo(W / 2, cy + 16); ctx.moveTo(W / 2 - 16, cy); ctx.lineTo(W / 2 + 16, cy); ctx.stroke();
  // 오른쪽 눈금
  const rx = W - 86, top = 223, bot = H - 223;
  ctx.globalAlpha = 0.5; ctx.lineWidth = 3;
  ctx.beginPath(); ctx.moveTo(rx, top); ctx.lineTo(rx, bot);
  for (let i = 0, yy = top; yy <= bot + 0.5; i++, yy += 29) { ctx.moveTo(rx, yy); ctx.lineTo(rx - (i % 5 === 0 ? 25 : 14), yy); }
  ctx.stroke();
  // 귀퉁이 작은 글씨 — 마지막(오른쪽 아래)은 빨간 점(녹화 표시)과 함께
  ctx.globalAlpha = 1; ctx.fillStyle = HUD.sub; ctx.textBaseline = 'middle';
  ctx.font = `30px ${MONO}`;
  try { (ctx as CanvasRenderingContext2D & { letterSpacing: string }).letterSpacing = '3.6px'; } catch { /* 무시 */ }
  const [tl, tr, bl, br] = [0, 1, 2, 3].map(i => (labels[i] ?? '').trim());
  const ly = 87, X = 144;
  ctx.textAlign = 'left';
  if (tl) ctx.fillText(tl, X, ly);
  if (bl) ctx.fillText(bl, X, H - ly);
  ctx.textAlign = 'right';
  if (tr) ctx.fillText(tr, W - X, ly);
  if (br) {
    ctx.fillText(br, W - X, H - ly);
    const bw = ctx.measureText(br).width;
    ctx.fillStyle = HUD.acc;
    ctx.beginPath(); ctx.arc(W - X - bw - 18, H - ly, 9, 0, Math.PI * 2); ctx.fill();
  }
  ctx.restore();
  try { (ctx as CanvasRenderingContext2D & { letterSpacing: string }).letterSpacing = '0px'; } catch { /* 무시 */ }
}

/* 트위터식 발췌 (사용자 확정 — 한 트윗에 길게) — 프로필 · 제목 @아이디 · 시간 · 본문 · 아이콘 줄 */
const TW_ICONS = {
  rp: ['M4 11.5a7.5 7 0 0 1 7.5-7h1a7.5 7 0 0 1 0 15H8l-4 3v-4.5a7 7 0 0 1 0-6.5z'],
  rt: ['M3 8.5 6 5.5l3 3', 'M6 5.5v10.5a2.5 2.5 0 0 0 2.5 2.5H13', 'M21 15.5l-3 3-3-3', 'M18 18.5V8a2.5 2.5 0 0 0-2.5-2.5H11'],
  lk: ['M12 20s-7.5-4.6-7.5-10A4.3 4.3 0 0 1 12 7.4 4.3 4.3 0 0 1 19.5 10c0 5.4-7.5 10-7.5 10z'],
  vw: ['M5 20V12M10 20V5M15 20v-9M20 20v-5'],
  bm: ['M6.5 4h11v16L12 16l-5.5 4z'],
  sh: ['M12 15V4M7.5 8.5 12 4l4.5 4.5M5 14v5h14v-5'],
};
function drawIcon(ctx: CanvasRenderingContext2D, d: string[], x: number, y: number, s: number, color: string) {
  ctx.save();
  ctx.translate(x, y); ctx.scale(s / 24, s / 24);
  ctx.strokeStyle = color; ctx.lineWidth = 1.7; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  for (const p of d) ctx.stroke(new Path2D(p));
  ctx.restore();
}
async function drawTweet(canvas: HTMLCanvasElement, paras: Run[][], name: string, st: CardStyle, family: string, scale: number) {
  const ctx = canvas.getContext('2d')!;
  const tw = { ...TW_DEF, ...st.tw };
  const ink = tw.dark ? '#e7e9ea' : '#0f1419', sub = tw.dark ? '#71767b' : '#536471';
  const fs = Math.round(st.size * 1.2);
  const fontOf = (r: Run) => smallFont(r, fontOf0(r));
  const fontOf0 = (r: Run) => `${r.i ? 'italic ' : ''}${r.b ? 'bold ' : ''}${fs}px ${family}`;
  const hs = Math.round(fs * 0.95), cs = Math.round(fs * 0.8);
  const all = paras.map(p => p.map(r => r.t).join('')).join('');
  try {
    await Promise.all([document.fonts.load(`${fs}px ${family}`, all), document.fonts.load(`bold ${hs}px ${family}`, name),
      document.fonts.load(`bold ${fs}px ${family}`, all), document.fonts.load(`italic ${fs}px ${family}`, all)]);
  } catch { /* 기본 글꼴로 */ }
  let av: HTMLImageElement | null = null;
  if (tw.av) { try { av = await loadImg(tw.av); } catch { av = null; } }
  const P = 64, AV = 132, cx = P + AV + 36, cw = W - cx - P;
  const lh = fs * 1.45, headH = hs * 1.4, ic = Math.round(fs * 0.95);
  const lines = paras.map(p => wrap(ctx, p, cw, fontOf));
  const bodyH = lines.reduce((n, l, i) => n + l.length * lh + (i ? lh : 0), 0);
  const bodyTop = P + headH + fs * 0.2;
  const actTop = bodyTop + bodyH + fs * 0.75;
  const H = Math.ceil(Math.max(actTop + ic + P * 0.9, P * 2 + AV));
  const S = Math.max(1, Math.min(scale, Math.sqrt(16_000_000 / (W * H))));
  canvas.width = Math.round(W * S); canvas.height = Math.round(H * S);
  ctx.setTransform(S, 0, 0, S, 0, 0);
  ctx.imageSmoothingEnabled = true;
  ctx.fillStyle = tw.dark ? '#000000' : '#ffffff';
  ctx.fillRect(0, 0, W, H);
  // 프로필 — 사진 또는 색 동그라미 (글씨 없음)
  if (av) { ctx.imageSmoothingQuality = 'high'; drawCover(ctx, av, P, P, AV, AV, AV / 2); }
  else { ctx.fillStyle = tw.avColor; ctx.beginPath(); ctx.arc(P + AV / 2, P + AV / 2, AV / 2, 0, Math.PI * 2); ctx.fill(); }
  // 제목 @아이디 · 시간 — 넘치면 잘라 낸다
  ctx.textBaseline = 'middle';
  ctx.save();
  ctx.beginPath(); ctx.rect(cx, P, cw, headH); ctx.clip();
  const hy = P + headH / 2;
  ctx.font = `bold ${hs}px ${family}`; ctx.fillStyle = ink;
  ctx.fillText(name, cx, hy);
  const nw = ctx.measureText(name).width;
  const meta = [tw.handle.trim() ? `@${tw.handle.trim().replace(/^@+/, '')}` : '', tw.time.trim()].filter(Boolean).join(' · ');
  ctx.font = `${hs}px ${family}`; ctx.fillStyle = sub;
  if (meta) ctx.fillText(meta, cx + nw + hs * 0.35, hy);
  ctx.restore();
  // 본문
  ctx.textBaseline = 'top';
  let y = bodyTop;
  lines.forEach((ls, i) => {
    if (i) y += lh;
    for (const l of ls) { paintLine(ctx, l, cx, y, lh, fs, fontOf, st.hl, ink); y += lh; }
  });
  // 아이콘 줄 — 답글 · 리트윗 · 마음 · 조회수 … 북마크 · 공유
  ctx.textBaseline = 'middle'; ctx.font = `${cs}px ${family}`;
  const step = cw * 0.215;
  (['rp', 'rt', 'lk', 'vw'] as const).forEach((k, i) => {
    const x = cx + i * step;
    drawIcon(ctx, TW_ICONS[k], x, actTop, ic, sub);
    const n = (tw.n[i] ?? '').trim();
    if (n) { ctx.fillStyle = sub; ctx.fillText(n, x + ic + cs * 0.3, actTop + ic / 2 + 1); }
  });
  drawIcon(ctx, TW_ICONS.bm, cx + cw - ic * 2.9, actTop, ic, sub);
  drawIcon(ctx, TW_ICONS.sh, cx + cw - ic, actTop, ic, sub);
}

/* ---------- 새 모양 세 가지 (사용자 확정 시안) — 책 한 페이지 · 가사 카드 · 편지 ----------
   셋 다 높이가 글 길이에 맞춰 늘고 준다. 좌표는 1080px 폭 기준 */
const SERIF = '"Noto Serif KR", "Nanum Myeongjo", serif';
const PEN = '"Nanum Pen Script", cursive';
const CORMORANT = '"Cormorant Garamond", serif';
/** 손글씨 글꼴 — 편지에서만 쓰여 처음 쓸 때 불러온다 */
function ensurePenFont() {
  if (typeof document === 'undefined' || document.getElementById('exc-pen-font')) return;
  const l = document.createElement('link');
  l.id = 'exc-pen-font'; l.rel = 'stylesheet';
  l.href = 'https://fonts.googleapis.com/css2?family=Nanum+Pen+Script&display=swap';
  document.head.appendChild(l);
}
async function loadFonts(specs: string[], text: string) {
  try { await Promise.all(specs.map(f => document.fonts.load(f, text))); } catch { /* 기본 글꼴로 */ }
}
const setLS = (ctx: CanvasRenderingContext2D, px: number) => {
  try { (ctx as CanvasRenderingContext2D & { letterSpacing: string }).letterSpacing = `${px}px`; } catch { /* 무시 */ }
};
/** 캔버스 크기를 정하고 배율을 건다 */
function sizeCanvas(canvas: HTMLCanvasElement, H: number, scale: number) {
  const ctx = canvas.getContext('2d')!;
  const S = Math.max(1, Math.min(scale, Math.sqrt(16_000_000 / (W * H))));
  canvas.width = Math.round(W * S); canvas.height = Math.round(H * S);
  ctx.setTransform(S, 0, 0, S, 0, 0);
  ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = 'high';
  return ctx;
}
/** 문단 첫 줄 들여쓰기 — 전각 공백 하나. 줄 앞 공백은 줄바꿈에서 잘려 나가므로 보이지 않는 글자(ZWJ)를 앞에 둔다 */
const indent = (p: Run[]): Run[] => (p.length ? [{ ...p[0], t: `\u200D\u3000${p[0].t.trimStart()}` }, ...p.slice(1)] : p);

/* 1. 책 한 페이지 — 장 번호 · 제목 · 본문(형광펜) · 가운데 쪽수. 낮(크림) / 밤(남색) */
export interface BookConf { night: boolean; ch: string; page: string }
const BOOK_DEF: BookConf = { night: false, ch: 'Chapter 1', page: '1' };
async function drawBook(canvas: HTMLCanvasElement, paras: Run[][], title: string, st: CardStyle, family: string, scale: number) {
  const cf = { ...BOOK_DEF, ...st.book };
  const fam = st.fontId ? family : SERIF;
  const fs = Math.round(st.size * 1.1), lh = fs * 2.05;
  const fontOf = (r: Run) => smallFont(r, fontOf0(r));
  const fontOf0 = (r: Run) => `${r.i ? 'italic ' : ''}${r.b ? 'bold ' : '500 '}${fs}px ${fam}`;
  const all = paras.map(p => p.map(r => r.t).join('')).join('');
  await loadFonts([`500 ${fs}px ${fam}`, `bold ${fs}px ${fam}`, `bold 44px ${SERIF}`, `italic 500 36px ${CORMORANT}`], all + title + cf.ch);
  const ink = cf.night ? '#e6e1d4' : '#2d2a24', sub = cf.night ? '#8b8676' : '#a0927a';
  const hl = cf.night ? 'rgba(201,163,92,.75)' : st.hl;
  const L = 132, R = 116, T = 118;
  const tmp = canvas.getContext('2d')!;
  const lines = paras.map(p => wrap(tmp, indent(p), W - L - R, fontOf));
  const bodyH = lines.reduce((n, l) => n + l.length * lh, 0) + (lines.length - 1) * fs * 0.15;
  const headH = (cf.ch.trim() ? 56 : 0) + 64 + 96;
  const footH = cf.page.trim() ? 150 : 70;
  const H = Math.ceil(Math.max(W * 0.8, T + headH + bodyH + footH));
  const ctx = sizeCanvas(canvas, H, scale);
  ctx.fillStyle = cf.night ? '#1f2430' : '#f7f2e7'; ctx.fillRect(0, 0, W, H);
  if (!cf.night) {   // 종이 빛 — 오른쪽 위가 살짝 밝게
    const g = ctx.createRadialGradient(W * 0.85, 0, 0, W * 0.85, 0, W * 0.7);
    g.addColorStop(0, 'rgba(255,255,255,.7)'); g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
  }
  // 펼친 책 안쪽 그림자
  const sg = ctx.createLinearGradient(0, 0, 76, 0);
  sg.addColorStop(0, `rgba(0,0,0,${cf.night ? 0.35 : 0.14})`); sg.addColorStop(0.4, `rgba(0,0,0,${cf.night ? 0.1 : 0.035})`); sg.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = sg; ctx.fillRect(0, 0, 76, H);
  ctx.textAlign = 'center'; ctx.textBaseline = 'top';
  let y = T;
  if (cf.ch.trim()) {
    ctx.font = `italic 500 36px ${CORMORANT}`; ctx.fillStyle = sub; setLS(ctx, 9);
    ctx.fillText(cf.ch.trim(), W / 2, y); setLS(ctx, 0); y += 56;
  }
  ctx.font = `bold 44px ${SERIF}`; ctx.fillStyle = ink; setLS(ctx, 2.5);
  ctx.fillText(title, W / 2, y, W - L - R); setLS(ctx, 0); y += 64 + 30;
  ctx.globalAlpha = 0.35; ctx.fillRect(W / 2 - 37, y, 74, 2.5); ctx.globalAlpha = 1;
  y += 66;
  ctx.textAlign = 'left';
  lines.forEach((ls, i) => {
    if (i) y += fs * 0.15;
    for (const l of ls) { paintLine(ctx, l, L, y, lh, fs, fontOf, hl, ink); y += lh; }
  });
  if (cf.page.trim()) {
    ctx.textAlign = 'center'; ctx.font = `30px ${SERIF}`; ctx.fillStyle = sub;
    ctx.fillText(`— ${cf.page.trim()} —`, W / 2, H - 100);
  }
}

/* 2. 가사 카드 — 앨범 사진 · 제목 · 부제 · 가사(굵게 고른 문단만 진하게) · 재생 막대 */
export interface LyricConf { color: string; art: string | null; sub: string; foot: string }
const LYRIC_DEF: LyricConf = { color: '#58744f', art: null, sub: '', foot: 'O.HOME' };
async function drawLyric(canvas: HTMLCanvasElement, paras: Run[][], title: string, st: CardStyle, family: string, scale: number) {
  const cf = { ...LYRIC_DEF, ...st.lyric };
  const fs = Math.round(st.size * 1.55), lh = fs * 1.42;
  const fontOf = (r: Run) => smallFont(r, fontOf0(r));
  const fontOf0 = (r: Run) => `${r.i ? 'italic ' : ''}800 ${fs}px ${family}`;
  const all = paras.map(p => p.map(r => r.t).join('')).join('');
  await loadFonts([`800 ${fs}px ${family}`, `bold 40px ${family}`, `32px ${family}`], all + title + cf.sub + cf.foot);
  let art: HTMLImageElement | null = null;
  if (cf.art) { try { art = await loadImg(cf.art); } catch { art = null; } }
  const P = 68, AR = 132;
  const tmp = canvas.getContext('2d')!;
  const lines = paras.map(p => wrap(tmp, p, W - P * 2, fontOf));
  // 굵게(또는 형광펜) 고른 문단이 있으면 그 문단만 진하게, 나머지는 흐리게
  const marked = paras.map(p => p.some(r => r.b || r.h));
  const anyMark = marked.some(Boolean);
  const gap = fs * 0.5;
  const bodyH = lines.reduce((n, l) => n + l.length * lh, 0) + (lines.length - 1) * gap;
  const H = Math.ceil(P + AR + 76 + bodyH + 70 + 120 + (cf.foot.trim() ? 70 : 0) + P * 0.6);
  const ctx = sizeCanvas(canvas, H, scale);
  // 둥근 카드 + 색 번짐
  const R = 52;
  ctx.save();
  ctx.beginPath(); ctx.roundRect(0, 0, W, H, R); ctx.clip();
  ctx.fillStyle = cf.color; ctx.fillRect(0, 0, W, H);
  const g1 = ctx.createRadialGradient(W * 0.15, 0, 0, W * 0.15, 0, W * 0.75);
  g1.addColorStop(0, mix(cf.color, 255, 0.32)); g1.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = g1; ctx.fillRect(0, 0, W, H);
  const g2 = ctx.createRadialGradient(W, H, 0, W, H, W * 0.8);
  g2.addColorStop(0, mix(cf.color, 0, 0.3)); g2.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = g2; ctx.fillRect(0, 0, W, H);
  // 앨범 사진
  ctx.save(); ctx.shadowColor = 'rgba(0,0,0,.22)'; ctx.shadowBlur = 30; ctx.shadowOffsetY = 10;
  if (art) drawCover(ctx, art, P, P, AR, AR, 20);
  else {
    const ag = ctx.createLinearGradient(P, P, P + AR, P + AR);
    ag.addColorStop(0, '#f3e6c9'); ag.addColorStop(0.6, '#d9c2e8'); ag.addColorStop(1, '#9fbf98');
    ctx.fillStyle = ag; ctx.beginPath(); ctx.roundRect(P, P, AR, AR, 20); ctx.fill();
  }
  ctx.restore();
  ctx.fillStyle = '#fff'; ctx.textBaseline = 'middle';
  const tx = P + AR + 32, tw = W - tx - P;
  ctx.font = `bold 40px ${family}`;
  ctx.fillText(title, tx, P + (cf.sub.trim() ? AR * 0.34 : AR / 2), tw);
  if (cf.sub.trim()) { ctx.globalAlpha = 0.78; ctx.font = `32px ${family}`; ctx.fillText(cf.sub.trim(), tx, P + AR * 0.7, tw); ctx.globalAlpha = 1; }
  // 가사
  ctx.textBaseline = 'top';
  let y = P + AR + 76;
  lines.forEach((ls, i) => {
    if (i) y += gap;
    ctx.globalAlpha = anyMark && !marked[i] ? 0.42 : 1;
    for (const l of ls) {
      let x = P;
      for (const pc of l) { ctx.font = fontOf(pc.r); ctx.fillText(pc.t, x, y + (lh - fs) / 2); x += ctx.measureText(pc.t).width; }
      y += lh;
    }
  });
  ctx.globalAlpha = 1;
  // 재생 막대
  y += 70;
  const bw = W - P * 2, pos = 0.38;
  ctx.fillStyle = 'rgba(255,255,255,.28)'; ctx.beginPath(); ctx.roundRect(P, y, bw, 8, 4); ctx.fill();
  ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.roundRect(P, y, bw * pos, 8, 4); ctx.fill();
  ctx.beginPath(); ctx.arc(P + bw * pos, y + 4, 13, 0, Math.PI * 2); ctx.fill();
  ctx.font = `28px ${family}`; ctx.globalAlpha = 0.7;
  ctx.fillText('1:24', P, y + 30);
  ctx.textAlign = 'right'; ctx.fillText('-2:13', W - P, y + 30); ctx.textAlign = 'left';
  ctx.globalAlpha = 1;
  if (cf.foot.trim()) {
    const fy = y + 120;
    ctx.textBaseline = 'middle'; ctx.globalAlpha = 0.88;
    ctx.font = `bold 31px ${family}`; setLS(ctx, 2);
    ctx.fillText(cf.foot.trim(), P, fy); setLS(ctx, 0);
    // 음표
    ctx.save(); ctx.translate(W - P - 44, fy - 22); ctx.scale(44 / 24, 44 / 24);
    ctx.strokeStyle = '#fff'; ctx.lineWidth = 2; ctx.lineCap = 'round';
    ctx.stroke(new Path2D('M9 18V5l12-2v13')); ctx.beginPath(); ctx.arc(6, 18, 3, 0, Math.PI * 2); ctx.stroke();
    ctx.beginPath(); ctx.arc(18, 16, 3, 0, Math.PI * 2); ctx.stroke();
    ctx.restore(); ctx.globalAlpha = 1;
  }
  ctx.restore();
}

/* 3. 편지 — 항공우편 테두리 · 우표 · 물결 소인 · To · 줄 편지지 · 손글씨 서명 · (선택) 봉랍 */
export interface LetterConf { paper: 'cream' | 'blue'; to: string; from: string; date: string; seal: string }
const LETTER_DEF: LetterConf = { paper: 'cream', to: '', from: '', date: '', seal: '' };
const STAMP_ART = {
  cream: 'M12 21s-7-4.4-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 11c0 5.6-7 10-7 10Z',
  blue: 'M12 3v18M5 8c3 0 4 2 7 2s4-2 7-2M5 14c3 0 4 2 7 2s4-2 7-2',
};
async function drawLetter(canvas: HTMLCanvasElement, paras: Run[][], title: string, st: CardStyle, family: string, scale: number) {
  ensurePenFont();
  const cf = { ...LETTER_DEF, ...st.letter };
  const blue = cf.paper === 'blue';
  const fam = st.fontId ? family : SERIF;
  const fs = Math.round(st.size * 1.05), lh = Math.round(fs * 2.3);
  const fontOf = (r: Run) => smallFont(r, fontOf0(r));
  const fontOf0 = (r: Run) => `${r.i ? 'italic ' : ''}${r.b ? 'bold ' : '500 '}${fs}px ${fam}`;
  const all = paras.map(p => p.map(r => r.t).join('')).join('');
  await loadFonts([`500 ${fs}px ${fam}`, `bold ${fs}px ${fam}`, `66px ${PEN}`, `36px ${SERIF}`], all + cf.to + cf.from + '가나다To.');
  const ink = blue ? '#2c3446' : '#3a332a', sub = blue ? '#7581a0' : '#8b7d68';
  const rule = blue ? 'rgba(110,130,180,.25)' : 'rgba(150,130,100,.24)';
  const L = 96, R = 96, top = 300;
  const tmp = canvas.getContext('2d')!;
  const lines = paras.map(p => wrap(tmp, p, W - L - R, fontOf));
  const nLines = lines.reduce((n, l) => n + l.length, 0);
  const bodyH = nLines * lh;
  const signH = cf.from.trim() ? 110 : 30;
  const H = Math.ceil(Math.max(W * 0.75, top + bodyH + signH + 130));
  const ctx = sizeCanvas(canvas, H, scale);
  ctx.fillStyle = blue ? '#f3f5fa' : '#fbf7ee'; ctx.fillRect(0, 0, W, H);
  // 항공우편 줄무늬
  ctx.save(); ctx.beginPath(); ctx.rect(0, 0, W, 22); ctx.clip();
  for (let x = -40, i = 0; x < W + 40; x += 51, i++) {
    ctx.fillStyle = i % 2 ? '#3f5f9a' : '#c6544f';
    ctx.beginPath(); ctx.moveTo(x, 22); ctx.lineTo(x + 28, 22); ctx.lineTo(x + 50, 0); ctx.lineTo(x + 22, 0); ctx.closePath(); ctx.fill();
  }
  ctx.restore();
  // 우표 (톱니 + 그림)
  ctx.save();
  ctx.translate(W - 80 - 82, 70 + 100); ctx.rotate(5 * Math.PI / 180);
  ctx.shadowColor = 'rgba(0,0,0,.22)'; ctx.shadowBlur = 8; ctx.shadowOffsetY = 3;
  ctx.fillStyle = '#fff'; ctx.fillRect(-82, -100, 164, 200);
  ctx.shadowBlur = 0; ctx.shadowOffsetY = 0;
  ctx.globalCompositeOperation = 'destination-out';
  for (let x = -82; x <= 82; x += 16) { ctx.beginPath(); ctx.arc(x, -100, 6, 0, Math.PI * 2); ctx.arc(x, 100, 6, 0, Math.PI * 2); ctx.fill(); }
  for (let yy = -100; yy <= 100; yy += 16) { ctx.beginPath(); ctx.arc(-82, yy, 6, 0, Math.PI * 2); ctx.arc(82, yy, 6, 0, Math.PI * 2); ctx.fill(); }
  ctx.globalCompositeOperation = 'source-over';
  const sg = ctx.createLinearGradient(0, -86, 0, 86);
  sg.addColorStop(0, blue ? '#c8d6ee' : '#e9d8c7'); sg.addColorStop(1, blue ? '#8ea3cc' : '#c9a3a8');
  ctx.fillStyle = sg; ctx.fillRect(-68, -86, 136, 172);
  ctx.strokeStyle = '#fff'; ctx.lineWidth = 5; ctx.strokeRect(-66, -84, 132, 168);
  ctx.translate(-40, -40); ctx.scale(80 / 24, 80 / 24);
  ctx.strokeStyle = '#fff'; ctx.lineWidth = 1.6; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  ctx.stroke(new Path2D(STAMP_ART[cf.paper]));
  ctx.restore();
  // 물결 소인
  ctx.save();
  ctx.translate(W - 80 - 165 - 120, 150); ctx.rotate(-8 * Math.PI / 180);
  ctx.strokeStyle = 'rgba(90,78,120,.5)'; ctx.lineWidth = 3;
  ctx.beginPath(); ctx.arc(80, 0, 62, 0, Math.PI * 2); ctx.stroke();
  ctx.setLineDash([6, 7]); ctx.beginPath(); ctx.arc(80, 0, 48, 0, Math.PI * 2); ctx.stroke(); ctx.setLineDash([]);
  for (const dy of [-28, 0, 28]) {
    ctx.beginPath(); ctx.moveTo(-120, dy);
    for (let k = 0; k < 4; k++) ctx.quadraticCurveTo(-120 + k * 28 + 14, dy - 11, -120 + (k + 1) * 28, dy);
    ctx.stroke();
  }
  if (cf.date.trim()) {
    ctx.fillStyle = 'rgba(90,78,120,.6)'; ctx.font = `20px ${MONO}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    // 소인에는 월.일만 — 「2026. 11. 08」 → 11.08
    const md = cf.date.match(/(\d{1,2})\D+(\d{1,2})\D*$/);
    ctx.fillText(md ? `${md[1].padStart(2, '0')}.${md[2].padStart(2, '0')}` : cf.date.trim().slice(0, 5), 80, 0);
  }
  ctx.restore();
  // To.
  ctx.textBaseline = 'alphabetic'; ctx.textAlign = 'left';
  ctx.fillStyle = sub; ctx.font = `36px ${SERIF}`;
  ctx.fillText('To.', L, 196);
  if (cf.to.trim()) { ctx.fillStyle = ink; ctx.font = `66px ${PEN}`; ctx.fillText(cf.to.trim(), L + 76, 200, W - L - 480); }
  // 본문 + 줄
  ctx.textBaseline = 'top';
  let y = top;
  for (const ls of lines) for (const l of ls) {
    ctx.fillStyle = rule; ctx.fillRect(L, y + lh - 3, W - L - R, 2.5);
    paintLine(ctx, l, L, y, lh, fs, fontOf, st.hl, ink);
    y += lh;
  }
  // 서명 · 봉랍
  if (cf.from.trim()) {
    ctx.textBaseline = 'middle'; ctx.textAlign = 'right';
    ctx.fillStyle = blue ? '#2c3e7a' : '#4a5a8a'; ctx.font = `72px ${PEN}`;
    ctx.fillText(`— ${cf.from.trim()}`, W - R, y + 62);
    ctx.textAlign = 'left';
  }
  if (cf.seal.trim()) {
    const cx = L + 66, cy = y + 62;
    ctx.save(); ctx.shadowColor = 'rgba(0,0,0,.25)'; ctx.shadowBlur = 10; ctx.shadowOffsetY = 4;
    const rg = ctx.createRadialGradient(cx - 18, cy - 20, 4, cx, cy, 66);
    rg.addColorStop(0, '#d86a64'); rg.addColorStop(1, '#9e3a37');
    ctx.fillStyle = rg; ctx.beginPath(); ctx.arc(cx, cy, 64, 0, Math.PI * 2); ctx.fill();
    ctx.restore();
    ctx.strokeStyle = 'rgba(0,0,0,.1)'; ctx.lineWidth = 10; ctx.beginPath(); ctx.arc(cx, cy, 57, 0, Math.PI * 2); ctx.stroke();
    ctx.fillStyle = '#f3c9c2'; ctx.font = `bold 46px ${CORMORANT}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText(cf.seal.trim().slice(0, 2), cx, cy + 2);
    ctx.textAlign = 'left';
  }
  // 아래 — 글 제목 · 날짜
  ctx.textBaseline = 'alphabetic'; ctx.font = `28px ${SERIF}`; ctx.fillStyle = blue ? '#8a93ab' : '#a3957f';
  setLS(ctx, 2);
  ctx.fillText(title, cf.seal.trim() ? L + 160 : L, H - 64, W / 2);
  if (cf.date.trim()) { ctx.textAlign = 'right'; ctx.fillText(cf.date.trim(), W - R, H - 64); ctx.textAlign = 'left'; }
  setLS(ctx, 0);
}

/* 6. 교신 기록 (사용자 확정 시안 — 우주선 단말기) — 초록 / 호박색.
   앞뒤가 따옴표인 문단만 대사로 보고, 따옴표를 떼고 앞에 > 를 붙인다. 지문은 표시 없이 조금 흐리게.
   위아래 작은 글씨(신호 수신 · 시각 · 채널 줄 · SIGNAL)는 고칠 수 있고, 비우면 숨긴다 */
export interface CommConf { amber: boolean; tone?: 'green' | 'amber' | 'blue'; tl: string; tr: string; sub: string; sig: string; bars: number }
const COMM_DEF: CommConf = { amber: false, tl: 'TRANSMISSION RECEIVED', tr: 'SOL 214 · 03:17', sub: 'CH 07   FREQ 142.8 MHZ   DELAY 4.2s', sig: 'SIGNAL', bars: 3 };
const PLEX = `"IBM Plex Mono", ${MONO}`;
function ensureMonoFont() {
  if (typeof document === 'undefined' || document.getElementById('exc-mono-font')) return;
  const l = document.createElement('link');
  l.id = 'exc-mono-font'; l.rel = 'stylesheet';
  l.href = 'https://fonts.googleapis.com/css2?family=IBM+Plex+Mono:wght@400;600&display=swap';
  document.head.appendChild(l);
}
/* 저지 — 미식축구 하이틴 (사용자 확정 시안 C-1 홈 유니폼)
   남색 바탕 · 원단 점무늬 · 두 겹 테두리 등번호 · 팀 이름(바시티 글꼴) · 금색 세로선 본문 · 흰·금 줄무늬 · 날짜 / 포지션·번호 */
export interface JerseyConf { team: string; num: string; pos: string; date?: string }
const JERSEY_DEF: JerseyConf = { team: 'SCU PANTHERS', num: '04', pos: 'WR' };
const VARSITY = 'Graduate, "Georgia", serif', OSWALD = 'Oswald, Impact, "Arial Narrow", sans-serif';
const J = { gold: '#c9a24a', ink: '#f1f5ff', sub: '#a9bce0', white: '#eef2fb' };
/** 글꼴 스타일시트를 붙이고 다 읽힐 때까지 기다린다 — 읽히기 전에 그리면 다른 글꼴로 나온다 */
let jerseyCss: Promise<void> | null = null;
function ensureJerseyFont() {
  if (typeof document === 'undefined') return Promise.resolve();
  if (!jerseyCss) jerseyCss = new Promise<void>(res => {
    const l = document.createElement('link');
    l.id = 'exc-jersey-font'; l.rel = 'stylesheet';
    l.href = 'https://fonts.googleapis.com/css2?family=Graduate&family=Oswald:wght@500;700&display=swap';
    l.onload = () => res(); l.onerror = () => res();
    setTimeout(res, 4000);
    document.head.appendChild(l);
  });
  return jerseyCss;
}
const todayDot = () => { const d = new Date(); return `${d.getFullYear()}.${String(d.getMonth() + 1).padStart(2, '0')}.${String(d.getDate()).padStart(2, '0')} (${'일월화수목금토'[d.getDay()]})`; };
/** 출처 줄(「— 「제목」 · 저자」)에서 저자만 */
const authorOf = (src: string, title: string) => src.replace(/^\s*[—–-]\s*/, '').split(' · ').map(x => x.trim())
  .filter(x => x && x !== `「${title}」` && x !== title).join(' · ').replace(/[「」]/g, '');
async function drawJersey(canvas: HTMLCanvasElement, paras: Run[][], title: string, author: string, st: CardStyle, family: string, scale: number) {
  const cf = { ...JERSEY_DEF, ...st.jersey };
  await ensureJerseyFont();
  const team = cf.team.trim(), num = cf.num.trim(), pos = cf.pos.trim();
  const date = (cf.date ?? todayDot()).trim();
  const right = [pos, num && `NO.${num}`].filter(Boolean).join(' · ');
  const fs = Math.round(st.size * 0.9), lh = fs * 1.8, gap = fs * 0.8;
  const fontOf = (r: Run) => smallFont(r, fontOf0(r));
  const fontOf0 = (r: Run) => `${r.i ? 'italic ' : ''}${r.b ? 'bold ' : ''}${fs}px ${family}`;
  const all = paras.map(p => p.map(r => r.t).join('')).join('') + title + author;
  await loadFonts([`${fs}px ${family}`, `bold ${fs}px ${family}`, `800 84px ${family}`, `26px ${family}`,
    `30px ${VARSITY}`, `660px ${VARSITY}`, `500 24px ${OSWALD}`], all + team + num + right + date);
  const L = 76, BX = L + 40, TW = W - BX - L;   // 오른쪽 여백 = 왼쪽 끝~금색 선 (사용자 요청)
  const tmp = canvas.getContext('2d')!;
  const lines = paras.map(p => wrap(tmp, p, TW, fontOf));
  // 머리 — 팀 · 제목 · 저자
  let hy = 80;
  const teamY = hy; if (team) hy += 60;
  const titleY = hy + 20; if (title) hy += 20 + 100;
  const authY = hy; if (author) hy += 44;
  const bodyTop = hy + 56;
  const bodyH = lines.reduce((n, ls) => n + ls.length * lh, 0) + Math.max(0, lines.length - 1) * gap;
  const H = Math.ceil(Math.max(1350, bodyTop + bodyH + 320));
  const ctx = sizeCanvas(canvas, H, scale);
  // 바탕 — 오른쪽 위가 밝은 남색
  let g = ctx.createRadialGradient(W * 0.85, H * 0.05, 0, W * 0.85, H * 0.05, Math.max(W, H) * 1.1);
  g.addColorStop(0, '#35599c'); g.addColorStop(0.5, '#1f3b6d'); g.addColorStop(1, '#142849');
  ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
  // 원단 점무늬
  const tile = document.createElement('canvas'); tile.width = tile.height = 14;
  const tc = tile.getContext('2d')!; tc.fillStyle = 'rgba(255,255,255,.05)'; tc.beginPath(); tc.arc(7, 7, 2.2, 0, Math.PI * 2); tc.fill();
  const pat = ctx.createPattern(tile, 'repeat'); if (pat) { ctx.fillStyle = pat; ctx.fillRect(0, 0, W, H); }
  ctx.textBaseline = 'top';
  // 등번호 — 금색 그림자 · 두 겹 테두리 (흐리게)
  if (num) {
    ctx.save();
    ctx.globalAlpha = 0.45; ctx.font = `660px ${VARSITY}`; ctx.textAlign = 'right'; ctx.lineJoin = 'miter';
    const nx = W + 36, ny = 300;
    ctx.strokeStyle = 'rgba(201,162,74,.9)'; ctx.lineWidth = 10; ctx.strokeText(num, nx + 12, ny + 12);
    ctx.fillStyle = 'rgba(255,255,255,.04)'; ctx.fillText(num, nx, ny);
    ctx.strokeStyle = 'rgba(255,255,255,.35)'; ctx.lineWidth = 10; ctx.strokeText(num, nx, ny);
    ctx.strokeStyle = 'rgba(255,255,255,.18)'; ctx.lineWidth = 3; ctx.strokeText(num, nx - 7, ny - 7);
    ctx.restore();
  }
  // 팀 이름 + 금색 선
  if (team) {
    ctx.font = `30px ${VARSITY}`; setLS(ctx, 3.6); ctx.fillStyle = J.gold;
    ctx.fillText(team, L, teamY);
    const tw = ctx.measureText(team).width; setLS(ctx, 0);
    if (L + tw + 24 < W - L) { ctx.globalAlpha = 0.4; ctx.fillRect(L + tw + 24, teamY + 16, W - L - (L + tw + 24), 2); ctx.globalAlpha = 1; }
  }
  if (title) { ctx.font = `800 84px ${family}`; ctx.fillStyle = J.ink; ctx.fillText(title, L, titleY, W - L * 2); }
  if (author) { ctx.font = `26px ${family}`; ctx.fillStyle = J.sub; ctx.fillText(author, L, authY, W - L * 2); }
  // 본문 — 왼쪽 금색 세로선
  ctx.fillStyle = J.gold; ctx.fillRect(L, bodyTop - 2, 4, bodyH + 4);
  let y = bodyTop;
  lines.forEach((ls, i) => {
    if (i) y += gap;
    for (const l of ls) { paintLine(ctx, l, BX, y, lh, fs, fontOf, st.hl, J.ink); y += lh; }
  });
  // 소매 줄무늬 — 흰 · 금 · 흰
  const sy = H - 228;
  ctx.fillStyle = J.white; ctx.fillRect(0, sy, W, 14); ctx.fillRect(0, sy + 46, W, 14);
  ctx.fillStyle = J.gold; ctx.fillRect(0, sy + 22, W, 16);
  // 아래 — 날짜 / 포지션 · 번호
  ctx.textBaseline = 'middle';
  if (date) { ctx.font = `24px ${family}`; ctx.fillStyle = J.sub; ctx.fillText(date, L, H - 78); }
  if (right) {
    ctx.font = `500 24px ${OSWALD}`; setLS(ctx, 6); ctx.fillStyle = J.gold; ctx.textAlign = 'right';
    ctx.fillText(right, W - L + 6, H - 78); ctx.textAlign = 'left'; setLS(ctx, 0);
  }
  ctx.textBaseline = 'top';
}

async function drawComm(canvas: HTMLCanvasElement, paras: Run[][], src: string, st: CardStyle, family: string, scale: number) {
  const cf = { ...COMM_DEF, ...st.comm };
  ensureMonoFont();
  // 색 — 초록 / 호박색 / 푸른색 (예전 저장분은 amber 하나로 들고 있다)
  const tone = cf.tone ?? (cf.amber ? 'amber' : 'green');
  const pal = tone === 'amber'
    ? { bg: '#0a0703', c: '#ffbf5e', rgb: '255,191,94', ink: '#ffeccc', nar: 'rgba(255,236,204,.78)' }
    : tone === 'blue'
      ? { bg: '#03060d', c: '#7cc4ff', rgb: '124,196,255', ink: '#dcefff', nar: 'rgba(220,239,255,.78)' }
      : { bg: '#04080a', c: '#7ef0b4', rgb: '126,240,180', ink: '#dcfbe9', nar: 'rgba(220,251,233,.78)' };
  const dim = `rgba(${pal.rgb},.5)`;
  const fs = Math.round(st.size * 0.88), lh = fs * 1.85, gap = fs * 0.55;
  const fontOf = (r: Run) => smallFont(r, fontOf0(r));
  const fontOf0 = (r: Run) => `${r.i ? 'italic ' : ''}${r.b ? 'bold ' : ''}${fs}px ${family}`;
  const all = paras.map(p => p.map(r => r.t).join('')).join('') + src;
  await loadFonts([`${fs}px ${family}`, `bold ${fs}px ${family}`, `400 18px ${PLEX}`, `600 ${fs}px ${PLEX}`, `20px ${family}`],
    all + cf.tl + cf.tr + cf.sub + cf.sig + '>');
  const L = 72, R = 72, IND = Math.round(fs * 1.4);
  const tmp = canvas.getContext('2d')!;
  const blocks = paras.map(p => {
    const say = isQuote(p.map(r => r.t).join(''));
    const runs = say ? stripQuotes(p) : p;
    return { say, lines: wrap(tmp, runs, W - L - R - (say ? IND : 0), fontOf) };
  });
  const headH = (cf.tl.trim() || cf.tr.trim() ? 26 : 0) + (cf.sub.trim() ? 30 : 0);
  const T = 66, bodyTop = T + headH + (headH ? 66 : 20);
  const bodyH = blocks.reduce((n, b) => n + b.lines.length * lh, 0) + Math.max(0, blocks.length - 1) * gap;
  const footH = 48 + 24 + 22 + 70;
  const H = Math.ceil(Math.max(W * 0.62, bodyTop + bodyH + footH));
  const ctx = sizeCanvas(canvas, H, scale);
  // 화면 — 바탕 · 가운데 빛 · 가장자리 어둡게
  ctx.fillStyle = pal.bg; ctx.fillRect(0, 0, W, H);
  let g = ctx.createRadialGradient(W / 2, H * 0.4, 0, W / 2, H * 0.4, Math.max(W, H) * 0.6);
  g.addColorStop(0, `rgba(${pal.rgb},.11)`); g.addColorStop(1, `rgba(${pal.rgb},0)`);
  ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
  ctx.textBaseline = 'top';
  let y = T;
  // 위 — 신호 수신 · 시각
  ctx.font = `400 18px ${PLEX}`; setLS(ctx, 3.6);
  if (cf.tl.trim()) {
    ctx.save(); ctx.shadowColor = pal.c; ctx.shadowBlur = 10; ctx.fillStyle = pal.c;
    ctx.beginPath(); ctx.arc(L + 6, y + 9, 5.5, 0, Math.PI * 2); ctx.fill(); ctx.restore();
    ctx.fillStyle = pal.c; ctx.fillText(cf.tl.trim(), L + 24, y);
  }
  if (cf.tr.trim()) { ctx.fillStyle = pal.c; ctx.textAlign = 'right'; ctx.fillText(cf.tr.trim(), W - R + 3.6, y); ctx.textAlign = 'left'; }
  if (cf.tl.trim() || cf.tr.trim()) y += 26;
  if (cf.sub.trim()) { ctx.font = `400 16px ${PLEX}`; setLS(ctx, 2.6); ctx.fillStyle = dim; ctx.fillText(cf.sub.trim(), L, y + 12); y += 30; }
  setLS(ctx, 0);
  if (headH) {
    y += 30;
    const lg = ctx.createLinearGradient(L, 0, W - R, 0);
    lg.addColorStop(0, dim); lg.addColorStop(1, `rgba(${pal.rgb},0)`);
    ctx.fillStyle = lg; ctx.fillRect(L, y, W - L - R, 1.5);
  }
  // 본문 — 글자에 은은한 빛
  y = bodyTop;
  let endX = L, endY = y;
  ctx.shadowColor = `rgba(${pal.rgb},.38)`; ctx.shadowBlur = 14;
  blocks.forEach((b, i) => {
    if (i) y += gap;
    if (b.say) {
      ctx.font = `600 ${fs}px ${PLEX}`; ctx.fillStyle = pal.c;
      ctx.fillText('>', L, y + (lh - fs) / 2);
    }
    const x0 = b.say ? L + IND : L;
    for (const l of b.lines) {
      paintLine(ctx, l, x0, y, lh, fs, fontOf, `rgba(${pal.rgb},.55)`, b.say ? pal.ink : pal.nar);
      let w = 0;
      for (const pc of l) { ctx.font = fontOf(pc.r); w += ctx.measureText(pc.t).width; }
      endX = x0 + w; endY = y;
      y += lh;
    }
  });
  // 깜빡이는 커서 자리 — 마지막 글자 뒤
  ctx.shadowColor = pal.c; ctx.shadowBlur = 10; ctx.fillStyle = pal.c;
  ctx.fillRect(Math.min(endX + 8, W - R - fs * 0.5), endY + (lh - fs) / 2 + fs * 0.06, fs * 0.5, fs * 1.0);
  ctx.shadowBlur = 0;
  // 아래 — 점선 · 출처 · 신호 막대
  y = H - 70 - 22 - 24;
  ctx.fillStyle = `rgba(${pal.rgb},.3)`;
  for (let x = L; x < W - R; x += 7) ctx.fillRect(x, y, 3.5, 1.4);
  y += 24;
  let sx = L;
  if (src) {
    ctx.font = `400 17px ${PLEX}`; setLS(ctx, 2.6); ctx.fillStyle = dim; ctx.fillText('SRC', sx, y + 2);
    sx += ctx.measureText('SRC').width + 18; setLS(ctx, 1.2);
    ctx.font = `20px ${family}`; ctx.fillStyle = pal.c; ctx.fillText(src, sx, y, W - R - sx - 220);
  }
  let rx = W - R;
  const bars = Math.max(0, Math.min(4, cf.bars));
  if (cf.sig.trim() || bars) {
    for (let k = 3; k >= 0; k--) {
      const h = 7 + k * 4.5;
      ctx.fillStyle = k < bars ? pal.c : `rgba(${pal.rgb},.25)`;
      ctx.fillRect(rx - 5.5, y + 20 - h, 5.5, h);
      rx -= 9.5;
    }
    if (cf.sig.trim()) {
      ctx.font = `400 17px ${PLEX}`; setLS(ctx, 2.6); ctx.fillStyle = dim; ctx.textAlign = 'right';
      ctx.fillText(cf.sig.trim(), rx - 8, y + 2); ctx.textAlign = 'left';
    }
  }
  setLS(ctx, 0);
  // 모서리 꺾쇠
  ctx.strokeStyle = dim; ctx.lineWidth = 2;
  const C = 30, K = 31;
  for (const [cx, cy, dx, dy] of [[C, C, 1, 1], [W - C, C, -1, 1], [C, H - C, 1, -1], [W - C, H - C, -1, -1]]) {
    ctx.beginPath(); ctx.moveTo(cx, cy + dy * K); ctx.lineTo(cx, cy); ctx.lineTo(cx + dx * K, cy); ctx.stroke();
  }
  // 주사선 · 가장자리 어둡게
  ctx.fillStyle = 'rgba(0,0,0,.3)';
  for (let yy = 0; yy < H; yy += 5) ctx.fillRect(0, yy + 3.6, W, 1.4);
  g = ctx.createRadialGradient(W / 2, H / 2, Math.min(W, H) * 0.35, W / 2, H / 2, Math.hypot(W, H) * 0.56);
  g.addColorStop(0, 'rgba(0,0,0,0)'); g.addColorStop(1, 'rgba(0,0,0,.72)');
  ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
}

/* ---------- 아스키 그림 배경 (사용자 요청) ----------
   올린 사진에서 바탕을 지우고(가장자리에서부터 비슷한 색을 번져 가며 지운다 · 투명 PNG는 투명한 곳이 바탕),
   남은 인물만 밝기에 따라 글자(@%#*+=-:.)로 바꿔 흰 바탕에 그린다 */
export interface AsciiConf { img: string | null; cols: number; cut: number; ink: number; pos: 'l' | 'c' | 'r' }
const ASCII_DEF: AsciiConf = { img: null, cols: 110, cut: 22, ink: 55, pos: 'c' };
const RAMP = '@%#*+=-:.';
const CELL_AR = 0.55;   // 고정폭 글자 한 칸의 가로/세로
const asciiCache = new Map<string, { rows: string[]; cols: number }>();
function asciiRows(im: HTMLImageElement, src: string, cols: number, cut: number) {
  const key = `${src.length}:${src.slice(-48)}|${cols}|${cut}`;
  const hit = asciiCache.get(key);
  if (hit) return hit;
  // 칸마다 2×2 표본 — 바탕 지우기는 표본 단위로, 글자는 칸 단위로
  const rowsN = Math.max(1, Math.round(cols * (im.height / im.width) * CELL_AR));
  const gw = cols * 2, gh = rowsN * 2;
  const c = document.createElement('canvas');
  c.width = gw; c.height = gh;
  const cx = c.getContext('2d', { willReadFrequently: true })!;
  cx.imageSmoothingQuality = 'high';
  cx.drawImage(im, 0, 0, gw, gh);
  const d = cx.getImageData(0, 0, gw, gh).data;
  const N = gw * gh;
  const bg = new Uint8Array(N);
  const dist = (a: number, b: number) => {
    const i = a * 4, j = b * 4;
    return Math.hypot(d[i] - d[j], d[i + 1] - d[j + 1], d[i + 2] - d[j + 2]);
  };
  // 투명한 곳은 늘 바탕
  for (let k = 0; k < N; k++) if (d[k * 4 + 3] < 40) bg[k] = 1;
  if (cut > 0) {
    // 가장자리에서 출발해 이웃과 색이 비슷하면 바탕으로 번진다 (그라데이션 바탕도 따라간다)
    const tol = cut * 1.6;
    // 바탕 색 = 가장자리에서 가장 흔한 색 — 가장자리에 걸친 인물(어깨 등)에서는 출발하지 않는다
    const edge: number[] = [];
    for (let x = 0; x < gw; x++) edge.push(x, (gh - 1) * gw + x);
    for (let y = 1; y < gh - 1; y++) edge.push(y * gw, y * gw + gw - 1);
    const bins = new Map<number, number[]>();
    for (const k of edge) {
      const i = k * 4;
      const q = ((d[i] >> 5) << 6) | ((d[i + 1] >> 5) << 3) | (d[i + 2] >> 5);
      const a = bins.get(q); if (a) a.push(k); else bins.set(q, [k]);
    }
    const ref = [...bins.values()].sort((a, b) => b.length - a.length)[0]?.[0] ?? 0;
    const stack = edge.filter(k => d[k * 4 + 3] < 40 || dist(k, ref) < tol * 2.2);
    for (const k of stack) bg[k] = 1;
    while (stack.length) {
      const k = stack.pop()!;
      const x = k % gw, y = (k / gw) | 0;
      const nb = [x > 0 ? k - 1 : -1, x < gw - 1 ? k + 1 : -1, y > 0 ? k - gw : -1, y < gh - 1 ? k + gw : -1];
      for (const n of nb) {
        if (n < 0 || bg[n]) continue;
        if (d[n * 4 + 3] < 40 || dist(n, k) < tol) { bg[n] = 1; stack.push(n); }
      }
    }
  }
  // 칸 단위 — 바탕이 절반 넘으면 빈칸, 아니면 밝기
  const lum: number[] = new Array(cols * rowsN).fill(-1);
  let lo = 1, hi = 0;
  for (let r = 0; r < rowsN; r++) for (let q = 0; q < cols; q++) {
    let n = 0, sum = 0;
    for (const [dx, dy] of [[0, 0], [1, 0], [0, 1], [1, 1]]) {
      const k = (r * 2 + dy) * gw + q * 2 + dx;
      if (bg[k]) continue;
      const i = k * 4;
      sum += (0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2]) / 255; n++;
    }
    if (n < 2) continue;
    const v = sum / n;
    lum[r * cols + q] = v; lo = Math.min(lo, v); hi = Math.max(hi, v);
  }
  // 대비를 넓혀 어두운 곳은 빽빽하게, 밝은 곳은 성기게
  const span = Math.max(0.15, hi - lo);
  const rows: string[] = [];
  for (let r = 0; r < rowsN; r++) {
    let line = '';
    for (let q = 0; q < cols; q++) {
      const v = lum[r * cols + q];
      line += v < 0 ? ' ' : RAMP[Math.min(RAMP.length - 1, Math.floor(((v - lo) / span) * RAMP.length))];
    }
    rows.push(line);
  }
  const out = { rows, cols };
  if (asciiCache.size > 12) asciiCache.clear();
  asciiCache.set(key, out);
  return out;
}
async function drawAscii(ctx: CanvasRenderingContext2D, H: number, cf: AsciiConf) {
  ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, W, H);
  if (!cf.img) return;
  let im: HTMLImageElement;
  try { im = await loadImg(cf.img); } catch { return; }
  const { rows, cols } = asciiRows(im, cf.img, cf.cols, cf.cut);
  // 그림 크기 — 캔버스 안에 통째로(contain), 가로는 왼쪽·가운데·오른쪽
  const ar = (cols * CELL_AR) / rows.length;   // 그림 가로/세로
  let gh = H, gw = gh * ar;
  if (gw > W) { gw = W; gh = gw / ar; }
  const cw = gw / cols, ch = gh / rows.length;
  const x0 = cf.pos === 'l' ? 0 : cf.pos === 'r' ? W - gw : (W - gw) / 2;
  const y0 = H - gh;   // 아래에 붙인다 — 인물 사진은 보통 아래가 잘려 있다
  ctx.save();
  ctx.font = `100px ${MONO}`;
  const adv = ctx.measureText('M').width / 100;
  ctx.font = `${ch * 1.02}px ${MONO}`;
  const sx = cw / (adv * ch * 1.02);   // 글자 폭을 칸 폭에 맞춘다
  ctx.fillStyle = `rgba(30,32,36,${Math.max(0.08, Math.min(1, cf.ink / 100))})`;
  ctx.textBaseline = 'top';
  rows.forEach((line, r) => {
    if (!line.trim()) return;
    ctx.save();
    ctx.translate(x0, y0 + r * ch);
    ctx.scale(sx, 1);
    ctx.fillText(line, 0, 0);
    ctx.restore();
  });
  ctx.restore();
}

/** 카드를 캔버스에 그린다 — 높이는 글 길이에 맞추되 정사각형보다 작아지지 않게.
 *  scale: 실제 픽셀 배율 — 미리보기는 1, 저장은 2(고화질, 사용자 요청). 좌표는 전부 1배 기준으로 쓰고 변환으로 키운다 */
async function draw(canvas: HTMLCanvasElement, paras0: Run[][], source: string, st: CardStyle, family: string, scale = 1, talk: (Talk | undefined)[] = [], title = '', notes: AnnNote[] = []) {
  // 주석은 카드 모양에서 보인다 — 다른 모양에는 주석 표시 없이 원래 글만
  const plainParas = (ps: Run[][]) => ps.map(p => merge(p.filter(x => !x.s).map(({ n: _n, ...x }) => x)));
  let paras = paras0;
  if (st.kind && st.kind !== 'card') paras = plainParas(paras0);
  if (st.kind === 'tweet') return drawTweet(canvas, paras, title || source, st, family, scale);
  if (st.kind === 'book') return drawBook(canvas, paras, title || source, st, family, scale);
  if (st.kind === 'lyric') return drawLyric(canvas, paras, title || source, st, family, scale);
  if (st.kind === 'letter') return drawLetter(canvas, paras, title || source, st, family, scale);
  // 교신 기록 — 출처 줄은 「— 「제목」 · 저자」에서 꾸밈 기호를 떼고
  if (st.kind === 'jersey') return drawJersey(canvas, paras, title, authorOf(source, title), st, family, scale);
  if (st.kind === 'comm') return drawComm(canvas, paras, source.replace(/^\s*[—–-]\s*/, '').replace(/[「」]/g, '').trim() || title, st, family, scale);
  const ctx = canvas.getContext('2d')!;
  const hud = st.deco === 'hud';
  const asc = st.deco === 'ascii';
  const font = `${st.size}px ${family}`;
  // 주석 — 보이는 곳이 「숨기기」거나 이 장에 주석이 없으면 원래 글만
  const ann = { ...ANN_DEF, ...st.ann };
  const noteOn = ann.mode !== 'off' && notes.length > 0;
  const noById = new Map(notes.map(n => [n.id, n] as const));
  const book = ann.foot !== 'circle';
  const colorOf = (id: string) => (ann.mode === 'foot' ? noById.get(id)?.color ?? ann.color : ann.color);
  const nc = noteOn ? colorOf : undefined;
  if (!noteOn) paras = plainParas(paras0);
  else if (ann.mode === 'foot') {
    // 각주처럼 — 밑줄 친 구간이 끝나는 자리에 번호를 붙인다
    paras = paras0.map(p => {
      const out: Run[] = [];
      p.forEach((x, k) => {
        out.push(x);
        const nx = p[k + 1];
        if (x.n && (!nx || nx.n !== x.n) && noById.has(x.n)) out.push({ t: book ? String(noById.get(x.n)!.no) : circled(noById.get(x.n)!.no), n: x.n, s: true });
      });
      return out;
    });
  }
  const fontOf = (r: Run) => smallFont(r, fontOf0(r));
  const fontOf0 = (r: Run) => (r.s ? `bold ${Math.round(st.size * (book ? 0.46 : 0.52))}px ${family}`
    : `${r.i ? 'italic ' : ''}${r.b ? 'bold ' : ''}${st.size}px ${family}`);
  const small = `${Math.round(st.size * 0.62)}px ${family}`;
  const all = paras.map(p => p.map(r => r.t).join('')).join('');
  try {
    await Promise.all([document.fonts.load(font, all), document.fonts.load(small, source),
      document.fonts.load(`bold ${font}`, all), document.fonts.load(`italic ${font}`, all)]);
  } catch { /* 기본 글꼴로 */ }
  ctx.font = font;
  const lh = st.size * 1.75;
  // 따로 넣는 사진
  let ph: HTMLImageElement | null = null;
  if (!hud && st.photo && st.photoDir && st.photoDir !== 'none') { try { ph = await loadImg(st.photo); } catch { ph = null; } }
  const vert = !!ph && st.photoDir === 'v';
  const textX = hud ? HUD.padL : vert ? PM + PW_V + PGAP_V : PAD;
  const textW = hud ? W - HUD.padL - HUD.padR : vert ? W - textX - PAD : W - PAD * 2;
  // 대사 말풍선 — 발화자를 고른 따옴표 문단만
  const speakers = st.speakers ?? DEFAULT_SPEAKERS;
  const bub = paras.map((p, i) => {
    const t = talk[i];
    const sp = t?.who ? speakers.find(x => x.id === t.who) : undefined;
    return sp && isQuote(p.map(r => r.t).join('')) ? { sp, side: t!.side } : null;
  });
  const padX = st.size * 0.62, padY = st.size * 0.34;
  const nameSize = Math.round(st.size * 0.62), nameH = nameSize * 1.5;
  const bubMax = textW * 0.8;
  const lines = paras.map((p, i) => (bub[i] ? wrap(ctx, stripQuotes(p), bubMax - padX * 2, fontOf) : wrap(ctx, p, textW, fontOf)));
  // 주석 글 — 작은 글씨
  const nSize = Math.round(st.size * 0.6), nLh = nSize * 1.6;
  const nFont = `${nSize}px ${family}`;
  const nIndent = ann.shape === 'arrow' ? nSize * 1.45 : nSize * 0.95;
  const nWrap = (t: string, w: number) => wrap(ctx, [{ t }], w, () => nFont);
  const nGap = nSize * 0.4;
  // 문장 아래 — 글은 그대로 흐르고, 주석은 밑줄이 「시작하는 줄」 바로 밑, 밑줄이 시작하는 자리부터
  // (말풍선이면 말풍선 밑 왼쪽). 오른쪽 끝이라 자리가 모자라면 왼쪽으로 당긴다
  const underLines: { x: number; ls: Piece[][] }[][][] = lines.map(ls => ls.map(() => []));
  if (noteOn && ann.mode === 'under') {
    const first = new Map<string, [number, number, number]>();
    lines.forEach((ls, i) => ls.forEach((l, j) => {
      let x = 0;
      for (const pc of l) {
        if (pc.r.n && noById.has(pc.r.n) && !first.has(pc.r.n)) first.set(pc.r.n, bub[i] ? [i, ls.length - 1, 0] : [i, j, x]);
        ctx.font = fontOf(pc.r); x += ctx.measureText(pc.t).width;
      }
    }));
    ctx.font = nFont;
    for (const n of notes) {
      const at = first.get(n.id);
      if (!at) continue;
      const full = ctx.measureText(n.text).width + nIndent;
      const room = Math.max(textW * 0.45, Math.min(full, textW));
      const x = Math.max(0, Math.min(at[2], textW - room));
      underLines[at[0]][at[1]].push({ x, ls: nWrap(n.text, textW - x - nIndent) });
    }
    ctx.font = font;
  }
  const underOne = (i: number, j: number) => underLines[i][j].reduce((h, u) => h + nGap + u.ls.length * nLh, 0) + (underLines[i][j].length && j < lines[i].length - 1 ? nGap * 1.6 : 0);
  const underH = (i: number) => underLines[i].reduce((h, _l, j) => h + underOne(i, j), 0);
  const blockH = (i: number) => (bub[i] ? nameH + lines[i].length * lh + padY * 2 : lines[i].length * lh) + underH(i);
  // 말풍선끼리는 조금 더 붙여서 대화처럼
  const gapBefore = (i: number) => (i === 0 ? 0 : bub[i] && bub[i - 1] ? st.size * 0.5 : st.size * 0.9);
  const textH = lines.reduce((n, _l, i) => n + blockH(i) + gapBefore(i), 0);
  // 아래에 모아서 — 출처 밑에 점선, 그 아래 번호별로
  const badge = book ? nSize * 1.1 : nSize * 1.15;
  const footLines = noteOn && ann.mode === 'foot' ? notes.map(n => nWrap(n.text, textW - badge - nSize * 0.6)) : [];
  const footH = footLines.length ? st.size * 1.5 + footLines.reduce((h, ls) => h + ls.length * nLh + nSize * 0.5, 0) : 0;
  const srcH = st.size * 2.2 + footH;
  let H: number, textTop: number, photoRect: { x: number; y: number; w: number; h: number } | null = null;
  if (ph && !vert) {
    // 가로 띠 — 사진 + 글을 한 덩어리로 가운데
    const pw = W - PM * 2, phH = Math.round(pw / PHOTO_RATIO_H);
    const total = phH + PGAP_H + textH + srcH;
    H = Math.max(W, Math.ceil(total + PM + PAD));
    const top = Math.max(PM, (H - total) / 2);
    photoRect = { x: PM, y: top, w: pw, h: phH };
    textTop = top + phH + PGAP_H;
  } else if (ph) {
    // 세로 띠 — 사진은 왼쪽, 글은 오른쪽, 둘 다 세로 가운데
    const phH = Math.round(PW_V * PHOTO_RATIO);
    H = Math.max(W, phH + PM * 2, Math.ceil(textH + srcH + PAD * 2));
    photoRect = { x: PM, y: (H - phH) / 2, w: PW_V, h: phH };
    textTop = (H - textH - srcH) / 2;
  } else {
    const pad = hud ? HUD.padY : PAD;
    H = Math.max(W, Math.ceil(textH + srcH + pad * 2));
    textTop = (H - textH - srcH) / 2;
  }
  // 아주 긴 글이면 휴대폰 캔버스 한도(약 1,600만 화소)를 넘지 않게 배율을 낮춘다
  const S = Math.max(1, Math.min(scale, Math.sqrt(16_000_000 / (W * H))));
  canvas.width = Math.round(W * S); canvas.height = Math.round(H * S);
  ctx.setTransform(S, 0, 0, S, 0, 0);
  ctx.imageSmoothingEnabled = true;

  // 배경
  ctx.fillStyle = st.bg;
  ctx.fillRect(0, 0, W, H);
  if (hud) drawHud(ctx, H, st.hud ?? HUD_DEF);
  else if (asc) await drawAscii(ctx, H, { ...ASCII_DEF, ...st.ascii });
  else if (st.img) {
    try {
      const im = await loadImg(st.img);
      // 꽉 채우기(cover) — 이미지 크기·위치는 블러와 상관없이 그대로
      const k = Math.max(W / im.width, H / im.height);
      const dw = im.width * k, dh = im.height * k;
      ctx.imageSmoothingQuality = 'high';
      if (!st.blur) {
        ctx.drawImage(im, (W - dw) / 2, (H - dh) / 2, dw, dh);
      } else {
        // 부드러운 블러 — 반 크기에서 가우스에 가까운 흐림(상자 블러 3번)을 건 뒤 원래 크기로.
        // 가장자리는 끝 픽셀을 이어 써서 확대하지 않아도 테두리가 비치지 않는다
        const q = 0.5;
        const tmp = document.createElement('canvas');
        const qs = q * S;
        tmp.width = Math.round(W * qs); tmp.height = Math.round(H * qs);
        const tc = tmp.getContext('2d')!;
        tc.imageSmoothingQuality = 'high';
        tc.drawImage(im, (W - dw) / 2 * qs, (H - dh) / 2 * qs, dw * qs, dh * qs);
        const data = tc.getImageData(0, 0, tmp.width, tmp.height);
        gaussBlur(data, st.blur * 3 * qs);
        tc.putImageData(data, 0, 0);
        ctx.drawImage(tmp, 0, 0, W, H);
      }
      // 밝기 — 어둡게는 검정, 밝게는 흰색을 덮는다
      if (st.bright < 100) { ctx.fillStyle = `rgba(0,0,0,${(100 - st.bright) / 100})`; ctx.fillRect(0, 0, W, H); }
      if (st.bright > 100) { ctx.fillStyle = `rgba(255,255,255,${(st.bright - 100) / 100 * 0.8})`; ctx.fillRect(0, 0, W, H); }
    } catch { /* 이미지 없이 색 배경으로 */ }
  }

  // 따로 넣은 사진 — 배경 이미지 위에서는 그림자로 띄운다
  if (ph && photoRect) {
    const { x, y, w, h } = photoRect;
    if (st.img) {
      ctx.save();
      ctx.shadowColor = 'rgba(0,0,0,.45)'; ctx.shadowBlur = 36 * S; ctx.shadowOffsetY = 14 * S;
      ctx.fillStyle = 'rgba(0,0,0,.3)';
      ctx.beginPath(); ctx.roundRect(x, y, w, h, 18); ctx.fill();
      ctx.restore();
    }
    ctx.imageSmoothingQuality = 'high';
    drawCover(ctx, ph, x, y, w, h, 18);
  }

  // 글
  ctx.fillStyle = st.color;
  ctx.textBaseline = 'top';
  if (st.img && !hud && !asc) { ctx.shadowColor = 'rgba(0,0,0,.28)'; ctx.shadowBlur = 10 * S; }
  // 아스키 그림 위 — 글자 둘레를 흰 빛으로 감싸 읽히게
  if (asc) { ctx.shadowColor = 'rgba(255,255,255,1)'; ctx.shadowBlur = 18 * S; }   // 그림자 흐림은 변환을 따르지 않아 배율을 직접 곱한다
  let y = textTop;
  const drawLine = (l: Piece[], textX: number, ink: string) => { paintLine(ctx, l, textX, y, lh, st.size, fontOf, st.hl, ink, nc); y += lh; };
  // 문장 아래 주석 한 덩이 — ↳ 또는 가는 선 + 작은 글씨
  const drawUnder = (i: number, j: number) => {
    if (!underLines[i][j].length) return;
    underLines[i][j].forEach(({ x: ux, ls }) => {
      y += nGap;
      const top = y, bx = textX + ux;
      ctx.save();
      ctx.font = nFont; ctx.fillStyle = st.color; ctx.globalAlpha = 0.8;
      for (const l of ls) { ctx.fillText(l.map(pc => pc.t).join(''), bx + nIndent, y + (nLh - nSize) / 2); y += nLh; }
      ctx.restore();
      if (ann.shape === 'arrow') drawHook(ctx, bx + nSize * 0.05, top + (nLh - nSize * 1.05) / 2, nSize * 1.05, ann.color);
      else {
        ctx.save(); ctx.shadowBlur = 0; ctx.fillStyle = ann.color;
        ctx.beginPath(); ctx.roundRect(bx + nSize * 0.12, top + nLh * 0.14, Math.max(2.5, nSize * 0.12), ls.length * nLh - nLh * 0.28, 2); ctx.fill();
        ctx.restore();
      }
    });
    if (j < lines[i].length - 1) y += nGap * 1.6;
  };
  const lineW = (l: Piece[]) => l.reduce((n, pc) => { ctx.font = fontOf(pc.r); return n + ctx.measureText(pc.t).width; }, 0);
  lines.forEach((ls, i) => {
    y += gapBefore(i);
    const b = bub[i];
    if (!b) { ls.forEach((l, j) => { drawLine(l, textX, st.color); drawUnder(i, j); }); return; }
    // 이름(말풍선 위) → 파스텔 말풍선 → 글
    const bw = Math.max(...ls.map(lineW), st.size) + padX * 2;
    const bx = b.side === 'r' ? textX + textW - bw : textX;
    const sh = ctx.shadowBlur;
    ctx.font = `bold ${nameSize}px ${family}`;
    ctx.fillStyle = st.img ? '#ffffff' : nameInkOf(b.sp.color);
    ctx.textAlign = b.side === 'r' ? 'right' : 'left';
    ctx.fillText(b.sp.name, b.side === 'r' ? bx + bw - st.size * 0.3 : bx + st.size * 0.3, y);
    ctx.textAlign = 'left';
    y += nameH;
    const bh = ls.length * lh + padY * 2;
    const R = st.size * 0.75, r = st.size * 0.22;
    ctx.shadowBlur = st.img ? 18 * S : 0; ctx.shadowColor = 'rgba(0,0,0,.18)';
    ctx.fillStyle = pastelOf(b.sp.color);
    ctx.beginPath(); ctx.roundRect(bx, y, bw, bh, b.side === 'r' ? [R, r, R, R] : [r, R, R, R]); ctx.fill();
    ctx.shadowBlur = 0;
    y += padY;
    for (const l of ls) drawLine(l, bx + padX, '#2c2a2e');
    y += padY;
    ctx.shadowBlur = sh; ctx.shadowColor = 'rgba(0,0,0,.28)';
    ls.forEach((_l, j) => drawUnder(i, j));
  });
  ctx.font = small;
  ctx.globalAlpha = 0.75;
  // HUD는 출처를 왼쪽에 흐린 색으로
  if (hud) { ctx.fillStyle = HUD.sub; ctx.globalAlpha = 1; }
  ctx.textAlign = hud ? 'left' : 'right';
  ctx.fillText(source, hud ? textX : textX + textW, y + st.size * 1.2);
  ctx.globalAlpha = 1; ctx.textAlign = 'left'; ctx.shadowBlur = 0;
  // 아래에 모아서 — 점선 아래 번호 동그라미 + 내 생각
  if (footLines.length) {
    let fy = y + st.size * 2.2 + st.size * 0.3;
    ctx.save();
    ctx.strokeStyle = hud ? HUD.sub : st.color; ctx.globalAlpha = 0.35; ctx.lineWidth = 1.5;
    // 책 각주 — 왼쪽에 짧은 실선 / 동그라미 — 끝까지 점선
    if (!book) ctx.setLineDash([6, 6]);
    ctx.beginPath(); ctx.moveTo(textX, fy); ctx.lineTo(textX + (book ? Math.min(textW, st.size * 2.6) : textW), fy); ctx.stroke();
    ctx.restore();
    fy += st.size * 0.9;
    notes.forEach((n, k) => {
      const ls = footLines[k];
      const cy = fy + nLh / 2;
      const col = n.color ?? ann.color;
      if (book) {   // 책 각주 — 번호만 주석 색으로
        ctx.fillStyle = col; ctx.font = `bold ${nSize}px ${family}`;
        ctx.fillText(String(n.no), textX, fy + (nLh - nSize) / 2);
      } else {
        ctx.fillStyle = col;
        ctx.beginPath(); ctx.arc(textX + badge / 2, cy, badge / 2, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = '#fff'; ctx.font = `bold ${Math.round(nSize * 0.68)}px ${family}`;
        ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.fillText(String(n.no), textX + badge / 2, cy + 1);
        ctx.textAlign = 'left'; ctx.textBaseline = 'top';
      }
      ctx.save(); ctx.font = nFont; ctx.fillStyle = hud ? '#e8ecee' : st.color; ctx.globalAlpha = 0.82;
      for (const l of ls) { ctx.fillText(l.map(pc => pc.t).join(''), textX + badge + nSize * 0.6, fy + (nLh - nSize) / 2); fy += nLh; }
      ctx.restore();
      fy += nSize * 0.5;
    });
  }
}

/** 주석 미리보기 (사용자 요청) — 지금 고른 위치·모양·색으로 어떻게 보일지 작게 */
function NotePreview({ items, ann, start = 1 }: { items: { q: string; t: string; c?: string }[]; ann: AnnConf; start?: number }) {
  if (ann.mode === 'off') return <div className="exc-np"><span className="exc-np-h">미리보기</span><p className="exc-np-off">주석을 숨겨서 원래 글만 보여요</p></div>;
  const ul = { background: `linear-gradient(transparent 62%, ${ann.color}55 62%)` };
  const hook = (
    <svg className="exc-np-hook" viewBox="0 0 12 12" aria-hidden><path d="M2.5 1.5v5.2c0 1 .6 1.6 1.6 1.6H10M7.6 5.9 10 8.3l-2.4 2.4" fill="none" stroke={ann.color} strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round" /></svg>
  );
  return (
    <div className="exc-np">
      <span className="exc-np-h">미리보기</span>
      {ann.mode === 'foot' ? (
        <>
          <p className="exc-np-body">{items.map((x, k) => {
            const c = x.c ?? ann.color;
            return <span key={k}><span style={{ background: `linear-gradient(transparent 62%, ${c}55 62%)` }}>{x.q || '…'}</span><sup style={{ color: c }}>{ann.foot === 'circle' ? circled(k + start) : k + start}</sup>{' '}</span>;
          })}</p>
          <div className={`exc-np-foot ${ann.foot === 'circle' ? '' : 'book'}`}>
            {items.map((x, k) => <div key={k}><i style={ann.foot === 'circle' ? { background: x.c ?? ann.color } : { color: x.c ?? ann.color }}>{k + start}</i><span>{x.t || '내 생각'}</span></div>)}
          </div>
        </>
      ) : items.map((x, k) => (
        <div key={k} className="exc-np-blk">
          <p className="exc-np-body"><span style={ul}>{x.q || '…'}</span></p>
          <div className={`exc-np-note ${ann.shape}`} style={ann.shape === 'line' ? { borderLeftColor: ann.color } : undefined}>
            {ann.shape === 'arrow' && hook}<span>{x.t || '내 생각'}</span>
          </div>
        </div>
      ))}
    </div>
  );
}

export function ExcerptCard({ paras: plain, source, fileName, title = '' }: { paras: string[]; source: string; fileName: string; title?: string }) {
  // 문단마다 글 조각 — 처음엔 꾸밈 없이 한 조각
  /* 마크다운 읽기 (사용자 요청) — 켜 두면 **굵게** *기울임* ==형광펜== # 제목 등을 꾸밈으로 바꾸고 기호는 지운다.
     끄면 적힌 그대로. 고른 값은 이 브라우저에 기억 */
  const [md, setMd] = useState<boolean>(() => { try { return localStorage.getItem('ohome.excerptMd') !== '0'; } catch { return true; } });
  const fromPlain = (on: boolean, bare = false): Run[][] => plain.map(t => {
    if (!on || !hasMd(t)) return [{ t }];
    const runs = mdToRuns(t);
    return bare ? [{ t: runs.map(r => r.t).join('') }] : runs;
  });
  const [paras, setParas] = useState<Run[][]>(() => fromPlain(md));
  const mdFound = plain.some(hasMd);
  // 주석 글 — id → 내 생각 (밑줄은 paras의 조각에 id로 걸린다)
  const [noteText, setNoteText] = useState<Record<string, string>>({});
  // 주석별 색 (아래에 모아서) — 없으면 공통 주석 색
  const [noteColor, setNoteColor] = useState<Record<string, string>>({});
  const [colorOpen, setColorOpen] = useState<string | null>(null);
  const [noteEdit, setNoteEdit] = useState<{ id: string; text: string; range?: { sp: number; so: number; ep: number; eo: number }; quote: string } | null>(null);
  const toggleMd = () => {
    const on = !md;
    setMd(on); setParas(fromPlain(on)); setNoteText({}); setNoteColor({}); setNoteEdit(null);
    try { localStorage.setItem('ohome.excerptMd', on ? '1' : '0'); } catch { /* 무시 */ }
  };
  const markBox = useRef<HTMLDivElement>(null);
  /** 드래그한 범위 → (문단, 글자 위치) — 문단 시작부터의 글자 수로 센다 */
  const selRange = () => {
    const sel = window.getSelection();
    const box = markBox.current;
    if (!sel || sel.isCollapsed || !box || !sel.rangeCount) return null;
    const rg = sel.getRangeAt(0);
    const pOf = (n: Node) => (n.nodeType === 1 ? n as HTMLElement : n.parentElement)?.closest<HTMLElement>('[data-p]');
    const sp = pOf(rg.startContainer), ep = pOf(rg.endContainer);
    if (!sp || !ep || !box.contains(sp) || !box.contains(ep)) return null;
    const off = (p: HTMLElement, node: Node, o: number) => { const r = document.createRange(); r.setStart(p, 0); r.setEnd(node, o); return r.toString().length; };
    return { sp: Number(sp.dataset.p), so: off(sp, rg.startContainer, rg.startOffset), ep: Number(ep.dataset.p), eo: off(ep, rg.endContainer, rg.endOffset) };
  };
  const applyMark = (m: Mark) => {
    const r = selRange();
    if (!r) { toast('꾸밀 부분을 아래 글에서 드래그해 주세요'); return; }
    setParas(ps => ps.map((runs, i) => {
      if (i < r.sp || i > r.ep) return runs;
      const len = runs.reduce((n, x) => n + x.t.length, 0);
      const from = i === r.sp ? r.so : 0, to = i === r.ep ? r.eo : len;
      return to > from ? toggleMark(runs, from, to, m) : runs;
    }));
  };
  /* 주석 (사용자 요청) — 드래그한 문장에 밑줄 + 내 생각 */
  const startNote = () => {
    const r = selRange();
    if (!r) { toast('주석을 달 문장을 아래 글에서 드래그해 주세요'); return; }
    const quote = (window.getSelection()?.toString() ?? '').replace(/\s+/g, ' ').trim();
    setNoteEdit({ id: `n${Date.now().toString(36)}`, text: '', range: r, quote });
  };
  const saveNote = () => {
    if (!noteEdit) return;
    const text = noteEdit.text.trim();
    if (!text) { toast('내 생각을 적어 주세요'); return; }
    const { id, range } = noteEdit;
    if (range) {
      setParas(ps => ps.map((runs, i) => {
        if (i < range.sp || i > range.ep) return runs;
        const len = runs.reduce((n, x) => n + x.t.length, 0);
        const from = i === range.sp ? range.so : 0, to = i === range.ep ? range.eo : len;
        return to > from ? setNote(runs, from, to, id) : runs;
      }));
    }
    setNoteText(m => ({ ...m, [id]: text }));
    setNoteEdit(null);
    window.getSelection()?.removeAllRanges();
  };
  const removeNote = (id: string) => {
    setParas(ps => ps.map(runs => merge(runs.map(x => (x.n === id ? { ...x, n: undefined } : x)))));
    setNoteText(m => { const n = { ...m }; delete n[id]; return n; });
    setNoteColor(m => { const n = { ...m }; delete n[id]; return n; });
  };
  const order = useMemo(() => noteOrder(paras).filter(id => noteText[id]), [paras, noteText]);
  const quoteOf = (id: string) => paras.map(p => p.filter(x => x.n === id).map(x => x.t).join('')).filter(Boolean).join(' ');
  const toast = useToast();
  const { fonts, familyOf } = useFonts();
  const [st, setSt] = useState<CardStyle>(DEF);
  // 대사 말풍선 — 문단 번호 → 발화자·붙는 쪽 (사용자 요청)
  const [talk, setTalk] = useState<(Talk | undefined)[]>([]);
  const [spEdit, setSpEdit] = useState(false);
  const [ready, setReady] = useState(false);
  const ref = useRef<HTMLCanvasElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const photoRef = useRef<HTMLInputElement>(null);
  const avRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  /* 페이지 나누기 (사용자 요청) — 적은 장수만큼, 맥락이 끊기지 않는 자리에서 나눈다 (lib/pageSplit) */
  const [paged, setPaged] = useState(false);
  const [pageN, setPageN] = useState(2);
  const [pageAt, setPageAt] = useState(0);
  const texts = useMemo(() => paras.map(p => p.map(r => r.t).join('')), [paras]);
  const pageMax = useMemo(() => maxPages(texts), [texts]);
  /* AI로 나누기 (사용자 요청) — 내 AI 키가 있으면 AI가 맥락을 읽고 끊을 자리를 고른다 */
  const { user } = useAuth();
  const [aiConf] = useAiConf(user?.id ?? '');
  const ai = activeAi(aiConf);
  const aiName = ai ? AI_PROVIDERS.find(x => x.id === ai.provider)!.name : '';
  const [splitBy, setSplitBy] = useState<'auto' | 'ai'>('auto');
  const [aiSplit, setAiSplit] = useState<{ key: string; pages: Seg[][] } | null>(null);
  const [aiBusy, setAiBusy] = useState(false);
  const [aiErr, setAiErr] = useState('');
  const splitKey = `${pageN}|${texts.join('\u0001')}`;
  const aiRun = useRef(0);
  useEffect(() => {
    if (!paged || splitBy !== 'ai' || !ai || aiSplit?.key === splitKey) return;
    const n = ++aiRun.current;
    setAiBusy(true); setAiErr('');
    const t = setTimeout(() => {
      aiSplitPages(texts, pageN, ai)
        .then(pg => { if (aiRun.current === n) setAiSplit({ key: splitKey, pages: pg }); })
        .catch(e => { if (aiRun.current === n) { { const m = e instanceof Error ? e.message : String(e); setAiErr(/load failed|failed to fetch|networkerror/i.test(m) ? 'AI와 연결이 끊겼어요 · 잠시 뒤 「AI가 맥락 읽고」를 다시 눌러 주세요' : m); } setSplitBy('auto'); } })
        .finally(() => { if (aiRun.current === n) setAiBusy(false); });
    }, 500);
    return () => { clearTimeout(t); if (aiRun.current === n) setAiBusy(false); };
    // ai는 키·모델이 바뀔 때만 다시
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [paged, splitBy, splitKey, aiSplit?.key, ai?.provider, ai?.key, ai?.model]);
  const pages = useMemo(() => {
    if (!paged) return [{ paras, talk }];
    const segsList = splitBy === 'ai' && aiSplit?.key === splitKey ? aiSplit.pages : splitPages(texts, pageN);
    return segsList.map(segs => ({
      paras: segs.map(g => (g.whole ? paras[g.p] : sliceRuns(paras[g.p], g.from, g.to))),
      talk: segs.map(g => (g.whole ? talk[g.p] : undefined)),
    }));
  }, [paged, pageN, paras, texts, talk, splitBy, aiSplit, splitKey]);
  const cur = Math.min(pageAt, pages.length - 1);
  /** 그 장에 들어 있는 주석 (번호는 글 전체 차례) */
  const notesOf = (ps: Run[][]): AnnNote[] => {
    const ids = noteOrder(ps);
    return order.filter(id => ids.includes(id)).map(id => ({ id, no: order.indexOf(id) + 1, text: noteText[id], color: noteColor[id] }));
  };
  /** k번째 장의 꾸밈 — 책 모양은 쪽수가 숫자면 장마다 하나씩 올린다 */
  const styleOf = (k: number): CardStyle => {
    const pg = st.book?.page ?? BOOK_DEF.page;
    if (!paged || st.kind !== 'book' || !/^\d+$/.test(pg.trim())) return st;
    return { ...st, book: { ...st.book, page: String(Number(pg) + k) } };
  };

  useEffect(() => { setSt(loadStyle()); setReady(true); }, []);
  const set = (p: Partial<CardStyle>) => setSt(s => { const n = { ...s, ...p }; saveStyle(n); return n; });
  const ann = { ...ANN_DEF, ...st.ann };
  const setAnn = (p: Partial<AnnConf>) => set({ ann: { ...ann, ...p } });
  const colorOfNote = (id: string) => (ann.mode === 'foot' ? noteColor[id] ?? ann.color : ann.color);
  /** 새 주석이 글에서 몇 번째 자리인지 — 앞 문장의 주석부터 1번 */
  const posNo = (r: { sp: number; so: number }) => {
    let before = 0;
    const seen = new Set<string>();
    paras.forEach((runs, i) => { let pos = 0; for (const x of runs) {
      if (x.n && noteText[x.n] && !seen.has(x.n)) { seen.add(x.n); if (i < r.sp || (i === r.sp && pos < r.so)) before++; }
      pos += x.t.length;
    } });
    return before + 1;
  };
  const speakers = st.speakers ?? DEFAULT_SPEAKERS;
  const setSpeakers = (sp: Speaker[]) => set({ speakers: sp });

  const family = typeof window === 'undefined' ? '' : canvasFamily(st.fontId ? familyOf(st.fontId) : undefined);
  useEffect(() => {
    if (!ready || !ref.current) return;
    let alive = true;
    const c = document.createElement('canvas');
    const pg = pages[cur];
    void draw(c, pg.paras, source, styleOf(cur), family, 1, pg.talk, title, notesOf(pg.paras)).then(() => {
      // 다 그린 다음에 한 번에 옮긴다 — 그리는 도중의 빈 화면이 깜빡이지 않게
      const v = ref.current;
      if (!alive || !v) return;
      v.width = c.width; v.height = c.height;
      v.getContext('2d')!.drawImage(c, 0, 0);
    });
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, pages, cur, source, st, family, title, order, noteText, noteColor]);

  const tw = { ...TW_DEF, ...st.tw };
  const setTw = (p: Partial<TweetConf>) => set({ tw: { ...tw, ...p } });
  const isTweet = st.kind === 'tweet', isHud = st.deco === 'hud', isAscii = st.deco === 'ascii';
  const ascii = { ...ASCII_DEF, ...st.ascii };
  const setAscii = (p: Partial<AsciiConf>) => set({ ascii: { ...ascii, ...p } });
  const asciiRef = useRef<HTMLInputElement>(null);
  // 카드만 배경·사진·글씨색·대사 말풍선을 고른다 — 책·가사·편지는 모양에 색이 정해져 있다
  const isCard = !st.kind || st.kind === 'card';
  const book = { ...BOOK_DEF, ...st.book }, lyric = { ...LYRIC_DEF, ...st.lyric }, letter = { ...LETTER_DEF, ...st.letter };
  const comm = { ...COMM_DEF, ...st.comm };
  const setComm = (p: Partial<CommConf>) => set({ comm: { ...comm, ...p } });
  const jersey = { ...JERSEY_DEF, ...st.jersey };
  const setJersey = (p: Partial<JerseyConf>) => set({ jersey: { ...jersey, ...p } });
  const setBook = (p: Partial<BookConf>) => set({ book: { ...book, ...p } });
  const setLyric = (p: Partial<LyricConf>) => set({ lyric: { ...lyric, ...p } });
  const setLetter = (p: Partial<LetterConf>) => set({ letter: { ...letter, ...p } });
  const artRef = useRef<HTMLInputElement>(null);
  /** 배경 고르기 — HUD는 어두우니 글씨를 밝게, 다른 배경으로 돌아가면 다시 어둡게 */
  const pickBg = (p: Partial<CardStyle>) => set({ deco: null, ...(isHud && st.color === HUD_INK ? { color: DEF.color } : {}), ...p });
  /** 아스키 그림 — 사진을 올리면 그 사진으로, 이미 있으면 그대로 켠다 (글씨는 어둡게) */
  const pickAscii = () => {
    if (!ascii.img) { asciiRef.current?.click(); return; }
    set({ deco: 'ascii', img: null, ...(st.color === HUD_INK || st.color.toLowerCase() === '#ffffff' ? { color: DEF.color } : {}) });
  };
  const upload = async (f?: File, to: 'img' | 'photo' | 'av' | 'art' | 'ascii' = 'img') => {
    if (!f) return;
    try {
      // 메타데이터 없이, 긴 변 2160px까지만 — 고화질 저장(2배)에 맞춘 크기. 이 브라우저 안에만 둔다 (서버에 올리지 않음)
      // 아스키 그림은 투명 PNG의 투명한 곳을 바탕으로 쓰므로 원본 그대로 읽는다 (캔버스로 다시 그려 메타데이터는 빠진다)
      const clean = to === 'ascii' ? f : await stripImageMeta(f);
      const url = URL.createObjectURL(clean);
      const im = await loadImg(url);
      const k = Math.min(1, (to === 'av' || to === 'art' ? 512 : to === 'ascii' ? 900 : 2160) / Math.max(im.width, im.height));
      const c = document.createElement('canvas');
      c.width = Math.round(im.width * k); c.height = Math.round(im.height * k);
      const cx = c.getContext('2d')!;
      cx.imageSmoothingQuality = 'high';
      cx.drawImage(im, 0, 0, c.width, c.height);
      URL.revokeObjectURL(url); imgCache.delete(url);
      const url2 = to === 'ascii' ? c.toDataURL('image/png') : c.toDataURL('image/jpeg', 0.92);
      if (to === 'ascii') {
        set({ deco: 'ascii', img: null, ascii: { ...ascii, img: url2 },
          ...(st.color === HUD_INK || st.color.toLowerCase() === '#ffffff' ? { color: DEF.color } : {}) });
      } else if (to === 'av') setTw({ av: url2 });
      else if (to === 'art') setLyric({ art: url2 });
      else set(to === 'img' ? { img: url2, deco: null } : { photo: url2 });
    } catch (e) {
      toast(`이미지를 넣지 못했습니다 — ${e instanceof Error ? e.message : String(e)}`);
    }
  };

  /* HTML로 복사 (사용자 요청 — 티스토리 등에 붙여 넣어 백업) — 발췌 이미지를 그대로 <img>에 담은 HTML 코드.
     이미지는 글 안에 들어 있어(data URL) 따로 올릴 필요가 없고, 그림 속 글은 alt에도 넣어 검색·접근성용으로 남긴다.
     복사가 막히면 아래 칸에 코드를 띄워 직접 복사하게 한다 */
  const [htmlBusy, setHtmlBusy] = useState(false);
  const [htmlCode, setHtmlCode] = useState('');
  const buildHtml = async () => {
    const esc = (t: string) => t.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    const imgs: string[] = [];
    for (let k = 0; k < pages.length; k++) {
      const c = document.createElement('canvas');
      await draw(c, pages[k].paras, source, styleOf(k), family, 1, pages[k].talk, title, notesOf(pages[k].paras));
      // 블로그에 넣기 좋게 1배(가로 1080px) JPEG — 2배 PNG는 코드가 너무 길어진다
      const flat = document.createElement('canvas');
      flat.width = c.width; flat.height = c.height;
      const fx = flat.getContext('2d')!;
      fx.fillStyle = '#ffffff'; fx.fillRect(0, 0, flat.width, flat.height);
      fx.drawImage(c, 0, 0);
      const url = flat.toDataURL('image/jpeg', 0.9);
      const alt = esc([...pages[k].paras.map(p => p.map(r => r.t).join('')), source].filter(Boolean).join(' / ').replace(/\s+/g, ' ').trim());
      imgs.push(`<p style="margin:0 0 12px;text-align:center"><img src="${url}" alt="${alt}" width="${c.width}" height="${c.height}" style="display:block;width:100%;max-width:720px;height:auto;margin:0 auto" /></p>`);
    }
    return `<!-- ${esc(fileName).replace(/-{2,}/g, "—")} -->\n<div class="ohome-excerpt" style="margin:24px auto;max-width:720px">\n${imgs.join('\n')}\n</div>`;
  };
  const copyHtml = async () => {
    setHtmlBusy(true); setHtmlCode('');
    const job = buildHtml();
    let done = false;
    try {
      // 1) 코드(글)와 HTML 둘 다 — HTML 편집 칸엔 코드가, 일반 편집기엔 그림이 붙는다.
      //    약속(promise)을 그대로 넘겨야 그리는 동안에도 사파리가 '누른 순간'으로 인정한다
      const CI = (window as unknown as { ClipboardItem?: typeof ClipboardItem }).ClipboardItem;
      if (CI && navigator.clipboard?.write) {
        await navigator.clipboard.write([new CI({
          'text/plain': job.then(h => new Blob([h], { type: 'text/plain' })),
          'text/html': job.then(h => new Blob([h], { type: 'text/html' })),
        })]);
        done = true;
      }
    } catch { /* 아래로 */ }
    let code = '';
    try { code = await job; } catch (e) {
      toast(`만들지 못했습니다 — ${e instanceof Error ? e.message : String(e)}`);
      setHtmlBusy(false); return;
    }
    if (!done) { try { await navigator.clipboard.writeText(code); done = true; } catch { /* 아래로 */ } }
    if (done) toast(pages.length > 1 ? `이미지 ${pages.length}장을 HTML로 복사했어요 — 블로그 HTML 칸에 붙여 넣으세요` : 'HTML로 복사했어요 — 블로그 HTML 칸에 붙여 넣으세요');
    else { setHtmlCode(code); toast('자동 복사가 막혀 있어요 — 아래 칸의 코드를 직접 복사해 주세요'); }
    setHtmlBusy(false);
  };

  const save = async () => {
    setBusy(true);
    try {
      const base = fileName.replace(/[\\/:*?"<>|]+/g, '').slice(0, 40) || '발췌';
      const files: File[] = [];
      for (let k = 0; k < pages.length; k++) {
        const c = document.createElement('canvas');
        await draw(c, pages[k].paras, source, styleOf(k), family, 2, pages[k].talk, title, notesOf(pages[k].paras));
        const blob = await new Promise<Blob | null>(r => c.toBlob(r, 'image/png'));
        if (!blob) throw new Error('이미지를 만들지 못했습니다');
        files.push(new File([blob], pages.length > 1 ? `${base}-${k + 1}.png` : `${base}.png`, { type: 'image/png' }));
      }
      // 휴대폰은 공유 시트로 (사진에 저장), 컴퓨터는 내려받기
      const nav = navigator as Navigator & { canShare?: (d: { files: File[] }) => boolean };
      if (/iPhone|iPad|Android/i.test(navigator.userAgent) && nav.canShare?.({ files })) {
        try { await navigator.share({ files }); } catch { /* 취소 */ }
      } else {
        for (const f of files) {
          const a = document.createElement('a');
          a.href = URL.createObjectURL(f); a.download = f.name;
          document.body.appendChild(a); a.click(); a.remove();
          setTimeout(() => URL.revokeObjectURL(a.href), 4000);
          if (files.length > 1) await new Promise(r => setTimeout(r, 250));   // 여러 장을 한꺼번에 받으면 브라우저가 막는다
        }
        toast(files.length > 1 ? `이미지 ${files.length}장으로 저장했습니다` : '이미지로 저장했습니다');
      }
    } catch (e) {
      toast(`저장하지 못했습니다 — ${e instanceof Error ? e.message : String(e)}`);
    }
    setBusy(false);
  };

  const isUp = !!st.img?.startsWith('data:');
  return (
    <div className="exc">
      <div className="exc-prevwrap">
        <div className="exc-prev"><canvas ref={ref} /></div>
        {pages.length > 1 && (
          <div className="exc-pager">
            <button type="button" disabled={cur === 0} onClick={() => setPageAt(cur - 1)} aria-label="앞 장">‹</button>
            <span>{cur + 1} / {pages.length}</span>
            <button type="button" disabled={cur >= pages.length - 1} onClick={() => setPageAt(cur + 1)} aria-label="다음 장">›</button>
          </div>
        )}
      </div>
      <div className="exc-ctl">
        {/* 모양 — 카드 / 트위터식 (사용자 요청) */}
        <div className="exc-row">
          <label>모양</label>
          <div className="mini-seg">
            {([['card', '카드'], ['tweet', '트윗'], ['book', '책'], ['lyric', '가사'], ['letter', '편지'], ['comm', '교신'], ['jersey', '저지']] as const).map(([k, l]) => (
              <button key={k} type="button" className={(st.kind ?? 'card') === k ? 'on' : ''} onClick={() => set({ kind: k })}>{l}</button>
            ))}
          </div>
        </div>
        {/* 페이지 나누기 (사용자 요청) — 장수를 적으면 맥락이 끊기지 않는 자리에서 그만큼 나눈다 */}
        <div className="exc-row">
          <label>나누기</label>
          <div className="mini-seg">
            <button type="button" className={!paged ? 'on' : ''} onClick={() => { setPaged(false); setPageAt(0); }}>한 장</button>
            <button type="button" className={paged ? 'on' : ''} onClick={() => setPaged(true)}>페이지 나누기</button>
          </div>
          {paged && (<>
            <input className="k-input exc-pagen" type="number" inputMode="numeric" min={1} max={pageMax} value={pageN}
              onChange={e => { setPageN(Math.max(1, Math.min(pageMax, Math.round(Number(e.target.value)) || 1))); setPageAt(0); }} aria-label="나눌 장수" />
            <span className="exc-v">장</span>
          </>)}
        </div>
        {paged && (
          <div className="exc-row">
            <label>방식</label>
            <div className="mini-seg">
              <button type="button" className={splitBy === 'auto' ? 'on' : ''} onClick={() => setSplitBy('auto')}>자동</button>
              <button type="button" className={splitBy === 'ai' ? 'on' : ''} disabled={!ai}
                onClick={() => { setAiErr(''); setSplitBy('ai'); }}>🤖 AI가 맥락 읽고</button>
            </div>
            {splitBy === 'ai' && aiBusy && <span className="exc-v exc-ai-busy">{aiName}가 글을 읽는 중…</span>}
            {splitBy === 'ai' && !aiBusy && aiSplit?.key === splitKey && (
              <button type="button" className="exc-ai-again" onClick={() => setAiSplit(null)}>다시 나누기</button>
            )}
          </div>
        )}
        {paged && (
          <p className="exc-hint">
            {aiErr ? `AI로 나누지 못해 자동으로 나눴어요 — ${aiErr}`
              : splitBy === 'ai' ? `${aiName}가 장면·대화·생각의 흐름을 읽고 맥락이 끊기지 않는 자리에서 나눠요 · 글자는 바뀌지 않아요 (최대 ${pageMax}장)`
              : ai ? `문단·문장이 끝나는 자리에서만, 대사나 이어지는 내용이 갈라지지 않게 나눠요 (최대 ${pageMax}장) · 「AI가 맥락 읽고」를 고르면 ${aiName}가 나눠요`
              : `문단·문장이 끝나는 자리에서만, 대사나 이어지는 내용이 갈라지지 않게 나눠요 (최대 ${pageMax}장) · 마이페이지 AI 연결에 키를 넣으면 AI가 맥락을 읽고 나눠요`}
          </p>
        )}
        {/* 문장 꾸미기 — 아래 글에서 드래그한 뒤 버튼 (다시 누르면 꺼짐) */}
        <div className="exc-mark">
          <div className="exc-mark-bar">
            <span>문장 꾸미기</span>
            <button type="button" onMouseDown={e => e.preventDefault()} onClick={() => applyMark('b')} data-tip="굵게"><b>B</b></button>
            <button type="button" onMouseDown={e => e.preventDefault()} onClick={() => applyMark('i')} data-tip="기울임"><i>I</i></button>
            <button type="button" onMouseDown={e => e.preventDefault()} onClick={() => applyMark('h')} data-tip="형광펜">
              <span className="exc-hl" style={{ background: st.hl }}>형광펜</span>
            </button>
            <ColorField value={st.hl} onChange={hl => set({ hl })} />
            <button type="button" className="exc-note-btn" onMouseDown={e => e.preventDefault()} onClick={startNote}
              data-tip="드래그한 문장에 밑줄을 긋고 내 생각을 달아요">✎ 주석</button>
            <button type="button" className="ghost" onMouseDown={e => e.preventDefault()}
              onClick={() => setParas(fromPlain(md, true))} data-tip="꾸밈 모두 지우기">지우기</button>
            {mdFound && (
              <button type="button" className={`exc-md ${md ? 'on' : ''}`} onMouseDown={e => e.preventDefault()} onClick={toggleMd}
                data-tip={md ? '마크다운을 꾸밈으로 적용 중 — 누르면 기호 그대로' : '**굵게** *기울임* ==형광펜== # 제목 등을 꾸밈으로'}>
                M↓ 마크다운 {md ? '적용' : '끔'}
              </button>
            )}
          </div>
          <div className="exc-mark-text" ref={markBox}>
            {paras.map((runs, i) => (
              <p key={i} data-p={i}>
                {runs.map((r, k) => (
                  <span key={k} style={{ fontWeight: r.b ? 700 : undefined, fontStyle: r.i ? 'italic' : undefined, ...(r.sm ? { fontSize: '.8em', opacity: .75 } : {}),
                    background: r.h ? `linear-gradient(transparent 45%, ${st.hl}aa 45%)` : undefined,
                    ...(r.n && noteText[r.n] ? { textDecoration: 'underline', textDecorationColor: colorOfNote(r.n), textDecorationThickness: 2, textUnderlineOffset: 4 } : {}) }}>
                    {r.t}{r.n && noteText[r.n] && runs[k + 1]?.n !== r.n && <sup className="exc-note-sup" style={{ color: colorOfNote(r.n) }}>{order.indexOf(r.n) + 1}</sup>}
                  </span>
                ))}
              </p>
            ))}
          </div>
          <small>꾸밀 부분을 드래그하고 버튼을 눌러요 — 다시 누르면 꺼져요</small>
          {/* 주석 쓰기 칸 */}
          {noteEdit && (
            <div className="exc-note-pop">
              <div className="exc-note-q">주석 {noteEdit.range ? posNo(noteEdit.range) : order.indexOf(noteEdit.id) + 1} · <q>{noteEdit.quote.length > 40 ? `${noteEdit.quote.slice(0, 40)}…` : noteEdit.quote}</q></div>
              <textarea className="k-input" rows={3} autoFocus value={noteEdit.text} placeholder="이 문장에 대한 내 생각"
                onChange={e => setNoteEdit(n => (n ? { ...n, text: e.target.value } : n))} />
              <NotePreview start={noteEdit.range ? posNo(noteEdit.range) : order.indexOf(noteEdit.id) + 1} ann={ann.mode === 'off' ? { ...ann, mode: 'under' } : ann}
                items={[{ q: noteEdit.quote.length > 60 ? `${noteEdit.quote.slice(0, 60)}…` : noteEdit.quote, t: noteEdit.text, c: noteEdit.range ? undefined : noteColor[noteEdit.id] }]} />
              <div className="exc-note-act">
                <button type="button" className="btn btn-ghost" onClick={() => setNoteEdit(null)}>취소</button>
                <button type="button" className="btn btn-dark" onClick={saveNote}>{noteEdit.range ? '달기' : '고치기'}</button>
              </div>
            </div>
          )}
          {/* 단 주석 목록 + 보이는 곳 · 모양 · 색 */}
          {order.length > 0 && (
            <div className="exc-notes">
              {order.map((id, k) => (
                <div key={id} className="exc-note-li">
                  <em style={{ color: colorOfNote(id) }}>{k + 1}</em>
                  <span><b>{quoteOf(id)}</b><small>{noteText[id]}</small></span>
                  {ann.mode === 'foot' && (
                    <button type="button" className={`exc-note-dot ${noteColor[id] ? 'own' : ''}`} aria-label="이 주석 색" data-tip="이 주석만 색 바꾸기"
                      style={{ background: colorOfNote(id) }} onClick={() => setColorOpen(o => (o === id ? null : id))} />
                  )}
                  <button type="button" onClick={() => setNoteEdit({ id, text: noteText[id], quote: quoteOf(id) })}>고치기</button>
                  <button type="button" aria-label="주석 지우기" onClick={() => removeNote(id)}>✕</button>
                  {ann.mode === 'foot' && colorOpen === id && (
                    <div className="exc-note-sw exc-note-own">
                      <button type="button" className={`same ${noteColor[id] ? '' : 'on'}`}
                        onClick={() => setNoteColor(m => { const n = { ...m }; delete n[id]; return n; })}>기본 색</button>
                      {ANN_SWATCHES.map(c => (
                        <button key={c} type="button" aria-label={`색 ${c}`} className={noteColor[id]?.toLowerCase() === c ? 'on' : ''}
                          style={{ background: c }} onClick={() => setNoteColor(m => ({ ...m, [id]: c }))} />
                      ))}
                      <ColorField value={colorOfNote(id)} onChange={c => setNoteColor(m => ({ ...m, [id]: c }))} />
                    </div>
                  )}
                </div>
              ))}
              <div className="exc-row">
                <label>위치</label>
                <div className="mini-seg">
                  {([['foot', '아래에 모아서'], ['under', '문장 아래'], ['off', '숨기기']] as const).map(([k, l]) => (
                    <button key={k} type="button" className={ann.mode === k ? 'on' : ''} onClick={() => setAnn({ mode: k })}>{l}</button>
                  ))}
                </div>
              </div>
              {ann.mode === 'foot' && (
                <div className="exc-row">
                  <label>모양</label>
                  <div className="mini-seg">
                    <button type="button" className={ann.foot !== 'circle' ? 'on' : ''} onClick={() => setAnn({ foot: 'book' })}>책 각주</button>
                    <button type="button" className={ann.foot === 'circle' ? 'on' : ''} onClick={() => setAnn({ foot: 'circle' })}>● 동그라미</button>
                  </div>
                </div>
              )}
              {ann.mode === 'under' && (
                <div className="exc-row">
                  <label>모양</label>
                  <div className="mini-seg">
                    <button type="button" className={ann.shape === 'arrow' ? 'on' : ''} onClick={() => setAnn({ shape: 'arrow' })}>↳ 들여쓴 한 줄</button>
                    <button type="button" className={ann.shape === 'line' ? 'on' : ''} onClick={() => setAnn({ shape: 'line' })}>│ 가는 선</button>
                  </div>
                </div>
              )}
              <div className="exc-row">
                <label>{ann.mode === 'foot' ? '기본 색' : '주석 색'}</label>
                <div className="exc-note-sw">
                  {ANN_SWATCHES.map(c => (
                    <button key={c} type="button" aria-label={`색 ${c}`} className={ann.color.toLowerCase() === c ? 'on' : ''}
                      style={{ background: c }} onClick={() => setAnn({ color: c })} />
                  ))}
                  <ColorField value={ann.color} onChange={color => setAnn({ color })} />
                </div>
              </div>
              <NotePreview ann={ann} items={order.map(id => { const q = quoteOf(id); return { q: q.length > 60 ? `${q.slice(0, 60)}…` : q, t: noteText[id], c: colorOfNote(id) }; })} />
              {st.kind && st.kind !== 'card' && <p className="exc-hint">주석은 「카드」 모양에서 보여요</p>}
            </div>
          )}
        </div>
        {/* 대사 말풍선 (사용자 요청) — 앞뒤가 따옴표인 문단마다 발화자와 붙는 쪽을 고른다 */}
        {isTweet && (
          <div className="exc-tw">
            <div className="exc-row">
              <label>아이디</label>
              <span className="exc-at">@<input className="k-input" value={tw.handle} maxLength={30} placeholder="아이디"
                onChange={e => setTw({ handle: e.target.value.replace(/^@+/, '') })} /></span>
            </div>
            <div className="exc-row">
              <label>시간</label>
              <input className="k-input exc-time" value={tw.time} maxLength={30} placeholder="2시"
                onChange={e => setTw({ time: e.target.value })} />
            </div>
            <div className="exc-row">
              <label>숫자</label>
              <div className="exc-nums">
                {['답글', '리트윗', '마음', '조회수'].map((l, i) => (
                  <input key={l} className="k-input" value={tw.n[i] ?? ''} maxLength={8} placeholder={l} aria-label={l}
                    onChange={e => { const n = [...tw.n]; n[i] = e.target.value; setTw({ n }); }} />
                ))}
              </div>
            </div>
            <div className="exc-row">
              <label>프로필</label>
              {!tw.av && <ColorField value={tw.avColor} onChange={avColor => setTw({ avColor })} />}
              <button type="button" className={`exc-sw exc-up exc-av ${tw.av ? 'on' : ''}`}
                style={tw.av ? { backgroundImage: `url(${tw.av})` } : undefined}
                onClick={() => avRef.current?.click()} data-tip={tw.av ? '사진 바꾸기' : '사진 올리기'}>{tw.av ? '' : '＋'}</button>
              {tw.av && <button type="button" className="ghost exc-txtbtn" onClick={() => setTw({ av: null })}>사진 빼기</button>}
              <input ref={avRef} type="file" accept="image/*" style={{ display: 'none' }} data-crop="1:1"
                onChange={e => { const f = e.target.files?.[0]; e.target.value = ''; void upload(f, 'av'); }} />
            </div>
            <div className="exc-row">
              <label>색</label>
              <div className="mini-seg">
                <button type="button" className={!tw.dark ? 'on' : ''} onClick={() => setTw({ dark: false })}>밝게</button>
                <button type="button" className={tw.dark ? 'on' : ''} onClick={() => setTw({ dark: true })}>어둡게</button>
              </div>
            </div>
          </div>
        )}
        {/* 책 한 페이지 (사용자 확정 시안) — 장 · 쪽수 · 낮/밤 */}
        {st.kind === 'book' && (<>
          <div className="exc-row">
            <label>장</label>
            <input className="k-input exc-time" value={book.ch} maxLength={30} placeholder="Chapter 1 (비우면 숨김)"
              onChange={e => setBook({ ch: e.target.value })} />
          </div>
          <div className="exc-row">
            <label>쪽수</label>
            <input className="k-input exc-time" value={book.page} maxLength={8} placeholder="비우면 숨김"
              onChange={e => setBook({ page: e.target.value })} />
          </div>
          <div className="exc-row">
            <label>종이</label>
            <div className="mini-seg">
              <button type="button" className={!book.night ? 'on' : ''} onClick={() => setBook({ night: false })}>낮</button>
              <button type="button" className={book.night ? 'on' : ''} onClick={() => setBook({ night: true })}>밤</button>
            </div>
          </div>
        </>)}
        {/* 가사 카드 (사용자 확정 시안) — 굵게·형광펜으로 고른 문단만 진하게 */}
        {st.kind === 'lyric' && (<>
          <div className="exc-row">
            <label>부제</label>
            <input className="k-input exc-time" value={lyric.sub} maxLength={30} placeholder="예: 지선우 · 춘열망"
              onChange={e => setLyric({ sub: e.target.value })} />
          </div>
          <div className="exc-row">
            <label>아래</label>
            <input className="k-input exc-time" value={lyric.foot} maxLength={20} placeholder="비우면 숨김"
              onChange={e => setLyric({ foot: e.target.value })} />
          </div>
          <div className="exc-row">
            <label>색</label>
            <span className="exc-quick">
              {['#58744f', '#7c69b8', '#34405e', '#a85a6a', '#b07a3c'].map(c => (
                <button key={c} type="button" style={{ background: c }} onClick={() => setLyric({ color: c })} />
              ))}
            </span>
            <ColorField value={lyric.color} onChange={color => setLyric({ color })} />
          </div>
          <div className="exc-row">
            <label>앨범</label>
            <button type="button" className={`exc-sw exc-up exc-av ${lyric.art ? 'on' : ''}`}
              style={lyric.art ? { backgroundImage: `url(${lyric.art})` } : undefined}
              onClick={() => artRef.current?.click()} data-tip={lyric.art ? '사진 바꾸기' : '사진 올리기'}>{lyric.art ? '' : '＋'}</button>
            {lyric.art && <button type="button" className="ghost exc-txtbtn" onClick={() => setLyric({ art: null })}>사진 빼기</button>}
            <input ref={artRef} type="file" accept="image/*" style={{ display: 'none' }} data-crop="1:1"
              onChange={e => { const f = e.target.files?.[0]; e.target.value = ''; void upload(f, 'art'); }} />
          </div>
          <small className="exc-hint">굵게나 형광펜으로 고른 문단만 진하게, 나머지는 흐리게 보여요</small>
        </>)}
        {/* 편지 (사용자 확정 시안) — 받는 사람 · 서명 · 날짜 · 봉랍 · 편지지 색 */}
        {st.kind === 'letter' && (<>
          <div className="exc-row">
            <label>받는이</label>
            <input className="k-input exc-time" value={letter.to} maxLength={20} placeholder="예: 열망에게"
              onChange={e => setLetter({ to: e.target.value })} />
          </div>
          <div className="exc-row">
            <label>서명</label>
            <input className="k-input exc-time" value={letter.from} maxLength={20} placeholder="예: 선우가"
              onChange={e => setLetter({ from: e.target.value })} />
          </div>
          <div className="exc-row">
            <label>날짜</label>
            <input className="k-input exc-time" value={letter.date} maxLength={20} placeholder="예: 2026. 11. 08"
              onChange={e => setLetter({ date: e.target.value })} />
          </div>
          <div className="exc-row">
            <label>봉랍</label>
            <input className="k-input exc-time" value={letter.seal} maxLength={2} placeholder="이니셜 (비우면 없음)"
              onChange={e => setLetter({ seal: e.target.value })} />
          </div>
          <div className="exc-row">
            <label>편지지</label>
            <div className="mini-seg">
              <button type="button" className={letter.paper === 'cream' ? 'on' : ''} onClick={() => setLetter({ paper: 'cream' })}>크림</button>
              <button type="button" className={letter.paper === 'blue' ? 'on' : ''} onClick={() => setLetter({ paper: 'blue' })}>하늘</button>
            </div>
          </div>
        </>)}
        {/* 저지 — 미식축구 하이틴 (사용자 확정 시안) — 팀 · 번호 · 포지션 · 날짜, 비우면 숨김 */}
        {st.kind === 'jersey' && (<>
          {([['팀', 'team', 24, '예: SCU PANTHERS'], ['등번호', 'num', 3, '예: 04'], ['포지션', 'pos', 8, '예: WR']] as const).map(([l, k, n, ph]) => (
            <div key={k} className="exc-row">
              <label>{l}</label>
              <input className="k-input exc-time" value={jersey[k]} maxLength={n} placeholder={`${ph} (비우면 숨김)`}
                onChange={e => setJersey({ [k]: e.target.value })} />
            </div>
          ))}
          <div className="exc-row">
            <label>날짜</label>
            <input className="k-input exc-time" value={jersey.date ?? todayDot()} maxLength={24} placeholder="예: 2024.12.03 (화) (비우면 숨김)"
              onChange={e => setJersey({ date: e.target.value })} />
          </div>
          <p className="exc-hint">제목은 캐릭터 이름 자리, 저자는 그 아래 @제작자 자리에 들어가요</p>
        </>)}
        {/* 교신 기록 (사용자 확정 시안) — 색 · 위아래 작은 글씨 · 신호 막대 */}
        {st.kind === 'comm' && (<>
          <div className="exc-row">
            <label>색</label>
            <div className="mini-seg">
              {([['green', '초록'], ['amber', '호박색'], ['blue', '푸른색']] as const).map(([k, l]) => (
                <button key={k} type="button" className={(comm.tone ?? (comm.amber ? 'amber' : 'green')) === k ? 'on' : ''}
                  onClick={() => setComm({ tone: k, amber: k === 'amber' })}>{l}</button>
              ))}
            </div>
          </div>
          <div className="exc-row">
            <label>상태</label>
            <input className="k-input exc-time" value={comm.tl} maxLength={30} placeholder="비우면 숨김"
              onChange={e => setComm({ tl: e.target.value })} />
          </div>
          <div className="exc-row">
            <label>시각</label>
            <input className="k-input exc-time" value={comm.tr} maxLength={24} placeholder="비우면 숨김"
              onChange={e => setComm({ tr: e.target.value })} />
          </div>
          <div className="exc-row">
            <label>정보</label>
            <input className="k-input exc-time" value={comm.sub} maxLength={48} placeholder="비우면 숨김"
              onChange={e => setComm({ sub: e.target.value })} />
          </div>
          <div className="exc-row">
            <label>신호명</label>
            <input className="k-input exc-time" value={comm.sig} maxLength={16} placeholder="비우면 숨김"
              onChange={e => setComm({ sig: e.target.value })} />
          </div>
          <div className="exc-row">
            <label>신호</label>
            <div className="mini-seg">
              {[0, 1, 2, 3, 4].map(n => (
                <button key={n} type="button" className={comm.bars === n ? 'on' : ''} onClick={() => setComm({ bars: n })}>{n ? `${n}칸` : '없음'}</button>
              ))}
            </div>
          </div>
          <button type="button" className="btn btn-ghost" style={{ justifySelf: 'start', padding: '5px 12px', fontSize: 11 }}
            onClick={() => setComm({ tl: COMM_DEF.tl, tr: COMM_DEF.tr, sub: COMM_DEF.sub, sig: COMM_DEF.sig, bars: COMM_DEF.bars })}>작은 글씨 처음대로</button>
          <p className="exc-hint">앞뒤가 따옴표인 문단은 따옴표 대신 앞에 &gt; 가 붙어요</p>
        </>)}
        {isCard && paras.some(r => isQuote(r.map(x => x.t).join(''))) && (
          <div className="exc-talk">
            <div className="exc-talk-h">
              <span>대사 · 발화자</span>
              <button type="button" className="ghost" onClick={() => setSpEdit(v => !v)}>{spEdit ? '닫기' : '발화자 편집'}</button>
            </div>
            {spEdit && (
              <div className="exc-sp-edit">
                {speakers.map((sp, k) => (
                  <div key={sp.id} className="exc-sp-row">
                    <ColorField value={sp.color} onChange={color => setSpeakers(speakers.map((x, j) => (j === k ? { ...x, color } : x)))} />
                    <input className="k-input" value={sp.name} maxLength={10}
                      onChange={e => setSpeakers(speakers.map((x, j) => (j === k ? { ...x, name: e.target.value } : x)))} />
                    <button type="button" className="ghost" aria-label="빼기" onClick={() => setSpeakers(speakers.filter((_, j) => j !== k))}>✕</button>
                  </div>
                ))}
                <div style={{ display: 'flex', gap: 8 }}>
                  <button type="button" className="ghost" onClick={() => setSpeakers([...speakers, { id: `sp${Date.now().toString(36)}`, name: '새 발화자', color: '#c08a4a' }])}>＋ 발화자 추가</button>
                  <button type="button" className="ghost" onClick={() => setSpeakers(DEFAULT_SPEAKERS)}>기본으로</button>
                </div>
              </div>
            )}
            {paras.map((runs, i) => {
              const text = runs.map(x => x.t).join('');
              if (!isQuote(text)) return null;
              const t = talk[i] ?? { who: null, side: 'l' as const };
              const put = (p: Partial<Talk>) => setTalk(ts => { const n = [...ts]; n[i] = { ...t, ...p }; return n; });
              return (
                <div key={i} className="exc-q">
                  <div className="exc-q-t">{text.length > 60 ? `${text.slice(0, 60)}…` : text}</div>
                  <div className="exc-q-c">
                    {speakers.map(sp => (
                      <button key={sp.id} type="button" className={`exc-chip ${t.who === sp.id ? 'on' : ''}`}
                        style={{ ['--c' as string]: pastelOf(sp.color), ['--d' as string]: nameInkOf(sp.color) }}
                        onClick={() => put({ who: sp.id })}><i />{sp.name}</button>
                    ))}
                    <button type="button" className={`exc-chip ${!t.who ? 'on none' : ''}`} onClick={() => put({ who: null })}>없음</button>
                    <span className="exc-side">
                      <button type="button" className={t.side === 'l' ? 'on' : ''} onClick={() => put({ side: 'l' })}>왼쪽</button>
                      <button type="button" className={t.side === 'r' ? 'on' : ''} onClick={() => put({ side: 'r' })}>오른쪽</button>
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
        )}
        {isCard && (<>
        <div className="exc-row">
          <label>배경</label>
          <div className="exc-bgs">
            <button type="button" className={`exc-sw ${!st.img && !isHud && !isAscii ? 'on' : ''}`} style={{ background: st.bg }}
              onClick={() => pickBg({ img: null })} data-tip="색 배경" />
            {/* 거리측정 HUD (사용자 요청) */}
            <button type="button" className={`exc-sw exc-hud ${isHud ? 'on' : ''}`} data-tip="거리측정 HUD"
              onClick={() => set({ deco: 'hud', img: null, color: HUD_INK })}><i /><i /><i /><i /></button>
            {/* 아스키 그림 (사용자 요청) — 사진의 인물만 글자로 */}
            <button type="button" className={`exc-sw exc-ascii ${isAscii ? 'on' : ''}`} data-tip="아스키 그림 — 사진의 인물만 글자로"
              onClick={pickAscii}>@#</button>
            <input ref={asciiRef} type="file" accept="image/*" style={{ display: 'none' }}
              onChange={e => { const f = e.target.files?.[0]; e.target.value = ''; void upload(f, 'ascii'); }} />
            {EXCERPT_BGS.map(b => (
              <button key={b.src} type="button" className={`exc-sw ${st.img === b.src && !isHud ? 'on' : ''}`}
                style={{ backgroundImage: `url(${b.thumb})` }} onClick={() => pickBg({ img: b.src })} />
            ))}
            <button type="button" className={`exc-sw exc-up ${isUp && !isHud ? 'on' : ''}`}
              style={isUp ? { backgroundImage: `url(${st.img})` } : undefined}
              onClick={() => fileRef.current?.click()} data-tip="내 이미지 올리기">{isUp ? '' : '＋'}</button>
            <input ref={fileRef} type="file" accept="image/*" style={{ display: 'none' }}
              onChange={e => { const f = e.target.files?.[0]; e.target.value = ''; void upload(f); }} />
          </div>
        </div>
        {isAscii ? (
          <>
            <div className="exc-row">
              <label>인물</label>
              <button type="button" className="btn btn-ghost" style={{ padding: '5px 12px', fontSize: 11 }}
                onClick={() => asciiRef.current?.click()}>{ascii.img ? '다른 사진으로' : '사진 고르기'}</button>
              <span className="exc-hint" style={{ flex: '1 1 160px' }}>바탕이 단순할수록 인물만 깔끔하게 남아요 · 투명 PNG도 돼요</span>
            </div>
            <div className="exc-row">
              <label>지우기</label>
              <input type="range" className="k-range" min={0} max={60} value={ascii.cut}
                onChange={e => setAscii({ cut: Number(e.target.value) })} />
              <span className="exc-v">{ascii.cut || '끔'}</span>
            </div>
            <div className="exc-row">
              <label>촘촘함</label>
              <input type="range" className="k-range" min={50} max={180} step={5} value={ascii.cols}
                onChange={e => setAscii({ cols: Number(e.target.value) })} />
              <span className="exc-v">{ascii.cols}</span>
            </div>
            <div className="exc-row">
              <label>진하기</label>
              <input type="range" className="k-range" min={10} max={100} value={ascii.ink}
                onChange={e => setAscii({ ink: Number(e.target.value) })} />
              <span className="exc-v">{ascii.ink}%</span>
            </div>
            <div className="exc-row">
              <label>위치</label>
              <div className="mini-seg">
                {([['l', '왼쪽'], ['c', '가운데'], ['r', '오른쪽']] as const).map(([k, l]) => (
                  <button key={k} type="button" className={ascii.pos === k ? 'on' : ''} onClick={() => setAscii({ pos: k })}>{l}</button>
                ))}
              </div>
            </div>
          </>
        ) : isHud ? (
          <div className="exc-row">
            <label>글씨</label>
            <div className="exc-hudtx">
              {['왼쪽 위', '오른쪽 위', '왼쪽 아래', '오른쪽 아래'].map((l, i) => (
                <input key={l} className="k-input" value={(st.hud ?? HUD_DEF)[i] ?? ''} maxLength={20} placeholder={`${l} (비우면 숨김)`}
                  onChange={e => { const h = [...(st.hud ?? HUD_DEF)]; h[i] = e.target.value; set({ hud: h }); }} />
              ))}
            </div>
          </div>
        ) : st.img ? (
          <>
            <div className="exc-row">
              <label>밝기</label>
              <input type="range" className="k-range" min={30} max={150} value={st.bright}
                onChange={e => set({ bright: Number(e.target.value) })} />
              <span className="exc-v">{st.bright}%</span>
            </div>
            <div className="exc-row">
              <label>블러</label>
              <input type="range" className="k-range" min={0} max={20} value={st.blur}
                onChange={e => set({ blur: Number(e.target.value) })} />
              <span className="exc-v">{st.blur}</span>
            </div>
          </>
        ) : (
          <div className="exc-row"><label>배경색</label><ColorField value={st.bg} onChange={bg => set({ bg })} /></div>
        )}
        {/* 사진 따로 넣기 — 가로 띠(글 위) / 세로 띠(글 왼쪽), 비율 가로 3.4:1 · 세로 1:2.5 */}
        {!isHud && <div className="exc-row">
          <label>사진</label>
          <div className="mini-seg">
            {([['none', '없음'], ['h', '▭ 가로 띠'], ['v', '▯ 세로 띠']] as const).map(([v, l]) => (
              <button key={v} type="button" className={(st.photoDir ?? 'none') === v ? 'on' : ''}
                onClick={() => { set({ photoDir: v }); if (v !== 'none' && !st.photo) setTimeout(() => photoRef.current?.click(), 0); }}>{l}</button>
            ))}
          </div>
          {st.photoDir && st.photoDir !== 'none' && (
            <button type="button" className={`exc-sw exc-up exc-photo ${st.photo ? 'on' : ''} ${st.photoDir}`}
              style={st.photo ? { backgroundImage: `url(${st.photo})` } : undefined}
              onClick={() => photoRef.current?.click()} data-tip={st.photo ? '사진 바꾸기' : '사진 올리기'}>{st.photo ? '' : '＋'}</button>
          )}
          <input ref={photoRef} type="file" accept="image/*" style={{ display: 'none' }}
            data-crop={st.photoDir === 'v' ? '2:5' : '17:5'}
            onChange={e => { const f = e.target.files?.[0]; e.target.value = ''; void upload(f, 'photo'); }} />
        </div>}
        </>)}
        <div className="exc-row">
          <label>글씨체</label>
          <KSelect minWidth={170} value={st.fontId} onChange={fontId => set({ fontId })}
            options={[{ value: '', label: '기본' },
              ...fonts.map(f => ({ value: f.id, label: <span style={{ fontFamily: familyOf(f.id) }}>{f.name}</span> }))]} />
        </div>
        {isCard && <div className="exc-row">
          <label>글씨색</label><ColorField value={st.color} onChange={color => set({ color })} />
          <span className="exc-quick">
            <button type="button" style={{ background: '#ffffff' }} onClick={() => set({ color: '#ffffff' })} data-tip="흰색" />
            <button type="button" style={{ background: '#2c3037' }} onClick={() => set({ color: '#2c3037' })} data-tip="검정" />
          </span>
        </div>}
        <div className="exc-row">
          <label>크기</label>
          <input type="range" className="k-range" min={24} max={64} value={st.size}
            onChange={e => set({ size: Number(e.target.value) })} />
          <span className="exc-v">{st.size}</span>
        </div>
      </div>
      <div className="form-actions" style={{ marginTop: 14 }}>
        <button className="btn btn-dark" disabled={busy} onClick={() => { void save(); }}>
          {busy ? '만드는 중…' : pages.length > 1 ? `🖼 이미지 ${pages.length}장 저장` : '🖼 이미지로 저장'}
        </button>
        <button className="btn btn-ghost" disabled={htmlBusy} onClick={() => { void copyHtml(); }}
          data-tip="발췌 이미지를 담은 HTML 코드 — 티스토리 등 블로그의 HTML 칸에 붙여 넣어 백업">
          {htmlBusy ? '만드는 중…' : '</> HTML로 복사'}
        </button>
      </div>
      {htmlCode && (
        <div className="exc-htmlcode">
          <div className="exc-htmlcode-h">
            <span>아래 코드를 모두 선택해 복사해 주세요 ({Math.round(htmlCode.length / 1024)}KB)</span>
            <button type="button" className="ghost" onClick={() => setHtmlCode('')}>닫기</button>
          </div>
          <textarea readOnly value={htmlCode} onFocus={e => e.currentTarget.select()} aria-label="HTML 코드" />
        </div>
      )}
    </div>
  );
}
