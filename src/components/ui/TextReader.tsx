'use client';
// 글자 읽기 (사용자 요청) — 글이 적힌 그림(프롬프트 캡처 등)을 넣으면 글로 바꿔 복사하기 편하게.
// 이 브라우저 안에서만 읽는다(그림은 어디에도 올라가지 않는다). 읽은 글은 고쳐서 복사할 수 있다.
import React, { useEffect, useRef, useState } from 'react';
import { ocrImage, ocrToText, type OcrPara } from '@/lib/ocrText';
import { CopyBtn } from '@/components/ui/PromptBackup';
import { useToast } from '@/components/ui/Toast';

const JOIN_KEY = 'ohome.textreader.join';

export function TextReader() {
  const toast = useToast();
  const [url, setUrl] = useState<string | null>(null);
  const [paras, setParas] = useState<OcrPara[] | null>(null);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [prog, setProg] = useState<{ p: number; label: string } | null>(null);
  const [join, setJoin] = useState(true);
  const [over, setOver] = useState(false);
  const inp = useRef<HTMLInputElement>(null);
  useEffect(() => { try { if (localStorage.getItem(JOIN_KEY) === '0') setJoin(false); } catch { /* 무시 */ } }, []);
  useEffect(() => () => { if (url) URL.revokeObjectURL(url); }, [url]);

  const load = async (f?: File | null) => {
    if (!f || busy) return;
    if (!f.type.startsWith('image/') && !/\.(png|webp|jpe?g|gif|bmp)$/i.test(f.name)) { toast('그림 파일을 넣어 주세요'); return; }
    setUrl(URL.createObjectURL(f)); setParas(null); setText(''); setBusy(true); setProg({ p: 0, label: '준비 중' });
    try {
      const r = await ocrImage(f, (p, label) => setProg({ p, label }));
      setParas(r);
      setText(ocrToText(r, join));
      if (!r.length) toast('그림에서 글자를 찾지 못했어요');
    } catch {
      toast('읽지 못했어요 — 인터넷 연결을 확인하고 다시 넣어 주세요');
    }
    setBusy(false); setProg(null);
  };

  const toggleJoin = (v: boolean) => {
    setJoin(v);
    try { localStorage.setItem(JOIN_KEY, v ? '1' : '0'); } catch { /* 무시 */ }
    if (paras) setText(ocrToText(paras, v));
  };

  // 붙여넣기(Ctrl+V)로도 넣을 수 있게 — 이 칸에 초점이 있을 때만
  const onPaste = (e: React.ClipboardEvent) => {
    const f = [...e.clipboardData.files].find(x => x.type.startsWith('image/'));
    if (f) { e.preventDefault(); void load(f); }
  };

  return (
    <div className="panel" style={{ padding: 24 }} onPaste={onPaste}>
      <h4 style={{ fontSize: 11.5, letterSpacing: '.12em', color: 'var(--faint)', margin: '0 0 6px' }}>TEXT READER</h4>
      <p className="hint" style={{ margin: '0 0 12px' }}>글이 적힌 그림을 넣으면 글자로 바꿔 줘요 · 영어·일본어·한국어 · 그림은 어디에도 올라가지 않아요</p>

      <div className={`ms-drop pr-drop ${over ? 'over' : ''} ${url ? 'has' : ''}`} role="button" tabIndex={0}
        onClick={() => inp.current?.click()}
        onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); inp.current?.click(); } }}
        onDragOver={e => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)}
        onDrop={e => { e.preventDefault(); setOver(false); void load(e.dataTransfer.files?.[0]); }}>
        {url ? '다른 그림 넣기' : '＋ 그림을 끌어다 놓거나 눌러서 고르기'}
      </div>
      <input ref={inp} type="file" accept="image/*" hidden data-nocrop
        onChange={e => { void load(e.target.files?.[0]); e.target.value = ''; }} />

      {url && (
        <div className="tr-wrap">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img className="tr-img" src={url} alt="" />
          <div className="tr-main">
            {busy && prog && (
              <div className="tr-prog">
                <span>{prog.label}… {Math.round(prog.p * 100)}%</span>
                <i><b style={{ width: `${Math.round(prog.p * 100)}%` }} /></i>
                <small>처음 한 번은 글자 사전을 받느라 조금 걸려요</small>
              </div>
            )}
            {!busy && paras && (<>
              <textarea className="pr-in tr-text" value={text} onChange={e => setText(e.target.value)} spellCheck={false}
                placeholder="찾은 글자가 없어요" />
              <div className="tr-actions">
                <label className="tr-join">
                  <input type="checkbox" checked={join} onChange={e => toggleJoin(e.target.checked)} />
                  꺾인 줄 이어 붙이기
                </label>
                <CopyBtn text={text} label="읽은 글자" caption="전부 복사" />
              </div>
              <p className="hint" style={{ margin: 0 }}>틀린 글자가 있을 수 있어요 — 칸에서 바로 고쳐서 복사하세요</p>
            </>)}
          </div>
        </div>
      )}
    </div>
  );
}
