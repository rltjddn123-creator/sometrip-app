import {el, btn, field, select, displayAge, icon, uid, download} from './ui.js';
import {criteria, defaultWeights, profile, evaluate, optimalPairs, matchesSearch} from './match-engine.js';
import {learnWeights, MIN_PAIRS} from './learn.js';
import {partnerRanking, alternativeCard} from './suggest.js';

const freshOptions = () => ({query:'', event:'유료', group:'', candidates:false, unpaired:true, person:'', resultGroup:'', weights:{...defaultWeights}});
let options = freshOptions();
export function resetMatchingSession(){options = freshOptions();}
const byName = (a,b) => a.name.localeCompare(b.name,'ko') || a.id.localeCompare(b.id);
const findPerson = (s,id) => s.people.find(p=>p.id===id);
export function eligiblePair(w,m){
  return Boolean(w && m && w.gender==='여' && m.gender==='남' && !w.black && !m.black &&
    ['무료','유료'].includes(w.event) && w.event===m.event);
}
export function setPair(state,womanId,manId){
  if(!womanId || !manId) {
    state.pairs=state.pairs.filter(pair=>pair.womanId!==womanId && pair.manId!==manId);
    return;
  }
  const w=findPerson(state,womanId), m=findPerson(state,manId);
  if(!eligiblePair(w,m)) throw new Error('같은 이벤트의 블랙리스트에 없는 여성과 남성을 선택해 주세요.');
  if(state.pairs.some(pair=>pair.womanId===womanId && pair.manId===manId)) return;
  state.pairs=state.pairs.filter(pair=>pair.womanId!==womanId && pair.manId!==manId);
  state.pairs.push({id:uid(),womanId,manId});
}
function memberships(p){return Array.isArray(p.groupIds) ? p.groupIds : [];}
function inGroup(p,id){return !id || (id==='__none' ? memberships(p).length===0 : memberships(p).includes(id));}
function groupOptions(state, first='모든 기수'){
  return [['',first],...state.groups.map(g=>[g.id,g.name]),['__none','미지정']];
}
export function matchedRows(state,event='유료'){
  const people = new Map(state.people.map(p=>[p.id,p]));
  const used = new Set(), rows=[];
  for(const pair of state.pairs){
    const woman=people.get(pair.womanId), man=people.get(pair.manId);
    if(!eligiblePair(woman,man) || woman.event!==event || used.has(woman.id) || used.has(man.id)) continue;
    used.add(woman.id);used.add(man.id); rows.push({woman,man});
  }
  return rows.sort((a,b)=>byName(a.woman,b.woman));
}
function photosOf(state){
  const map=new Map();
  for(const p of state.photos){
    if(!p.personId || p.kind==='증빙' || !/^data:image\/jpeg;base64,/i.test(p.data || '')) continue;
    const previous=map.get(p.personId);
    if(!previous || (p.order??0)<(previous.order??0)) map.set(p.personId,p);
  }
  return map;
}
function avatar(person,photos){
  const photo=photos.get(person.id);
  return photo ? el('img',{className:'mt-avatar',src:photo.data,alt:'',loading:'lazy'}) :
    el('span',{className:'mt-avatar mt-initial','aria-hidden':'true'},Array.from(person.name)[0] || '·');
}
function personButton(ctx,p,photos,full=false){
  const desc=[displayAge(p),p.region||'지역 미입력',full?p.job:''].filter(Boolean).join(' · ');
  return el('button',{className:'mt-person',type:'button',onClick:()=>ctx.openPerson(p.id)},
    avatar(p,photos),el('span',{className:'mt-who'},el('strong',{},p.name),el('small',{},desc)));
}
function empty(title,detail,iconName='heart'){
  return el('div',{className:'card mt-empty'},icon(iconName),el('strong',{},title),el('p',{},detail));
}
function action(label,fn,type='secondary',symbol){
  return el('button',{type:'button',className:type,onClick:fn},symbol ? icon(symbol) : null,label);
}
function header(title,count,actionNode){
  return el('div',{className:'mt-section-head'},el('h3',{},title,count!=null?el('span',{className:'mt-count'},count):null),actionNode);
}
function copyText(ctx,title,text){
  const fallback=()=>{
    const t=el('textarea',{value:text,readOnly:true,rows:7,'aria-label':title});
    ctx.modal(title,el('div',{className:'stack'},el('p',{},'내용을 길게 누르거나 Ctrl+C를 눌러 복사하세요.'),t));
    t.focus();t.select();
  };
  if(!navigator.clipboard?.writeText) {fallback();return;}
  navigator.clipboard.writeText(text).then(()=>ctx.toast('클립보드에 복사했어요.')).catch(fallback);
}
function spreadsheetCell(value){
  const plain=String(value??'').replace(/[\t\r\n]/g,' ');
  return /^\s*[=+@-]/.test(plain) ? "'"+plain : plain;
}
function manualPair(ctx){
  const eligible=ctx.state.people.filter(p=>p.event==='유료' && !p.black).sort(byName);
  if(!['여','남'].every(g=>eligible.some(p=>p.gender===g))){
    ctx.toast('전체 탭에 여성과 남성이 한 명 이상 있어야 해요.');return;
  }
  const current=matchedRows(ctx.state), partners=new Map();
  for(const {woman,man} of current){partners.set(woman.id,man.name);partners.set(man.id,woman.name);}
  const selectPerson=g=>select([['','선택해 주세요'],...eligible.filter(p=>p.gender===g)
    .map(p=>[p.id,[p.name,p.region,partners.has(p.id)?`현재 짝 ${partners.get(p.id)}`:''].filter(Boolean).join(' · ')])],'');
  const w=selectPerson('여'),m=selectPerson('남');
  ctx.modal('매칭 짝 정하기',el('div',{className:'stack'},field('여성',w),field('남성',m),
    el('p',{className:'muted'},'이미 짝이 있는 사람을 선택하면 이전 짝이 해제돼요.'),
    action('이 짝으로 확정',async()=>{
      if(!w.value || !m.value){ctx.toast('두 사람을 모두 선택해 주세요.');return;}
      await ctx.commit(s=>setPair(s,w.value,m.value),'짝을 확정했어요.');ctx.close();
    },'primary')));
}
// 검색창: 화면을 다시 그리지 않고, 찾는 사람이 없는 줄만 숨겨요. items = [[줄, [참가자...]], ...]
function searchBar(items){
  const note=el('p',{className:'mt-hint',hidden:true},'검색 결과가 없어요.');
  const apply=()=>{
    let shown=0;
    for(const [node,people] of items){node.hidden=!people.some(p=>matchesSearch(p,options.query));if(!node.hidden)shown++;}
    note.hidden=!items.length || shown>0;
  };
  const input=el('input',{type:'search',className:'mt-search',placeholder:'이름, 지역, 종교 검색','aria-label':'참가자 검색',value:options.query,onInput:e=>{options.query=e.target.value;apply();}});
  return {node:el('div',{className:'mt-search-bar'},input,note),apply};
}
function matching(ctx){
  const rows=matchedRows(ctx.state), photos=photosOf(ctx.state);
  const tools=el('div',{className:'mt-actions'},action('짝 정하기',()=>manualPair(ctx),'primary','heart'));
  if(rows.length) tools.append(action('매칭 짝 복사',()=>copyText(ctx,'매칭 짝',rows.map(({woman,man})=>`${woman.name} – ${man.name}`).join('\n'))));
  const panel=el('section',{className:'card mt-panel'},header('확정한 짝',`${rows.length}쌍`,tools));
  if(!rows.length) panel.append(empty('아직 확정한 짝이 없어요','여성과 남성을 직접 선택하거나 궁합 추천에서 짝을 확정하세요.'));
  const items=[], search=searchBar(items);
  if(rows.length) panel.append(search.node);
  for(const {woman,man} of rows){
    const row=el('div',{className:'mt-pair-row'},
    personButton(ctx,woman,photos),el('span',{className:'mt-link'},icon('heart')),personButton(ctx,man,photos),
    btn('짝 해제',async()=>{if(await ctx.confirm(`${woman.name}님과 ${man.name}님의 짝을 해제할까요?`))
      await ctx.commit(s=>{s.pairs=s.pairs.filter(p=>p.womanId!==woman.id || p.manId!==man.id);},'짝을 해제했어요.');},'mt-small'));
    panel.append(row);items.push([row,[woman,man]]);
  }
  search.apply();
  return panel;
}
function pool(state){
  const pairs=matchedRows(state,options.event), used=new Set(pairs.flatMap(({woman,man})=>[woman.id,man.id]));
  const people=state.people.filter(p=>p.event===options.event && !p.black && inGroup(p,options.event==='유료'?options.group:'') &&
    (!options.candidates || p.status==='후보') && (!options.unpaired || !used.has(p.id))).sort(byName);
  return [people.filter(p=>p.gender==='여'),people.filter(p=>p.gender==='남')];
}
function checked(label,value,onChange){
  return el('label',{className:'mt-check'},el('input',{type:'checkbox',checked:value,onChange:e=>onChange(e.target.checked)}),label);
}
function filterPanel(ctx,rerender,run){
  const event=select([['유료','전체 탭'],['무료','무료 이벤트 신청자']],options.event,e=>{options.event=e.target.value;rerender();});
  const group=select(groupOptions(ctx.state),options.group,e=>{options.group=e.target.value;rerender();});
  const filters=el('div',{className:'mt-filters'},field('추천 대상',event),options.event==='유료'?field('기수',group):null);
  const sliders=el('div',{className:'mt-sliders'});
  const apply=weights=>{
    options.weights={...weights};
    for(const [i,[key]] of criteria.entries()){
      const label=sliders.children[i];label.querySelector('input').value=options.weights[key];label.querySelector('output').textContent=options.weights[key];
    }
    run();
  };
  const learned=el('p',{className:'mt-hint'},'지난 기수에서 실제로 맺어진 짝의 설문을 비교해 중요도를 자동으로 정할 수 있어요.');
  const learn=()=>{
    const {pairs,weights}=learnWeights(ctx.state);
    if(!weights){ctx.toast(`기수가 지정된 확정 짝이 ${pairs}쌍이에요. ${MIN_PAIRS}쌍 이상 쌓이면 학습할 수 있어요.`);return;}
    apply(weights);
    learned.textContent=`지난 기수 확정 짝 ${pairs}쌍을 학습해 중요도를 바꿨어요. 비교할 답변이 없던 항목은 기본값을 유지해요.`;
    ctx.toast('학습한 중요도로 다시 추천했어요.');
  };
  for(const [key,label] of criteria){
    const val=el('output',{},options.weights[key]);
    const slider=el('input',{type:'range',min:0,max:5,step:1,value:options.weights[key],'aria-label':label,
      onInput:e=>{options.weights[key]=Number(e.target.value);val.value=e.target.value;val.textContent=e.target.value;},
      onChange:()=>run()});
    sliders.append(el('label',{className:'mt-slider'},el('span',{},label,val),slider));
  }
  return el('section',{className:'card mt-panel'},filters,
    el('div',{className:'mt-checks'},
      checked('후보만',options.candidates,v=>{options.candidates=v;rerender();}),
      checked('이미 정한 짝은 빼고',options.unpaired,v=>{options.unpaired=v;rerender();})),
    el('div',{className:'mt-learn'},learned,action('지난 결과로 학습',learn,'secondary','spark')),
    el('details',{className:'mt-weights'},el('summary',{},'항목별 중요도'),
      el('div',{className:'mt-weight-top'},el('small',{},'0은 제외, 5는 가장 중요해요.'),btn('기본값',()=>apply(defaultWeights),'mt-small')),sliders));
}
function reasons(result){
  const good=result.good.length?result.good.join(' '):'공통으로 확인한 답변이 적어 잘 맞는 점을 더 물어보세요.';
  const watch=result.watch.length?result.watch.join(' '):result.known<5?'비교할 수 있는 답변이 적어요. 선호 조건을 직접 확인해 보세요.':'비교한 답변에서 큰 차이를 찾지 못했어요.';
  return el('div',{className:'mt-reasons'},el('p',{},el('strong',{},'잘 맞는 점'),good),el('p',{},el('strong',{},'살펴볼 점'),watch));
}
async function confirmSuggestions(ctx,entries){
  if(!entries.length) return;
  const current=ctx.state.pairs;
  const fresh=entries.filter(({w,m})=>!current.some(p=>p.womanId===w.id && p.manId===m.id));
  if(!fresh.length){ctx.toast('이미 확정한 짝이에요.');return;}
  const changes=fresh.some(({w,m})=>current.some(p=>p.womanId===w.id || p.manId===m.id));
  if((changes || fresh.length>1) && !await ctx.confirm(`${fresh.length}쌍을 확정할까요?${changes?' 이전에 정한 짝은 해제돼요.':''}`)) return;
  await ctx.commit(s=>{
    // Other-device edits may have arrived while the confirmation was open.
    const [women,men]=pool(s);
    const ws=new Set(women.map(p=>p.id)),ms=new Set(men.map(p=>p.id));
    if(fresh.some(({w,m})=>!ws.has(w.id) || !ms.has(m.id))) throw new Error('참가자 상태가 바뀌었어요. 최신 추천에서 다시 선택해 주세요.');
    for(const {w,m} of fresh) setPair(s,w.id,m.id);
  },`${fresh.length}쌍을 확정했어요.`);
}
export const shareButtons=(ctx,people)=>el('div',{className:'mt-actions'},people.map(p=>btn(p.name+' 소개 이미지',()=>shareProfile(ctx,p),'mt-small')));
function rankings(ctx,women,men,data,photos){
  const people=[...women,...men], holder=el('div',{className:'mt-ranking'});
  const render=id=>{
    holder.replaceChildren();if(!id)return;
    const wi=women.findIndex(p=>p.id===id),mi=men.findIndex(p=>p.id===id);
    const choices=wi>=0 ? men.map((p,j)=>({p,w:women[wi],m:p,result:data[wi][j]})) :
      mi>=0 ? women.map((p,i)=>({p,w:p,m:men[mi],result:data[i][mi]})) : [];
    choices.sort((a,b)=>b.result.score-a.result.score || byName(a.p,b.p));
    choices.forEach((item,i)=>{
      holder.append(el('div',{className:'mt-rank-row'},
        el('div',{className:'mt-rank-head'},el('span',{className:'mt-rank-no'},String(i+1)),
          personButton(ctx,item.p,photos),el('strong',{className:'mt-rank-score'},`${item.result.score}점`)),
        reasons(item.result),shareButtons(ctx,[item.p]),btn('이 짝으로 확정',()=>confirmSuggestions(ctx,[item]),'mt-small')));
    });
  };
  if(!people.some(p=>p.id===options.person)) options.person='';
  const pick=select([['','참가자를 선택하세요'],...people.map(p=>[p.id,`${p.name} · ${p.gender}`])],options.person,e=>{
    options.person=e.target.value;render(options.person);
  });
  pick.setAttribute('aria-label','참가자');
  render(options.person);
  return el('section',{className:'card mt-panel'},header('한 사람의 상대 순위'),field('참가자',pick),holder);
}
function recommend(ctx){
  const results=el('div',{className:'mt-stack'}), container=el('div',{className:'mt-stack'});
  const run=()=>{
    const [women,men]=pool(ctx.state);results.replaceChildren();
    if(!Object.values(options.weights).some(x=>x>0)){
      results.append(empty('비교할 항목을 선택하세요','항목별 중요도에서 하나 이상을 1 이상으로 설정하세요.','spark'));return;
    }
    if(!women.length || !men.length){
      results.append(empty('추천할 조합이 없어요',`현재 대상은 여성 ${women.length}명, 남성 ${men.length}명이에요. 추천 대상이나 조건을 조정하세요.`,'spark'));return;
    }
    const profilesW=women.map(p=>profile(p)),profilesM=men.map(p=>profile(p));
    const data=profilesW.map(w=>profilesM.map(m=>evaluate(w,m,options.weights)));
    const entries=optimalPairs(data.map(row=>row.map(r=>r.score))).map(([i,j])=>({w:women[i],m:men[j],result:data[i][j]}));
    const panel=el('section',{className:'card mt-panel'},header('추천 짝',`${entries.length}쌍`,
      action('추천대로 모두 확정',()=>confirmSuggestions(ctx,entries),'primary')),el('p',{className:'mt-hint'},
        `여성 ${women.length}명과 남성 ${men.length}명의 ${women.length*men.length}개 조합 중 점수 합계가 가장 높은 짝이에요. 답변이 없는 항목은 50점으로 계산해요.`));
    const photos=photosOf(ctx.state);
    // 여성 쪽에만 '다른 상대 추천'을 붙여요. 남성 쪽도 같은 alternativeCard로 붙일 수 있어요.
    const ui={personButton,reasons,photos,share:p=>shareProfile(ctx,p),heart:()=>icon('heart'),confirmPair:entry=>confirmSuggestions(ctx,[entry]),finalize:(s,w,m)=>setPair(s,w.id,m.id)};
    const items=[], search=searchBar(items);
    panel.append(search.node);
    for(const entry of entries){
      const {w,m,result}=entry;
      const card=entry.w.gender==='여' ? alternativeCard(ctx,{focus:entry.w,initial:entry.m,ranking:partnerRanking(ctx.state,entry.w,men,options.weights,eligiblePair),ui}) :
        el('article',{className:'mt-suggestion'},el('div',{className:'mt-suggest-head'},
        personButton(ctx,w,photos),el('span',{className:'mt-link'},icon('heart')),personButton(ctx,m,photos),el('b',{className:'mt-score'},result.score,el('small',{},'점'))),
        reasons(result),shareButtons(ctx,[w,m]),btn('이 짝으로 확정',()=>confirmSuggestions(ctx,[entry]),'mt-small'));
      panel.append(card);items.push([card,[w,m]]);
    }
    search.apply();
    results.append(panel,rankings(ctx,women,men,data,photos));
  };
  container.append(filterPanel(ctx,()=>renderMatching(ctx,'recommend'),run),results);run();
  return container;
}
function table(headers,rows){
  return el('div',{className:'mt-scroll'},el('table',{className:'mt-table'},
    el('thead',{},el('tr',{},headers.map(h=>el('th',{scope:'col'},h)))),
    el('tbody',{},rows.map(row=>el('tr',{},row.map(cell=>el('td',{},cell)))))));
}
export function groupRates(state){
  const rows=matchedRows(state), paid=state.people.filter(p=>p.event==='유료');
  const calc=(id,name)=>{
    const members=paid.filter(p=>inGroup(p,id)), women=members.filter(p=>p.gender==='여').length, men=members.filter(p=>p.gender==='남').length;
    const max=Math.min(women,men),matched=rows.filter(({woman,man})=>inGroup(woman,id)&&inGroup(man,id)).length;
    return {id,name,women,men,total:members.length,max,matched,rate:max ? Math.round(1000*matched/max)/10 : null};
  };
  return [calc('','전체'),...state.groups.map(g=>calc(g.id,g.name)),calc('__none','미지정')];
}
function rates(ctx){
  const items=groupRates(ctx.state), all=items[0];
  const stats=[['전체 참가자',all.total,'명'],['매칭된 짝',all.matched,'쌍'],['전체 매칭률',all.rate??'—',all.rate==null?'':'%']];
  return el('div',{className:'mt-stack'},el('div',{className:'mt-metrics'},stats.map(([label,count,unit])=>
    el('div',{className:'card mt-metric'},el('span',{},label),el('strong',{},count,el('small',{},unit))))),
    el('section',{className:'card mt-panel'},header('기수별 매칭 현황'),
      table(['기수','전체','여성','남성','매칭된 짝','최대 가능','매칭률'],items.map(r=>[r.name,`${r.total}명`,r.women,r.men,`${r.matched}쌍`,`${r.max}쌍`,r.rate==null?'—':`${r.rate}%`])),
      el('p',{className:'mt-hint'},'최대 가능 쌍은 여성과 남성 중 적은 인원수예요. 매칭률은 매칭된 짝을 최대 가능 쌍으로 나눈 비율이에요. 기수별 표에는 두 사람 모두 그 기수에 속한 짝을 집계해요.')));
}
function results(ctx){
  const rows=matchedRows(ctx.state).filter(({woman,man})=>inGroup(woman,options.resultGroup)&&inGroup(man,options.resultGroup));
  const photos=photosOf(ctx.state);
  const group=select(groupOptions(ctx.state),options.resultGroup,e=>{options.resultGroup=e.target.value;renderMatching(ctx,'results');});
  const controls=el('div',{className:'mt-filters'},field('기수',group));
  if(rows.length) controls.append(el('div',{className:'mt-actions'},
    action('표 복사',()=>copyText(ctx,'결과표',[
      ['여성','나이','지역','직업','남성','나이','지역','직업'],
      ...rows.map(({woman,man})=>[woman,man].flatMap(p=>[p.name,displayAge(p),p.region||'',p.job||'']))
    ].map(line=>line.map(spreadsheetCell).join('\t')).join('\n'))),
    action('PNG 이미지로 저장',async e=>{
      const b=e.currentTarget;b.disabled=true;
      try{
        const title=group.selectedOptions[0]?.textContent || '모든 기수';
        const blob=await resultPng(rows,photos,title);
        if(!b.isConnected) return;
        await download(blob,`썸트립_결과표_${title.replace(/[\\/:*?"<>|]/g,'')}_${new Date().toISOString().slice(0,10)}.png`);ctx.toast('결과표 이미지를 저장했어요.');
      }catch{ctx.toast('이미지를 만들지 못했어요. 기수를 선택해 다시 시도하세요.');}
      finally{b.disabled=false;}
    },'primary','down')));
  const panel=el('section',{className:'card mt-panel'},header('여성 · 남성 매칭 결과',`${rows.length}쌍`));
  if(rows.length){
    const grid=table(['여성 참가자','남성 참가자'],rows.map(({woman,man})=>[personButton(ctx,woman,photos,true), personButton(ctx,man,photos,true)]));
    const search=searchBar([...grid.querySelectorAll('tbody tr')].map((tr,i)=>[tr,[rows[i].woman,rows[i].man]]));
    panel.append(search.node,grid);search.apply();
  }
  else panel.append(empty('표에 표시할 짝이 없어요','매칭에서 짝을 정하거나 다른 기수를 선택하세요.','table'));
  return el('div',{className:'mt-stack'},el('div',{className:'card mt-panel'},controls),panel);
}
function loadImage(photo){
  if(!photo) return Promise.resolve(null);
  return new Promise(resolve=>{const img=new Image();img.onload=()=>resolve(img);img.onerror=()=>resolve(null);img.src=photo.data;});
}
function fitText(g,text,width){
  let s=String(text??'');if(g.measureText(s).width<=width)return s;
  let chars=Array.from(s),lo=0,hi=chars.length;
  while(lo<hi){const middle=Math.ceil((lo+hi)/2);if(g.measureText(chars.slice(0,middle).join('')+'…').width<=width)lo=middle;else hi=middle-1;}
  return chars.slice(0,lo).join('')+'…';
}
export async function resultPng(rows,photos,title){
  const width=1040,rowHeight=108,height=188+rows.length*rowHeight+32;
  const scale=Math.min(1,16380/height);
  const canvas=el('canvas',{width:Math.round(width*scale),height:Math.round(height*scale)});
  const g=canvas.getContext('2d');if(!g) throw new Error('이미지 저장을 지원하지 않아요.');
  g.scale(scale,scale);g.fillStyle='#fff';g.fillRect(0,0,width,height);g.fillStyle='#d6336c';g.fillRect(0,0,width,8);
  const f=(size,bold=false)=>{g.font=`${bold?'bold ':''}${size}px "Malgun Gothic", "Apple SD Gothic Neo", sans-serif`;};
  g.fillStyle='#241c21';f(34,true);g.fillText('썸트립 매칭 결과표',36,68);g.fillStyle='#61575e';f(20);
  g.fillText(fitText(g,`${title}  ·  ${rows.length}쌍`,950),36,108);g.fillStyle='#f8eff2';g.fillRect(28,135,width-56,48);
  g.fillStyle='#78455a';f(18,true);g.fillText('여성 참가자',48,166);g.fillText('남성 참가자',552,166);
  async function drawPerson(p,x,y){
    const img=await loadImage(photos.get(p.id));
    g.save();g.beginPath();g.arc(x+33,y+40,32,0,Math.PI*2);g.clip();
    if(img){
      const side=Math.min(img.naturalWidth,img.naturalHeight);
      g.drawImage(img,(img.naturalWidth-side)/2,(img.naturalHeight-side)/2,side,side,x+1,y+8,64,64);
    }else{
      g.fillStyle='#f7e5ec';g.fillRect(x+1,y+8,64,64);g.fillStyle='#9b4566';f(25,true);g.textAlign='center';g.fillText(Array.from(p.name)[0]||'·',x+33,y+49);
    }
    g.restore();g.fillStyle='#241c21';f(23,true);g.fillText(fitText(g,p.name,380),x+78,y+28);
    g.fillStyle='#564f53';f(16);g.fillText(fitText(g,[displayAge(p),p.region||'지역 미입력'].filter(Boolean).join('  ·  '),380),x+78,y+52);
    g.fillText(fitText(g,p.job||'직업 미입력',380),x+78,y+76);
  }
  for(let i=0;i<rows.length;i++){
    const y=195+i*rowHeight;
    await drawPerson(rows[i].woman,46,y);await drawPerson(rows[i].man,550,y);
    g.fillStyle='#eee5ea';g.fillRect(36,y+rowHeight-11,width-72,1);
  }
  return new Promise((resolve,reject)=>canvas.toBlob(blob=>blob?resolve(blob):reject(new Error('이미지를 만들 수 없어요.')),'image/png'));
}
// 상대에게 미리 보여 줄 소개 이미지. 운영용 정보(기수·지원일)는 넣지 않고, 전화번호는 버튼으로 넣거나 빼요.
export async function profilePng(p,photo,withPhone){
  const width=1080,height=980,canvas=el('canvas',{width,height}),g=canvas.getContext('2d');
  if(!g) throw new Error('이미지 저장을 지원하지 않아요.');
  const f=(size,bold=false)=>{g.font=`${bold?'bold ':''}${size}px "Malgun Gothic", "Apple SD Gothic Neo", sans-serif`;};
  const box=(x,y,w,h,r)=>{g.beginPath();g.roundRect(x,y,w,h,r);};
  g.fillStyle='#fff';g.fillRect(0,0,width,height);g.fillStyle='#d6336c';g.fillRect(0,0,width,10);
  const img=await loadImage(photo);
  g.save();box(60,60,260,260,36);g.clip();
  if(img){const side=Math.min(img.naturalWidth,img.naturalHeight);g.drawImage(img,(img.naturalWidth-side)/2,(img.naturalHeight-side)/2,side,side,60,60,260,260);}
  else{g.fillStyle='#f7e5ec';g.fillRect(60,60,260,260);g.fillStyle='#9b4566';f(110,true);g.textAlign='center';g.fillText(Array.from(p.name)[0]||'·',190,228);g.textAlign='left';}
  g.restore();
  g.fillStyle='#241c21';f(66,true);g.fillText(fitText(g,p.name,680),360,140);
  g.fillStyle='#61575e';f(40);g.fillText(fitText(g,[p.gender&&p.gender+'성',displayAge(p)].filter(Boolean).join(' · '),680),360,210);
  if(withPhone && p.phone){f(40);g.fillText(fitText(g,p.phone,680),360,275);}
  const facts=[['거주 지역',p.region],['직업',p.job],['키',p.height&&p.height+'cm'],['체중',p.weight&&p.weight+'kg'],['MBTI',p.mbti],['혼인 상태',p.marital]];
  g.strokeStyle='#e6dce1';g.lineWidth=3;box(60,380,960,520,40);g.stroke();
  facts.forEach(([label,value],i)=>{
    const x=110+(i%2)*450,y=470+Math.floor(i/2)*150;
    g.fillStyle='#8a7f85';f(32);g.fillText(label,x,y);
    g.fillStyle='#241c21';f(44,true);g.fillText(fitText(g,value||'미입력',400),x,y+60);
  });
  g.fillStyle='#d6336c';f(28,true);g.textAlign='right';g.fillText('썸트립',1020,950);
  return new Promise((resolve,reject)=>canvas.toBlob(blob=>blob?resolve(blob):reject(new Error('이미지를 만들 수 없어요.')),'image/png'));
}
function shareProfile(ctx,p){
  const photo=photosOf(ctx.state).get(p.id), preview=el('img',{className:'mt-share-img',alt:p.name+' 소개 이미지'});
  const name=`썸트립_소개_${p.name}.png`.replace(/[\\/:*?"<>|]/g,'');
  let blob=null, showPhone=false; // 열 때마다 전화번호는 가린 상태로 시작해요.
  const toggle=btn('',()=>{showPhone=!showPhone;draw();},'mt-small');
  if(!p.phone){toggle.disabled=true;}
  async function draw(){
    toggle.textContent=!p.phone?'전화번호 없음':showPhone?'전화번호 가리기':'전화번호 보이기';
    blob=await profilePng(p,photo,showPhone);
    URL.revokeObjectURL(preview.src);preview.src=URL.createObjectURL(blob);
  }
  const save=btn('이미지 저장',async()=>{try{await download(blob,name);ctx.toast('소개 이미지를 저장했어요.');}catch(e){ctx.toast(e.message||'저장하지 못했어요.');}},'primary');
  const actions=el('div',{className:'mt-actions'},toggle,save);
  const file=()=>new File([blob],name,{type:'image/png'});
  // 휴대폰에서는 카카오톡 등으로 바로 보낼 수 있게 공유 버튼을 보여 줘요.
  if(navigator.canShare?.({files:[new File([''],'x.png',{type:'image/png'})]}))
    actions.append(btn('공유',()=>navigator.share({files:[file()]}).catch(()=>{}),'mt-small'));
  ctx.modal(p.name+'님 소개 이미지',el('div',{className:'mt-stack'},preview,actions,el('p',{className:'mt-hint'},'기수와 지원일은 넣지 않아요. 전화번호는 처음에 가려져 있어요.')));
  draw().catch(e=>ctx.toast(e.message));
}
export function renderMatching(ctx,tab){
  const view={matching,recommend,rates,results}[tab];if(!view)return;
  ctx.root.replaceChildren(view(ctx));
}
