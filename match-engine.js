// All text processing and assignment run in this browser.
export const criteria = [
  ['ideal', '이상형과 실제 모습', 5], ['values', '결혼관·가치관', 4],
  ['age', '나이', 4], ['style', '연애 스타일', 3], ['interests', '공통 관심사', 3],
  ['region', '사는 곳', 3], ['religion', '종교', 3], ['smoke', '흡연', 2],
  ['drink', '음주', 1], ['marital', '싱글/돌싱', 1], ['mbti', 'MBTI', 1]
];
export const defaultWeights = Object.fromEntries(criteria.map(([key, , n]) => [key, n]));
const clean = s => String(s ?? '').normalize('NFKC').trim();
const number = s => Number(clean(s).match(/\d+(?:\.\d+)?/)?.[0]) || 0;
const mean = values => values.reduce((sum, n) => sum + n, 0) / values.length;
const unique = items => [...new Set(items)];
const together = (a, b) => a.filter(x => b.includes(x));
const noPreference = /무관|상관\s*없|관계\s*없|상관\s*안|신경\s*안|제한\s*없|아무나|가리지\s*않/;
const idealCue = /이상형|이상적|원하시는\s*(?:상대|이성)|상대(?:방)?(?:의|에게|가|는|방)?|이성(?:의|에게|은|을|과|이)|선호(?:하는|하시는|하나요|도|\s*조건)|파트너/;
const traits = {
  '다정함': /다정|따뜻|스윗|따스|자상|친절/, '유쾌함': /유머|유쾌|재밌|재미있|웃긴|잘\s*웃/,
  '차분함': /차분|침착|조용|평온/, '활발함': /활발|활동적|외향|에너지/, '성실함': /성실|근면|꾸준|부지런/,
  '솔직함': /솔직|정직|진솔/, '배려': /배려|이해심|공감|존중/, '책임감': /책임|믿음직|신뢰/
};
const valueTerms = {
  '가족': /가족|가정적|화목/, '신뢰': /신뢰|믿음|거짓말|정직/, '존중': /존중|배려|이해|예의/,
  '성장': /성장|자기계발|자기개발|배움/, '안정': /안정|편안|평온/, '대화': /대화|소통|의논/,
  '독립': /독립|각자|개인\s*시간/, '도전': /도전|모험/, '경제': /경제|저축|재테크/
};
const styleTerms = {
  '자주 연락': /자주\s*(?:연락|통화)|(?:연락|통화).{0,6}자주|매일\s*(?:통화|연락)/,
  '개인 시간': /개인\s*시간|각자|독립|혼자만|간섭\s*없/, '대화로 해결': /대화|소통|솔직/,
  '적극적인 표현': /표현|애정표현|적극/, '천천히 알아가기': /천천히|서서히|신중/,
  '함께하는 시간': /함께|같이|자주\s*만나/, '편안함': /편안|안정|친구\s*같/
};
const hobbies = {
  '산책': /산책|걷기/, '등산': /등산|트레킹|하이킹/, '러닝': /러닝|런닝|조깅|달리기|마라톤/,
  '운동': /헬스|웨이트|근력|피트니스|운동/, '여행': /여행|캠핑|차박/,
  '영화': /영화|시네마/, '독서': /독서|책\s*(?:읽|보기)/, '음악': /음악|악기|노래|콘서트|공연/,
  '요리': /요리|베이킹/, '맛집': /맛집|미식/, '카페': /카페|커피/, '전시': /전시|미술|갤러리/,
  '게임': /게임|보드게임/, '사진': /사진|촬영/, '수영': /수영/, '테니스': /테니스/,
  '축구': /축구|풋살/, '자전거': /자전거|사이클/, '반려동물': /강아지|고양이|반려동물/
};
const tags = (s, dict) => Object.keys(dict).filter(key => dict[key].test(s));
function habits(text, axis) {
  if (axis === 'smoke') {
    if (/비\s*흡연|금연|노담|담배.{0,6}(?:않|안\s*(?:피|펴)|싫)|(?:흡연|담배)\s*[:：]?\s*(?:안|안함|없|X)|안\s*(?:피워|피움|피우|피웁|펴요)|피(?:우)?지\s*않/i.test(text)) return '비흡연';
    if (/흡연|애연|연초|전자\s*담배|담배.{0,5}(?:피우|피워|펴요)/.test(text)) return '흡연';
  }
  if (axis === 'religion') {
    if (/무교|무종교|무신론|종교.{0,4}없/.test(text)) return '무교';
    if (/천주교|가톨릭|성당/.test(text)) return '천주교';
    if (/기독교|개신교|교회/.test(text)) return '기독교';
    if (/불교|불자|사찰/.test(text)) return '불교';
    if (/이슬람|무슬림/.test(text)) return '이슬람교';
    if (/신앙|종교가\s*있/.test(text)) return '신앙 있음';
  }
  if (axis === 'drink') {
    if (/금주|비음주|안마|못\s*마|술.{0,8}(?:안|못|싫어)|마시지\s*않|전혀\s*안/.test(text)) return '금주';
    if (/가끔|때때로|거의\s*안|월\s*[12일이한두]|한\s*달|모임|특별한\s*날/.test(text)) return '가끔';
    if (/즐기|즐겨|자주|주\s*\d|매주|매일|애주/.test(text)) return '자주';
  }
  return '';
}
function actualHabit(rows, pattern, axis){
  for(const {q,v} of rows.filter(row=>pattern.test(row.q))){
    const direct=habits(v,axis);
    if(direct) return direct;
    const yes=/^(?:예|네|있음|있어요|유|O)$/i.test(v);
    const no=/^(?:아니오|아니요|없음|없어요|안\s*함|무|X)$/i.test(v);
    if(axis==='smoke' && (yes || no)) return yes!==/비흡연|금연/.test(q) ? '흡연':'비흡연';
    if(axis==='religion' && (yes || no)) return yes?'신앙 있음':'무교';
    if(axis==='drink' && no) return '금주';
  }
  return '';
}
function preferredSmoke(text){
  if(/흡연(?:자|하시는\s*분|하는\s*분)?(?:도|라도)\s*(?:괜찮|가능|좋아)/.test(text)) return '';
  if(/(?:^|[^비])흡연(?:자|하시는\s*분|하는\s*분)?.{0,6}(?:비선호|제외|어려|곤란|싫|불가|안\s*(?:돼|됨|됩))/.test(text)) return '비흡연';
  return habits(text,'smoke');
}
function marital(s) {
  if (/돌싱|이혼|재혼/.test(s)) return '돌싱';
  if (/미혼|초혼|싱글/.test(s)) return '싱글';
  return '';
}
function marriage(s) {
  if (/비혼|독신|결혼.{0,8}(?:없|안\s*할|안\s*해|원치)|결혼하지/.test(s)) return '비혼 선호';
  if (/결혼.{0,8}(?:원|희망|생각이?\s*있|하고|하고파|계획|긍정)|빠른\s*결혼|결혼\s*전제|결혼.{0,8}열려/.test(s)) return '결혼 희망';
  return '';
}
const cities = '서울 부산 대구 인천 광주 대전 울산 세종 제주 수원 성남 고양 용인 부천 안산 안양 남양주 화성 평택 의정부 시흥 파주 김포 광명 광명시 이천 군포 하남 오산 구리 양주 강릉 원주 춘천 청주 충주 천안 아산 전주 군산 익산 목포 여수 순천 포항 경주 구미 창원 진주 김해 거제 양산'.split(' ');
const metroGyeonggi = new Set('수원 성남 고양 용인 부천 안산 안양 남양주 화성 평택 의정부 시흥 파주 김포 광명 이천 군포 하남 오산 구리 양주'.split(' '));
function locality(s) {
  const city = cities.find(place => s.includes(place)) || '';
  const province = (/서울|경기|인천/.test(s) || metroGyeonggi.has(city)) ? '수도권' :
    s.match(/강원|제주|경북|경남|충북|충남|전북|전남|경상북|경상남|충청북|충청남|전라북|전라남/)?.[0] || city;
  return {city, province, input:s.trim()};
}
function ageOf(p, year) {
  const now=new Date(), dob=/^(\d{4})-(\d\d)-(\d\d)/.exec(clean(p.birthDate));
  const born=dob ? +dob[1] : number(p.birthYear);
  if(born>=1900 && born<=year){
    const pending=dob && (now.getMonth()+1<+dob[2] || (now.getMonth()+1===+dob[2] && now.getDate()<+dob[3]));
    return year-born-(pending?1:0);
  }
  const explicit = number(p.age);
  return explicit >= 18 && explicit < 110 ? explicit : 0;
}
const bound = (n, qualifier) => {
  if (/넘|초과|보다\s*(?:많|크)/.test(qualifier)) return [n + 1, Infinity];
  if (/이상|부터/.test(qualifier)) return [n, Infinity];
  if (/미만|보다\s*(?:적|작)/.test(qualifier)) return [0,n-1];
  if (/이하|까지/.test(qualifier)) return [0,n];
  return [n,n];
};
function ageRange(text, age, year) {
  const t = text.replace(/\s+/g, ' ');
  if (/(?:나이|연령)\s*(?:는|가|은)?\s*(?:무관|상관\s*없)/.test(t)) return null;
  let m = t.match(/((?:19|20)?\d{2})\s*년?생?\s*[~～〜–—-]\s*((?:19|20)?\d{2})\s*년생/);
  if (m) {
    const fromBirth = n => {const num = +n;return year - (num >= 100 ? num : (num > year % 100 ? 1900 : 2000) + num);};
    return [fromBirth(m[1]),fromBirth(m[2])].sort((a,b)=>a-b);
  }
  m = t.match(/(?:^|[^0-9])(\d{2})\s*(?:살|세)?\s*[~～〜–—-]\s*(\d{2})(?!\d)\s*(?:살|세)?/);
  if (m && +m[1] >= 18 && +m[2] < 100) return [+m[1],+m[2]].sort((a,b)=>a-b);
  m = t.match(/([2-7]0)\s*대\s*(초반|중반|후반)?/);
  if (m) {const base=+m[1], endpoints=({초반:[0,3],중반:[4,6],후반:[7,9]})[m[2]] || [0,9];return endpoints.map(n=>base+n);}
  m = t.match(/(?:^|[^\d])(\d{2})\s*(?:살|세)\s*(이상|이하|미만|초과|까지|부터)?/);
  if (m && +m[1] >= 18) return bound(+m[1],m[2] || '');
  if (!age) return null;
  if (/연상/.test(t) && /연하/.test(t)) {
    const older=t.match(/연상\s*(\d{1,2})\s*(?:살|세)?/),younger=t.match(/연하\s*(\d{1,2})\s*(?:살|세)?/);
    return older && younger ? [age-+younger[1],age+ +older[1]] : null;
  }
  const gap=t.match(/(?:연상|연하)\s*(\d{1,2})\s*(?:살|세)/) || t.match(/(\d{1,2})\s*(?:살|세)\s*(?:이내|까지)?\s*(?:연상|연하)/);
  if (/연상/.test(t)) return [age+1,gap ? age+ +gap[1] : Infinity];
  if (/연하/.test(t)) return [gap ? age- +gap[1] : 0,age-1];
  m=t.match(/(?:[±+\-]\/?[-+]?\s*)?(\d{1,2})\s*(?:살|세)\s*(?:차이|이내|차)/);
  if (m) return [age-+m[1],age+ +m[1]];
  if (/동갑/.test(t)) return [age,age];
  return null;
}
function heightRange(t) {
  if (/키\s*(?:는|가)?\s*(?:상관\s*없|무관)/.test(t)) return null;
  let m=t.match(/(1[4-9]\d|20\d)\s*(?:cm|센티)?\s*[~～〜–—-]\s*(1[4-9]\d|20\d)/i);
  if (m) return [+m[1],+m[2]].sort((a,b)=>a-b);
  m=t.match(/(1[4-9]\d|20\d)\s*(?:cm|센티(?:미터)?)?\s*(이상|이하|미만|초과|넘는|부터|까지)/i);
  if (m) return bound(+m[1],m[2]);
  m=t.match(/(?:키\s*(?:는|가)?\s*(1[4-9]\d|20\d)|(1[4-9]\d|20\d)\s*(?:cm|센티))/i);
  return m ? [+(m[1] || m[2])-3, +(m[1] || m[2])+3] : null;
}
// 참가자 검색: 이름·지역·직업과 본인 종교(정리된 값과 원래 답변)에서 찾아요. 이상형 질문의 종교는 빼요.
export function matchesSearch(p, query) {
  const q=clean(query).toLocaleLowerCase('ko');
  if (!q) return true;
  const faith=(p.answers || []).filter(a=>/종교|신앙/.test(a.question) && !idealCue.test(a.question)).map(a=>a.answer);
  return [p.name,p.region,p.job,profile(p).religion,...faith].some(v=>clean(v).toLocaleLowerCase('ko').includes(q));
}
export function profile(p, year=new Date().getFullYear()) {
  const rows=(p.answers || []).map(row=>({q:clean(row.question), v:clean(row.answer)})).filter(row=>row.v);
  const ideals=[], actual=[];
  for (const row of rows) {
    const n=Number(row.q.match(/^\s*(\d{1,2})\s*[.번)\]:-]/)?.[1]);
    if (idealCue.test(row.q) || (n>=24 && n<=29)) ideals.push(row);
    else actual.push(row);
  }
  const get=(re, rows=actual)=>rows.filter(row=>re.test(row.q)).map(row=>row.v).join(' · ');
  const selfText=get(/소개|성격|장점|성향|나에\s*대해|본인|자신/);
  const valueText=get(/결혼|가치관|중요|가치|인생|신념/);
  const idealText=ideals.map(row=>row.v).join(' · ');
  const facet=re=>ideals.flatMap(({q,v})=>{
    const parts=v.split(/[,·;\/\n]/).map(s=>s.trim()).filter(Boolean);
    const located=parts.filter(s=>re.test(s));
    return (located.length ? located : re.test(q)?parts:[]).filter(s=>!noPreference.test(s));
  }).join(' · ');
  const age=ageOf(p,year);
  const heightText=get(/키|신장/,ideals);
  const clearHeight=/^\s*(1[4-9]\d|20\d)\s*$/.exec(heightText);
  const religion=actualHabit(actual,/종교|신앙/,'religion');
  const wantedFaith=facet(/무교|기독교|개신교|천주교|가톨릭|불교|종교|신앙|교회|성당/);
  return {person:p,age,height:number(p.height),region:locality(clean(p.region)),
    traits:tags(selfText,traits),values:tags(valueText,valueTerms),marriage:marriage(valueText),
    style:tags(get(/연애|데이트|연락|애정|갈등/),styleTerms),
    interests:tags(get(/취미|관심|여가|주말|즐기|즐겨|좋아하는\s*활동/),hobbies),
    religion,smoke:actualHabit(actual,/흡연|담배/,'smoke'),
    drink:actualHabit(actual,/음주|술/,'drink'),marital:marital(clean(p.marital)),mbti:clean(p.mbti).toUpperCase().match(/[IE][NS][TF][JP]/)?.[0] || '',
    ideal:{age:ageRange(idealText,age,year),height:heightRange(idealText)||(clearHeight?[+clearHeight[1]-3,+clearHeight[1]+3]:null),
      traits:tags(idealText,traits), religion:/같은\s*(?:종교|신앙)|종교가\s*같/.test(wantedFaith)?religion:habits(wantedFaith,'religion'),
      smoke:preferredSmoke(facet(/흡연|담배|금연|노담/))}};
}
function inRange(x, range) {return x >= range[0] && x <= range[1];}
function directed(a,b){
  const pref=a.ideal, checks=[], who=a.person.name, other=b.person.name;
  const add=(field,ok)=>checks.push({n:ok?100:15, text:`${who}님의 ${field} 선호와 ${other}님의 답변이 ${ok?'맞아요':'달라요'}.`});
  if(pref.age && b.age) add('나이',inRange(b.age,pref.age));
  if(pref.height && b.height) add('키',inRange(b.height,pref.height));
  if(pref.smoke && b.smoke) add('흡연 여부',pref.smoke===b.smoke);
  if(pref.religion && b.religion) add('신앙',pref.religion==='신앙 있음'?b.religion!=='무교':pref.religion===b.religion);
  if(pref.traits.length && b.traits.length) add('성격',together(pref.traits,b.traits).length>0);
  return checks;
}
export function evaluate(a,b,weights=defaultWeights) {
  const evidence={};
  const mark=(key,n,good='',watch='')=>{evidence[key]={n,good,watch};};
  const share=(key,left,right,label)=>{
    if(!left.length || !right.length) return;
    const both=together(left,right), similarity=both.length/Math.max(1,Math.min(left.length,right.length));
    mark(key,50+50*similarity,both.length?`두 분이 ${label} 답변에서 ‘${both.slice(0,2).join('·')}’을 함께 언급했어요.`:'');
  };
  const pref=[...directed(a,b),...directed(b,a)];
  if(pref.length) mark('ideal',mean(pref.map(x=>x.n)),pref.find(x=>x.n===100)?.text,pref.find(x=>x.n<50)?.text);
  share('values',a.values,b.values,'가치관');
  if(a.marriage && b.marriage) {
    const same=a.marriage===b.marriage, v=evidence.values;
    mark('values',v?mean([v.n,same?100:0]):same?100:0,same?'두 분의 결혼에 대한 생각이 비슷해요.':v?.good,same?'':'결혼에 대한 생각이 달라 대화로 확인해 보세요.');
  }
  if(a.age && b.age) {
    const ranges=[[a.ideal.age,b.age],[b.ideal.age,a.age]].filter(([r])=>r);
    if(ranges.length){
      const hits=ranges.filter(([r,n])=>inRange(n,r)).length;
      mark('age',100*hits/ranges.length,hits===ranges.length?'작성한 희망 나이 범위에 들어요.':'',hits<ranges.length?'희망 나이 범위를 벗어나는 쪽이 있어요.':'');
    } else {
      const gap=Math.abs(a.age-b.age);
      mark('age',Math.max(45,90-gap*3),gap<=3?`두 분의 나이 차이는 ${gap}살이에요.`:'');
    }
  }
  share('style',a.style,b.style,'연애 스타일'); share('interests',a.interests,b.interests,'관심사');
  if(a.region.input && b.region.input){
    const city=(a.region.city && a.region.city===b.region.city)||a.region.input===b.region.input;
    const nearby=a.region.province && a.region.province===b.region.province;
    mark('region',city?100:nearby?78:42,city?'같은 지역에 살고 있어요.':nearby?'두 분의 거주지가 같은 권역이에요.':'',!city&&!nearby?'거주지가 달라 이동 시간을 확인해 보세요.':'');
  }
  const sameHabit=(key,label,left,right)=>{
    if(!left || !right) return;
    const same=left===right;
    mark(key,same?95:45,same?`두 분의 ${label} 답변이 ‘${left}’로 같아요.`:'',same?'':`${label} 답변이 ‘${left}’와 ‘${right}’로 달라요.`);
  };
  sameHabit('religion','종교',a.religion,b.religion);sameHabit('smoke','흡연',a.smoke,b.smoke);
  sameHabit('drink','음주',a.drink,b.drink);sameHabit('marital','혼인 경험',a.marital,b.marital);
  if(a.mbti && b.mbti){
    const count=[...a.mbti].filter((x,i)=>x===b.mbti[i]).length;
    mark('mbti',50+10*count,count===4?'작성한 MBTI 유형이 같아요.':'');
  }
  let total=0, sum=0, known=0;
  const good=[], watch=[];
  const ordered=[...criteria].sort(([i],[j])=>(weights[j]??0)-(weights[i]??0));
  for(const [key] of ordered){
    const w=Number.isFinite(+weights[key])?Math.max(0,Math.min(5,+weights[key])):0;
    if(!w) continue;
    total+=w;const e=evidence[key];sum+=w*(e?.n??50);
    if(e){known++;if(e.good) good.push(e.good);if(e.watch) watch.push(e.watch);}
  }
  return {score:total?Math.round(sum/total):0, known,
    good:unique(good).slice(0,2),watch:unique(watch).slice(0,2),evidence};
}

