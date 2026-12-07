// 자체 검사: node photo-link.test.mjs "신청서.xlsx"
// 네이버 폼 엑셀의 "Link" 사진 칸이 실제 파일명으로 읽혀 사진과 자동 연결되는지 확인합니다.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createRequire} from 'node:module';
globalThis.XLSX = createRequire(import.meta.url)('./vendor/xlsx.full.min.js');
const {readResponses, matchPhoto, backfillRegions, regionFromAnswers, mergeResponses} = await import('./imports.js');
const path = process.argv[2];
const buf = readFileSync(path);
const {people} = await readResponses({name: path, arrayBuffer: async () => buf});
const people2 = people.map((p, i) => ({...p, id: 'p' + i}));
const urls = people2.flatMap(p => p.answers.map(a => a.answer)).filter(a => a.includes('imageView') && a.includes('f='));
if (urls.length) { // 사진 칸이 없는 예전 엑셀은 거주지 검사만 해요.
  const file = new URL(urls[0]).searchParams.get('f');
  assert.ok(matchPhoto(file, people2), file + ' 사진이 참가자와 연결되지 않음');
  console.log('ok:', urls.length, '개 사진 칸, 예:', file, '→', people2.find(p => p.id === matchPhoto(file, people2)).name);
}
// ZIP 원래 파일명(IMG_1234.jpg)은 ZIP에 찍힌 응답일시(±3초)로 연결돼야 합니다.
const zipPath = process.argv[3];
if (zipPath) {
  globalThis.JSZip = createRequire(import.meta.url)('./vendor/jszip.min.js');
  const zip = await globalThis.JSZip.loadAsync(readFileSync(zipPath));
  const entries = Object.values(zip.files).filter(e => !e.dir);
  const linked = entries.filter(e => matchPhoto('x' + e.name.replace(/\D/g, '') + '.jpg', people2, e.date.getTime()));
  assert.equal(linked.length, entries.length, (entries.length - linked.length) + '장 미분류');
  console.log('ok: ZIP 사진', linked.length, '/', entries.length, '장 연결');
}
// "사시는 곳은? (주 활동지역, 또는 직장)" 질문이 거주 지역으로 읽혀야 합니다.
const noRegion = people2.filter(p => !p.region).map(p => p.name);
assert.ok(noRegion.length < people2.length / 10, '거주 지역이 비어 있는 참가자: ' + noRegion.join(', '));
console.log('ok: 거주 지역', people2.length - noRegion.length, '/', people2.length, '명, 예:', people2[0].name, '→', people2[0].region);
// 예전 버전으로 저장돼 거주지가 빈 참가자도 저장된 응답에서 그대로 복원돼야 하고, 이미 있는 값은 유지돼야 합니다.
const stored = {people: people2.map(p => ({...p, region: ''})), pairs: []};
stored.people[0].region = '직접 입력한 지역';
const filled = backfillRegions(stored);
assert.equal(stored.people[0].region, '직접 입력한 지역', '기존 거주지를 덮어씀');
stored.people.slice(1).forEach((p, i) => assert.equal(p.region, people2[i + 1].region, p.name + ' 거주지가 원본 응답과 다름'));
mergeResponses(stored, [{...people2[1], region: ''}], '유료');
assert.equal(stored.people[1].region, people2[1].region, '다시 가져올 때 빈 응답이 기존 거주지를 지움');
for (const q of ['사시는 곳은?', '사시는곳 ?', ' 3. 사시는 곳은 ? (*)', '현재 사시는 지역', '거주지'])
  assert.equal(regionFromAnswers([{question: q, answer: '수원'}]), '수원', q + ' 인식 실패');
assert.equal(regionFromAnswers([{question: '선호하는 상대 거주지', answer: '서울'}]), '', '선호 질문을 거주지로 읽음');
console.log('ok: 저장된 응답에서 거주지 복원', filled.length, '명 (여', filled.filter(p => p.gender === '여').length, '· 남', filled.filter(p => p.gender === '남').length + ')');
