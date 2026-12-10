// 태그 뽑기용 목록 — NovelAI에서 잘 먹히는 단부루식 영어 태그와 한글 뜻 (성인용 태그는 넣지 않는다)
export type TagCat = 'bg' | 'pose' | 'outfit' | 'mood';
export const TAG_CATS: [TagCat, string][] = [['bg', '배경'], ['pose', '포즈'], ['outfit', '의상'], ['mood', '분위기']];

const t = (s: string): [string, string][] =>
  s.trim().split('\n').map(l => l.split('|').map(x => x.trim()) as [string, string]);

export const TAG_POOL: Record<TagCat, [string, string][]> = {
  bg: t(`
cherry blossoms|벚꽃
night sky|밤하늘
starry sky|별이 가득한 하늘
sunset|노을
sunrise|해돋이
cloudy sky|흐린 하늘
blue sky|파란 하늘
rain|비
snow|눈
fog|안개
beach|해변
ocean|바다
underwater|물속
lake|호수
river|강
waterfall|폭포
forest|숲
flower field|꽃밭
sunflower field|해바라기 밭
meadow|초원
mountain|산
desert|사막
cave|동굴
city|도시
cityscape|도시 풍경
city lights|도시 불빛
rooftop|옥상
street|거리
alley|골목
crosswalk|횡단보도
train station|기차역
train interior|기차 안
bus stop|버스 정류장
bridge|다리
classroom|교실
school hallway|학교 복도
library|도서관
cafe|카페
restaurant|식당
bar|바
bedroom|침실
living room|거실
kitchen|부엌
bathroom|욕실
window|창가
balcony|발코니
garden|정원
greenhouse|온실
park|공원
shrine|신사
temple|절
castle|성
church|교회
ruins|폐허
amusement park|놀이공원
ferris wheel|관람차
aquarium|수족관
festival|축제
night market|야시장
convenience store|편의점
stage|무대
concert|콘서트
space|우주
moon|달
autumn leaves|단풍
`),
  pose: t(`
standing|서 있기
sitting|앉아 있기
kneeling|무릎 꿇기
squatting|쪼그려 앉기
lying|누워 있기
lying on back|바로 눕기
lying on stomach|엎드리기
on side|옆으로 눕기
seiza|정좌
indian style|양반다리
sitting on chair|의자에 앉기
sitting on floor|바닥에 앉기
sitting on bed|침대에 앉기
crossed legs|다리 꼬기
knees to chest|무릎 끌어안기
leaning forward|앞으로 숙이기
leaning back|뒤로 기대기
leaning against wall|벽에 기대기
walking|걷기
running|달리기
jumping|점프
dancing|춤추기
stretching|기지개
looking back|뒤돌아보기
looking up|올려다보기
looking down|내려다보기
looking away|시선 피하기
looking at viewer|정면 응시
head tilt|고개 갸웃
hand on own cheek|볼에 손
hand on own chin|턱 괴기
hand on own chest|가슴에 손
hand on hip|허리에 손
hands in pockets|주머니에 손
arms behind back|뒷짐
arms up|팔 올리기
arms crossed|팔짱
outstretched arm|팔 뻗기
reaching towards viewer|이쪽으로 손 뻗기
peace sign|브이
waving|손 흔들기
pointing|가리키기
finger to mouth|입에 손가락
covering mouth|입 가리기
hand in own hair|머리 넘기기
adjusting hair|머리 만지기
holding umbrella|우산 들기
holding cup|컵 들기
holding book|책 들기
holding flower|꽃 들기
holding phone|폰 들기
reading|독서
eating|먹기
drinking|마시기
sleeping|잠들기
hugging own legs|다리 끌어안기
heart hands|하트 손
v arms|양손 브이
salute|경례
`),
  outfit: t(`
white dress|흰 원피스
sundress|여름 원피스
black dress|검은 드레스
evening gown|이브닝 드레스
wedding dress|웨딩드레스
cardigan|가디건
sweater|스웨터
turtleneck|터틀넥
hoodie|후드티
t-shirt|티셔츠
white shirt|흰 셔츠
blouse|블라우스
collared shirt|셔츠 깃
vest|조끼
jacket|재킷
leather jacket|가죽 재킷
denim jacket|청재킷
coat|코트
trench coat|트렌치코트
duffel coat|떡볶이 코트
cape|망토
suit|정장
necktie|넥타이
bow tie|나비넥타이
school uniform|교복
serafuku|세일러복
blazer|블레이저
pleated skirt|주름치마
long skirt|롱스커트
miniskirt|미니스커트
jeans|청바지
shorts|반바지
overalls|멜빵바지
kimono|기모노
yukata|유카타
hanbok|한복
china dress|치파오
maid|메이드복
apron|앞치마
nurse|간호사복
witch|마녀 옷
gothic lolita|고딕 로리타
sweater vest|니트 조끼
off-shoulder sweater|오프숄더 니트
raincoat|우비
pajamas|잠옷
sportswear|운동복
track suit|트레이닝복
scarf|목도리
beret|베레모
hat|모자
baseball cap|야구모자
headphones|헤드폰
glasses|안경
ribbon|리본
hair ornament|머리 장식
gloves|장갑
thighhighs|니삭스
pantyhose|스타킹
boots|부츠
loafers|로퍼
sneakers|운동화
`),
  mood: t(`
melancholic|쓸쓸한
peaceful|평화로운
cheerful|밝은
dreamy|몽환적
nostalgic|그리운
romantic|로맨틱
mysterious|신비로운
lonely|외로운
cozy|아늑한
serene|고요한
dramatic|극적인
dark|어두운
ethereal|비현실적
whimsical|엉뚱한
elegant|우아한
soft lighting|부드러운 빛
backlighting|역광
rim light|윤곽광
sunlight|햇빛
dappled sunlight|나뭇잎 사이 햇살
light rays|빛줄기
golden hour|골든아워
blue hour|블루아워
moonlight|달빛
candlelight|촛불
neon lights|네온
lens flare|렌즈 플레어
bokeh|보케
depth of field|심도
chromatic aberration|색수차
film grain|필름 그레인
bloom|번짐
glowing|빛나는
sparkle|반짝임
light particles|빛 입자
floating petals|흩날리는 꽃잎
falling leaves|떨어지는 잎
bubbles|비눗방울
wind|바람
pastel colors|파스텔톤
muted colors|차분한 색
vivid colors|선명한 색
monochrome|흑백
sepia|세피아
limited palette|제한된 색
high contrast|강한 대비
warm colors|따뜻한 색
cool colors|차가운 색
watercolor|수채화
oil painting|유화
sketch|스케치
anime coloring|애니 채색
cinematic|영화 같은
vignette|비네팅
`),
};