// Shortest augmenting path implementation. Padding the short side with zero-score
// entries allows a maximum-cardinality, maximum-weight rectangular assignment.
export function optimalPairs(matrix) {
  if(!matrix.length || !matrix[0].length) return [];
  const rows=matrix.length, cols=matrix[0].length, n=Math.max(rows,cols);
  const u=Array(n+1).fill(0), v=Array(n+1).fill(0), p=Array(n+1).fill(0), way=Array(n+1).fill(0);
  for(let i=1;i<=n;i++){
    p[0]=i;let j0=0;
    const min=Array(n+1).fill(Infinity),used=Array(n+1).fill(false);
    do{
      used[j0]=true;
      const i0=p[j0];let delta=Infinity,j1=0;
      for(let j=1;j<=n;j++){
        if(used[j]) continue;
        const score=i0<=rows && j<=cols ? matrix[i0-1][j-1] : 0;
        const cur=100-score-u[i0]-v[j];
        if(cur<min[j]){min[j]=cur;way[j]=j0;}
        if(min[j]<delta){delta=min[j];j1=j;}
      }
      for(let j=0;j<=n;j++){
        if(used[j]){u[p[j]]+=delta;v[j]-=delta;}
        else min[j]-=delta;
      }
      j0=j1;
    }while(p[j0]!==0);
    do{const j1=way[j0];p[j0]=p[j1];j0=j1;}while(j0);
  }
  const result=[];
  for(let j=1;j<=cols;j++) if(p[j] && p[j]<=rows) result.push([p[j]-1,j-1]);
  return result.sort(([a],[b])=>a-b);
}
