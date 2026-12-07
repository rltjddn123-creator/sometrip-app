import {el,btn,field,select,uid,displayAge,icon,download} from './ui.js';
import {readResponses,mergeResponses,readPhotos,mergePhotos,normalizePhone,phoneParts,shrinkPhoto} from './imports.js';
import {setPair} from './matching.js';
import {matchesSearch} from './match-engine.js';

const statuses=['미정','후보','보류','제외','철회'];
const defaults=()=>({query:'',sort:'지원일',age:'',group:'',marital:false,status:'',expanded:false});
let activeTab='', filters=defaults(), selected=new Set();
export function resetPeople(){activeTab='';filters=defaults();selected.clear();}
export const resetPeopleSession=resetPeople;
const pickPerson=(s,id)=>s.people.find(p=>p.id===id);
const sortedPhotos=(s,id)=>s.photos.filter(p=>p.personId===id).sort((a,b)=>(a.order||0)-(b.order||0)||a.id.localeCompare(b.id));
export const photoOrNull=(s,id)=>sortedPhotos(s,id).find(p=>p.kind!=='증빙')||null;
const pairFor=(s,id)=>s.pairs.find(x=>x.womanId===id||x.manId===id);
const partnerOf=(s,id)=>{const pair=pairFor(s,id);return pair && pickPerson(s,pair.womanId===id?pair.manId:pair.womanId);};
function population(s,tab) {
  if(tab==='black')return s.people.filter(p=>p.black);
  if(tab==='free')return s.people.filter(p=>p.event==='무료');
  if(tab==='groups')return s.people;
  return s.people.filter(p=>p.event!=='무료' && (tab!=='women'||p.gender==='여') && (tab!=='men'||p.gender==='남'));
}
export const getPeopleCount=(s,tab)=>tab==='unassigned'?s.photos.filter(p=>!p.personId).length:population(s,tab).length;
const tag=(text,variant='')=>el('span',{className:'p-tag '+variant},text);
const empty=(symbol,title,detail)=>el('div',{className:'empty'},icon(symbol),el('h3',{},title),el('p',{},detail));
const check=(label,checked,onChange)=>el('label',{className:'p-check'},el('input',{type:'checkbox',checked,onChange}),label);
function portrait(s,p) {
  const photo=photoOrNull(s,p.id);
  return photo?el('img',{className:'p-avatar',src:photo.data,alt:p.name+' 대표 사진',loading:'lazy'}):el('span',{className:'p-avatar p-initial','aria-hidden':true},p.name.slice(-2));
}
function ageNow(p) {
  if(!p.birthYear)return Number(p.age)||0;
  const now=new Date(), md=(now.getMonth()+1)*100+now.getDate();
  const born=/^\d{4}-(\d\d)-(\d\d)$/.exec(p.birthDate||'');
  return now.getFullYear()-p.birthYear-(born && 100*+born[1]+ +born[2]>md?1:0);
}
function visible(rows) {
  return rows.filter(p=>matchesSearch(p,filters.query) &&
    (!filters.age || Math.floor(ageNow(p)/10)===Number(filters.age)/10) &&
    (!filters.group || (filters.group==='none'?!p.groupIds.length:p.groupIds.includes(filters.group))) &&
    (!filters.marital || p.marital==='돌싱') && (!filters.status || p.status===filters.status))
    .sort((a,b)=>{
      if(filters.sort==='지원일'){
        const key=v=>{const timestamp=Date.parse(String(v||'').replace(/\.\s*/g,'-'));return Number.isFinite(timestamp)?timestamp:-Infinity;};
        const diff=key(b.applied)-key(a.applied);
        if(diff)return diff;
      }
      if(filters.sort==='나이'){const diff=(ageNow(a)||Infinity)-(ageNow(b)||Infinity);if(diff)return diff;}
      return a.name.localeCompare(b.name,'ko');
    });
}
function selectIds(ids,enabled){for(const id of ids)enabled?selected.add(id):selected.delete(id);}
function card(ctx,p,changeSelection) {
  const s=ctx.state,match=partnerOf(s,p.id),groups=s.groups.filter(g=>p.groupIds.includes(g.id)).map(g=>g.name);
  const open=btn('',()=>openPerson(ctx,p.id),'p-open');
  open.append(portrait(s,p),el('span',{className:'p-card-summary'},
    el('strong',{},p.name),el('small',{},[p.gender&&p.gender+'성',displayAge(p)].filter(Boolean).join(' · ')),
    el('span',{className:'p-sub'},[p.region,p.job].filter(Boolean).join(' · ')||'지역 · 직업 미입력')));
  const cb=el('input',{type:'checkbox',checked:selected.has(p.id),'aria-label':p.name+' 선택',onChange:e=>{selectIds([p.id],e.target.checked);changeSelection();}});
  return el('article',{className:'p-card card'+(selected.has(p.id)?' is-selected':'')},el('div',{className:'p-card-top'},open,cb),
    el('div',{className:'p-tags'},tag(p.status||'미정',p.status==='후보'?'candidate':''),match&&tag('매칭 · '+match.name,'pair'),
      p.black&&tag('블랙리스트','black'),p.event!=='유료'&&tag(p.event==='무료'?'무료 이벤트':'이벤트 제외'),groups.map(g=>tag(g))),
    p.black&&p.blackReason&&el('p',{className:'p-reason'},p.blackReason),
    el('div',{className:'p-card-foot'},el('small',{},'지원일 '+(p.applied||'미입력')),btn('상세 보기',()=>openPerson(ctx,p.id),'p-link')));
}
function removePeople(s,ids){
  const removable=new Set(s.people.filter(p=>ids.has(p.id)&&!p.black).map(p=>p.id));
  s.people=s.people.filter(p=>!removable.has(p.id));
  s.photos=s.photos.filter(p=>!removable.has(p.personId));
  s.pairs=s.pairs.filter(p=>!removable.has(p.womanId)&&!removable.has(p.manId));
  return removable.size;
}
function trimPairs(s){
  const byId=new Map(s.people.map(p=>[p.id,p]));
  s.pairs=s.pairs.filter(pair=>{const w=byId.get(pair.womanId),m=byId.get(pair.manId);
    return w && m && !w.black && !m.black && w.gender==='여' && m.gender==='남' && w.event===m.event && w.event!=='제외';});
}
function bulkEditor(ctx) {
  const ids=new Set(selected), choices=['기수 추가','기수 이동','기수 빼기','무료 이벤트로 보내기','전체 탭으로 보내기','이벤트 제외','블랙리스트 등록','블랙리스트 해제','참가자 삭제'];
  const mode=select(choices,choices[0]),gr=select([['','기수 선택'],...ctx.state.groups.map(g=>[g.id,g.name])],'');
  const reason=el('textarea',{rows:2,placeholder:'등록 사유'}), dynamic=el('div',{className:'stack'}), feedback=el('p',{className:'muted',role:'status'});
  function render() {
    dynamic.replaceChildren();feedback.textContent='';
    if(mode.value.startsWith('기수'))dynamic.append(field(mode.value==='기수 이동'?'기존 기수를 모두 대체할 기수':'적용할 기수',gr));
    if(mode.value==='블랙리스트 등록')dynamic.append(field('블랙리스트 사유',reason));
  }
  mode.onchange=render;render();
  const submit=btn('선택한 참가자에게 적용',async()=>{
    if(mode.value.startsWith('기수')&&!gr.value){feedback.textContent='기수별 탭에서 기수를 만든 후 선택해 주세요.';return;}
    if(mode.value==='블랙리스트 등록'&&!reason.value.trim()){feedback.textContent='등록 사유를 입력해 주세요.';return;}
    if(mode.value==='참가자 삭제'){
      const count=ctx.state.people.filter(p=>ids.has(p.id)&&!p.black).length;
      if(!count){feedback.textContent='블랙리스트 참가자는 해제한 후 삭제할 수 있어요.';return;}
      if(!await ctx.confirm('선택한 참가자 중 '+count+'명과 연결된 사진·매칭을 삭제할까요? 블랙리스트 참가자는 보관됩니다.'))return;
    }
    const action=mode.value,groupId=gr.value;
    await ctx.commit(s=>{
      if(action==='참가자 삭제')removePeople(s,ids);
      else for(const p of s.people.filter(p=>ids.has(p.id))){
        if(action==='기수 추가' && !p.groupIds.includes(groupId))p.groupIds.push(groupId);
        if(action==='기수 이동')p.groupIds=[groupId];
        if(action==='기수 빼기')p.groupIds=p.groupIds.filter(id=>id!==groupId);
        if(action==='무료 이벤트로 보내기')p.event='무료';
        if(action==='전체 탭으로 보내기')p.event='유료';
        if(action==='이벤트 제외')p.event='제외';
        if(action==='블랙리스트 등록'){p.black=true;p.blackReason=reason.value.trim();}
        if(action==='블랙리스트 해제'){p.black=false;p.blackReason='';}
      }
      trimPairs(s);
    },'선택한 작업을 적용했습니다.');
    selected.clear();ctx.close();ctx.refresh();
  },'primary');
  ctx.modal('참가자 '+ids.size+'명 일괄 변경',el('div',{className:'stack'},field('작업',mode),dynamic,feedback,submit));
}
function newGroup(ctx){
  const name=el('input',{type:'text',placeholder:'예: 5기',required:true,maxLength:50}),error=el('p',{className:'muted',role:'status'});
  const form=el('form',{className:'stack'},field('기수 이름',name),error,el('button',{className:'primary'},'기수 만들기'));
  form.onsubmit=async e=>{e.preventDefault();const value=name.value.trim();
    if(!value||ctx.state.groups.some(g=>g.name===value)){error.textContent='새 기수 이름을 입력해 주세요.';return;}
    await ctx.commit(s=>{if(!s.groups.some(g=>g.name===value))s.groups.push({id:uid(),name:value});},'기수를 추가했습니다.');ctx.close();
  };ctx.modal('기수 추가',form);
}
export function renderPeople(ctx,tab) {
  if(activeTab!==tab){resetPeople();activeTab=tab;}
  if(tab==='unassigned'){renderUnassigned(ctx);return;}
  const rows=population(ctx.state,tab),list=el('div'),summary=el('div',{className:'p-list-summary'}),bar=el('div',{className:'p-bulk'});
  function draw(){
    const found=visible(rows),allowed=new Set(found.map(p=>p.id));
    for(const id of selected)if(!allowed.has(id))selected.delete(id);
    summary.replaceChildren(el('strong',{},found.length+'명'),check('전체 선택',!!found.length&&found.every(p=>selected.has(p.id)),e=>{selectIds(found.map(p=>p.id),e.target.checked);draw();}));
    list.replaceChildren();bar.replaceChildren();bar.hidden=!selected.size;
    if(selected.size)bar.append(el('strong',{},selected.size+'명 선택'),btn('선택 해제',()=>{selected.clear();draw();}),btn('일괄 변경',()=>bulkEditor(ctx),'primary'));
    if(tab==='groups'){
      for(const group of [...ctx.state.groups,{id:'',name:'기수 미지정'}]){
        const members=found.filter(p=>group.id?p.groupIds.includes(group.id):!p.groupIds.length);
        if(filters.group && !members.length)continue;
        const header=el('div',{className:'p-group-head'},el('h3',{},group.name),el('span',{className:'muted'},members.length+'명 · 여자 '+members.filter(p=>p.gender==='여').length+' · 남자 '+members.filter(p=>p.gender==='남').length),
          members.length?check('전체 선택',members.every(p=>selected.has(p.id)),e=>{selectIds(members.map(p=>p.id),e.target.checked);draw();}):null);
        list.append(el('section',{className:'p-group'},header,members.length?el('div',{className:'p-grid'},members.map(p=>card(ctx,p,draw))):el('p',{className:'muted'},'배정된 참가자가 없습니다.')));
      }
    }else if(found.length)list.append(el('div',{className:'p-grid'},found.map(p=>card(ctx,p,draw))));
    else list.append(rows.length?empty('users','검색 결과가 없어요','검색어나 필터를 바꿔 보세요.'):
      tab==='black'?empty('shield','등록된 블랙리스트가 없어요','참가자 상세에서 사유와 함께 등록할 수 있어요.'):
      empty('users',tab==='free'?'무료 이벤트 신청자가 없어요':'아직 참가자가 없어요',tab==='free'?'무료 이벤트 엑셀을 불러오면 여기에 표시돼요.':'응답 엑셀을 가져오면 참가자 카드를 볼 수 있어요.'));
  }
  const search=el('input',{type:'search',className:'p-search',placeholder:'이름, 지역, 종교, 직업 검색','aria-label':'참가자 검색',value:filters.query,onInput:e=>{filters.query=e.target.value;draw();}});
  const refreshFilter=key=>e=>{filters[key]=e.target.value;draw();};
  const sort=select(['지원일','이름','나이'],filters.sort,refreshFilter('sort'));sort.setAttribute('aria-label','정렬');
  const more=el('details',{className:'p-filters',open:filters.expanded,onToggle:e=>{filters.expanded=e.target.open;}},el('summary',{},icon('gear'),'상세 필터'),
    el('div',{className:'p-filter-fields'},field('연령대',select([['','모든 연령'],['20','20대'],['30','30대'],['40','40대']],filters.age,refreshFilter('age'))),
    field('기수',select([['','모든 기수'],['none','기수 미지정'],...ctx.state.groups.map(g=>[g.id,g.name])],filters.group,refreshFilter('group'))),
    field('상태',select([['','모든 상태'],...statuses],filters.status,refreshFilter('status'))),
    check('돌싱만',filters.marital,e=>{filters.marital=e.target.checked;draw();}),btn('필터 초기화',()=>{filters=defaults();ctx.refresh();})));
  const tools=el('div',{className:'p-list-tools'},el('div',{className:'p-search-sort'},search,sort),
    el('div',{className:'p-actions'},tab==='groups'&&btn('기수 추가',()=>newGroup(ctx),'secondary'),
    btn('사진 가져오기',()=>openImport(ctx,'photo'),'secondary'),
    btn(tab==='free'?'무료 이벤트 엑셀 가져오기':'엑셀 가져오기',()=>openImport(ctx,'excel',tab==='free'?'무료':'유료'),'primary')));
  ctx.root.append(tools,more,summary,list,bar);draw();
}

