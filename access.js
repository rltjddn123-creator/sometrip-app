import {el,btn,field,icon,download} from './ui.js';
import {vault} from './vault.js';
import {sync} from './sync.js';
import {VERSION, RELEASE_DATE} from './version.js';

export function brand(){
  return el('div',{className:'brand'},el('span',{className:'brand-icon'},icon('ticket')),el('strong',{},'썸트립'),el('span',{className:'brand-tail'},'관리 시스템'));
}
export function passwordField(label,autocomplete='current-password',hint=''){
  const input=el('input',{type:'password',autocomplete,required:true,placeholder:hint||'비밀번호 입력'});
  const toggle=btn(icon('eye'),()=>{input.type=input.type==='password'?'text':'password';toggle.setAttribute('aria-label',input.type==='password'?'비밀번호 표시':'비밀번호 숨기기');},'eye');
  toggle.setAttribute('aria-label','비밀번호 표시');
  return {input,node:field(label,el('span',{className:'password-wrap'},input,toggle))};
}
function taskForm(children,submitText,action){
  const msg=el('p',{className:'form-error',role:'alert',hidden:true}),button=el('button',{type:'submit',className:'primary'},submitText);
  const form=el('form',{className:'stack'},...children,msg,button);
  form.onsubmit=async e=>{e.preventDefault();if(button.disabled)return;button.disabled=true;msg.hidden=true;
    try{await action();}catch(error){msg.textContent=error.message||'처리하지 못했습니다. 다시 시도해 주세요.';msg.hidden=false;}finally{button.disabled=false;}};
  return form;
}
function newPasswords() {
  const a=passwordField('새 비밀번호','new-password','8자 이상 입력'),b=passwordField('비밀번호 확인','new-password','한 번 더 입력');
  a.input.minLength=b.input.minLength=8;
  return {nodes:[a.node,b.node],read(){if(a.input.value!==b.input.value)throw Error('두 비밀번호가 달라요. 다시 확인해 주세요.');return a.input.value;}};
}
export function showRecovery(ctx,code,fresh=false){
  const box=el('div',{className:'stack'},el('p',{},'비밀번호를 잊었을 때 필요한 코드입니다. 종이에 적어 안전한 곳에 따로 보관해 주세요.'),el('output',{className:'recovery'},String(code).replace(/[-\s]/g,'').match(/.{1,5}/g)?.join(' – ')||code));
  box.append(btn('코드 복사',async()=>{try{await navigator.clipboard.writeText(code);ctx.toast('복구 코드를 복사했습니다.');}catch{ctx.toast('코드를 직접 선택해 복사해 주세요.');}}),btn(fresh?'기록했어요 · 시작하기':'닫기',()=>ctx.close(),'primary'));
  ctx.modal('복구 코드',box);
}
function recover(ctx){
  const code=el('input',{required:true,autocomplete:'off',placeholder:'20자리 복구 코드'}),pw=newPasswords();
  ctx.modal('복구 코드로 비밀번호 재설정',taskForm([field('복구 코드',code),...pw.nodes],'새 비밀번호 저장',async()=>{
    const val=pw.read();
    await sync.recover(code.value.replace(/[\s–-]/g,''),val);await ctx.enter();
  }));
}
function cloudLogin(ctx,restore=false){
  const email=el('input',{type:'email',required:true,autocomplete:'username',placeholder:'이메일 주소'}),pw=passwordField('잠금 비밀번호');
  const form=taskForm([el('p',{className:'muted'},restore?'처음 연결한 기기와 같은 이메일과 잠금 비밀번호를 입력하세요.':'이 이메일에 기기의 암호화된 보관함을 연결합니다.'),field('운영자 이메일',email),pw.node],restore?'다른 기기 자료 불러오기':'동기화 켜기',async()=>{
    if(restore){await sync.restore(email.value.trim(),pw.input.value);await ctx.enter();}
    else {await sync.enable(email.value.trim(),pw.input.value);ctx.close();ctx.refresh();ctx.toast('동기화를 연결했습니다.');}
  });
  ctx.modal(restore?'다른 기기에서 쓰던 내용 불러오기':'기기 간 동기화',sync.configured?form:el('div',{className:'stack'},el('p',{},'동기화를 사용하려면 설치 안내서에 따라 config.js에 Firebase 설정값을 넣은 뒤 앱을 다시 올려 주세요.'),btn('확인',()=>ctx.close(),'primary')));
}
function importBackup(ctx,existing){
  const file=el('input',{type:'file',accept:'.zip,application/zip',required:true}),pw=passwordField('백업 당시 비밀번호 또는 복구 코드','off','비밀번호 또는 20자리 복구 코드');
  ctx.modal('암호화 백업 불러오기',taskForm([field('백업 ZIP 파일',file),pw.node,el('p',{className:'muted'},existing?'복원하면 이 기기의 현재 자료를 백업 내용으로 교체합니다.':'백업을 만든 기기의 잠금 비밀번호나 복구 코드를 입력하세요.')],'백업 복원',async()=>{
    if(existing&&!await ctx.confirm('이 기기 자료를 백업 내용으로 교체할까요?'))return;
    await vault.importBackup(file.files[0],pw.input.value);await ctx.enter();ctx.toast('백업을 복원했습니다.');
  }));
}
export async function showAccess(ctx,existing) {
  const pw=passwordField('잠금 비밀번호'),initial=newPasswords();
  const form=taskForm(existing?[pw.node]:initial.nodes,existing?'잠금 해제':'보관함 만들기',async()=>{
    if(existing){await vault.unlock(pw.input.value);await ctx.enter();}
    else {const code=await vault.create(initial.read());await ctx.enter();showRecovery(ctx,code,true);}
  });
  const intro=el('section',{className:'cover-photo','aria-label':'저녁 산속 펜션 풍경'},
    el('div',{className:'cover-title'},el('span',{className:'cover-kicker'},icon('ticket'),'1박 2일 펜션 소개팅'),el('h1',{},'썸트립 ',el('br'), '운영 스튜디오')),
    el('div',{className:'ticket-stub'},el('div',{},el('small',{},'운영 일정'),el('strong',{},'토요일 — 일요일')),el('span',{className:'stub-divider'}),el('div',{},el('small',{},'기수별 목표'),el('strong',{},'여자 10 · 남자 10')),el('span',{className:'barcode','aria-hidden':'true'})));
  const signin=el('section',{className:'signin'},el('div',{className:'signin-inner'},
    el('span',{className:'lock-emblem'},icon('lock')),el('h2',{},existing?'보관함 잠금 해제':'운영자 보관함 만들기'),
    el('p',{className:'signin-intro'},existing?'잠금 비밀번호를 입력해 썸트립 운영을 이어가세요.':'참가자 정보와 사진을 안전하게 보관할 잠금 비밀번호를 정해 주세요.'),form,
    existing?btn('복구 코드로 비밀번호 재설정',()=>recover(ctx),'text-button'):null,
    el('div',{className:'alt-actions'},existing?null:btn([icon('phone'),'다른 기기에서 쓰던 내용 불러오기'],()=>cloudLogin(ctx,true),'secondary'),btn([icon('down'),'암호화 백업 불러오기'],()=>importBackup(ctx,existing),'text-button'))));
  const footer=el('footer',{className:'access-foot'},el('span',{},icon('shield'),'기기 내 암호화',el('span',{'aria-hidden':'true'},'·'),el('span',{className:'offline-status'},ctx.offline()?'오프라인 사용 가능':'오프라인 준비 중')),el('span',{},btn('버전 '+VERSION,()=>versionModal(ctx),'text-button'),btn([icon('down'),'업데이트'],ctx.update,'text-button')));
  ctx.mount.replaceChildren(el('div',{className:'access-page'},el('header',{className:'access-head'},brand(),btn([icon('help'),'사용 안내'],()=>help(ctx),'text-button')),el('main',{className:'access-card'},intro,signin),footer));
}
const section=(title,...children)=>el('section',{className:'card settings-card'},el('h3',{},title),...children);
const action=(title,cb,desc='',className='')=>btn(el('span',{},el('strong',{},title),desc?el('small',{},desc):null),cb,'setting-action '+className);
export async function renderSettings(ctx){
  const root=ctx.root, stamp=await vault.lastBackup(),active=await sync.active();
  if(root!==ctx.root||!root.isConnected)return;
  root.append(section('잠금과 복구',action('지금 잠그기',ctx.lock,'5분 동안 사용하지 않거나 앱을 2분 넘게 벗어나면 자동 잠금'),action('복구 코드 보기',async()=>showRecovery(ctx,await vault.recoveryCode())),action('비밀번호 바꾸기',()=>{
    const old=passwordField('현재 비밀번호'),pw=newPasswords();
    ctx.modal('비밀번호 바꾸기',taskForm([old.node,...pw.nodes],'변경 사항 저장',async()=>{await sync.changePassword(old.input.value,pw.read());ctx.close();ctx.toast('잠금 비밀번호를 바꿨습니다.');}));
  })),section('암호화 백업',el('p',{className:'muted'},'마지막 백업 · '+(stamp?new Date(stamp).toLocaleString('ko-KR'):'아직 없음')),action('백업 내보내기',async()=>{const data=await vault.exportBackup();await download(data,'썸트립-암호화백업-'+new Date().toLocaleDateString('sv-SE')+'.zip');ctx.refresh();ctx.toast('암호화 백업 파일을 만들었습니다.');}),action('백업 불러오기',()=>importBackup(ctx,true))),
    section('기기 간 동기화',el('p',{className:'sync-detail muted'},ctx.syncStatus()),active?action('지금 동기화',()=>sync.run()):action('동기화 켜기',()=>cloudLogin(ctx)),active?action('이 기기에서 동기화 끄기',async()=>{if(await ctx.confirm('이 기기에서 동기화를 끌까요?')){await sync.disable();ctx.refresh();}}):null,active?action('다시 로그인',()=>cloudLogin(ctx)):null),
    section('앱 관리',action('최신 버전으로 업데이트',ctx.update),action('버전·업데이트 내역',()=>versionModal(ctx),'현재 버전 '+VERSION),action('설치 및 사용 안내',()=>help(ctx))),
    section('전체 데이터 삭제',action('전체 데이터 삭제',async()=>{
      const input=el('input',{required:true,placeholder:'전체 삭제',autocomplete:'off'});
      ctx.modal('전체 데이터를 삭제할까요?',taskForm([el('p',{},active?'연결된 기기에도 삭제를 전달하고 이 기기의 보관함을 지웁니다. 복원하려면 백업이 필요합니다.':'이 기기의 참가자, 사진, 메모, 가계부와 복구 정보를 지웁니다. 복원하려면 백업이 필요합니다.'),field('확인하려면 “전체 삭제”를 입력하세요.',input)],'영구 삭제',async()=>{if(input.value!=='전체 삭제')throw Error('확인 문구를 그대로 입력해 주세요.');if(active)await sync.clearAll();else await vault.clear();await ctx.lock();}));
    },'백업 파일로만 복원할 수 있어요.','danger')));
}
export function versionModal(ctx){ctx.modal('버전·업데이트 내역',el('div',{className:'stack'},el('span',{className:'badge'},'현재 버전 '+VERSION),el('strong',{},RELEASE_DATE+' · 첫 출시'),el('p',{},'참가자 가져오기, 기수 관리, 기기 내 궁합 추천, 결과표, 가계부, 암호화 보관함과 기기 간 동기화를 제공합니다.'),btn('최신 버전으로 업데이트',ctx.update,'primary')));}
function help(ctx){ctx.modal('설치 및 사용 안내',el('div',{className:'guide stack'},el('h3',{},'처음 사용하는 순서'),el('ol',{},...['비밀번호를 만들고 복구 코드를 적어 보관하세요.','전체 또는 무료 이벤트에서 설문 엑셀을 먼저, 사진이나 ZIP을 다음으로 불러오세요.','참가자 카드에서 기수와 상태를 정하고 궁합 추천이나 매칭을 여세요.','설정에서 암호화 백업을 내려받으세요.'].map(x=>el('li',{},x))),el('h3',{},'홈 화면에 설치하기'),el('p',{},'갤럭시 크롬의 ⋮ 메뉴에서 ‘홈 화면에 추가’ 또는 ‘앱 설치’를 선택하세요. PC 크롬과 엣지는 주소창의 설치 아이콘을 사용하세요.'),el('p',{},'호스팅과 Firebase 연결 방법은 배포 ZIP과 함께 제공한 설치 안내서에서 확인할 수 있습니다.'),btn('확인',()=>ctx.close(),'primary')));}
