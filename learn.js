// 지난 기수 학습: 실제로 맺어진 짝과 같은 기수의 나머지 조합을 비교해 항목별 중요도를 추정합니다.
// 모든 계산은 이 기기 안에서만 이루어집니다.
import {criteria, defaultWeights, profile, evaluate} from './match-engine.js';

export const MIN_PAIRS = 5;
const keys = criteria.map(([key]) => key);
const flat = Object.fromEntries(keys.map(key => [key, 1]));

// 항목 점수(0~100)를 -1~1로 바꾸고, 답변이 없어 비교하지 못한 항목은 0으로 둡니다.
export function samples(state) {
  const paired = new Set(state.pairs.map(p => p.womanId + '|' + p.manId));
  const rows = [];
  for (const group of state.groups) {
    const members = state.people.filter(p => p.event === '유료' && !p.black && (p.groupIds || []).includes(group.id));
    const women = members.filter(p => p.gender === '여'), men = members.filter(p => p.gender === '남');
    if (!women.some(w => men.some(m => paired.has(w.id + '|' + m.id)))) continue;
    const pm = men.map(p => profile(p));
    for (const w of women) {
      const a = profile(w);
      for (const b of pm) {
        const {evidence} = evaluate(a, b, flat);
        rows.push({x: keys.map(key => evidence[key] ? (evidence[key].n - 50) / 50 : 0),
          y: paired.has(w.id + '|' + b.person.id) ? 1 : 0});
      }
    }
  }
  return rows;
}

// 짝이 된 조합이 훨씬 적으므로 양쪽 비중을 맞춘 로지스틱 회귀(L2)로 계수를 구합니다.
export function fit(rows, steps = 600, rate = 0.8, l2 = 0.02) {
  const k = keys.length, pos = rows.filter(r => r.y).length, neg = rows.length - pos;
  const wPos = rows.length / (2 * pos), wNeg = rows.length / (2 * neg);
  const beta = Array(k).fill(0);
  let bias = 0;
  for (let step = 0; step < steps; step++) {
    const grad = Array(k).fill(0);
    let gBias = 0;
    for (const {x, y} of rows) {
      const z = bias + x.reduce((s, v, i) => s + v * beta[i], 0);
      const err = (1 / (1 + Math.exp(-z)) - y) * (y ? wPos : wNeg);
      for (let i = 0; i < k; i++) grad[i] += err * x[i];
      gBias += err;
    }
    for (let i = 0; i < k; i++) beta[i] -= rate * (grad[i] / rows.length + l2 * beta[i]);
    bias -= rate * gBias / rows.length;
  }
  return beta;
}

// 결과: {pairs, weights}. 짝이 MIN_PAIRS 미만이면 weights는 null.
// 지난 기수에서 한 번도 비교되지 않은 항목은 근거가 없으므로 기본 중요도를 유지합니다.
export function learnWeights(state) {
  const rows = samples(state), pairs = rows.filter(r => r.y).length;
  if (pairs < MIN_PAIRS || pairs === rows.length) return {pairs, weights: null};
  const beta = fit(rows), top = Math.max(...beta);
  if (!(top > 0)) return {pairs, weights: null};
  const weights = {};
  keys.forEach((key, i) => {
    const seen = rows.some(r => r.x[i] !== 0);
    weights[key] = seen ? Math.round(5 * Math.max(0, beta[i]) / top) : defaultWeights[key];
  });
  return {pairs, weights};
}
