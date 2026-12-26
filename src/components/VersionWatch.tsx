'use client';
// 새 배포 알아채기 (사용자 요청 — 발췌기에 넣은 새 기능이 가끔 안 보임).
// 휴대폰은 열어 둔 탭·홈 화면 앱을 며칠씩 옛 화면 그대로 살려 두어, 새로 배포해도 예전 기능만 보인다.
// 화면으로 돌아올 때와 10분마다 판 번호를 물어 다르면:
//  · 적고 있던 글이 없으면 바로 새로고침
//  · 적던 글이 있으면 아래에 「새로고침」 띠만 띄운다 (누르면 새로고침 — 적던 글이 날아가지 않게)
import { useEffect, useState } from 'react';

const MINE = process.env.NEXT_PUBLIC_BUILD ?? '';

/** 화면에 적어 둔 글이 있는지 — 있으면 저절로 새로고침하지 않는다 */
function typing() {
  const els = document.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>('textarea, input[type="text"], input:not([type]), [contenteditable="true"]');
  for (const el of els) {
    if (el instanceof HTMLElement && el.isContentEditable) { if ((el.textContent ?? '').trim()) return true; continue; }
    if ((el.value ?? '').trim() && el.value !== el.defaultValue) return true;
  }
  return false;
}

export function VersionWatch() {
  const [stale, setStale] = useState(false);
  useEffect(() => {
    if (!MINE) return;
    let busy = false;
    const check = async () => {
      if (busy || document.visibilityState !== 'visible') return;
      busy = true;
      try {
        const r = await fetch('/api/version', { cache: 'no-store' });
        const { v } = await r.json() as { v?: string };
        if (v && v !== MINE) {
          // 같은 판으로 두 번 저절로 새로고침하지 않는다 — 그래도 옛 화면이면(캐시 등) 띠로만 알린다
          let tried = '';
          try { tried = sessionStorage.getItem('ohome.reloadFor') ?? ''; } catch { /* 무시 */ }
          if (tried !== v && !typing() && !document.querySelector('.modal-ov, [role="dialog"]')) {
            try { sessionStorage.setItem('ohome.reloadFor', v); } catch { /* 무시 */ }
            location.reload();
          } else setStale(true);
        }
      } catch { /* 오프라인 등 — 다음에 */ }
      busy = false;
    };
    check();
    const onVis = () => { if (document.visibilityState === 'visible') check(); };
    document.addEventListener('visibilitychange', onVis);
    window.addEventListener('focus', onVis);
    const t = setInterval(check, 10 * 60_000);
    return () => { document.removeEventListener('visibilitychange', onVis); window.removeEventListener('focus', onVis); clearInterval(t); };
  }, []);
  if (!stale) return null;
  return (
    <div className="vw-bar" role="status">
      <span>홈페이지가 새로 바뀌었어요</span>
      <button type="button" onClick={() => location.reload()}>새로고침</button>
      <button type="button" className="x" aria-label="닫기" onClick={() => setStale(false)}>✕</button>
    </div>
  );
}
