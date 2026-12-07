import {el,btn,icon,download} from './ui.js';
import {backfillRegions} from './imports.js';
import {vault} from './vault.js';
import {sync} from './sync.js';
import {brand,showAccess,renderSettings,versionModal} from './access.js';
import * as people from './people.js';
import * as matches from './matching.js';
import {renderNotes,renderLedger,resetOrganizer} from './organizer.js';
import {VERSION} from './version.js';

const mount=document.getElementById('app'), toastBox=document.getElementById('status-toast');
const initialize=()=>({people:[],photos:[],groups:[],pairs:[],notes:[],ledger:[],proposals:[]});
const normalize=data=>({...initialize(),...data});
let state=initialize(), unlocked=false, tab='all', content=null, queue=Promise.resolve(), lockQueue=Promise.resolve(), generation=0;
let lastActivity=Date.now(),leftAt=0, idleTimer, undoStack=[],redoStack=[], toastTimer,backPressed=0, pendingUpdate=false;
let statusText=sync.configured?'동기화 연결 대기':'이 기기에만 저장', offlineReady=false;
const dialogs=[];
const catalog=[
 ['참가자',[['all','전체','users'],['women','여자','user'],['men','남자','user'],['groups','기수별','layers'],['free','무료 이벤트','gift'],['black','블랙리스트','shield']]],
 ['매칭 관리',[['matching','매칭','heart'],['recommend','궁합 추천','spark'],['rates','매칭률','chart'],['results','결과표','table']]],
 ['운영 도구',[['notes','메모','note'],['ledger','가계부','wallet'],['unassigned','미분류','photo']]]
];
const nav=catalog.flatMap(c=>c[1]), mainTabs=new Set(['all','women','men','groups','free','black','unassigned']);
const titleOf=id=>nav.find(x=>x[0]===id)?.[1]||'설정';
function toast(message){toastBox.textContent=message;toastBox.classList.add('visible');clearTimeout(toastTimer);toastTimer=setTimeout(()=>{toastBox.classList.remove('visible');toastBox.textContent='';},3300);}
function close(){dialogs.findLast(d=>d.open)?.close();}
function closeAll(){for(const d of [...dialogs].reverse())if(d.open)d.close();dialogs.length=0;}
function modal(title,node,opts={}) {
  const h=el('h2',{id:'h-'+crypto.randomUUID()},title);
  const dismiss=btn(icon('close'),close,'icon-btn');dismiss.setAttribute('aria-label','닫기');
  const d=el('dialog',{className:'modal '+(opts.className||'')+(opts.wide?' wide':''),'aria-labelledby':h.id},el('header',{className:'dialog-head'},h,dismiss),el('div',{className:'dialog-body'},node));
  d.addEventListener('click',e=>{if(e.target===d){const r=d.getBoundingClientRect();if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)d.close();}});
  d.addEventListener('close',()=>{const i=dialogs.indexOf(d);if(i>=0)dialogs.splice(i,1);d.remove();opts.onClose?.();if(pendingUpdate&&!dialogs.length&&!unlocked)location.reload();},{once:true});
  document.body.append(d);dialogs.push(d);d.showModal();return d;
}
function confirm(message){return new Promise(resolve=>{
 let yes=false;
 const d=modal('확인',el('div',{className:'stack'},el('p',{},message),el('div',{className:'actions'},btn('취소',close),btn('확인',()=>{yes=true;d.close();},'primary'))));
 d.addEventListener('close',()=>resolve(yes),{once:true});
});}
const ctx={mount,get state(){return state;},get root(){return content;},modal,close,confirm,toast,go,refresh,commit,openPerson:id=>people.openPerson(ctx,id),enter,lock,update,syncStatus:()=>statusText,offline:()=>offlineReady};
function enqueue(action){const next=queue.then(action);queue=next.catch(()=>{});return next;}
function changed(before,after){
 const a=new Map(before.map(x=>[x.id,x])),b=new Map(after.map(x=>[x.id,x])),rows=[];
 for(const id of new Set([...a.keys(),...b.keys()]))if(JSON.stringify(a.get(id))!==JSON.stringify(b.get(id)))rows.push([id,a.get(id),b.get(id)]);
 return rows;
}
function cleanPairs(s){
 const used=new Set(),p=new Map(s.people.map(p=>[p.id,p]));
 s.pairs=[...s.pairs].sort((a,b)=>String(a.id).localeCompare(String(b.id))).filter(r=>{
   const w=p.get(r.womanId),m=p.get(r.manId);
   if(!w||!m||w.gender!=='여'||m.gender!=='남'||w.black||m.black||w.event==='제외'||m.event!==w.event||used.has(w.id)||used.has(m.id))return false;
   used.add(w.id);used.add(m.id);return true;
 });
}
function commit(fn,message){
 const token=generation;
 return enqueue(async()=>{
   if(!unlocked||token!==generation)throw Error('잠금을 해제한 뒤 다시 시도해 주세요.');
   const before=normalize(await vault.read()),draft=structuredClone(before);
   await fn(draft);cleanPairs(draft);
   const edits={};
   for(const key of Object.keys(initialize())){const list=changed(before[key],draft[key]);if(list.length)edits[key]=list;}
   if(!unlocked||token!==generation)throw Error('잠금을 해제한 뒤 다시 시도해 주세요.');
   if(JSON.stringify(before)!==JSON.stringify(draft))await vault.save(draft,before);
   const saved=normalize(await vault.read());
   if(!unlocked||token!==generation)return;
   if(Object.keys(edits).length){undoStack.push(edits);if(undoStack.length>30)undoStack.shift();redoStack=[];}
   state=saved;refresh();if(message)toast(message);
 });
}
function replay(redo){
 const token=generation;
 return enqueue(async()=>{
   if(!unlocked||token!==generation)return;
   const source=redo?redoStack:undoStack,dest=redo?undoStack:redoStack,edit=source.at(-1);if(!edit)return;
   const before=normalize(await vault.read()),s=structuredClone(before);
   for(const [key,rows] of Object.entries(edit)){
      const map=new Map(s[key].map(x=>[x.id,x]));
      for(const [id,prev,next] of rows){
         if(JSON.stringify(map.get(id))!==JSON.stringify(redo?prev:next))throw Error('다른 기기에서 변경한 항목이 있어 되돌릴 수 없습니다.');
         const target=redo?next:prev;if(target)map.set(id,target);else map.delete(id);
      }s[key]=[...map.values()];
   }
   cleanPairs(s);await vault.save(s,before);const saved=normalize(await vault.read());if(!unlocked||token!==generation)return;
   source.pop();dest.push(edit);state=saved;closeAll();refresh();toast(redo?'변경을 다시 적용했습니다.':'최근 변경을 되돌렸습니다.');
 });
}
function go(id){closeAll();tab=id;refresh();window.scrollTo(0,0);}
function count(id){
 if(mainTabs.has(id))return people.getPeopleCount(state,id);
 if(id==='notes')return state.notes.length;if(id==='ledger')return state.ledger.length;
 const paid=state.people.filter(p=>p.event==='유료');
 if(id==='rates')return paid.length;
 if(id==='recommend')return state.people.filter(p=>!p.black&&p.event!=='제외'&&['여','남'].includes(p.gender)).length;
 const ids=new Set(paid.map(p=>p.id));return state.pairs.filter(p=>ids.has(p.womanId)&&ids.has(p.manId)).length*2;
}
function navigation(){return el('nav',{'aria-label':'작업 메뉴'},...catalog.map(([label,items])=>el('section',{className:'nav-group'},el('h2',{},label),...items.map(([id,text,glyph])=>{
 const b=btn([icon(glyph),el('span',{},text),el('small',{},String(count(id)))],()=>go(id),'navitem'+(tab===id?' active':''));
 if(tab===id)b.setAttribute('aria-current','page');return b;
}))),btn([icon('gear'),'설정'],()=>go('settings'),'navitem'+(tab==='settings'?' active':'')));}
function toolButton(label,symbol,fn,disabled=false){const b=btn(icon(symbol),fn,'icon-btn');b.title=label;b.setAttribute('aria-label',label);b.disabled=disabled;return b;}
function metrics(){
 const pp=state.people.filter(p=>p.event!=='무료');
 const countGender=g=>pp.filter(p=>p.gender===g).length;
 return el('section',{className:'metrics overview'},...[['전체 참가자',pp.length,'users'],['여자',countGender('여'),'user'],['남자',countGender('남'),'user'],['매칭된 짝',count('matching')/2,'heart']].map(([title,n,i])=>el('div',{className:'metric'},el('small',{},icon(i),title),el('strong',{},n,el('small',{},i==='heart'?'쌍':'명')))));
}
function refresh(){
 if(!unlocked)return;
 const section=catalog.find(x=>x[1].some(y=>y[0]===tab))?.[0]||'운영 도구';
 const sidebar=el('aside',{className:'sidebar'},brand(),navigation(),el('div',{className:'side-foot'},icon('shield'),'암호화 보관함'));
 content=el('section',{id:'workspace',className:'workspace'});
 const title=tab==='all'?'전체 참가자':titleOf(tab);
 const main=el('main',{className:'main-area'},el('header',{className:'topbar'},el('div',{className:'breadcrumb'},btn(icon('menu'),()=>modal('작업 메뉴',navigation()),'mobile-menu icon-btn'),el('span',{},'운영 스튜디오'),el('span',{className:'crumb-slash'},'/'),el('strong',{},section)),el('div',{className:'top-tools'},el('span',{className:'sync-label'},icon('shield'),statusText),toolButton('실행취소','undo',()=>replay(false),!undoStack.length),toolButton('다시실행','redo',()=>replay(true),!redoStack.length),toolButton('지금 잠그기','lock',lock))),el('div',{className:'content-wrap'},el('div',{className:'page-heading'},el('div',{},el('p',{className:'eyebrow'},section),el('h1',{},title))),tab==='all'?metrics():null,content));
 mount.replaceChildren(el('div',{className:'dashboard'},sidebar,main));
 if(mainTabs.has(tab))people.renderPeople(ctx,tab);else if(tab==='notes')renderNotes(ctx);else if(tab==='ledger')renderLedger(ctx);else if(tab==='settings')renderSettings(ctx).catch(report);else matches.renderMatching(ctx,tab);
}
async function enter(){
 const token=++generation, opened=normalize(await vault.read());
 if(token!==generation)return;
 state=opened;unlocked=true;undoStack=[];redoStack=[];closeAll();tab='all';lastActivity=Date.now();leftAt=document.hidden?(leftAt||Date.now()):0;armTimer();refresh();
 sync.run().catch(report);
 offerRegionBackfill().catch(report);
}
// 예전 버전이 '사시는 곳은?'을 못 읽어 비어 있던 거주지를, 저장된 신청서 응답에서 다시 채워요.
async function offerRegionBackfill(){
 const found=backfillRegions(structuredClone(state));
 if(!found.length)return;
 const count=g=>found.filter(p=>p.gender===g).length;
 if(!await confirm(`신청서 응답에서 비어 있던 거주지 ${found.length}명(여 ${count('여')} · 남 ${count('남')})을 찾았어요. 먼저 암호화 백업 파일을 저장한 뒤 반영할까요?`))return;
 await download(await vault.exportBackup(),'썸트립-암호화백업-거주지반영전-'+new Date().toLocaleDateString('sv-SE')+'.zip');
 await commit(s=>{backfillRegions(s);},`거주지 ${found.length}명을 반영했어요. 궁합 점수와 추천 순위도 새 거주지로 다시 계산돼요.`);
}
function lock(){
 unlocked=false;generation++;clearTimeout(idleTimer);closeAll();vault.lock();state=initialize();undoStack=[];redoStack=[];content=null;
 people.resetPeopleSession?.();matches.resetMatchingSession?.();resetOrganizer();toastBox.textContent='';toastBox.classList.remove('visible');
 mount.replaceChildren(el('main',{className:'initial'},'보관함을 잠그는 중입니다.'));
 lockQueue=lockQueue.catch(()=>{}).then(async()=>{await queue;await showAccess(ctx,await vault.exists());if(pendingUpdate)location.reload();});return lockQueue;
}
function report(e){toast(e?.message||'작업을 마치지 못했습니다. 다시 시도해 주세요.');}
function armTimer(){clearTimeout(idleTimer);if(!unlocked)return;
 const remaining=Math.min(lastActivity+300000,leftAt?leftAt+120000:Infinity)-Date.now();
 idleTimer=setTimeout(()=>{if(unlocked)lock();},Math.max(0,remaining));
}
function activity(){
 if(!unlocked)return;
 const now=Date.now();if(now-lastActivity>=300000||(leftAt&&now-leftAt>=120000)){lock();return;}
 lastActivity=now;armTimer();
}
for(const ev of ['pointerdown','keydown','input','wheel','touchstart'])window.addEventListener(ev,activity,{capture:true,passive:true});
document.addEventListener('visibilitychange',()=>{
 if(!unlocked)return;
 if(document.hidden){leftAt=Date.now();armTimer();}
 else{activity();leftAt=0;armTimer();if(unlocked)sync.run().catch(report);}
});
window.addEventListener('pagehide',()=>{if(unlocked)lock();});
document.addEventListener('keydown',e=>{const editable=e.target.closest?.('input,textarea,[contenteditable=true]');
 if(unlocked&&!editable&&(e.ctrlKey||e.metaKey)&&['z','y'].includes(e.key.toLowerCase())){e.preventDefault();replay(e.shiftKey||e.key.toLowerCase()==='y').catch(report);}
});
function guardBack(){if(!history.state?.somtripGuard)history.pushState({somtripGuard:true},'','#studio');}
window.addEventListener('popstate',()=>{
 if(dialogs.length){guardBack();close();return;}
 if(Date.now()-backPressed<2000){if(unlocked)lock();history.back();return;}
 guardBack();backPressed=Date.now();toast('한 번 더 누르면 앱이 닫혀요');
});
let registration;
async function update(){
 // Claude artifacts serve each version at its own address, so only reopening the app picks up a new one.
 if(!registration)return toast(window.top!==window?'앱을 완전히 껐다 다시 켜면 최신 버전이 적용됩니다.':'HTTPS로 접속하고 인터넷 연결을 확인해 주세요.');
 try{await registration.update();if(registration.waiting){registration.waiting.postMessage('activate');return;}
 if(!registration.installing)toast('현재 최신 버전입니다.');else toast('새 버전을 내려받고 있습니다.');}
 catch{toast('업데이트를 확인할 수 없어요. 인터넷 연결을 확인해 주세요.');}
}
async function setupWorker(){
 // Embedded views (Claude artifacts) refuse service workers.
 if(window.top!==window||!('serviceWorker' in navigator))return;
 let hadController=Boolean(navigator.serviceWorker.controller);
 navigator.serviceWorker.addEventListener('controllerchange',()=>{
   if(hadController){pendingUpdate=true;if(unlocked||dialogs.length||document.querySelector('input:focus'))toast('업데이트를 받았습니다. 다음 잠금 또는 실행 때 적용합니다.');else location.reload();}
   hadController=true;
 });
 try{registration=await navigator.serviceWorker.register('./sw.js',{updateViaCache:'none'});registration.update().catch(()=>{});await navigator.serviceWorker.ready;offlineReady=true;for(const n of document.querySelectorAll('.offline-status'))n.textContent='오프라인 사용 가능';}
 catch{toast('오프라인 저장을 준비하지 못했습니다. 온라인에서 다시 열어 주세요.');}
}
sync.onState(value=>{statusText=value;for(const n of document.querySelectorAll('.sync-label,.sync-detail'))n.textContent=value;});
sync.onChange(()=>enqueue(async()=>{if(!unlocked)return;const token=generation,before=normalize(await vault.read()),s=structuredClone(before);cleanPairs(s);if(JSON.stringify(before.pairs)!==JSON.stringify(s.pairs))await vault.save(s,before);const saved=normalize(await vault.read());if(token===generation&&unlocked){state=saved;undoStack=[];redoStack=[];closeAll();refresh();}}));
sync.confirmDeletes=n=>unlocked?confirm('삭제 '+n+'건을 연결된 다른 기기에도 적용할까요?'):Promise.resolve(false);
window.addEventListener('unhandledrejection',e=>{e.preventDefault();report(e.reason);});
async function start(){
 if(!window.isSecureContext||!crypto.subtle){mount.replaceChildren(el('main',{className:'initial'},el('h1',{},'보안 연결이 필요합니다'),el('p',{},'설치 안내서대로 앱을 올린 뒤 HTTPS 주소에서 열어 주세요.')));return;}
 guardBack();setupWorker();sync.start();await showAccess(ctx,await vault.exists());
}
function startupError(){mount.replaceChildren(el('main',{className:'initial'},el('h1',{},'보관함을 열 수 없어요'),el('p',{},'일반 크롬 창에서 사이트 저장 공간을 허용한 뒤 다시 시도해 주세요.'),btn('다시 열기',()=>location.reload())));}
if(navigator.locks){navigator.locks.request('somtrip-open-studio',{ifAvailable:true},async lock=>{
 if(!lock){mount.replaceChildren(el('main',{className:'initial'},el('h1',{},'다른 창에서 썸트립을 사용 중이에요'),el('p',{},'이 기기에 이미 열린 썸트립 창을 닫은 뒤 다시 열어 주세요.'),btn('다시 열기',()=>location.reload())));return;}
 await start();await new Promise(()=>{});
}).catch(startupError);}else start().catch(startupError);
