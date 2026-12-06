import {vault, base64, stretch} from './vault.js';
import {firebaseConfig} from './config.js';

const authRoot='https://identitytoolkit.googleapis.com/v1/accounts:';
const tokenRoot='https://securetoken.googleapis.com/v1/token';
const storeRoot='https://firestore.googleapis.com/v1/';
const text=new TextEncoder();
const pageSize=16;
const emailKey=email=>String(email).trim().toLowerCase();
const tick=()=>new Date().toLocaleTimeString('ko-KR',{hour:'2-digit',minute:'2-digit'});
const sv=stringValue=>({stringValue});
const knownConflict=e=>['FAILED_PRECONDITION','ALREADY_EXISTS','ABORTED','NOT_FOUND'].includes(e.code) || e.http===409;

class ServiceError extends Error {
  constructor(code,http,message) { super(message); this.code=code; this.http=http; }
}
function translate(e) {
  if (e.code==='RESOURCE_EXHAUSTED' || e.http===429 || /QUOTA_EXCEEDED/.test(e.code)) return '무료 한도 초과';
  if (e.code==='PERMISSION_DENIED' || e.http===403) return '서버 규칙 설정 필요';
  if (/INVALID_LOGIN_CREDENTIALS|EMAIL_NOT_FOUND|INVALID_PASSWORD|EMAIL_EXISTS|USER_DISABLED|INVALID_REFRESH_TOKEN|TOKEN_EXPIRED|INVALID_ID_TOKEN|USER_NOT_FOUND|MISSING_REFRESH_TOKEN|UNAUTHENTICATED|CREDENTIAL_TOO_OLD_LOGIN_AGAIN/.test(e.code) || e.http===401) return '다시 로그인 필요';
  if (e.code==='OPERATION_NOT_ALLOWED') return 'Firebase에서 이메일/비밀번호 로그인을 켜 주세요.';
  if (e.code==='INVALID_EMAIL') return '이메일 주소를 확인해 주세요.';
  if (e.code==='TOO_MANY_ATTEMPTS_TRY_LATER') return '로그인 시도가 많아요. 잠시 후 다시 시도해 주세요.';
  if (e.code==='NOT_FOUND' || e.code==='API_KEY_INVALID' || e.code==='CONFIGURATION_NOT_FOUND' || /API key not valid/i.test(e.code)) return 'Firebase 프로젝트·데이터베이스 설정을 확인해 주세요.';
  if (e.code==='UNAVAILABLE' || e.http>=500 || e instanceof TypeError || e.name==='TimeoutError' || e.name==='AbortError' || navigator.onLine===false) return '오프라인';
  return e instanceof ServiceError ? '동기화 오류 · Firebase 설정을 확인해 주세요.' : e.message;
}
async function credential(email,password) {
  const bits=await stretch(password,text.encode('somtrip/firebase-login/v1/'+emailKey(email)));
  try { return 'St1.'+base64(bits); } finally { bits.fill(0); }
}
function loginInfo(login,email,authPassword) {
  return {uid:login.localId,email:emailKey(email),credential:authPassword,refreshToken:login.refreshToken,enabled:true,cursor:null,lastTime:'',rotation:null};
}

