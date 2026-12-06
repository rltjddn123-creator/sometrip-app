export function el(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(props || {})) {
    if (value == null || value === false) continue;
    if (/^on[A-Z]/.test(key)) node.addEventListener(key.slice(2).toLowerCase(), value);
    else if (key === 'dataset') Object.assign(node.dataset, value);
    else if (key === 'class' || key === 'className') node.className = value;
    else if (key in node && !key.includes('-')) node[key] = value;
    else node.setAttribute(key, value === true ? '' : String(value));
  }
  for (const child of children.flat(Infinity)) {
    if (child != null && child !== false) node.append(child instanceof Node ? child : String(child));
  }
  return node;
}
export const uid = () => crypto.randomUUID();
export const btn = (text, onClick, className = '') => el('button', {type:'button',onClick,className}, text);
export const field = (label, node) => el('label',{className:'field'},el('span',{},label),node);
export function select(options, value, onChange) {
  const node = el('select');
  for (const opt of options) {
    const [key,label] = Array.isArray(opt) ? opt : [opt,opt];
    node.append(el('option',{value:key},label));
  }
  node.value = value ?? '';
  if (onChange) node.addEventListener('change',onChange);
  return node;
}
export function displayAge(p) {
  const now = new Date();
  const dob = /^(\d{4})[-./](\d{1,2})[-./](\d{1,2})/.exec(p.birthDate || '');
  const year = dob ? Number(dob[1]) : Number(p.birthYear);
  if (year >= 1900 && year <= now.getFullYear()) {
    let years = now.getFullYear() - year;
    if (dob && (now.getMonth()+1 < +dob[2] || (now.getMonth()+1 === +dob[2] && now.getDate() < +dob[3]))) years--;
    return String(year).slice(-2)+'년생('+ (dob ? '만 ' + years + '세' : '올해 '+years+'세') +')';
  }
  return p.age ? String(p.age).replace(/\s*세$/,'')+'세' : '나이 미입력';
}
const paths = {
 heart:'M20.8 4.6a5.4 5.4 0 0 0-7.6 0L12 5.8l-1.2-1.2a5.4 5.4 0 1 0-7.6 7.6L12 21l8.8-8.8a5.4 5.4 0 0 0 0-7.6z',
 lock:'M6 10h12a1 1 0 0 1 1 1v9H5v-9a1 1 0 0 1 1-1z M8 10V7a4 4 0 0 1 8 0v3 M12 14v3',
 shield:'M12 2l8 3v6c0 5-3.4 8.3-8 11-4.6-2.7-8-6-8-11V5z M8.5 11.5l2.4 2.4 4.8-5',
 user:'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8z M4 21v-2a7 6 0 0 1 7-6h2a7 6 0 0 1 7 6v2',
 users:'M9 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8z M2 21v-2a7 6 0 0 1 14 0v2 M16 5a3.5 3.5 0 0 1 0 7 M18 14a5 5 0 0 1 4 5v2',
 layers:'M2 7l10-5 10 5-10 5z M2 12l10 5 10-5 M2 17l10 5 10-5',
 gift:'M3 8h18v4H3z M5 12v9h14v-9 M12 8v13 M12 8C1 8 7-4 12 8c5-12 11 0 0 0z',
 spark:'M12 3l2.1 6.9L21 12l-6.9 2.1L12 21l-2.1-6.9L3 12l6.9-2.1z',
 chart:'M3 3v18h18 M7 16v-4 M12 16V6 M17 16v-7',
 table:'M3 4h18v16H3z M3 10h18 M10 10v10',
 note:'M4 3h16v13l-5 5H4z M14 21v-6h6 M8 8h8 M8 12h6',
 wallet:'M3 7V5l15-3v5 M3 7h18v14H3z M16 12h5v4h-5z',
 photo:'M3 4h18v16H3z M3 17l5-5 4 4 3-3 6 5 M15.5 9h.1',
 gear:'M4 7h16 M4 17h16 M9 4v6 M15 14v6',
 undo:'M4 11l5-5 M4 11l5 5 M4 11h9a6 6 0 0 1 6 6',
 redo:'M20 11l-5-5 M20 11l-5 5 M20 11h-9a6 6 0 0 0-6 6',
 close:'M6 6l12 12 M18 6L6 18',menu:'M3 5h18 M3 12h18 M3 19h18',
 eye:'M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12z M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6z',
 phone:'M6 2h12v20H6z M11 19h2',cup:'M4 8h13v7a5 5 0 0 1-5 5H9a5 5 0 0 1-5-5z M17 9h2a2.5 2.5 0 0 1 0 5h-2 M6 4h8',
 key:'M8 14a5 5 0 1 1 0-10 5 5 0 0 1 0 10z M12 12l9 9 M16 16l3-3 M18 18l2-2',
 cloud:'M7 18a5 5 0 1 1 0-10 6 6 0 0 1 11-1 5.5 5.5 0 0 1 0 11z',
 down:'M12 3v12 M7 10l5 5 5-5 M4 17v4h16v-4',help:'M9 8a3 3 0 1 1 5 2c-1 1-2 1.5-2 4 M12 18h.1 M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20z',
 calendar:'M3 5h18v16H3z M3 10h18 M8 2v5 M16 2v5',ticket:'M3 5h18v5a2 2 0 0 0 0 4v5H3v-5a2 2 0 0 0 0-4z M15 7v1 M15 11v2 M15 16v1'
};
export function icon(name) {
  const n = document.createElementNS('http://www.w3.org/2000/svg','svg');
  for(const [k,v] of Object.entries({viewBox:'0 0 24 24',width:'20',height:'20',fill:'none',stroke:'currentColor','stroke-width':'1.7','stroke-linecap':'round','stroke-linejoin':'round','aria-hidden':'true'})) n.setAttribute(k,v);
  const p=document.createElementNS(n.namespaceURI,'path'); p.setAttribute('d',paths[name] || paths.heart); n.append(p);return n;
}
export async function download(blob, filename) {
  // Inside a Claude artifact, page downloads are blocked; the platform's save dialog is used instead.
  const saver = globalThis.claude?.use ? await globalThis.claude.use('downloads') : null;
  if (saver) {
    try { await saver.save({filename, data:blob}); }
    catch (e) { throw Error(e?.code==='declined' ? '저장을 취소했어요.' : '이 화면에서는 파일을 저장할 수 없어요.'); }
    return;
  }
  const url=URL.createObjectURL(blob), a=el('a',{href:url,download:filename});
  document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),60000);
}
