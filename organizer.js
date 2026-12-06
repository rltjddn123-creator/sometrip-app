import {el,btn,field,select,uid,icon} from './ui.js';

const currency = amount => new Intl.NumberFormat('ko-KR').format(amount)+'원';
const today = () => new Date().toLocaleDateString('sv-SE');
const empty=(title,body,type)=>el('div',{className:'empty'},icon(type),el('h3',{},title),el('p',{},body));
function noteEditor(ctx, item={}) {
  const title=el('input',{required:true,maxLength:180,value:item.title||'',placeholder:'메모 제목'});
  const body=el('textarea',{rows:7,required:true,value:item.body||'',placeholder:'운영 중 기억할 내용을 적어 주세요.'});
  const pin=el('input',{type:'checkbox',checked:item.pin});
  const form=el('form',{className:'stack'},field('제목',title),field('내용',body),el('label',{className:'row'},pin,'상단에 고정'),el('button',{className:'primary'},'저장'));
  ctx.modal(item.id?'메모 수정':'메모 쓰기',form);
  form.onsubmit=async e=>{e.preventDefault();if(!title.value.trim()||!body.value.trim())return ctx.toast('제목과 내용을 입력해 주세요.');
    await ctx.commit(s=>{const rec={id:item.id||uid(),title:title.value.trim(),body:body.value.trim(),pin:pin.checked,updated:new Date().toISOString()};s.notes=s.notes.filter(n=>n.id!==rec.id).concat(rec);},'메모를 저장했습니다.');ctx.close();};
}
export function renderNotes(ctx) {
  const list=[...ctx.state.notes].sort((a,b)=>Number(b.pin)-Number(a.pin)||b.updated.localeCompare(a.updated));
  ctx.root.append(el('div',{className:'toolbar'},el('strong',{},'운영 메모 '+list.length+'개'),btn('메모 쓰기',()=>noteEditor(ctx),'primary')));
  const cards=el('div',{className:'note-grid'});
  for(const item of list)cards.append(el('article',{className:'card note-card'},el('div',{className:'spread'},item.pin?el('span',{className:'badge'},'고정'):null,el('small',{className:'muted'},new Date(item.updated).toLocaleDateString('ko-KR'))),el('h3',{},item.title),el('p',{className:'preserve'},item.body),el('div',{className:'actions'},btn(item.pin?'고정 해제':'고정',()=>ctx.commit(s=>{const n=s.notes.find(x=>x.id===item.id);if(n)n.pin=!n.pin;})),btn('수정',()=>noteEditor(ctx,item)),btn('삭제',async()=>{if(await ctx.confirm('이 메모를 삭제할까요?'))await ctx.commit(s=>{s.notes=s.notes.filter(n=>n.id!==item.id);},'메모를 삭제했습니다.');},'danger'))));
  ctx.root.append(list.length?cards:empty('작성한 메모가 없어요','행사 준비 사항이나 다음 기수에 남길 내용을 기록하세요.','note'));
}
function ledgerEditor(ctx,item={},groupId='') {
  const groups=[['','미지정'],...ctx.state.groups.map(g=>[g.id,g.name])];
  const group=select(groups,item.groupId??groupId), type=select(['수입','지출'],item.type||'수입');
  const category=el('input',{required:true,maxLength:100,value:item.category||'',placeholder:'참가비, 숙박비 등'});
  const amount=el('input',{type:'number',min:1,max:999999999999,step:1,required:true,value:item.amount||'',inputMode:'numeric'});
  const date=el('input',{type:'date',required:true,value:item.date||today()});
  const memo=el('textarea',{rows:2,value:item.memo||''});
  const form=el('form',{className:'stack'},el('div',{className:'form-grid'},field('기수',group),field('거래 종류',type),field('분류',category),field('금액 (원)',amount)),field('날짜',date),field('비고',memo),el('button',{className:'primary'},'거래 저장'));
  ctx.modal(item.id?'거래 수정':'거래 추가',form);
  form.onsubmit=async e=>{e.preventDefault();if(!category.value.trim())return ctx.toast('분류를 입력해 주세요.');
    await ctx.commit(s=>{const record={id:item.id||uid(),groupId:group.value,type:type.value,category:category.value.trim(),amount:Number(amount.value),date:date.value,memo:memo.value.trim()};s.ledger=s.ledger.filter(x=>x.id!==record.id).concat(record);},'거래를 저장했습니다.');ctx.close();};
}
let filter='*';
export function resetOrganizer(){filter='*';}
export function renderLedger(ctx) {
  const state=ctx.state, groups=[{id:'',name:'미지정'},...state.groups];
  if(filter!=='*'&&!groups.some(g=>g.id===filter))filter='*';
  const options=[['*','모든 기수'],...groups.map(g=>[g.id,g.name])];
  const filtered=state.ledger.filter(x=>filter==='*'||x.groupId===filter).sort((a,b)=>b.date.localeCompare(a.date));
  ctx.root.append(el('div',{className:'toolbar'},field('기수',select(options,filter,e=>{filter=e.target.value;ctx.refresh();})),btn('거래 추가',()=>ledgerEditor(ctx,{},filter==='*'?'':filter),'primary')));
  const total=(rows,type)=>rows.reduce((sum,x)=>sum+(x.type===type?x.amount:0),0);
  const plus=total(filtered,'수입'),minus=total(filtered,'지출');
  ctx.root.append(el('div',{className:'metrics'},...[['수입',plus],['지출',minus],['순수익',plus-minus]].map(([key,val])=>el('div',{className:'metric'},el('small',{},key),el('strong',{},currency(val))))));
  const summary=el('table',{},el('thead',{},el('tr',{},...['기수','수입','지출','순수익'].map(k=>el('th',{},k)))));
  const tbody=el('tbody');for(const g of groups.filter(g=>filter==='*'||filter===g.id)){
    const rows=filtered.filter(x=>x.groupId===g.id), inc=total(rows,'수입'),out=total(rows,'지출');
    tbody.append(el('tr',{},... [g.name,currency(inc),currency(out),currency(inc-out)].map(x=>el('td',{},x))));
  }summary.append(tbody);
  ctx.root.append(el('section',{className:'card'},el('h3',{},'기수별 정산'),el('div',{className:'scroll-table'},summary)),el('h3',{},'거래 내역'));
  if(!filtered.length){ctx.root.append(empty('기록한 거래가 없어요','참가비와 행사 비용을 기록하면 기수별 순수익을 볼 수 있어요.','wallet'));return;}
  for(const x of filtered)ctx.root.append(el('article',{className:'card transaction'},el('div',{},el('small',{className:'muted'},x.date+' · '+(groups.find(g=>g.id===x.groupId)?.name||'미지정')),el('h3',{},x.category),x.memo?el('p',{className:'preserve'},x.memo):null),el('div',{className:'stack'},el('strong',{className:x.type==='수입'?'credit':''},(x.type==='수입'?'+':'−')+currency(x.amount)),el('div',{className:'actions'},btn('수정',()=>ledgerEditor(ctx,x)),btn('삭제',async()=>{if(await ctx.confirm('이 거래를 삭제할까요?'))await ctx.commit(s=>{s.ledger=s.ledger.filter(t=>t.id!==x.id);},'거래를 삭제했습니다.');},'danger')))));
}