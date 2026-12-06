// Every box is bound to its vault and purpose. Each encryption gets a new 96-bit IV.
const utf8 = new TextEncoder();
const decode = new TextDecoder('utf-8', {fatal: true});
const rounds = 310000;
const magic = 'somtrip-v1';
const safeName = name => typeof name === 'string' && name.length > 0 && !['__proto__', 'constructor', 'prototype'].includes(name);
const invalid = () => new Error('잠금 정보가 맞지 않거나 파일이 손상됐어요.');
const locked = () => new Error('앱 잠금을 먼저 풀어 주세요.');
const stale = () => new Error('다른 창에서 변경했어요. 이 창을 새로고침해 주세요.');
const random = n => crypto.getRandomValues(new Uint8Array(n));
const copy = value => structuredClone(value);

export function base64(bytes) {
  const parts = [];
  for (let i = 0; i < bytes.length; i += 8192) parts.push(String.fromCharCode(...bytes.subarray(i, i + 8192)));
  return btoa(parts.join(''));
}
function unbase64(str) {
  if (typeof str !== 'string') throw invalid();
  return Uint8Array.from(atob(str), c => c.charCodeAt(0));
}
async function aes(bytes) {
  return crypto.subtle.importKey('raw', bytes, {name: 'AES-GCM'}, false, ['encrypt', 'decrypt']);
}
export async function stretch(secret, salt) {
  const seed = await crypto.subtle.importKey('raw', utf8.encode(secret), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({name:'PBKDF2', hash:'SHA-256', iterations:rounds, salt}, seed, 256);
  return new Uint8Array(bits);
}
async function seal(key, purpose, bytes) {
  const iv = random(12);
  const data = await crypto.subtle.encrypt({name:'AES-GCM', iv, additionalData:utf8.encode(magic + '/' + purpose)}, key, bytes);
  return {iv:base64(iv), data:base64(new Uint8Array(data))};
}
async function unseal(key, purpose, box) {
  const iv = unbase64(box.iv);
  if (iv.length !== 12) throw invalid();
  return new Uint8Array(await crypto.subtle.decrypt({name:'AES-GCM', iv, additionalData:utf8.encode(magic + '/' + purpose)}, key, unbase64(box.data)));
}
async function wrap(secret, purpose, data) {
  const salt = random(16);
  const derived = await stretch(secret, salt);
  try { return {salt:base64(salt), ...await seal(await aes(derived), purpose, data)}; }
  finally { derived.fill(0); }
}
async function unwrap(header, secret, method) {
  try {
    if (header.format !== magic || !/^[\da-f-]{36}$/.test(header.id)) throw invalid();
    const secretText = method === 'recovery' ? normalizeCode(secret) : secret;
    const derived = await stretch(secretText, unbase64(header[method].salt));
    const key = await aes(derived);
    derived.fill(0);
    return await unseal(key, header.id + '/' + method, header[method]);
  } catch { throw invalid(); }
}
const alphabet = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';
function normalizeCode(value) { return String(value).replace(/[-–—\s]/g, '').toUpperCase(); }
function makeCode() { return [...random(20)].map(n => alphabet[n & 31]).join(''); }
function checkPassword(pw) {
  if (typeof pw !== 'string' || [...pw].length < 8) throw new Error('잠금 비밀번호는 8자 이상 입력해 주세요.');
}
async function makeKeys(raw) {
  const material = await crypto.subtle.importKey('raw', raw, 'HKDF', false, ['deriveKey']);
  const mac = await crypto.subtle.deriveKey({name:'HKDF', hash:'SHA-256', salt:utf8.encode(magic), info:utf8.encode('record identifiers')}, material, {name:'HMAC', hash:'SHA-256', length:256}, false, ['sign']);
  return {key:await aes(raw), mac};
}
async function recordId(mac, identity) {
  const bytes = new Uint8Array(await crypto.subtle.sign('HMAC', mac, utf8.encode(identity)));
  return [...bytes].map(n => n.toString(16).padStart(2,'0')).join('');
}
function idOf(payload) { return JSON.stringify([payload.group, payload.slot]); }
function flatten(state) {
  if (!state || typeof state !== 'object' || Array.isArray(state)) throw invalid();
  const out = new Map();
  for (const [group,value] of Object.entries(state)) {
    if (!safeName(group)) throw invalid();
    const rows = Array.isArray(value) && value.every(v => v && typeof v === 'object' && typeof v.id === 'string' && v.id.length);
    const top = rows ? {group, slot:null, type:'table', value:value.map(v => v.id)} : {group, slot:null, type:'value', value};
    out.set(idOf(top), top);
    if (rows) for (const row of value) {
      const payload = {group, slot:row.id, type:'row', value:row};
      const id = idOf(payload);
      if (out.has(id)) throw new Error('중복된 기록 번호가 있어 저장하지 못했어요.');
      out.set(id,payload);
    }
  }
  return out;
}
function assemble(records) {
  const state = Object.create(null), tables = new Map(), orders = new Map();
  for (const {payload:p} of records.values()) {
    if (p.type === 'deleted') continue;
    if (p.type === 'value') state[p.group] = p.value;
    else if (p.type === 'table') orders.set(p.group,p.value);
    else {
      if (!tables.has(p.group)) tables.set(p.group,new Map());
      tables.get(p.group).set(p.slot,p.value);
    }
  }
  for (const group of new Set([...orders.keys(), ...tables.keys()])) {
    const rows = tables.get(group) || new Map(), items = [];
    for (const id of orders.get(group) || []) if (rows.has(id)) { items.push(rows.get(id)); rows.delete(id); }
    state[group] = [...items,...rows.values()];
  }
  return copy(state);
}
function checkPayload(p) {
  if (!p || !safeName(p.group) || !['row','value','table','deleted'].includes(p.type)) throw invalid();
  if (p.type === 'row' && (typeof p.slot !== 'string' || p.slot !== p.value?.id)) throw invalid();
  if (p.type === 'table' && (!Array.isArray(p.value) || p.value.some(id => typeof id !== 'string'))) throw invalid();
  if ((p.type === 'value' || p.type === 'table') && p.slot !== null) throw invalid();
}
function stored(row) {
  return {rid:row.rid, box:row.box, dirty:row.dirty, version:row.version};
}
function request(q) {
  return new Promise((resolve,reject) => { q.onsuccess = () => resolve(q.result); q.onerror = () => reject(q.error); });
}
function done(tx) {
  return new Promise((resolve,reject) => { tx.oncomplete = resolve; tx.onabort = tx.onerror = () => reject(tx.error || stale()); });
}
function freshPrivate() { return {lastBackup:'', sync:null}; }

export class Vault {
  constructor(name = 'somtrip-operator-v1') {
    this.dbName = name;
    this.dbPromise = null;
    this.queue = Promise.resolve();
    this.epoch = 0;
    this.session = null;
  }
  get isOpen() { return !!this.session; }
  async db() {
    if (!this.dbPromise) this.dbPromise = new Promise((resolve,reject) => {
      const q = indexedDB.open(this.dbName,1);
      q.onupgradeneeded = () => {
        q.result.createObjectStore('meta');
        q.result.createObjectStore('records',{keyPath:'rid'});
      };
      q.onsuccess = () => resolve(this.adoptLegacy(q.result));
      q.onerror = () => { this.dbPromise = null; reject(q.error); };
    });
    return this.dbPromise;
  }
  // Claude artifacts used to serve each version from /_f/<version>/, so every update opened an empty vault.
  // Copy the fullest of those old per-version vaults into the stable one once.
  async adoptLegacy(db) {
    // The flag stops "전체 삭제" from bringing the old copy back.
    const flag=this.dbName+':legacy-checked';
    if (!this.legacyPrefix || localStorage.getItem(flag) || await request(db.transaction('meta').objectStore('meta').getKey('vault')) || !indexedDB.databases) return db;
    let best=null;
    for (const {name} of await indexedDB.databases().catch(() => [])) {
      if (!name?.startsWith(this.legacyPrefix) || name === this.dbName) continue;
      const old = await new Promise(resolve => { const q=indexedDB.open(name); q.onsuccess=()=>resolve(q.result); q.onerror=()=>resolve(null); q.onupgradeneeded=()=>q.transaction.abort(); });
      if (!old?.objectStoreNames.contains('meta')) { old?.close(); continue; }
      const tx = old.transaction(['meta','records']);
      const [meta,records] = await Promise.all([request(tx.objectStore('meta').get('vault')), request(tx.objectStore('records').getAll())]);
      old.close();
      if (meta && (!best || records.length > best.records.length)) best={meta,records};
    }
    if (!best) { localStorage.setItem(flag,'1'); return db; }
    const tx = db.transaction(['meta','records'],'readwrite'), completed = done(tx);
    for (const row of best.records) tx.objectStore('records').put(row);
    tx.objectStore('meta').put(best.meta,'vault');
    await completed;
    localStorage.setItem(flag,'1');
    return db;
  }
  serial(action) {
    const epoch = this.epoch;
    const go = () => { if (epoch !== this.epoch) throw locked(); return action(epoch); };
    const result = this.queue.then(go);
    this.queue = result.catch(() => {});
    return result;
  }
  async disk() {
    const db = await this.db();
    const tx = db.transaction(['meta','records']);
    const [meta,records] = await Promise.all([request(tx.objectStore('meta').get('vault')), request(tx.objectStore('records').getAll())]);
    return {meta,records};
  }
  async exists() { return !!await request((await this.db()).transaction('meta').objectStore('meta').getKey('vault')); }
  current() { if (!this.session) throw locked(); return this.session; }
  inspectEpoch(epoch) { if (this.epoch !== epoch) throw locked(); }
  async decodeRow(s,row) {
    if (!/^[\da-f]{64}$/.test(row.rid)) throw invalid();
    const p = JSON.parse(decode.decode(await unseal(s.key,s.header.id + '/record/' + row.rid,row.box)));
    checkPayload(p);
    if (await recordId(s.mac,idOf(p)) !== row.rid) throw invalid();
    return {...row,payload:p};
  }
  async load(meta,rows,raw) {
    let keys;
    try { keys = await makeKeys(raw); } finally { raw.fill(0); }
    const s = {...keys, header:meta.header, rev:meta.rev, private:freshPrivate(), records:new Map()};
    if (meta.local) s.private = JSON.parse(decode.decode(await unseal(s.key,s.header.id + '/device',meta.local)));
    // Verify the independently encrypted recovery code even for a completely empty vault.
    await unseal(s.key,s.header.id + '/code',s.header.codeBox);
    for (let i = 0; i < rows.length; i += 20) {
      for (const row of await Promise.all(rows.slice(i,i+20).map(row => this.decodeRow(s,row)))) {
        if (s.records.has(row.rid)) throw invalid();
        s.records.set(row.rid,row);
      }
    }
    return s;
  }
  async persist(s,{rows=[], reset=false, expected=s.rev, header=s.header, privateData=s.private}={}, epoch=this.epoch) {
    const rev = crypto.randomUUID();
    const local = await seal(s.key,header.id+'/device',utf8.encode(JSON.stringify(privateData)));
    const db = await this.db();
    this.inspectEpoch(epoch);
    const tx = db.transaction(['meta','records'],'readwrite'), completed = done(tx);
    const metaStore = tx.objectStore('meta'), rowStore = tx.objectStore('records');
    let conflict = false;
    const q = metaStore.get('vault');
    q.onsuccess = () => {
      if ((q.result?.rev || null) !== expected) { conflict = true; tx.abort(); return; }
      if (reset) rowStore.clear();
      for (const row of rows) rowStore.put(stored(row));
      metaStore.put({header,local,rev},'vault');
    };
    try { await completed; } catch (e) { if (conflict) throw stale(); throw e; }
    this.inspectEpoch(epoch);
    s.rev=rev; s.header=header; s.private=privateData;
    for (const row of rows) s.records.set(row.rid,row);
  }
  create(password) {
    return this.serial(async epoch => {
      checkPassword(password);
      if (await this.exists()) throw new Error('이미 이 기기에 보관함이 있어요.');
      const raw=random(32), code=makeCode(), id=crypto.randomUUID();
      const key=await aes(raw);
      const [pass,rec,codeBox] = await Promise.all([wrap(password,id+'/password',raw),wrap(code,id+'/recovery',raw),seal(key,id+'/code',utf8.encode(code))]);
      const header={format:magic,id,password:pass,recovery:rec,codeBox};
      const s = await this.load({header,rev:null},[],raw);
      await this.persist(s,{},epoch);
      this.session=s;
      return code;
    });
  }
  unlock(password) {
    return this.serial(async epoch => {
      const {meta,records}=await this.disk();
      if (!meta) throw new Error('이 기기에 보관함이 없어요.');
      const s=await this.load(meta,records,await unwrap(meta.header,password,'password'));
      this.inspectEpoch(epoch);
      this.session=s;
    });
  }
  async verify(secret,method='password') {
    const raw=await unwrap(this.current().header,secret,method);
    raw.fill(0);
  }
  async proposedPassword(secret,next,method='password') {
    checkPassword(next);
    const h=this.current().header, raw=await unwrap(h,secret,method);
    try { return {...h,password:await wrap(next,h.id+'/password',raw)}; }
    finally { raw.fill(0); }
  }
  setHeader(header) {
    return this.serial(async epoch => {
      const s=this.current();
      if (s.header.id !== header.id) throw invalid();
      await this.persist(s,{header},epoch);
    });
  }
  changePassword(old,next) {
    return this.serial(async epoch => {
      const s=this.current();
      await this.persist(s,{header:await this.proposedPassword(old,next)},epoch);
    });
  }
  openRecovery(code) {
    return this.serial(async epoch => {
      const {meta,records}=await this.disk();
      if (!meta) throw invalid();
      const s=await this.load(meta,records,await unwrap(meta.header,code,'recovery'));
      this.inspectEpoch(epoch); this.session=s;
    });
  }
  async recover(code,next) {
    checkPassword(next);
    await this.openRecovery(code);
    await this.setHeader(await this.proposedPassword(code,next,'recovery'));
  }
  async recoveryCode() {
    const s=this.current(), epoch=this.epoch;
    const code=decode.decode(await unseal(s.key,s.header.id+'/code',s.header.codeBox));
    this.inspectEpoch(epoch); return code;
  }
  async read() { await this.queue; return assemble(this.current().records); }
  save(state,before) {
    const snapshot=copy(state), baseline=before ? flatten(copy(before)) : null;
    return this.serial(async epoch => {
      const s=this.current(), incoming=flatten(snapshot), existing=new Map();
      const changed=[];
      for (const row of s.records.values()) existing.set(idOf(row.payload),row);
      const source=baseline || new Map([...existing].map(([id,row])=>[id,row.payload]));
      for (const [identity,prior] of source) {
        if (!incoming.has(identity) && prior.type !== 'deleted') {
          incoming.set(identity,{group:prior.group,slot:prior.slot,type:'deleted'});
        }
      }
      for (const [identity,desired] of incoming) {
        const previous=existing.get(identity), prior=baseline?.get(identity);
        let payload=desired;
        if (baseline) {
          const live=previous?.payload?.type==='deleted' ? undefined : previous?.payload;
          if (JSON.stringify(prior)===JSON.stringify(desired)) continue;
          // A table carries display order only. Incorporate independently inserted records.
          if (desired.type==='table' && live?.type==='table') {
            const keep=new Set(desired.value), priorIds=new Set(prior?.value || []);
            payload={...desired,value:[...desired.value,...live.value.filter(id=>!keep.has(id) && !priorIds.has(id))]};
          } else if (desired.type!=='table' && JSON.stringify(live)!==JSON.stringify(prior) && JSON.stringify(live)!==JSON.stringify(desired)) {
            if (!live && (desired.type==='deleted' || prior?.type==='table' && !prior.value.length)) continue;
            throw new Error('같은 기록이 다른 기기에서 바뀌었어요. 최신 내용을 확인한 뒤 다시 시도해 주세요.');
          }
        }
        const plain=JSON.stringify(payload);
        if (previous && JSON.stringify(previous.payload) === plain) continue;
        const rid=previous?.rid || await recordId(s.mac,identity);
        const box=await seal(s.key,s.header.id+'/record/'+rid,utf8.encode(plain));
        changed.push({rid,box,version:previous?.version || null,dirty:true,payload});
      }
      if (changed.length) {
        await this.persist(s,{rows:changed},epoch);
        window.dispatchEvent(new Event('somtrip-saved'));
      }
    });
  }
  lock() {
    this.epoch++; this.session=null;
    window.dispatchEvent(new Event('somtrip-locked'));
  }
  lastBackup() { return this.current().private.lastBackup || ''; }
  syncInfo() { return copy(this.current().private.sync); }
  header() { return copy(this.current().header); }
  changeSync(fn) {
    return this.serial(async epoch => {
      const s=this.current(), privateData=copy(s.private);
      privateData.sync=fn(privateData.sync);
      await this.persist(s,{privateData},epoch);
    });
  }
  pending() { return [...this.current().records.values()].filter(row=>row.dirty).map(r=>({...stored(r),deleted:r.payload.type==='deleted',item:r.payload.slot!==null})); }
  // Apply a fetched page and its checkpoint atomically. A server revision supersedes a stale local edit.
  applyRemote(docs,cursor) {
    return this.serial(async epoch => {
      const s=this.current(), rows=[];
      for (const doc of docs) {
        const old=s.records.get(doc.rid);
        if (old?.version && compareTime(old.version,doc.version) >= 0) continue;
        rows.push(await this.decodeRow(s,{...doc,dirty:false}));
      }
      const privateData=copy(s.private);
      if (!privateData.sync) throw new Error('동기화 연결이 해제됐어요.');
      if (cursor) privateData.sync.cursor=cursor;
      if (rows.length || cursor) await this.persist(s,{rows,privateData},epoch);
      return !!rows.length;
    });
  }
  acknowledge(sent,version) {
    return this.serial(async epoch => {
      const s=this.current(), old=s.records.get(sent.rid);
      if (!old || (old.version && compareTime(old.version,version)>=0)) return;
      await this.persist(s,{rows:[{...old,version,dirty:old.box.data!==sent.box.data}]},epoch);
    });
  }
  async validateExternalHeader(header,secret) {
    const raw=await unwrap(header,secret,'password');
    await this.load({header,rev:null},[],raw);
  }
  configure(header,syncInfo,resetVersions=false) {
    return this.serial(async epoch => {
      const s=this.current();
      if (header.id !== s.header.id) throw invalid();
      const rows=resetVersions ? [...s.records.values()].map(row=>({...row,dirty:true,version:null})) : [];
      await this.persist(s,{header,privateData:{...s.private,sync:syncInfo},rows},epoch);
    });
  }
  restoreHeader(header,password,syncInfo,docs=[]) {
    return this.serial(async epoch => {
      if (await this.exists()) throw new Error('기존 보관함이 있어요. 설정에서 동기화를 연결해 주세요.');
      const s=await this.load({header,rev:null},docs.map(d=>({...d,dirty:false})),await unwrap(header,password,'password'));
      s.private.sync=syncInfo;
      await this.persist(s,{rows:[...s.records.values()]},epoch); this.session=s;
    });
  }
  exportBackup() {
    return this.serial(async epoch => {
      const s=this.current(), backup=new JSZip(), date=new Date().toISOString();
      // The encrypted manifest authenticates the complete record set, including deletions.
      const manifest=[];
      for (const r of s.records.values()) {
        if (r.payload.type === 'deleted') continue;
        backup.file('records/'+r.rid+'.json',JSON.stringify(r.box));
        manifest.push([r.rid,r.box.iv]);
      }
      const inventory=await seal(s.key,s.header.id+'/backup',utf8.encode(JSON.stringify({date,manifest})));
      backup.file('vault.json',JSON.stringify({format:magic,header:s.header,inventory}));
      const result=await backup.generateAsync({type:'blob',compression:'STORE'});
      await this.persist(s,{privateData:{...s.private,lastBackup:date}},epoch);
      return result;
    });
  }
  importBackup(file,secret) {
    return this.serial(async epoch => {
      const disk=await this.disk();
      // Local data is replaced only after the entire archive has been authenticated.
      const archive=await JSZip.loadAsync(await file.arrayBuffer());
      const info=JSON.parse(await archive.file('vault.json')?.async('string') || 'null');
      if (info?.format !== magic) throw invalid();
      let raw;
      try { raw=await unwrap(info.header,secret,'password'); }
      catch { raw=await unwrap(info.header,secret,'recovery'); }
      const s=await this.load({header:info.header,rev:disk.meta?.rev || null},[],raw);
      const inventory=JSON.parse(decode.decode(await unseal(s.key,s.header.id+'/backup',info.inventory)));
      const rows=[], seen=new Set();
      for (const [rid,iv] of inventory.manifest) {
        if (!/^[\da-f]{64}$/.test(rid) || seen.has(rid)) throw invalid();
        seen.add(rid);
        const box=JSON.parse(await archive.file('records/'+rid+'.json')?.async('string') || 'null');
        if (box?.iv !== iv) throw invalid();
        rows.push(await this.decodeRow(s,{rid,box,version:null,dirty:true}));
      }
      s.private.lastBackup=inventory.date;
      await this.persist(s,{rows,reset:true},epoch); this.session=s;
      window.dispatchEvent(new Event('somtrip-restored'));
    });
  }
  clear() {
    return this.serial(async epoch => {
      const s=this.current(), db=await this.db();
      this.inspectEpoch(epoch);
      const tx=db.transaction(['records','meta'],'readwrite'), completed=done(tx);
      const store=tx.objectStore('meta'), q=store.get('vault');
      q.onsuccess=()=>{ if (q.result?.rev!==s.rev) { tx.abort(); return; } store.clear(); tx.objectStore('records').clear(); };
      await completed; this.lock();
    });
  }
}
// Firestore strings use 0, 3, 6 or 9 fractional digits. Normalize before comparison.
function compareTime(a,b) {
  const padded=s=>s.slice(0,19)+s.slice(19,-1).replace('.','').padEnd(9,'0');
  return padded(a).localeCompare(padded(b));
}
const appPath=new URL('.',import.meta.url).pathname, versionless=appPath.replace(/\/_f\/[^/]+\/$/,'/');
export const vault=new Vault('somtrip-operator-v1/'+versionless);
if (versionless!==appPath) vault.legacyPrefix='somtrip-operator-v1/'+versionless+'_f/';
