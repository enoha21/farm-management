#!/usr/bin/env node
// journal-import.js と取り込み候補（farm-common.js）の点検。個人の記録は使わず、ここで作った例で確かめる
const assert = require('assert'), path = require('path');
const JI = require(path.join(__dirname, '..', 'journal-import.js')), FC = require(path.join(__dirname, '..', 'farm-common.js'));
const bedName = FC.bedName;
const plant = (qty, ranges, variety, saved) => ({ date: '2026-12-13', title: 't', body: '数量：' + qty, rows: ['F2R2'], crops: {}, tags: ['定植'], via: 'field',
  crop: { cropName: 'タマネギ', variety: variety || 'A', kind: '定植' }, qty, unit: '株', ranges: { F2R2: ranges }, saved: saved || '2026-12-13T01:00:00Z' });
const file = (j, photos) => ({ app: 'farm-journal', version: 1, source: 'field', journal: { '2026-12': j }, photos: photos || {} });
const run = (data, cur, seen, choices, photos) => { const a = JI.analyze(data, cur, seen); return [a, JI.build(data, cur, photos || {}, a, choices || {}, { bedName, now: '2026-12-14T00:00:00Z' })]; };
const apply = (cur, out) => { cur = JSON.parse(JSON.stringify(cur)); out.removes.forEach(r => delete cur[r.ym][r.id]);
  Object.entries(out.writes).forEach(([id, w]) => { (cur[w.ym] = cur[w.ym] || {})[id] = w.v; }); return cur; };

// 1) 同じ日の2件は1件にまとまり、もう一度読み込んでも増えない
const a1 = plant(155, [[0, 25]], 'A'), memo = { date: '2026-12-13', title: 'm', body: 'メモ', rows: ['F2R3'], crops: {}, tags: ['除草'], via: 'field', saved: '2026-12-13T02:00:00Z' };
let [, out] = run(file({ x1: a1, x2: memo }, { x1: { p1: { file: '1.jpg' } } }), {}, {});
let cur = apply({}, out);
assert.strictEqual(Object.keys(cur['2026-12']).length, 1);
const id = Object.keys(cur['2026-12'])[0], e = cur['2026-12'][id];
assert.deepStrictEqual(e.rows, ['F2R2', 'F2R3']); assert.strictEqual(e.parts.length, 2); assert.strictEqual(Object.keys(out.photos[id]).length, 1);
let [a, o2] = run(file({ x1: a1, x2: memo }), cur, {});
assert.strictEqual(a.fresh.length, 0); assert.strictEqual(Object.keys(o2.writes).length, 0);
// 2) 消した記録（seen）は戻らない
[a] = run(file({ x1: a1, x2: memo }), {}, { x1: true, x2: true }); assert.strictEqual(a.fresh.length, 0);
// 3) 後の書き出しの分は同じまとまりに足す
[, o2] = run(file({ x3: plant(18, [[0, 10]], 'B', '2026-12-13T03:00:00Z') }), cur, {});
let cur3 = apply(cur, o2); assert.strictEqual(Object.keys(cur3['2026-12']).length, 1); assert.strictEqual(cur3['2026-12'][id].parts.length, 3);
// 4) まとまり番号が違えば別の1件。防除はまとめない
[, out] = run(file({ x1: Object.assign({ group: 's_1' }, a1), x2: Object.assign({ group: 's_2' }, memo), x4: Object.assign({}, memo, { tags: ['防除'] }) }), {}, {});
assert.strictEqual(Object.keys(out.writes).length, 3);
// 5) 数が違う：聞く。新しい方を残すと今の分が外れ、写真は移る
[a, o2] = run(file({ x9: plant(175, [[10, 80]], 'A') }), cur, {});
assert.strictEqual(a.conflicts.length, 1); assert.strictEqual(a.conflicts[0].options.length, 2);
[, o2] = run(file({ x9: plant(175, [[10, 80]], 'A') }), cur, {}, { 0: 'x9' }, { [id]: { p1: { file: '1.jpg' } } });
let cur5 = apply(cur, o2), parts = Object.values(cur5['2026-12']).flatMap(x => x.parts || [x]);
assert.deepStrictEqual(parts.filter(p => p.qty).map(p => p.qty), [175]); assert.ok(!cur5['2026-12'][id].body.includes('155')); assert.ok(o2.seenAdd.includes('x1'));
// 6) 今の方を残すと、ファイルの方は二度と聞かない
[a, o2] = run(file({ x9: plant(175, [[10, 80]], 'A') }), cur, {}, { 0: 'x1' });
assert.strictEqual(Object.keys(o2.writes).length, 0); assert.ok(o2.seenAdd.includes('x9'));
// 7) 候補：まとめた日誌でも元の番号で出る／登録済みは出ない／品種が違えば「登録済みかも」にしない
let c = FC.importCandidates(cur3, [], []);
assert.deepStrictEqual(c.map(x => x.key).sort(), ['x1|F2R2', 'x3|F2R2']);
assert.strictEqual(FC.importCandidates(cur3, [{ sourceJournalKey: 'x1|F2R2' }, { sourceJournalKey: 'x3|F2R2' }], []).length, 0);
c = FC.importCandidates(cur3, [{ ridgeId: 'F2R2', cropName: 'タマネギ', variety: 'B', from: 0, to: 100, plantDate: '2026-12-13' }], []);
assert.ok(!c.find(x => x.key === 'x1|F2R2').dupOf); assert.ok(c.find(x => x.key === 'x3|F2R2').dupOf);
console.log('OK（取り込みの点検 7項目）');
