// 그림 속 글자 읽기 (사용자 요청 — 마이페이지 「글자 읽기」)
// 프롬프트를 캡처한 그림 같은 것을 넣으면 글로 바꿔 준다. tesseract.js(OCR)로 이 브라우저 안에서만 읽는다.
// 처음 한 번 글자 사전(영어·일본어·한국어 약 6.5MB)을 받아 오고, 그 뒤엔 브라우저에 저장돼 빨라진다.
//
// 두 번 읽어 합친다: 영·일·한 같이 읽으면 일본어·한국어 줄은 잘 읽지만 영어에서 가끔 틀린다(quality → guality).
// 그래서 영어로 한 번 더 읽고, 영어로만 된 줄은 그쪽 결과로 바꿔 끼운다 (줄 위치로 짝을 맞춘다).
import type { Worker, Bbox } from 'tesseract.js';

export interface OcrLine { text: string; bbox: Bbox }
export type OcrPara = OcrLine[];

let workerP: Promise<Worker> | null = null;
let progressCb: ((p: number, label: string) => void) | null = null;

async function getWorker(): Promise<Worker> {
  if (!workerP) {
    workerP = (async () => {
      const { createWorker } = await import('tesseract.js');
      return createWorker(['eng', 'jpn', 'kor'], 1, {
        logger: m => {
          if (!progressCb) return;
          const label = m.status.includes('load') || m.status.includes('init') ? '글자 사전 받는 중' : '읽는 중';
          progressCb(m.progress ?? 0, label);
        },
      });
    })();
    workerP.catch(() => { workerP = null; });
  }
  return workerP;
}

const ascii = (s: string) => s.replace(/\s/g, '').length > 0 && /^[\x20-\x7e]+$/.test(s.trim());

async function readParas(w: Worker, img: Blob): Promise<OcrPara[]> {
  const r = await w.recognize(img, {}, { blocks: true, text: false });
  const out: OcrPara[] = [];
  for (const b of r.data.blocks ?? []) {
    for (const p of b.paragraphs) {
      const lines = p.lines.map(l => ({ text: l.text.replace(/\n$/, ''), bbox: l.bbox })).filter(l => l.text.trim());
      if (lines.length) out.push(lines);
    }
  }
  return out;
}

/** 세로로 가장 많이 겹치는 줄 */
function matchLine(l: OcrLine, cands: OcrLine[]): OcrLine | null {
  let best: OcrLine | null = null, bestOv = 0;
  for (const c of cands) {
    const ov = Math.min(l.bbox.y1, c.bbox.y1) - Math.max(l.bbox.y0, c.bbox.y0);
    const h = Math.min(l.bbox.y1 - l.bbox.y0, c.bbox.y1 - c.bbox.y0);
    if (h > 0 && ov / h > 0.6 && ov > bestOv) { best = c; bestOv = ov; }
  }
  return best;
}

/** 그림 → 문단(줄 목록)들 */
export async function ocrImage(img: Blob, onProgress?: (p: number, label: string) => void): Promise<OcrPara[]> {
  progressCb = onProgress ?? null;
  try {
    const w = await getWorker();
    const multi = await readParas(w, img);
    // 영어로만 된 줄이 있으면 영어 전용으로 한 번 더
    if (multi.some(p => p.some(l => ascii(l.text)))) {
      await w.reinitialize('eng');
      try {
        const eng = (await readParas(w, img)).flat();
        for (const p of multi) {
          for (const l of p) {
            if (!ascii(l.text)) continue;
            const m = matchLine(l, eng);
            if (m && ascii(m.text)) l.text = m.text;
          }
        }
      } finally { await w.reinitialize('eng+jpn+kor'); }
    }
    return multi;
  } finally { progressCb = null; }
}

const CJK = '\\u3000-\\u30ff\\u3400-\\u9fff\\uff00-\\uffef';   // 일본어·한자·전각 기호 (한글은 띄어쓰기가 있으므로 뺀다)

/** 읽은 글 다듬기 — join: 그림에서 자리가 모자라 꺾인 줄은 한 줄로 이어 붙인다 (문단 사이는 줄바꿈) */
export function ocrToText(paras: OcrPara[], join: boolean): string {
  const fixLine = (s: string) => s
    .replace(new RegExp(`([${CJK}])\\s+(?=[${CJK}])`, 'g'), '$1')   // 「 レ コー ド 」 → 「レコード」
    .replace(/:\s+(\d+(?:[.,]\d+)?\))/g, ':$1')                         // (area: 1.8) → (area:1.8)
    .replace(/:(\d+),(\d+)\)/g, ':$1.$2)')                               // 1,7) → 1.7)
    .replace(/\s{2,}/g, ' ')
    .trim();
  return paras.map(p => {
    const lines = p.map(l => fixLine(l.text)).filter(Boolean);
    if (!join) return lines.join('\n');
    return lines.reduce((acc, l) => {
      if (!acc) return l;
      if (/[A-Za-z]-$/.test(acc) && /^[a-z]/.test(l)) return acc + l;        // heart- / shaped
      if (new RegExp(`[${CJK}]$`).test(acc) && new RegExp(`^[${CJK}]`).test(l)) return acc + l;
      return `${acc} ${l}`;
    }, '');
  }).join('\n');
}
