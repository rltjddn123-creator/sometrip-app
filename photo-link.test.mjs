// 자체 검사: node photo-link.test.mjs "신청서.xlsx"
// 네이버 폼 엑셀의 "Link" 사진 칸이 실제 파일명으로 읽혀 사진과 자동 연결되는지 확인합니다.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createRequire} from 'node:module';
globalThis.XLSX = createRequire(import.meta.url)('./vendor/xlsx.full.min.js');
const {readResponses, matchPhoto} = await import('./imports.js');
const path = process.argv[2];
const buf = readFileSync(path);
const {people} = await readResponses({name: path, arrayBuffer: async () => buf});
const people2 = people.map((p, i) => ({...p, id: 'p' + i}));
const urls = people2.flatMap(p => p.answers.map(a => a.answer)).filter(a => a.includes('imageView'));
assert.ok(urls.length, 'Link 칸에서 사진 주소를 읽지 못함');
const file = new URL(urls[0]).searchParams.get('f');
assert.ok(matchPhoto(file, people2), file + ' 사진이 참가자와 연결되지 않음');
console.log('ok:', urls.length, '개 사진 칸, 예:', file, '→', people2.find(p => p.id === matchPhoto(file, people2)).name);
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
