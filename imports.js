// Files are decoded and matched on the operator's device.
const norm = value => String(value ?? '').normalize('NFC').trim();
const compact = value => norm(value).toLowerCase().replace(/\s/g, '');
const normalizedLabel = value => compact(value).replace(/^[\[(]?\d+\s*[.)번、:\]-]?/, '');
const patterns = {
  name: /성명|본명이름|실명|이름|본명/,
  phone: /연락처|휴대(?:폰|전화)|핸드폰|전화번호|핸드전화/,
  gender: /성별|남녀구분/,
  birth: /생년월일|생년|생일|출생|생년월/,
  age: /나이|연령|몇살|몇세|년생/,
  region: /거주지|거주지역|거주하|사는곳|사시는(?:곳|지역|동네)|사는지역|사는동네|활동지역|거주중|^지역/,
  job: /직업|직종|직무|종사|하시는일|하는일/,
  height: /^(?:본인|나|당신)?(?:의)?키(?:$|는|가|를|\(|\[|와|·|\/|및|cm|입력|기재|를포함)|신장/,
  weight: /체중|몸무게/,
  mbti: /mbti|성격유형/,
  marital: /돌싱|초혼|재혼|미혼|혼인|결혼여부|싱글/,
  applied: /제출(?:일|시|시간)|응답(?:일|시|시간)|지원일|신청(?:일|시)|작성일|등록일|타임스탬프/
};
const preference = /이상형|원하는|선호|희망|상대(?:방)?|괜찮|허용|연락처공개|동의|배우자/;

export function normalizePhone(value) {
  const s = norm(value);
  if (!/^(?:\+82[\s.-]*(?:\(0\)[\s.-]*|0)?10|010|10)[\s.-]*\d{4}[\s.-]*\d{4}$/.test(s)) return '';
  let digits = s.replace(/\D/g, '').replace(/^820?10/, '010');
  if (digits.length === 10) digits = '0' + digits;
  return digits.replace(/^(010)(\d{4})(\d{4})$/, '$1-$2-$3');
}

export function phoneParts(question, answer) {
  const s = String(answer ?? '');
  if (/계좌|금액|가격|비용|연봉|생년|날짜|제출일|일시|우편번호|금융|은행/.test(question)) return [s];
  const found = /(?<![\d+.\-])(?:\+82[\s.-]*(?:\(0\)[\s.-]*|0)?10|010|10)[ \t.-]*\d{4}[ \t.-]*\d{4}(?!\d|[.-]\d)/g;
  const parts = [];
  let start = 0;
  for (const m of s.matchAll(found)) {
    // A bare number with a missing leading zero is ambiguous outside a phone field.
    if (m[0].startsWith('10') && !/연락|휴대|전화|핸드폰|번호/.test(question + s.slice(Math.max(0,m.index-15),m.index))) continue;
    const before = s.slice(0,m.index), after = s.slice(m.index+m[0].length);
    const contextualLabel=before.split(/[\n;，,]/).at(-1).slice(-40);
    if (/(?:계좌(?:\s*번호)?|은행|연봉|금액|가격|비용)(?:(?!휴대폰|전화|연락처).){0,18}$/.test(contextualLabel) || /^\s*(?:원|만원|억원)/.test(after)) continue;
    parts.push(s.slice(start,m.index), {text:m[0], phone:normalizePhone(m[0])});
    start = m.index+m[0].length;
  }
  parts.push(s.slice(start));
  return parts;
}

function ageInfo(input) {
  const s = norm(input), year = new Date().getFullYear();
  const full = s.match(/(?:^|\D)((?:19|20)\d\d)\s*(?:[년./-]\s*(\d{1,2})\s*[월./-]\s*(\d{1,2}))?/);
  const short = s.match(/(?:^|\D)(\d\d)\s*(?:년생|년\s*출생)/);
  const six = s.match(/^(\d{2})(\d{2})(\d{2})(?:[- ]?[1-4]\*+)?$/);
  const yearFromTwo = n => (Number(n) <= year%100 ? 2000 : 1900) + Number(n);
  const birthYear = full ? +full[1] : short ? yearFromTwo(short[1]) : six ? yearFromTwo(six[1]) : null;
  if (birthYear && birthYear <= year && birthYear >= 1900) {
    const month = full?.[2] || six?.[2], day = full?.[3] || six?.[3];
    const birthDate = month && day && +month>=1 && +month<=12 && +day>=1 && +day<=31
      ? [birthYear,String(month).padStart(2,'0'),String(day).padStart(2,'0')].join('-') : '';
    const today = new Date();
    const birthdayPending = birthDate && (today.getMonth()+1 < +month || (today.getMonth()+1 === +month && today.getDate()<+day));
    return {birthYear, birthDate, age:year-birthYear-(birthdayPending?1:0)};
  }
  const age = s.match(/(?:^|\D)(\d{1,2})\s*(?:세|살|$)/)?.[1];
  return {birthYear:null,birthDate:'',age:age?Number(age):null};
}
function unitNumber(input, unit) {
  return norm(input).match(new RegExp('(\\d{2,3}(?:\\.\\d+)?)\\s*(?:'+unit+')','i'))?.[1] || norm(input).match(/^\s*(\d{2,3}(?:\.\d+)?)\s*$/)?.[1] || '';
}
function mappedAnswers(answers,raw=[]) {
  const entries = answers.map((x,i) => ({...x,label:normalizedLabel(x.question),raw:raw[i]}));
  const pick = key => {
    const m = entries.find(x => !preference.test(x.label) && patterns[key].test(x.label) && x.answer.trim());
    if (m?.raw instanceof Date && Number.isFinite(m.raw.getTime()) && ['birth','age','applied'].includes(key)) {
      const iso=m.raw.toISOString();
      return key==='applied'?iso.slice(0,19).replace('T',' '):iso.slice(0,10);
    }
    if (key==='phone' && Number.isSafeInteger(m?.raw)) return String(m.raw);
    return m?.answer.trim() || '';
  };
  let birth = pick('birth');
  if (/^(?:19|20)\d{6}$/.test(birth)) birth = birth.slice(0,4)+'-'+birth.slice(4,6)+'-'+birth.slice(6);
  const marital = pick('marital');
  return {name:pick('name'),phone:normalizePhone(pick('phone')) || pick('phone'),
    gender:/^(?:여|female|woman)/i.test(pick('gender'))?'여':/^(?:남|male|man)/i.test(pick('gender'))?'남':'',
    ...ageInfo(birth || pick('age')),region:pick('region'),job:pick('job'),height:unitNumber(pick('height'),'cm|센티'),
    weight:unitNumber(pick('weight'),'kg|킬로'),mbti:pick('mbti').toUpperCase().match(/[IE][NS][FT][PJ]/)?.[0] || '',
    marital:/돌싱|이혼|재혼/.test(marital) && !/아니|아님|아닙/.test(marital)?'돌싱':/미혼|초혼|싱글|아니|아님/.test(marital)?'싱글':marital,
    applied:pick('applied'),answers};
}

export async function readResponses(file) {
  if (!/\.(xlsx?|csv)$/i.test(file.name)) throw Error('xlsx, xls 또는 csv 파일을 골라 주세요.');
  const bytes = new Uint8Array(await file.arrayBuffer());
  if (!bytes.length || bytes.length>64*1024*1024) throw Error('빈 파일이거나 64MB를 초과한 파일입니다.');
  const xlsx = globalThis.XLSX;
  let source = bytes, type = 'array';
  if (/\.csv$/i.test(file.name)) {
    type = 'string';
    if (bytes[0]===255 && bytes[1]===254) source = new TextDecoder('utf-16le').decode(bytes);
    else if (bytes[0]===254 && bytes[1]===255) source = new TextDecoder('utf-16be').decode(bytes);
    else {
      try { source = new TextDecoder('utf-8',{fatal:true}).decode(bytes); }
      catch { source = new TextDecoder('euc-kr').decode(bytes); }
    }
  }
  const book = xlsx.read(source,{type,raw:true,cellDates:true,UTC:true,dateNF:'yyyy-mm-dd hh:mm:ss',sheets:0,cellHTML:false,bookVBA:false});
  const sheet = book.Sheets[book.SheetNames[0]];
  if (!sheet || !sheet['!ref']) throw Error('첫 시트가 비어 있습니다.');
  const bounds = xlsx.utils.decode_range(sheet['!ref']);
  if ((bounds.e.r-bounds.s.r+1)*(bounds.e.c-bounds.s.c+1)>4000000) throw Error('첫 시트의 빈 행과 열을 정리한 후 다시 시도해 주세요.');
  // Naver Form shows uploads as "Link"; the real file URL is the cell's hyperlink.
  for (const [ref,cell] of Object.entries(sheet)) if (ref[0]!=='!' && cell?.l?.Target) { cell.v=cell.w=cell.l.Target; cell.t='s'; }
  const rowOptions={header:1,defval:'',blankrows:false,UTC:true};
  const rows = xlsx.utils.sheet_to_json(sheet,{...rowOptions,raw:false});
  const rawRows = xlsx.utils.sheet_to_json(sheet,{...rowOptions,raw:true});
  // Some exports start with a form title and leave the true header on the next line.
  const head = rows.findIndex((r,i)=>i<30 && r.some(v=>patterns.name.test(normalizedLabel(v)) && !preference.test(normalizedLabel(v))));
  if (head < 0) throw Error('첫 시트에서 이름 또는 성명 머리글을 찾지 못했습니다.');
  const headers = rows[head].map((v,i)=>norm(v)?String(v):('제목 없는 열 '+(i+1)));
  const people = [], skipped = [];
  for (let i=head+1;i<rows.length;i++) {
    const row = rows[i], answers = headers.map((question,j)=>({question,answer:String(row[j]??'')}));
    const person = mappedAnswers(answers,rawRows[i]);
    if (person.name) people.push(person);
    else skipped.push(i+1);
  }
  if (!people.length) throw Error('가져올 참가자가 없습니다. 이름 열 아래 응답을 확인해 주세요.');
  return {people,skipped};
}

const identity = p => {
  const digits=norm(p.phone).replace(/[\s()-]/g,'');
  const phone = normalizePhone(p.phone) || (/^\+?\d{8,15}$/.test(digits)?digits:'');
  return phone && compact(p.name)+'|'+phone;
};
// 저장된 신청서 응답에서 거주지를 다시 읽어요. 이미 채워진 거주지는 건드리지 않아요.
export const regionFromAnswers = answers => Array.isArray(answers) ? mappedAnswers(answers).region : '';
export function backfillRegions(state) {
  const filled=[];
  for (const p of state.people) if (!norm(p.region)) { const region=regionFromAnswers(p.answers); if (region) { p.region=region; filled.push(p); } }
  return filled;
}

export function mergeResponses(state,people,event) {
  const matched = new Map(state.people.map(p=>[identity(p),p]).filter(([key])=>key));
  let added=0, updated=0;
  for (const response of people) {
    const key=identity(response), current=key && matched.get(key);
    if (current) {
      Object.assign(current,response,{region:response.region||current.region||''});
      updated++;
    } else {
      const p={...response,id:crypto.randomUUID(),event,status:'미정',black:false,blackReason:'',groupIds:[],memo:''};
      state.people.push(p);
      if (key) matched.set(key,p);
      added++;
    }
  }
  // Changing a survey's gender can invalidate an earlier pair.
  const byId=new Map(state.people.map(p=>[p.id,p]));
  state.pairs=state.pairs.filter(({womanId,manId})=>byId.get(womanId)?.gender==='여' && byId.get(manId)?.gender==='남');
  return {added,updated};
}

const basename = name => norm(name).split(/[\\/]/).pop() || '';
const picture = /\.(?:jpe?g|png|gif|webp|bmp|avif|jfif)$/i;
// Naver Form's attachment ZIP keeps the uploaders' original names but stamps each file with the response's submit time.
const appliedTime = p => { const m=norm(p.applied).match(/(\d{4})-(\d\d)-(\d\d)[ T](\d\d):(\d\d):(\d\d)/); return m?Date.UTC(m[1],m[2]-1,m[3],m[4],m[5],m[6]):NaN; };
export function matchPhoto(filename,people,time=null) {
  const name=compact(basename(filename));
  const exact=people.filter(p=>p.answers.some(({answer})=>norm(answer).split(/[\n;,|]/).some(part=>{
    let item=part.trim().replace(/^(?:첨부\s?파일(?:명)?|업로드\s?파일(?:명)?|파일명)\s*[:：]\s*/,'').replace(/\s*\(\s*[\d,.]+\s*(?:[kmg]?b|bytes?)\s*\)\s*$/i,'');
    if(/^https?:\/\//i.test(item)){
      try{const url=new URL(item);return [decodeURIComponent(url.pathname),...url.searchParams.values()].some(v=>compact(basename(v))===name);}catch{return false;}
    }
    return compact(basename(item))===name;
  })));
  if(exact.length) return exact.length===1?exact[0].id:null;
  const named=people.filter(p=>compact(p.name) && name.includes(compact(p.name)));
  if(named.length) return named.length===1?named[0].id:null;
  if(time==null) return null;
  const timed=people.filter(p=>Math.abs(appliedTime(p)-time)<=3000);
  return timed.length===1?timed[0].id:null;
}
export async function shrinkPhoto(blob) {
  if (!blob.size || blob.size>40*1024*1024) throw Error('사진 한 장은 40MB 이하로 선택해 주세요.');
  let bitmap;
  try { bitmap=await createImageBitmap(blob,{imageOrientation:'from-image'}); }
  catch { throw Error('이 사진 형식을 읽을 수 없습니다. JPEG 또는 PNG로 변환해 주세요.'); }
  const cv=document.createElement('canvas');
  try {
    const fit=Math.min(1,960/Math.max(bitmap.width,bitmap.height));
    cv.width=Math.max(1,Math.round(bitmap.width*fit));
    cv.height=Math.max(1,Math.round(bitmap.height*fit));
    const g=cv.getContext('2d',{alpha:false});
    g.fillStyle='#ffffff';g.fillRect(0,0,cv.width,cv.height);
    g.drawImage(bitmap,0,0,cv.width,cv.height);
    let data=cv.toDataURL('image/jpeg',0.86);
    for (const quality of [0.78,0.68,0.57,0.45,0.34]) {
      if ((data.length-23)*.75<=153600) break;
      data=cv.toDataURL('image/jpeg',quality);
    }
    return data;
  } finally { bitmap.close(); cv.width=1; cv.height=1; }
}

export async function readPhotos(files,progress=()=>{}) {
  const images=[],failed=[];
  const read=async (filename,getBlob,time)=>{
    progress(filename);
    try {
      const data=await shrinkPhoto(await getBlob());
      images.push({id:crypto.randomUUID(),filename:basename(filename),kind:/증명|증빙|사원증|명함|재직|신분증/.test(filename)?'증빙':'프로필',data,time});
    } catch (err) { failed.push(basename(filename)+' · '+err.message); }
  };
  for(const file of files) {
    if(/\.zip$/i.test(file.name)) {
      const zip=await globalThis.JSZip.loadAsync(file,{decodeFileName:b=>{try{return new TextDecoder('utf-8',{fatal:true}).decode(b);}catch{return new TextDecoder('euc-kr').decode(b);}}});
      const entries=Object.values(zip.files).filter(e=>!e.dir&&!/(^|\/)__MACOSX\/|(?:^|\/)\._/.test(e.name)&&picture.test(e.name));
      if (entries.length>1000 || entries.reduce((sum,e)=>sum+(e._data?.uncompressedSize||0),0)>1024**3) throw Error('사진 ZIP을 여러 개로 나눠 주세요.');
      for(const entry of entries) {
        if(entry._data?.uncompressedSize>40*1024*1024) {failed.push(basename(entry.name)+' · 40MB 초과');continue;}
        await read(entry.name,()=>entry.async('blob'),entry.date?.getTime());
      }
    } else if(picture.test(file.name)||file.type.startsWith('image/')) await read(file.name,()=>file,file.lastModified-new Date(file.lastModified).getTimezoneOffset()*60000);
    else failed.push(file.name+' · 지원하는 사진 형식을 확인해 주세요.');
  }
  return {images,failed};
}

export function mergePhotos(state,images,personId=null) {
  let assigned=0;
  for (const image of images) {
    const {time,...photo}=image;
    const owner=personId || matchPhoto(image.filename,state.people,time);
    const valid=state.people.some(p=>p.id===owner)?owner:null;
    const order=state.photos.reduce((last,f)=>f.personId===valid?Math.max(last,f.order||0):last,-1)+1;
    state.photos.push({...photo,personId:valid,order});
    if(valid) assigned++;
  }
  return {assigned,unassigned:images.length-assigned};
}
