// 자체 검사: node suggest.test.mjs
// '다른 상대 추천'의 순위·제외 조건과 만남 의사 확인 순서를 확인합니다.
import assert from 'node:assert/strict';
import {partnerRanking, advanceProposal, proposalFor} from './suggest.js';
import {defaultWeights} from './match-engine.js';
import {eligiblePair} from './matching.js';

const person = (id, name, gender, extra = {}) => ({id, name, gender, event: '유료', black: false, status: '미정', answers: [], ...extra});
const w = person('w1', '가영', '여');
const men = ['m1', 'm2', 'm3', 'm4', 'm5', 'm6', 'm7'].map((id, i) => person(id, '남' + i, '남'));
men[5].status = '철회';
men[6].event = '무료'; // 필수 조건(같은 이벤트) 불충족
const other = person('w2', '나영', '여');
const state = {people: [w, other, ...men], pairs: [{id: 'p', womanId: 'w2', manId: 'm1'}], proposals: []};
const ids = () => partnerRanking(state, w, men, defaultWeights, eligiblePair).map(x => x.p.id);

// 답변이 없어 점수가 모두 같아도 순서는 이름·번호 순으로 항상 같아야 함
assert.deepEqual(ids(), ['m2', 'm3', 'm4', 'm5'], '확정·철회·필수조건 불충족 제외');
assert.deepEqual(ids(), ids(), '같은 점수에서도 순서 고정');

// 다른 여성과 의사 확인 중인 남성은 빠지고, 거절한 남성은 계속 빠짐
state.pairs = [];
state.people.push(person('w3', '다영', '여'));
advanceProposal(state, state.people.at(-1), men[1], 'start');
assert.ok(!ids().includes('m2'), '다른 상대와 진행 중이면 제외');
advanceProposal(state, w, men[2], 'start');
assert.ok(ids().includes('m3'), '이 여성과 진행 중인 상대는 계속 보여야 함');
assert.throws(() => advanceProposal(state, w, men[3], 'start'), /이미 다른 상대/, '한 사람이 두 절차를 동시에 진행할 수 없음');
assert.throws(() => advanceProposal(state, w, men[2], 'womanYes'), /단계/, '남성보다 여성이 먼저 수락할 수 없음');
advanceProposal(state, w, men[2], 'manYes');
advanceProposal(state, w, men[2], 'womanNo');
assert.equal(proposalFor(state, w, men[2]).declinedBy, '여');
assert.ok(!ids().includes('m3'), '거절한 상대는 다시 추천하지 않음');
advanceProposal(state, w, men[3], 'start');
advanceProposal(state, w, men[3], 'manYes');
advanceProposal(state, w, men[3], 'womanYes');
assert.equal(proposalFor(state, w, men[3]).stage, 'accepted');
console.log('ok: 다른 상대 추천 순위·제외 조건·의사 확인 순서');

// 참가자 검색: 이름·지역·종교(원래 답변과 정리된 값) 모두로 찾고, 이상형 종교로는 찾지 않음
const {matchesSearch} = await import('./match-engine.js');
const seeker = {name: '가영', region: '서울 강남', job: '교사', answers: [{question: '종교가 있으신가요?', answer: '교회 다녀요'}, {question: '선호하는 상대 종교', answer: '불교'}]};
for (const q of ['가영', '강남', '교회', '기독교', ' 서울 ', '']) assert.ok(matchesSearch(seeker, q), q + ' 검색 실패');
assert.ok(!matchesSearch(seeker, '불교'), '이상형 종교로 검색됨');
console.log('ok: 이름·지역·종교 검색');
