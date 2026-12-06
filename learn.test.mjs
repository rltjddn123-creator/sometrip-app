// 자체 검사: node learn.test.mjs
// 가짜 참가자 3개 기수를 만들고, "같은 지역끼리만 짝이 됐다"는 기록을 주면 지역 중요도가 가장 높게 나와야 합니다.
import assert from 'node:assert/strict';
import {learnWeights, MIN_PAIRS} from './learn.js';

const regions = ['서울', '부산', '강릉', '광주', '대전'];
const mbtis = ['ISTJ', 'ENFP', 'INFJ', 'ESTP', 'INTP'];
let seed = 7;
const rand = n => (seed = (seed * 16807) % 2147483647) % n;
const state = {people: [], groups: [], pairs: []};
for (let g = 0; g < 3; g++) {
  const group = {id: 'g' + g, name: g + 1 + '기'};
  state.groups.push(group);
  for (let i = 0; i < 5; i++) {
    for (const gender of ['여', '남']) {
      state.people.push({id: `${g}-${i}-${gender}`, name: `${gender}${g}${i}`, gender, event: '유료', black: false,
        groupIds: [group.id], age: 30 + rand(8), region: regions[i], mbti: mbtis[rand(5)], answers: []});
    }
    state.pairs.push({id: `p${g}${i}`, womanId: `${g}-${i}-여`, manId: `${g}-${i}-남`});
  }
}

const {pairs, weights} = learnWeights(state);
assert.equal(pairs, 15);
assert.ok(weights, '학습 결과가 있어야 함');
assert.equal(weights.region, 5, '같은 지역끼리 짝 → 지역 중요도 5');
assert.ok(weights.mbti < 3, 'MBTI는 무작위 → 낮은 중요도');
assert.equal(weights.values, 4, '비교한 적 없는 항목은 기본값 유지');

// 짝이 너무 적으면 학습하지 않음
const few = {...state, pairs: state.pairs.slice(0, MIN_PAIRS - 1)};
assert.equal(learnWeights(few).weights, null);
console.log('ok', weights);