function imageInfo(result){
  const text=result.assigned+'장 연결 · '+result.unassigned+'장 미분류';
  return result.failed?.length?text+' · '+result.failed.length+'장 읽기 실패':text;
}
export function openImport(ctx,kind='excel',event='유료',personId=null,onSuccess) {
  const photos=['photos','photo','사진','zip'].includes(kind);
  const file=el('input',{type:'file',multiple:photos,accept:photos?'image/*,.zip':'.xlsx,.xls,.csv',required:true});
  const mode=select(['유료','무료'],event);
  const feedback=el('p',{role:'status',className:'muted p-prewrap',hidden:true});
  const run=el('button',{type:'submit',className:'primary'},'가져오기');
  const form=el('form',{className:'stack'},el('p',{className:'muted'},photos?
    personId?'선택한 사진을 이 참가자에게 추가해요.':'엑셀을 먼저 불러오세요. 사진의 파일명과 신청자 이름으로 자동 연결해요.':
    '첫 시트의 응답을 읽어요. 이름과 연락처가 같은 신청자는 기존 운영 기록을 유지하고 설문만 갱신해요.'),
    !photos&&field('신청 종류',mode),field(photos?'사진 또는 사진 ZIP':'응답 엑셀 또는 CSV',file),feedback,run);
  form.onsubmit=async e=>{
    e.preventDefault();if(run.disabled||!file.files.length)return;
    run.disabled=true;file.disabled=true;mode.disabled=true;feedback.hidden=false;feedback.textContent='파일을 읽고 있어요…';
    try{
      let report='',details=[];
      if(photos){
        const {images,failed}=await readPhotos([...file.files],name=>{feedback.textContent='사진 처리 중 · '+name;});
        if(!form.isConnected)return;
        let merged={assigned:0,unassigned:0};
        if(images.length)await ctx.commit(s=>{merged=mergePhotos(s,images,personId);});
        report=imageInfo({...merged,failed});details=failed;
      }else{
        const data=await readResponses(file.files[0]);
        if(!form.isConnected)return;
        let stats;
        await ctx.commit(s=>{stats=mergeResponses(s,data.people,mode.value);});
        report='신규 '+stats.added+'명 · 갱신 '+stats.updated+'명';
        if(data.skipped.length)details.push('이름이 없어 건너뛴 응답 '+data.skipped.length+'건');
      }
      if(!form.isConnected)return;
      if(details.length){
        form.replaceChildren(el('strong',{},report),el('ul',{className:'p-failures'},details.map(reason=>el('li',{},reason))),btn('확인',()=>{ctx.close();onSuccess?.();},'primary'));
      }else{
        ctx.close();onSuccess?.();ctx.toast(report);
      }
    }catch(err){feedback.textContent=err.message||'파일을 읽지 못했습니다. 다시 선택해 주세요.';run.disabled=false;file.disabled=false;mode.disabled=false;}
  };
  ctx.modal(photos?'사진 가져오기':event==='무료'?'무료 이벤트 엑셀 가져오기':'엑셀 가져오기',form);
}

