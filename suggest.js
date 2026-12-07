// 궁합 추천의 '다른 상대 추천'과 만남 의사 확인 절차.
// 기준이 되는 사람(focus)의 성별에 묶지 않았으므로, 남성 영역에도 같은 함수를 그대로 붙일 수 있어요.
import {el, btn, uid} from './ui.js';
import {profile, evaluate} from './match-engine.js';

// 상태가 이 값이면 소개팅 참여를 철회(또는 운영자가 제외)한 것으로 봐요.
export const WITHDRAWN = ['철회', '제외'];
// 만남 의사 확인 단계: 남성 확인 → 여성 확인 → 확정. 거절되면 그 둘은 다시 추천하지 않아요.
export const STAGE = {man: '남성 의사 확인 중', woman: '여성 의사 확인 중', declined: '거절', accepted: '최종 확정'};
const active = p => p.stage === 'man' || p.stage === 'woman';
const couple = (a, b) => a.gender === '여' ? [a, b] : [b, a];
const same = (p, w, m) => p.womanId === w.id && p.manId === m.id;
const involves = (p, id) => p.womanId === id || p.manId === id;
const byName = (a, b) => a.name.localeCompare(b.name, 'ko') || a.id.localeCompare(b.id);

export function proposalFor(state, w, m) {
  return (state.proposals || []).filter(p => same(p, w, m)).at(-1) || null;
}
export function activeProposal(state, id) {
  return (state.proposals || []).find(p => active(p) && involves(p, id)) || null;
}

/**
 * focus와 이어 줄 수 있는 상대를 궁합 점수가 높은 순으로 돌려줘요.
 * eligible(w,m)은 기존 필수 조건(성별·같은 이벤트·블랙리스트 아님) 검사예요.
 * 점수가 같으면 이름, 그다음 고유 번호 순이라 누를 때마다 순서가 바뀌지 않아요.
 */
export function partnerRanking(state, focus, others, weights, eligible) {
  const proposals = state.proposals || [];
  const matched = new Set(state.pairs.flatMap(p => [p.womanId, p.manId]));
  const mine = profile(focus), list = [];
  for (const other of others) {
    const [w, m] = couple(focus, other);
    if (other.id === focus.id || !eligible(w, m)) continue;
    if (WITHDRAWN.includes(other.status) || matched.has(other.id)) continue;
    if (proposals.some(p => active(p) && involves(p, other.id) && !same(p, w, m))) continue;
    if (proposals.some(p => p.stage === 'declined' && same(p, w, m))) continue;
    const theirs = profile(other);
    const [pw, pm] = focus.gender === '여' ? [mine, theirs] : [theirs, mine];
    list.push({p: other, w, m, result: evaluate(pw, pm, weights)});
  }
  return list.sort((a, b) => b.result.score - a.result.score || byName(a.p, b.p));
}

// 기록만 바꿔요. 참가자에게 알림을 보내지 않아요.
export function advanceProposal(state, w, m, step) {
  state.proposals ||= [];
  const now = new Date().toISOString(), current = proposalFor(state, w, m);
  if (step === 'start') {
    if (current && active(current)) return;
    const busy = activeProposal(state, w.id) || activeProposal(state, m.id);
    if (busy) throw new Error('이미 다른 상대와 의사 확인 중인 참가자가 있어요. 그 절차를 먼저 정리해 주세요.');
    state.proposals.push({id: uid(), womanId: w.id, manId: m.id, stage: 'man', declinedBy: '', updatedAt: now});
    return;
  }
  if (!current || !active(current)) throw new Error('진행 중인 의사 확인이 없어요. 화면을 새로 고쳐 주세요.');
  const expected = {manYes: 'man', manNo: 'man', womanYes: 'woman', womanNo: 'woman', cancel: current.stage}[step];
  if (current.stage !== expected) throw new Error('의사 확인 단계가 바뀌었어요. 화면을 새로 고쳐 주세요.');
  if (step === 'cancel') { state.proposals = state.proposals.filter(p => p !== current); return; }
  Object.assign(current, {updatedAt: now},
    step === 'manYes' ? {stage: 'woman'} :
    step === 'womanYes' ? {stage: 'accepted'} :
    {stage: 'declined', declinedBy: step === 'manNo' ? '남' : '여'});
}

const cursors = new Map(); // focus id → {start, index}; 화면을 다시 그려도 보던 순위를 유지해요.
export function resetAlternatives() { cursors.clear(); }

/**
 * 추천 짝 카드. focus 쪽은 그대로 두고 상대만 순위대로 바꿔 보여 줘요.
 * ui: {personButton, reasons, photos, share, confirmPair, finalize}
 */