export class Sync {
  constructor(local=vault,config=firebaseConfig,transport=(...args)=>fetch(...args)) {
    this.vault=local;
    this.config=config;
    this.transport=transport;
    this.stateListeners=new Set();
    this.changeListeners=new Set();
    this.queue=Promise.resolve();
    this.token=null;
    this.controller=new AbortController();
    this.refused='';
    this.status=this.configured ? '동기화 꺼짐' : '동기화 미설정';
    this.confirmDeletes=async count=>window.confirm('삭제한 기록 '+count+'개를 다른 기기에도 반영할까요?');
    this.started=false;
  }
  get configured() { return !!(this.config.apiKey?.trim() && this.config.projectId?.trim()); }
  active() { return this.configured && this.vault.isOpen && !!this.vault.syncInfo()?.enabled; }
  onState(fn) { this.stateListeners.add(fn); fn(this.status); return ()=>this.stateListeners.delete(fn); }
  onChange(fn) { this.changeListeners.add(fn); return ()=>this.changeListeners.delete(fn); }
  say(status) { this.status=status; for (const fn of this.stateListeners) fn(status); }
  async changed() { for (const fn of this.changeListeners) await fn(); }
  start() {
    if (this.started) return;
    this.started=true;
    let trailing;
    const soon=()=>{ clearTimeout(trailing); trailing=setTimeout(()=>this.run(false),850); };
    window.addEventListener('online',soon);
    window.addEventListener('offline',()=>{if(this.active()) this.say('오프라인');});
    window.addEventListener('somtrip-saved',soon);
    window.addEventListener('somtrip-locked',()=>{
      clearTimeout(trailing); this.controller.abort(); this.controller=new AbortController(); this.token=null; this.refused='';
    });
    window.addEventListener('somtrip-restored',()=>{
      this.controller.abort(); this.controller=new AbortController(); this.token=null; this.refused=''; this.say(this.configured?'동기화 꺼짐':'동기화 미설정');
    });
    document.addEventListener('visibilitychange',()=>{ if(!document.hidden) soon(); });
    setInterval(()=>{ if(!document.hidden && this.active()) this.run(false); },60000);
  }
  exclusive(fn) {
    const signal=this.controller.signal;
    const action=async()=>{
      signal.throwIfAborted();
      try { return await fn(signal); }
      catch (e) {
        if (signal.aborted) throw new Error('앱이 잠겼어요.');
        const message=translate(e);
        this.say(message);
        throw new Error(message,{cause:e});
      }
    };
    const p=this.queue.then(action);
    this.queue=p.catch(()=>{});
    return p;
  }
  requireConfig() { if (!this.configured) throw new Error('config.js에 Firebase 설정을 먼저 입력해 주세요.'); }
  async request(url,{method='GET',body,token,form=false,missing=false}={},signal=this.controller.signal) {
    signal.throwIfAborted();
    const timeout=new AbortController(), relay=()=>timeout.abort();
    signal.addEventListener('abort',relay,{once:true});
    const timer=setTimeout(()=>timeout.abort(),30000);
    try {
      const headers={};
      if (body) headers['Content-Type']=form?'application/x-www-form-urlencoded':'application/json';
      if (token) headers.Authorization='Bearer '+token;
      const res=await this.transport(url,{method,headers,body:body?(form?new URLSearchParams(body).toString():JSON.stringify(body)):undefined,
        credentials:'omit',cache:'no-store',referrerPolicy:'no-referrer',signal:timeout.signal});
      signal.throwIfAborted();
      if (missing && res.status===404) return null;
      const result=await res.json();
      if (!res.ok) {
        const error=result.error || {};
        const code=url.startsWith(storeRoot) ? error.status || error.message : String(error.message || error.status || 'UNKNOWN').split(' : ')[0];
        throw new ServiceError(code,res.status,error.message);
      }
      return result;
    } finally { clearTimeout(timer); signal.removeEventListener('abort',relay); }
  }
  auth(action,body,signal) {
    return this.request(authRoot+action+'?key='+encodeURIComponent(this.config.apiKey),{method:'POST',body},signal);
  }
  async login(email,password,allowCreate,signal) {
    const body={email:emailKey(email),password,returnSecureToken:true};
    try { return await this.auth('signInWithPassword',body,signal); }
    catch(e) {
      if (!allowCreate || !['INVALID_LOGIN_CREDENTIALS','EMAIL_NOT_FOUND'].includes(e.code)) throw e;
      return this.auth('signUp',body,signal);
    }
  }
  cacheToken(login) {
    this.token={uid:login.localId,id:login.idToken,until:Date.now()+Math.max(0,Number(login.expiresIn || 3600)-90)*1000};
    return this.token.id;
  }
  async bearer(info,signal) {
    if(this.token?.uid===info.uid && this.token.until>Date.now()) return this.token.id;
    const data=await this.request(tokenRoot+'?key='+encodeURIComponent(this.config.apiKey),{method:'POST',form:true,
      body:{grant_type:'refresh_token',refresh_token:info.refreshToken}},signal);
    if (data.user_id!==info.uid) throw new Error('동기화 계정이 일치하지 않아요.');
    if (data.refresh_token!==info.refreshToken) await this.vault.changeSync(s=>({...s,refreshToken:data.refresh_token}));
    return this.cacheToken({localId:data.user_id,idToken:data.id_token,expiresIn:data.expires_in});
  }
  root() { return 'projects/'+encodeURIComponent(this.config.projectId)+'/databases/(default)/documents'; }
  parent(uid) {
    if (!/^[\w-]+$/.test(uid)) throw new Error('지원하지 않는 Firebase 계정 번호예요.');
    return this.root()+'/users/'+uid;
  }
  async commit(writes,token,signal) {
    return this.request(storeRoot+this.root()+':commit',{method:'POST',token,body:{writes}},signal);
  }
  headerDoc(uid,token,signal) {
    return this.request(storeRoot+this.parent(uid)+'/info/vault',{token,missing:true},signal);
  }
  packet(doc) {
    const packet=JSON.parse(doc.fields.packet.stringValue);
    if (!packet.current?.id) throw new Error('서버 보관함 정보를 읽을 수 없어요.');
    return packet;
  }
  setPacket(uid,token,packet,version,signal) {
    return this.commit([{update:{name:this.parent(uid)+'/info/vault',fields:{packet:sv(JSON.stringify(packet))}},
      currentDocument:version?{updateTime:version}:{exists:false}}],token,signal);
  }
  async chooseHeader(packet,password) {
    for (const h of [packet.pending,packet.current].filter(Boolean)) {
      try { await this.vault.validateExternalHeader(h,password); return h; } catch {}
    }
    throw new Error('서버 보관함 잠금 비밀번호를 확인해 주세요.');
  }
  enable(email,password) {
    return this.exclusive(async signal=>{
      this.requireConfig();
      const local=this.vault.header(), authPassword=await credential(email,password);
      let localVerified=true;
      try { await this.vault.verify(password); } catch { localVerified=false; }
      const login=await this.login(email,authPassword,localVerified,signal), token=this.cacheToken(login);
      let doc=await this.headerDoc(login.localId,token,signal), created=false;
      if(!doc) {
        if(!localVerified) throw new Error('현재 기기의 잠금 비밀번호를 입력해 주세요.');
        try { await this.setPacket(login.localId,token,{current:local},null,signal); created=true; }
        catch(e) { if(!knownConflict(e)) throw e; doc=await this.headerDoc(login.localId,token,signal); if(!doc) throw e; }
      }
      const header=doc?await this.chooseHeader(this.packet(doc),password):local;
      if(header.id!==local.id) throw new Error('이 계정은 다른 보관함과 연결돼 있어요. 새 기기의 첫 화면에서 불러와 주세요.');
      const old=this.vault.syncInfo(), info=loginInfo(login,email,authPassword);
      if(old?.uid===info.uid && !created) { info.cursor=old.cursor; info.lastTime=old.lastTime; }
      await this.vault.configure(header,info,created || old?.uid!==info.uid);
      await this.transfer(true,signal);
    });
  }
  restore(email,password) {
    return this.exclusive(async signal=>{
      this.requireConfig();
      if(await this.vault.exists()) throw new Error('이 기기에 이미 보관함이 있어요.');
      const authPassword=await credential(email,password), login=await this.login(email,authPassword,false,signal);
      const token=this.cacheToken(login), doc=await this.headerDoc(login.localId,token,signal);
      if (!doc) throw new Error('이 계정에 연결된 보관함이 없어요.');
      const header=await this.chooseHeader(this.packet(doc),password), info=loginInfo(login,email,authPassword);
      const {rows,checkpoint}=await this.readChanges(info,token,signal);
      info.cursor=checkpoint;
      info.lastTime=new Date().toISOString();
      signal.throwIfAborted();
      await this.vault.restoreHeader(header,password,info,rows);
      this.say('동기화됨 · '+tick());
    });
  }
  async page(uid,token,cursor,signal) {
    const structuredQuery={from:[{collectionId:'records'}],orderBy:[
      {field:{fieldPath:'changed'},direction:'ASCENDING'},{field:{fieldPath:'__name__'},direction:'ASCENDING'}],limit:pageSize};
    if (cursor?.since) structuredQuery.startAt={values:[{timestampValue:cursor.since}],before:true};
    else if (cursor) structuredQuery.startAt={values:[{timestampValue:cursor.time},{referenceValue:cursor.name}],before:false};
    const result=await this.request(storeRoot+this.parent(uid)+':runQuery',{method:'POST',token,body:{structuredQuery}},signal);
    const docs=result.filter(item=>item.document).map(item=>item.document);
    const rows=docs.map(doc=>({rid:doc.name.split('/').pop(),version:doc.updateTime,box:{iv:doc.fields.iv.stringValue,data:doc.fields.box.stringValue}}));
    const last=docs.at(-1);
    return {rows,readTime:result.find(item=>item.readTime)?.readTime,cursor:last?{time:last.fields.changed.timestampValue,name:last.name}:null};
  }
  async readChanges(info,token,signal) {
    let cursor=info.cursor, checkpoint=null;
    const unique=new Map();
    for (;;) {
      const page=await this.page(info.uid,token,cursor,signal);
      // REQUEST_TIME has millisecond precision. Revisit the snapshot's boundary millisecond
      // so a simultaneous write with a smaller document ID cannot slip behind our cursor.
      if (!checkpoint && page.readTime) checkpoint={since:new Date(page.readTime).toISOString()};
      for(const row of page.rows) unique.set(row.rid,row);
      if(page.cursor) cursor=page.cursor;
      if(page.rows.length<pageSize) break;
    }
    return {rows:[...unique.values()],checkpoint:checkpoint || cursor};
  }
  async pull(info,token,signal) {
    const {rows,checkpoint}=await this.readChanges(info,token,signal);
    if(await this.vault.applyRemote(rows,checkpoint)) await this.changed();
  }
  async pushOne(row,info,token,signal) {
    if(row.box.data.length>995000) throw new Error('동기화할 기록 한 건이 너무 커요. 사진 크기나 긴 답변을 확인해 주세요.');
    const name=this.parent(info.uid)+'/records/'+row.rid;
    try {
      const result=await this.commit([{update:{name,fields:{box:sv(row.box.data),iv:sv(row.box.iv)}},
        updateTransforms:[{fieldPath:'changed',setToServerValue:'REQUEST_TIME'}],
        currentDocument:row.version?{updateTime:row.version}:{exists:false}}],token,signal);
      await this.vault.acknowledge(row,result.writeResults[0].updateTime);
    } catch(e) {
      if(!knownConflict(e)) throw e;
      const doc=await this.request(storeRoot+name,{token},signal);
      const latest={rid:row.rid,version:doc.updateTime,box:{iv:doc.fields.iv.stringValue,data:doc.fields.box.stringValue}};
      if(await this.vault.applyRemote([latest],null)) await this.changed();
    }
  }
  async transfer(manual,signal,confirmedClear=false) {
    if(!this.active()) { this.say(this.configured?'동기화 꺼짐':'동기화 미설정'); return true; }
    if(navigator.onLine===false) { this.say('오프라인'); return false; }
    let info=this.vault.syncInfo();
    if(info.rotation) { await this.finishRotation(info,signal); info=this.vault.syncInfo(); }
    const token=await this.bearer(info,signal);
    await this.pull(info,token,signal);
    const rows=this.vault.pending(), deletes=rows.filter(r=>r.deleted && r.item);
    if(!confirmedClear && deletes.length>=5) {
      const signature=deletes.map(r=>r.rid).sort().join('/');
      if((!manual && this.refused===signature) || !await this.confirmDeletes(deletes.length)) {
        this.refused=signature; this.say('대량 삭제 전송 대기'); return false;
      }
      this.refused='';
    }
    for(const row of rows) await this.pushOne(row,info,token,signal);
    await this.vault.changeSync(s=>({...s,lastTime:new Date().toISOString()}));
    if(this.vault.pending().length) {
      this.say('변경 사항 전송 대기');
      setTimeout(()=>{if(this.active()) this.run(false);},900);
    } else this.say('동기화됨 · '+tick());
    return true;
  }
  run(manual=true) {
    if(!this.vault.isOpen) return Promise.resolve(false);
    if(this.running) return this.running;
    this.running=this.exclusive(signal=>this.transfer(manual,signal)).catch(()=>false).finally(()=>{this.running=null;});
    return this.running;
  }
  disable() {
    return this.exclusive(async ()=>{
      const info=this.vault.syncInfo();
      if(info?.rotation) throw new Error('비밀번호 변경을 서버에 반영한 다음 연결을 해제해 주세요.');
      if(info) await this.vault.changeSync(s=>({...s,enabled:false,refreshToken:'',credential:''}));
      this.token=null; this.say('동기화 꺼짐');
    });
  }
  async finishRotation(info,signal) {
    // Publish a provisional envelope first so a device can restore after a dropped connection
    // between updating Firebase Auth and committing the final envelope.
    const plan=info.rotation;
    let login,alreadyChanged=false;
    try { login=await this.login(info.email,info.credential,false,signal); }
    catch(e) {
      if(!['INVALID_LOGIN_CREDENTIALS','INVALID_PASSWORD'].includes(e.code)) throw e;
      login=await this.login(info.email,plan.credential,false,signal); alreadyChanged=true;
    }
    if (login.localId!==info.uid) throw new Error('비밀번호를 변경할 계정을 확인해 주세요.');
    let token=this.cacheToken(login), doc=await this.headerDoc(info.uid,token,signal);
    if (!doc) throw new Error('서버 보관함을 찾을 수 없어요.');
    const packet=this.packet(doc), goal=plan.header.password.iv;
    if(packet.current.id!==plan.header.id || (packet.current.password.iv!==plan.base && packet.current.password.iv!==goal)) {
      throw new Error('다른 기기에서 비밀번호가 변경됐어요. 새 비밀번호로 다시 연결해 주세요.');
    }
    if(packet.current.password.iv!==goal && packet.pending?.password.iv!==goal) {
      const stage=await this.setPacket(info.uid,token,{current:packet.current,pending:plan.header},doc.updateTime,signal);
      doc={...doc,updateTime:stage.writeResults[0].updateTime};
    }
    if(!alreadyChanged) {
      login=await this.auth('update',{idToken:token,password:plan.credential,returnSecureToken:true},signal);
      token=this.cacheToken(login);
    }
    if(packet.current.password.iv!==goal) await this.setPacket(info.uid,token,{current:plan.header},doc.updateTime,signal);
    await this.vault.changeSync(s=>({...s,credential:plan.credential,refreshToken:login.refreshToken,rotation:null}));
  }
  rotate(secret,next,recovery) {
    return this.exclusive(async signal=>{
      if ([...String(next)].length<8) throw new Error('잠금 비밀번호는 8자 이상 입력해 주세요.');
      if(recovery) await this.vault.openRecovery(secret);
      const header=await this.vault.proposedPassword(secret,next,recovery?'recovery':'password'), info=this.vault.syncInfo();
      if (!info?.enabled || !this.configured) { await this.vault.setHeader(header); return; }
      if (info.rotation) throw new Error('이전 비밀번호 변경을 먼저 동기화해 주세요.');
      info.rotation={base:this.vault.header().password.iv,header,credential:await credential(info.email,next)};
      await this.vault.configure(header,info);
      try { await this.transfer(true,signal); }
      catch(e) { if(!signal.aborted) this.say(translate(e)+' · 비밀번호 변경 전송 대기'); }
    });
  }
  recover(code,next) { return this.rotate(code,next,true); }
  changePassword(old,next) { return this.rotate(old,next,false); }
  clearAll() {
    return this.exclusive(async signal=>{
      if(this.active()) {
        if(navigator.onLine===false) throw new Error('연결된 기기까지 삭제하려면 인터넷에 연결해 주세요.');
        const info=this.vault.syncInfo(), token=await this.bearer(info,signal);
        await this.pull(info,token,signal);
        await this.vault.save({});
        if(!await this.transfer(true,signal,true)) throw new Error('전체 삭제 전송이 보류됐어요. 다른 기기에는 기존 기록이 보관돼요.');
        if(Object.keys(await this.vault.read()).length) throw new Error('다른 기기에서 변경한 기록이 있어요. 내용을 확인한 뒤 다시 삭제해 주세요.');
      }
      await this.vault.clear();
    });
  }
}
export const sync=new Sync();