function phoneDialog(ctx,phone) {
  const formatted=normalizePhone(phone);if(!formatted)return;
  const number=formatted.replace(/-/g,'');
  ctx.modal('휴대폰 번호',el('div',{className:'stack'},el('strong',{className:'p-phone-number'},formatted),
    el('div',{className:'p-actions'},el('a',{className:'primary p-action-link',href:'tel:'+number},'전화하기'),el('a',{className:'secondary p-action-link',href:'sms:'+number},'문자 보내기'),
    btn('번호 복사',async()=>{try{await navigator.clipboard.writeText(formatted);ctx.toast('번호를 복사했습니다.');}catch{ctx.toast('위 번호를 길게 눌러 복사해 주세요.');}},'secondary'))));
}
function answerText(ctx,q,a){
  return phoneParts(q,a).map(v=>typeof v==='string'?v:btn(v.text,()=>phoneDialog(ctx,v.phone),'p-phone-link'));
}
const answerGroups=['기본 정보','생활 습관','나에 대해','조건·연봉','이상형','선호·가치관','매칭·기타','기타 응답'];
function groupAnswer(question){
  const n=Number(question.match(/^\s*[\[(]?(\d+)\s*(?:[.)\]:번、-]|\s)/)?.[1]);
  if(!n)return 7;
  if(n<=9)return 0;
  if(n<=13)return 1;
  if(n<=18||(n>=30&&n<=32))return 2;
  if(n<=23)return 3;
  if(n<=29)return 4;
  if(n<=36)return 5;
  return 6;
}
function survey(ctx,p) {
  const buckets=answerGroups.map(()=>[]);
  for(const item of p.answers||[])buckets[groupAnswer(item.question)].push(item);
  return el('section',{className:'p-section'},el('h3',{},'설문 답변 전체'),buckets.map((items,i)=>items.length?el('details',{className:'p-survey'},
    el('summary',{},el('strong',{},answerGroups[i]),el('small',{},items.length+'문항')),el('dl',{},items.map(item=>[
      el('dt',{},item.question),el('dd',{className:'p-prewrap'},...answerText(ctx,item.question,item.answer||'응답 없음'))]))):null));
}
function reorderPhotos(s,id,photoId,action) {
  const photos=sortedPhotos(s,id),idx=photos.findIndex(p=>p.id===photoId);
  if(idx<0)return;
  const target=action==='first'?0:Math.min(photos.length-1,Math.max(0,idx+(action==='left'?-1:1)));
  const [item]=photos.splice(idx,1);photos.splice(target,0,item);photos.forEach((p,i)=>p.order=i);
}
function photoManager(ctx,id,onChange) {
  const body=el('div',{className:'stack'}), title=pickPerson(ctx.state,id)?.name;
  if(!title)return;
  const rerender=()=>{if(body.isConnected){draw();onChange?.();}};
  const edit=async(fn,msg)=>{await ctx.commit(fn,msg);rerender();};
  function draw(){
    const photos=sortedPhotos(ctx.state,id), rep=photoOrNull(ctx.state,id);
    body.replaceChildren(btn('사진 추가',()=>openImport(ctx,'photo','유료',id,rerender),'secondary'));
    if(!photos.length){body.append(el('p',{className:'muted'},'등록된 사진이 없습니다.'));return;}
    for(const [index,photo] of photos.entries()){
      const change=el('input',{type:'file',accept:'image/*','aria-label':'바꿀 사진 선택',onChange:async e=>{
        const f=e.target.files[0];if(!f)return;
        try{const data=await shrinkPhoto(f);if(!body.isConnected)return;
          await edit(s=>{const record=s.photos.find(x=>x.id===photo.id);if(record){record.data=data;record.filename=f.name;}},'사진을 바꿨습니다.');
        }catch(err){ctx.toast(err.message);}
      }});
      const tools=el('div',{className:'p-photo-tools'});
      const name=`${title}_${index+1}${photo.kind==='증빙'?'_증빙':''}.jpg`.replace(/[\\/:*?"<>|]/g,'');
      // The page's CSP blocks fetch() on data: URLs, so decode the stored JPEG directly.
      const jpeg=()=>new Blob([Uint8Array.from(atob(photo.data.split(',')[1]),c=>c.charCodeAt(0))],{type:'image/jpeg'});
      tools.append(btn('다운로드',async()=>{try{await download(jpeg(),name);ctx.toast('사진을 저장했어요.');}catch(err){ctx.toast(err.message||'사진을 저장하지 못했어요.');}}));
      if(photo.kind!=='증빙' && rep?.id!==photo.id)tools.append(btn('대표 지정',()=>edit(s=>reorderPhotos(s,id,photo.id,'first'),'대표 사진을 바꿨습니다.')));
      if(index>0)tools.append(btn('앞으로',()=>edit(s=>reorderPhotos(s,id,photo.id,'left'))));
      if(index<photos.length-1)tools.append(btn('뒤로',()=>edit(s=>reorderPhotos(s,id,photo.id,'right'))));
      tools.append(btn(photo.kind==='증빙'?'프로필로 변경':'증빙으로 변경',()=>edit(s=>{const r=s.photos.find(x=>x.id===photo.id);if(r)r.kind=r.kind==='증빙'?'프로필':'증빙';})),
        btn('미분류로 보내기',()=>edit(s=>{const r=s.photos.find(x=>x.id===photo.id);if(r)r.personId=null;},'미분류로 옮겼습니다.')),
        btn('사진 삭제',async()=>{if(await ctx.confirm('이 사진을 삭제할까요?'))await edit(s=>{s.photos=s.photos.filter(x=>x.id!==photo.id);},'사진을 삭제했습니다.');},'danger'));
      body.append(el('article',{className:'p-photo-item'},el('button',{type:'button',className:'p-photo-open','aria-label':'사진 크게 보기',onClick:()=>viewPhoto(ctx,photo,name)},el('img',{src:photo.data,alt:photo.filename,loading:'lazy'})),el('div',{className:'stack'},
        el('strong',{},photo.filename),el('div',{className:'p-tags'},tag(photo.kind),rep?.id===photo.id&&tag('대표','candidate')),tools,field('바꾸기',change))));
    }
  }
  draw();ctx.modal(title+' 사진 관리',body);
}
// 사진 크게 보기: 화면에 맞춘 크기(100%)에서 50%~500%까지 확대·축소해요.
function viewPhoto(ctx,photo,title) {
  let scale=1;
  const img=el('img',{className:'p-zoom-img',src:photo.data,alt:photo.filename,onDblclick:()=>set(scale>1?1:2)});
  const box=el('div',{className:'p-zoom'},img), level=el('span',{className:'p-zoom-level'},'100%');
  const set=v=>{
    scale=Math.min(5,Math.max(.5,Math.round(v*100)/100));
    const fit=Math.min(box.clientWidth/img.naturalWidth,box.clientHeight/img.naturalHeight,1);
    img.style.width=Math.round(img.naturalWidth*fit*scale)+'px';level.textContent=Math.round(scale*100)+'%';
  };
  box.addEventListener('wheel',e=>{if(e.ctrlKey){e.preventDefault();set(scale*(e.deltaY<0?1.25:.8));}},{passive:false});
  const bar=el('div',{className:'p-zoom-bar'},btn('－ 축소',()=>set(scale*.8)),level,btn('＋ 확대',()=>set(scale*1.25)),btn('화면에 맞추기',()=>set(1)));
  ctx.modal(title,el('div',{className:'stack'},bar,box),{wide:true});
  img.decode().then(()=>set(1)).catch(()=>{});
}
function renderUnassigned(ctx) {
  const photos=ctx.state.photos.filter(p=>!p.personId),people=[...ctx.state.people].sort((a,b)=>a.name.localeCompare(b.name,'ko'));
  ctx.root.append(el('div',{className:'toolbar'},el('strong',{},'미분류 사진 '+photos.length+'장'),btn('사진 가져오기',()=>openImport(ctx,'photo'),'primary')));
  if(!photos.length){ctx.root.append(empty('photo','미분류 사진이 없어요','자동으로 연결되지 않은 사진이 여기에 표시돼요.'));return;}
  const grid=el('div',{className:'p-unassigned-grid'});
  for(const photo of photos){
    const owner=select([['','참가자 선택'],...people.map(p=>[p.id,[p.name,p.gender,displayAge(p),p.region,p.phone?.slice(-4)].filter(Boolean).join(' · ')])],'');
    const type=select(['프로필','증빙'],photo.kind);
    grid.append(el('article',{className:'card p-unassigned'},el('img',{src:photo.data,alt:photo.filename,loading:'lazy'}),el('strong',{},photo.filename),field('연결할 참가자',owner),field('사진 종류',type),
      el('div',{className:'p-actions'},btn('연결하기',async()=>{if(!owner.value){ctx.toast('참가자를 골라 주세요.');return;}
        await ctx.commit(s=>{const record=s.photos.find(p=>p.id===photo.id);if(record && pickPerson(s,owner.value)){record.order=(sortedPhotos(s,owner.value).at(-1)?.order??-1)+1;record.personId=owner.value;record.kind=type.value;}},'참가자에게 연결했습니다.');},'primary'),
        btn('삭제',async()=>{if(await ctx.confirm('이 미분류 사진을 삭제할까요?'))await ctx.commit(s=>{s.photos=s.photos.filter(p=>p.id!==photo.id);},'사진을 삭제했습니다.');},'danger'))));
  }
  ctx.root.append(grid);
}
// 상세 화면을 캡처해 상대에게 보낼 때 쓰려고, 가린 상태는 다른 참가자를 열어도 유지돼요.
let phoneHidden=false;
export function openPerson(ctx,id) {
  const p=pickPerson(ctx.state,id);if(!p)return;
  const summaryPhoto=el('div',{className:'p-detail-hero'});
  function hero(){
    const person=pickPerson(ctx.state,id);if(!person)return;
    const count=sortedPhotos(ctx.state,id).length;
    summaryPhoto.replaceChildren(portrait(ctx.state,person),el('div',{},el('h3',{},person.name),
      el('p',{className:'muted'},[person.gender&&person.gender+'성',displayAge(person)].filter(Boolean).join(' · ')),
      normalizePhone(person.phone)?el('div',{className:'p-phone-row'},phoneHidden?null:btn(normalizePhone(person.phone),()=>phoneDialog(ctx,person.phone),'p-phone-link'),
        btn(phoneHidden?'번호 보이기':'번호 가리기',()=>{phoneHidden=!phoneHidden;hero();},'p-phone-toggle')):null),
      btn('사진 관리 ('+count+')',()=>photoManager(ctx,id,hero),'secondary'));
  }
  hero();
  const groupNames=ctx.state.groups.filter(g=>p.groupIds.includes(g.id)).map(g=>g.name).join(', ');
  const facts=[['기수',groupNames||'미지정'],['거주 지역',p.region],['직업',p.job],['키',p.height&&p.height+'cm'],['체중',p.weight&&p.weight+'kg'],['MBTI',p.mbti],['혼인 상태',p.marital],['지원일',p.applied]];
  const status=select(statuses,p.status),event=select(['유료','무료','제외'],p.event),pair=select([],''),black=el('input',{type:'checkbox',checked:p.black});
  const initialPartner=partnerOf(ctx.state,id)?.id||'';
  function populatePartner(chosen){
    let partners=[];
    if(!black.checked && event.value!=='제외' && ['여','남'].includes(p.gender)){
      partners=ctx.state.people.filter(o=>o.id!==id && o.gender===(p.gender==='여'?'남':'여') && !o.black && o.event===event.value)
        .sort((a,b)=>a.name.localeCompare(b.name,'ko'));
    }
    pair.replaceChildren(el('option',{value:''},'상대 미지정'),...partners.map(o=>{
      const other=partnerOf(ctx.state,o.id);
      return el('option',{value:o.id},[o.name,displayAge(o),o.region,o.phone?.slice(-4),other&&other.id!==id?'현재 '+other.name+'님과 매칭':''].filter(Boolean).join(' · '));
    }));
    pair.value=partners.some(o=>o.id===chosen)?chosen:'';
  }
  populatePartner(initialPartner);event.onchange=()=>populatePartner(pair.value);
  const reason=el('textarea',{value:p.blackReason||'',rows:2,placeholder:'등록 사유'}),reasonField=field('사유',reason);
  reasonField.hidden=!black.checked;black.onchange=()=>{reasonField.hidden=!black.checked;populatePartner(pair.value);};
  const memo=el('textarea',{rows:3,value:p.memo||'',placeholder:'운영 메모를 입력하세요.'});
  const checks=ctx.state.groups.map(g=>({g,input:el('input',{type:'checkbox',checked:p.groupIds.includes(g.id)})}));
  const save=el('button',{type:'submit',className:'primary'},'변경 저장');
  const form=el('form',{className:'p-section stack'},el('h3',{},'참가자 관리'),el('div',{className:'p-form-grid'},field('상태',status),field('이벤트 종류',event)),
    field('매칭 상대',pair),el('small',{className:'muted'},'이미 짝이 있는 상대를 선택하면 양쪽의 기존 짝이 해제돼요.'),
    el('fieldset',{className:'p-membership'},el('legend',{},'참여 기수'),checks.length?checks.map(({g,input})=>el('label',{className:'p-check'},input,g.name)):el('small',{className:'muted'},'기수별 탭에서 새 기수를 추가해 주세요.')),
    el('label',{className:'p-check'},black,'블랙리스트 등록'),reasonField,field('운영 메모',memo),save);
  form.onsubmit=async e=>{
    e.preventDefault();if(save.disabled)return;
    if(black.checked && !reason.value.trim()){ctx.toast('블랙리스트 사유를 적어 주세요.');reason.focus();return;}
    const chosen=pair.value;save.disabled=true;
    try {
      await ctx.commit(s=>{
        const curr=pickPerson(s,id);if(!curr)throw Error('참가자가 이미 삭제되었습니다.');
        Object.assign(curr,{status:status.value,event:event.value,black:black.checked,blackReason:black.checked?reason.value.trim():'',memo:memo.value,
          groupIds:checks.filter(({g,input})=>input.checked&&s.groups.some(x=>x.id===g.id)).map(({g})=>g.id)});
        trimPairs(s);
        if(chosen!==initialPartner){
          const woman=curr.gender==='여'?id:chosen,man=curr.gender==='남'?id:chosen;
          setPair(s,woman||null,man||null);
        }
      },'참가자 정보를 저장했습니다.');ctx.close();
    }catch(err){ctx.toast(err.message);}finally{save.disabled=false;}
  };
  const del=btn('참가자 완전 삭제',async()=>{
    if(pickPerson(ctx.state,id)?.black){ctx.toast('블랙리스트를 해제하고 저장한 후 삭제해 주세요.');return;}
    if(!await ctx.confirm(p.name+'님과 연결된 사진·매칭을 삭제할까요?'))return;
    await ctx.commit(s=>{removePeople(s,new Set([id]));},'참가자를 삭제했습니다.');ctx.close();
  },'danger');del.disabled=!!p.black;
  ctx.modal('참가자 상세',el('div',{className:'p-profile'},summaryPhoto,
    el('dl',{className:'p-facts'},facts.map(([key,val])=>el('div',{},el('dt',{},key),el('dd',{},val||'미입력')))),form,survey(ctx,p),el('div',{className:'p-delete'},del)));
}