export function alternativeCard(ctx, {focus, initial, ranking, ui}) {
  const card = el('article', {className: 'mt-suggestion'});
  const startAt = () => {
    const ongoing = activeProposal(ctx.state, focus.id);
    const preferred = ongoing ? (focus.gender === '여' ? ongoing.manId : ongoing.womanId) : initial?.id;
    // 기본 추천 상대가 제외 조건(거절·다른 절차 진행 등)에 걸리면 1순위 후보부터 보여 줘요.
    return Math.max(0, ranking.findIndex(x => x.p.id === preferred));
  };
  let saved = cursors.get(focus.id);
  if (!saved || saved.start !== startAt()) cursors.set(focus.id, saved = {start: startAt(), index: startAt()});
  saved.index = Math.min(saved.index, Math.max(0, ranking.length - 1));
  const go = index => { saved.index = index; draw(); };
  const current = () => ranking[saved.index] || null;

  function flow(item) {
    const {w, m} = item, proposal = proposalFor(ctx.state, w, m);
    const run = (step, message) => ctx.commit(s => advance(s, step), message).catch(e => ctx.toast(e.message));
    const advance = (s, step) => {
      const sw = s.people.find(p => p.id === w.id), sm = s.people.find(p => p.id === m.id);
      if (!sw || !sm) throw new Error('참가자 정보가 바뀌었어요. 화면을 새로 고쳐 주세요.');
      advanceProposal(s, sw, sm, step);
      if (step === 'womanYes') ui.finalize(s, sw, sm);
    };
    const box = el('div', {className: 'mt-flow'});
    const stage = proposal && active(proposal) ? proposal.stage : '';
    if (!stage) {
      box.append(el('span', {className: 'mt-flow-label'}, '만남 의사 확인'),
        btn('남성에게 먼저 확인 시작', () => run('start', '남성 의사 확인을 시작했어요. 알림은 보내지 않았어요.'), 'mt-small'));
    } else if (stage === 'man') {
      box.append(el('span', {className: 'mt-flow-label mt-flow-on'}, STAGE.man),
        btn('남성 수락', () => run('manYes', '남성이 수락했어요. 이제 여성에게 확인하세요.'), 'mt-small'),
        btn('남성 거절', () => run('manNo', '남성 거절로 기록했어요. 이 상대는 다시 추천하지 않아요.'), 'mt-small'),
        btn('절차 취소', () => run('cancel', '의사 확인을 취소했어요.'), 'mt-small'));
    } else {
      box.append(el('span', {className: 'mt-flow-label mt-flow-on'}, STAGE.woman),
        btn('여성 수락 · 최종 확정', () => run('womanYes', `${w.name}님과 ${m.name}님을 최종 확정했어요.`), 'mt-small'),
        btn('여성 거절', () => run('womanNo', '여성 거절로 기록했어요. 이 상대는 다시 추천하지 않아요.'), 'mt-small'),
        btn('절차 취소', () => run('cancel', '의사 확인을 취소했어요.'), 'mt-small'));
    }
    return box;
  }

  function list() {
    const body = el('div', {className: 'mt-stack'});
    if (!ranking.length) body.append(el('p', {className: 'mt-hint'}, '추천할 수 있는 상대가 없어요.'));
    ranking.forEach((item, i) => body.append(el('div', {className: 'mt-rank-row'},
      el('div', {className: 'mt-rank-head'}, el('span', {className: 'mt-rank-no'}, String(i + 1)),
        ui.personButton(ctx, item.p, ui.photos), el('strong', {className: 'mt-rank-score'}, `${item.result.score}점`)),
      btn(i === saved.index ? '지금 보는 상대' : '이 상대 보기', () => { go(i); ctx.close(); }, 'mt-small'))));
    ctx.modal(`${focus.name}님의 추천 후보 ${ranking.length}명`, body);
  }

  function draw() {
    const item = current(), total = ranking.length;
    const rank = total ? `추천 순위 ${saved.index + 1} / ${total}명` : '추천 가능 0명';
    const next = saved.index + 1 < total;
    const tools = el('div', {className: 'mt-alt'},
      el('span', {className: 'mt-alt-rank'}, rank),
      btn('이전 상대', () => go(saved.index - 1), 'mt-small'),
      btn('다른 상대 추천', () => next ? go(saved.index + 1) : ctx.toast('더 이상 추천할 상대가 없어요. 후보 목록이나 순위 초기화를 이용하세요.'), 'mt-small mt-alt-next'),
      btn('후보 전체 보기', list, 'mt-small'),
      btn('순위 초기화', () => go(saved.start), 'mt-small'));
    tools.children[1].disabled = saved.index <= 0;
    if (!item) {
      card.replaceChildren(el('div', {className: 'mt-suggest-head'}, ui.personButton(ctx, focus, ui.photos)), tools,
        el('p', {className: 'mt-hint'}, '더 이상 추천할 상대가 없어요.'));
      return;
    }
    const pair = focus.gender === '여' ? [focus, item.p] : [item.p, focus];
    card.replaceChildren(
      el('div', {className: 'mt-suggest-head'}, ui.personButton(ctx, pair[0], ui.photos), el('span', {className: 'mt-link'}, ui.heart()),
        ui.personButton(ctx, pair[1], ui.photos), el('b', {className: 'mt-score'}, item.result.score, el('small', {}, '점'))),
      tools, ui.reasons(item.result), flow(item),
      el('div', {className: 'mt-actions'}, pair.map(p => btn(p.name + ' 소개 이미지', () => ui.share(p), 'mt-small'))),
      btn('이 짝으로 확정', () => ui.confirmPair({w: item.w, m: item.m, result: item.result}), 'mt-small'));
    if (!next) tools.append(el('span', {className: 'mt-hint'}, '마지막 후보예요.'));
  }
  draw();
  return card;
}
