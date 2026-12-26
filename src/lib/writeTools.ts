// 글쓰기 도구 — 로그 정리 · 맞춤법 검사
// 둘 다 「범위」를 받는다: 드래그로 고른 부분이 있으면 그 부분만, 없으면 글 전체 (호출하는 쪽이 정한다).
import { splitStatusTags } from './statusCard';

/* ==========================================================
   로그 정리 — 마크다운 + 앞뒤에 마크다운이 없는 문장은 ""로 감싼다
   ========================================================== */

/** 줄 앞에 오는 마크다운 — 제목 · 인용 · 목록 · 코드 · 표 · 이미지/링크 · 구분선 · 강조 시작 · HTML */
const MD_HEAD = /^(#{1,6}\s|>|[-*+]\s|\d+[.)]\s|```|~~~|\||!\[|\[[^\]]*\]\(|(-{3,}|\*{3,}|_{3,})\s*$|[*_~`]|<[a-z!/])/i;
/** 줄 끝에 오는 마크다운 — 강조·코드 닫기, 링크·이미지 닫기, 표 */
const MD_TAIL = /([*_~`]|\]\([^)]*\)|\|)$/;
/** 이미 따옴표로 감싼 문장 */
const QUOTED = /^(["“”'‘「『«].*["“”'’」』»]|["“][^"”]*)$/;
/** 「이름: 대사」 — 이름은 공백 없이 20자 이내, 앞에 [시각] 같은 머리표가 붙어도 된다 */
const SPEAKER = /^((?:\[[^\]]{1,20}\]\s*)?)([^\s:：\[\]"“]{1,20})\s*[:：]\s*(?!\/\/)(.+)$/;

/** 주소 한 줄은 그대로 — 마크다운이 자동 링크로 만든다 */
const URL_LINE = /^<?https?:\/\/\S+>?$/;
const hasMd = (t: string) => MD_HEAD.test(t) || MD_TAIL.test(t) || URL_LINE.test(t);

/** 줄 앞 블록 마크다운 — 제목 · 인용 · 목록 · 코드 · 표 · 이미지/링크 · 구분선 · HTML (강조 *…* 는 뺀 것) */
const BLOCK_HEAD = /^(#{1,6}\s|>|[-+]\s|\*\s|\d+[.)]\s|```|~~~|\||!\[|\[[^\]]*\]\(|(-{3,}|\*{3,}|_{3,})\s*$|<[a-z!/])/i;
/** 강조 조각 — **굵게** 또는 *기울임* */
const EMPH = /(\*\*[^*\n]+?\*\*|\*[^*\n]+?\*)/;

/**
 * 한 문단 안에 *강조*와 그냥 글이 섞여 있으면 (사용자 요청)
 * 강조는 그대로 두고 나머지 글만 ""로 감싼다 — Deine Hände... *걸으며 말했다.* ...you have → "Deine Hände..." *걸으며 말했다.* "...you have"
 * 섞여 있지 않으면 null
 */
function tidyMixed(line: string): string | null {
  if (BLOCK_HEAD.test(line) || !EMPH.test(line)) return null;
  const parts = line.split(EMPH);
  const plain = parts.filter((_, i) => i % 2 === 0).map(t => t.trim());
  // 강조 바깥에 글자가 없으면 섞인 게 아니다 (*지문*만 있는 줄)
  if (!plain.some(t => /[\p{L}\p{N}]/u.test(t))) return null;
  const out: string[] = [];
  parts.forEach((t, i) => {
    const v = t.trim();
    if (!v) return;
    if (i % 2 === 1 || QUOTED.test(v) || !/[\p{L}\p{N}]/u.test(v)) out.push(v);
    else out.push(`"${v}"`);
  });
  return out.join(' ');
}

function tidyLine(raw: string): string {
  const line = raw.trim();
  if (!line) return line;
  const sp = MD_HEAD.test(line) ? null : line.match(SPEAKER);   // 줄이 마크다운으로 시작하면(*지문: …* 등) 대사로 보지 않는다
  if (!sp) {
    const mixed = tidyMixed(line);
    if (mixed !== null) return mixed;
  }
  if (!sp && (hasMd(line) || QUOTED.test(line))) return line;
  if (sp) {
    const [, pre, name, said] = sp;
    const body = said.trim();
    const m = tidyMixed(body);
    if (m !== null) return `${pre}${name}: ${m}`;
    if (hasMd(body) || QUOTED.test(body)) return `${pre}${name}: ${body}`;
    return `${pre}${name}: "${body}"`;
  }
  return `"${line}"`;
}

/**
 * 로그 한 덩어리를 정리한다.
 * · 줄마다: 앞뒤에 마크다운이 없으면 "문장" — 이미 따옴표거나 마크다운(*지문*, > 인용, # 제목 …)이면 그대로
 * · 「이름: 대사」는 대사만 감싼다
 * · 한 줄에 *강조*와 그냥 글이 섞이면 강조는 두고 나머지만 감싼다
 * · <sub>…</sub> 줄은 바로 위 글 아래에 붙이고, <br>은 지운다
 * · 마크다운은 한 줄 바꿈을 이어 붙이므로, 줄마다 빈 줄을 하나씩 둬 각자 문단이 되게 한다
 * · 코드 블록(```) 안은 손대지 않는다
 */
export interface TidyOpt {
  /** 발췌기 (사용자 요청) — ( ) 안의 글은 <br><sub>( )</sub> 로 줄 끝에 작게 */
  subParen?: boolean;
  /** 글쓰기·발췌기 (사용자 요청) — {{img::…}} 이미지 자리표시는 지운다 */
  dropImg?: boolean;
}

export function tidyLog(text: string, opt: TidyOpt = {}): string {
  if (opt.dropImg) text = text.replace(/[ \t]*\{\{\s*img\s*::[^{}]*\}\}/gi, '');
  // 상태창 태그(<JISUNWOO …/>)는 손대지 않고 제 문단으로 둔다 (사용자 요청)
  const parts = splitStatusTags(text);
  if (parts.some(p => p.tag)) {
    return parts.map(p => (p.tag ? p.text.trim() : tidyLogLines(p.text, opt))).filter(Boolean).join('\n\n');
  }
  return tidyLogLines(text, opt);
}

/** 줄에서 ( ) · （ ） 덩이를 떼어 낸다 — 이미 <sub>로 감싼 것도 다시 풀어서 (여러 번 정리해도 같게) */
function pullParens(line: string): { rest: string; subs: string[] } {
  const subs: string[] = [];
  const rest = line
    .replace(/<sub>\s*([(（][^()（）\n]*[)）])\s*<\/sub>/gi, '$1')
    .replace(/[ \t]*([(（][^()（）\n]*[)）])/g, (_, g: string) => { subs.push(g.trim()); return ''; })
    .replace(/[ \t]{2,}/g, ' ');
  return { rest, subs };
}

function tidyLogLines(text: string, opt: TidyOpt = {}): string {
  // <br>은 지운다 (사용자 요청)
  const lines = text.replace(/\r\n?/g, '\n').replace(/[ \t]*<br\s*\/?>[ \t]*/gi, ' ').split('\n');
  const out: string[] = [];
  let fence = false;
  let codeBuf: string[] = [];
  const push = (s: string) => { if (s) out.push(s); };
  for (const l of lines) {
    const t = l.trim();
    if (/^(```|~~~)/.test(t)) {
      if (fence) { codeBuf.push(l); push(codeBuf.join('\n')); codeBuf = []; fence = false; }
      else { fence = true; codeBuf = [l]; }
      continue;
    }
    if (fence) { codeBuf.push(l); continue; }
    // 목록·표가 이어지는 줄은 문단으로 떼지 않는다
    const prev = out[out.length - 1];
    const cont = prev !== undefined && (/^\|/.test(t) && /^\|/.test(prev.split('\n').pop() ?? '')
      || /^([-*+]\s|\d+[.)]\s)/.test(t) && /^([-*+]\s|\d+[.)]\s)/.test(prev.split('\n').pop() ?? ''));
    let tidy: string;
    if (opt.subParen) {
      const { rest, subs } = pullParens(l);
      const tail = subs.map(g => `<br><sub>${g}</sub>`).join('');
      if (rest.trim()) tidy = tidyLine(rest) + tail;
      else if (subs.length) {
        // 괄호만 있는 줄 — 바로 위 글 끝에 붙인다
        if (prev !== undefined) { out[out.length - 1] = `${prev}${tail}`; continue; }
        tidy = `<sub>${subs.join(' ')}</sub>`;
      } else tidy = '';
    } else tidy = tidyLine(l);
    if (!tidy) continue;
    // <sub>…</sub> 줄은 바로 위 글 바로 아래에 붙인다 (사용자 요청) — 빈 줄 없이, 마크다운 줄바꿈(끝 공백 둘)으로
    if (/^<sub>[\s\S]*<\/sub>$/i.test(tidy) && prev !== undefined) { out[out.length - 1] = `${prev}  \n${tidy}`; continue; }
    if (cont) out[out.length - 1] = `${prev}\n${tidy}`;
    else push(tidy);
  }
  if (fence) push(codeBuf.join('\n'));   // 닫히지 않은 코드 블록은 그대로
  return out.join('\n\n');
}

/** 범위를 줄 단위로 넓힌다 — 로그 정리는 줄을 다루므로 드래그가 줄 중간에서 시작·끝나도 그 줄 전체를 */
export function expandToLines(text: string, from: number, to: number): [number, number] {
  const s = text.lastIndexOf('\n', Math.max(0, from - 1)) + 1;
  let e = text.indexOf('\n', to > from && text[to - 1] === '\n' ? to - 1 : to);
  if (e < 0) e = text.length;
  return [from === 0 ? 0 : s, e];
}

/* ==========================================================
   맞춤법 검사 — 자주 틀리는 표현 사전 (브라우저 안에서만 돈다, 글이 밖으로 나가지 않음)
   문맥을 봐야 하는 것(로서/로써, 던지/든지 …)은 오탐이 많아 넣지 않았다.
   ========================================================== */

export interface SpellIssue {
  id: string;
  from: number;          // 글(또는 노드) 안의 위치
  to: number;
  wrong: string;
  fix: string;
  why: string;
}

interface Rule {
  re: RegExp;                                   // g 플래그 필수
  fix: string | ((m: RegExpExecArray) => string | null);  // null = 이번 일치는 건너뜀
  why: string;
}

/** 한글 음절의 받침이 ㄹ인가 */
const hasRieul = (ch: string) => {
  const c = ch.charCodeAt(0) - 0xac00;
  return c >= 0 && c < 11172 && c % 28 === 8;
};
/** 앞이 한글이 아닐 때만 — 단어 중간에서 걸리지 않게 */
const B = '(?<![가-힣])';

const W = (wrong: string, fix: string, why: string, start = true): Rule =>
  ({ re: new RegExp(`${start ? B : ''}${wrong}`, 'g'), fix, why });

const RULES: Rule[] = [
  // 되/돼
  W('됬', '됐', '「되었」의 준말은 「됐」'),
  W('됀', '된', '「됀」은 없는 글자 — 「된」'),
  { re: /되(요|서)/g, fix: m => `돼${m[1]}`, why: '「되어요·되어서」의 준말은 「돼요·돼서」' },
  { re: /되도(?!록)/g, fix: '돼도', why: '「되어도」의 준말은 「돼도」' },
  { re: /돼(고|는|니|면|며|던|겠|기|자)/g, fix: m => `되${m[1]}`, why: '「되-」 뒤에 바로 어미가 붙을 때는 「되」' },
  // 안/않
  { re: /않\s(해|했|돼|됐|되|가|갔|와|왔|먹|봐|보|할|갈|올|줘|줄|된|하)/g, fix: m => `안 ${m[1]}`, why: '뒤 말을 부정할 때는 「안」 (「않」은 「-지 않다」)' },
  { re: /([가-힣])지않/g, fix: m => `${m[1]}지 않`, why: '「-지 않다」는 띄어 씀' },
  // 왠/웬
  { re: /왠(?!지)/g, fix: '웬', why: '「왠」은 「왠지」에만 — 나머지는 「웬」 (웬일·웬만하다)' },
  W('웬지', '왠지', '「왜인지」의 준말은 「왠지」'),
  // ㄹ게 / ㄹ께
  { re: /([가-힣])께(?=요|[\s.,!?~…"'”’)]|$)/g, fix: m => (hasRieul(m[1]) ? `${m[1]}게` : null), why: '「-ㄹ게」는 소리와 달리 「게」로 적음' },
  { re: /([가-힣])껄(?=요|[\s.,!?~…"'”’)]|$)/g, fix: m => (hasRieul(m[1]) ? `${m[1]}걸` : null), why: '「-ㄹ걸」은 「걸」로 적음' },
  // 의존명사 띄어쓰기
  { re: /([가-힣])수(있|없)/g, fix: m => (hasRieul(m[1]) ? `${m[1]} 수 ${m[2]}` : null), why: '「-ㄹ 수 있다/없다」는 띄어 씀' },
  { re: /([가-힣]) 수(있|없)/g, fix: m => `${m[1]} 수 ${m[2]}`, why: '「수 있다/없다」는 띄어 씀' },
  { re: /([가-힣])것(같|이다|이야|이에요|이었)/g, fix: m => (hasRieul(m[1]) ? `${m[1]} 것${m[2] === '같' ? ' ' : ''}${m[2]}` : null), why: '「-ㄹ 것」은 띄어 씀' },
  { re: /(?<![가-힣])몇(번|개|명|시|살|초|달)/g, fix: m => `몇 ${m[1]}`, why: '「몇」 뒤 단위는 띄어 씀' },
  // 자주 틀리는 낱말
  { re: /몇\s?일/g, fix: '며칠', why: '「몇 일」이 아니라 「며칠」' },
  W('어떻해', '어떡해', '「어떻게 해」의 준말은 「어떡해」', false),
  W('어떻하', '어떡하', '「어떻게 하-」의 준말은 「어떡하-」', false),
  W('어떡게', '어떻게', '「어떡게」가 아니라 「어떻게」', false),
  W('금새', '금세', '「금시에」의 준말은 「금세」'),
  W('요세', '요새', '「요사이」의 준말은 「요새」'),
  W('오랫만', '오랜만', '「오래간만」의 준말은 「오랜만」'),
  W('오랬만', '오랜만', '「오래간만」의 준말은 「오랜만」'),
  W('오랜동안', '오랫동안', '「오랫동안」'),
  W('희안', '희한', '「희한하다」'),
  W('설겆이', '설거지', '「설거지」'),
  W('역활', '역할', '「역할」'),
  { re: /(?<![가-힣])일부로(?!서|써)/g, fix: '일부러', why: '「일부러」' },
  W('어의없', '어이없', '「어이없다」'),
  W('어의가 없', '어이가 없', '「어이가 없다」'),
  W('문안하', '무난하', '「무난하다」 (문안 = 웃어른께 안부를 여쭘)'),
  W('바램', '바람', '「바라다」의 명사는 「바람」'),
  W('갯수', '개수', '「개수」 — 사이시옷 없음'),
  W('뵈요', '봬요', '「뵈어요」의 준말은 「봬요」'),
  W('뵜', '뵀', '「뵈었」의 준말은 「뵀」'),
  W('내꺼', '내 거', '「내 거」 — 「것」의 구어는 「거」, 띄어 씀'),
  W('니꺼', '네 거', '「네 거」'),
  W('너꺼', '너 거', '「너 거」 — 띄어 씀'),
  W('쉽상', '십상', '「십상」'),
  W('아니예요', '아니에요', '「아니-」 + 「-에요」 → 「아니에요」', false),
  { re: /(거|꺼)에요/g, fix: '거예요', why: '「거」 + 「이에요」 → 「거예요」' },
  W('할려고', '하려고', '「-려고」 — 「ㄹ」을 덧붙이지 않음'),
  W('할려면', '하려면', '「-려면」 — 「ㄹ」을 덧붙이지 않음'),
  W('할려는', '하려는', '「-려는」 — 「ㄹ」을 덧붙이지 않음'),
  W('갈려고', '가려고', '「-려고」 — 「ㄹ」을 덧붙이지 않음'),
  W('볼려고', '보려고', '「-려고」 — 「ㄹ」을 덧붙이지 않음'),
  W('먹을려고', '먹으려고', '「-으려고」 — 「ㄹ」을 덧붙이지 않음'),
  W('될려고', '되려고', '「-려고」 — 「ㄹ」을 덧붙이지 않음'),
  W('세째', '셋째', '「셋째」'),
  W('깨끗히', '깨끗이', '「깨끗이」'),
  W('틈틈히', '틈틈이', '「틈틈이」'),
  W('곰곰히', '곰곰이', '「곰곰이」'),
  W('일일히', '일일이', '「일일이」'),
  W('꼼꼼이', '꼼꼼히', '「꼼꼼히」'),
  W('솔직이', '솔직히', '「솔직히」'),
  W('가만이', '가만히', '「가만히」'),
  W('조용이', '조용히', '「조용히」'),
  W('시덥잖', '시답잖', '「시답잖다」'),
  W('애띤', '앳된', '「앳되다」'),
  W('핼쓱', '핼쑥', '「핼쑥하다」'),
  W('구지', '굳이', '「굳이」'),
  W('어줍잖', '어쭙잖', '「어쭙잖다」'),
  W('짜집기', '짜깁기', '「짜깁기」'),
  { re: /(?<![가-힣])들어나(?!가|오|와|갔|왔|간|온)/g, fix: '드러나', why: '「드러나다」' },
  W('설레임', '설렘', '「설레다」의 명사는 「설렘」'),
  W('설레이', '설레', '「설레다」 — 「이」를 덧붙이지 않음'),
  W('헤매이', '헤매', '「헤매다」 — 「이」를 덧붙이지 않음'),
  W('비로서', '비로소', '「비로소」'),
  W('곱배기', '곱빼기', '「곱빼기」'),
  W('뒷처리', '뒤처리', '거센소리 앞에는 사이시옷을 쓰지 않음'),
  W('윗층', '위층', '거센소리 앞에는 사이시옷을 쓰지 않음'),
  W('윗쪽', '위쪽', '된소리 앞에는 사이시옷을 쓰지 않음'),
  W('뒷쪽', '뒤쪽', '된소리 앞에는 사이시옷을 쓰지 않음'),
  W('아뭏든', '아무튼', '「아무튼」'),
  W('아무턴', '아무튼', '「아무튼」'),
  W('가르키', '가리키', '방향을 짚을 때는 「가리키다」'),
  { re: /(?<![가-힣])예기(?!치)/g, fix: '얘기', why: '「이야기」의 준말은 「얘기」' },
  W('알맞는', '알맞은', '형용사는 「-은」 — 「알맞은」'),
  W('걸맞는', '걸맞은', '형용사는 「-은」 — 「걸맞은」'),
  { re: /(있|없|했|였|겠)슴(?![가-힣])/g, fix: m => `${m[1]}음`, why: '명사형은 「-음」' },
  W('돌맹이', '돌멩이', '「돌멩이」'),
  W('넓다랗', '널따랗', '「널따랗다」'),
  W('짧다랗', '짤따랗', '「짤따랗다」'),
  W('어쨋든', '어쨌든', '「어찌했든」의 준말은 「어쨌든」'),
  W('어쨋거나', '어쨌거나', '「어쨌거나」'),
  W('그리고나서', '그러고 나서', '「그리고」는 접속 부사 — 「그러고 나서」'),
  W('잠궈', '잠가', '「잠그다」 → 「잠가」'),
  W('잠궜', '잠갔', '「잠그다」 → 「잠갔」'),
  W('담궈', '담가', '「담그다」 → 「담가」'),
  W('담궜', '담갔', '「담그다」 → 「담갔」'),
  W('치뤄', '치러', '「치르다」 → 「치러」'),
  W('치뤘', '치렀', '「치르다」 → 「치렀」'),
  W('삼가해', '삼가', '「삼가다」 → 「삼가」'),
  W('삼가하', '삼가', '「삼가다」 — 「하」를 덧붙이지 않음'),
  W('날라가', '날아가', '「날아가다」'),
  W('날라갔', '날아갔', '「날아가다」'),
  W('끼여들', '끼어들', '「끼어들다」'),
  W('맛배기', '맛보기', '「맛보기」'),
  // 문장부호·띄어쓰기
  { re: /(?<=\S) {2,}(?=\S)/g, fix: ' ', why: '띄어쓰기는 한 칸' },
  { re: /(?<=[가-힣a-zA-Z0-9]) +([,.!?])(?=\s|$)/g, fix: m => m[1], why: '문장부호는 앞말에 붙여 씀' },
  { re: /([,])(?=[가-힣a-zA-Z])/g, fix: ', ', why: '쉼표 뒤는 한 칸 띄움' },
];

/** 글에서 맞춤법 의심 표현을 찾는다 — base는 위치 보정값(노드 시작 위치 등) */
export function findSpelling(text: string, base = 0): SpellIssue[] {
  const out: SpellIssue[] = [];
  for (const r of RULES) {
    r.re.lastIndex = 0;
    let m: RegExpExecArray | null;
    while ((m = r.re.exec(text))) {
      if (m[0] === '') { r.re.lastIndex++; continue; }
      const fix = typeof r.fix === 'string' ? r.fix : r.fix(m);
      if (fix === null || fix === m[0]) continue;
      out.push({ id: '', from: base + m.index, to: base + m.index + m[0].length, wrong: m[0], fix, why: r.why });
    }
  }
  // 앞에서부터, 겹치면 먼저 걸린(긴) 것만
  out.sort((a, b) => a.from - b.from || (b.to - b.from) - (a.to - a.from));
  const kept: SpellIssue[] = [];
  for (const i of out) {
    const last = kept[kept.length - 1];
    if (last && i.from < last.to) continue;
    kept.push({ ...i, id: `${i.from}-${i.wrong}` });
  }
  return kept;
}
