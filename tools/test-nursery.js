// 育苗段取り（nursery.js）と本体の育苗欄の点検。node tools/test-nursery.js（誤りで終了コード1）
// 本体はブラウザを開かず、DOM と Firebase を最小限まねて読み込む。
'use strict';
const fs = require('fs'), path = require('path'), vm = require('vm'), assert = require('assert');
const N = require('../nursery.js');
let fail = 0;
function t(name, fn) { try { fn(); console.log('ok  ' + name); } catch (e) { fail++; console.log('NG  ' + name + '\n    ' + e.message); } }

t('作物名から作物表を引く（かっこ書き・品種つき）', () => {
  assert.strictEqual(N.findCrop('ミニトマト').key, 'トマト');
  assert.strictEqual(N.findCrop('スナップエンドウ（ニムバス）').key, 'エンドウ');
  assert.strictEqual(N.findCrop('アンデスレッド ジャガイモ').key, 'ジャガイモ');
  assert.strictEqual(N.findCrop('ネモフィラ').key, 'ネモフィラ');
  assert.strictEqual(N.findCrop('謎の野菜'), null);
});

t('かっこの中の作物名も引き、語の途中に含むだけの名前は引かない', () => {
  assert.strictEqual(N.findCrop('アンデスレッド(ジャガイモ)').key, 'ジャガイモ');
  assert.strictEqual(N.methodOf({ cropName: 'アンデスレッド（ジャガイモ）' }), 'tuber');
  assert.strictEqual(N.findCrop('長崎こがねジャガイモ').key, 'ジャガイモ');
  assert.strictEqual(N.findCrop('ナスタチウム'), null);
  assert.strictEqual(N.findCrop('ジャガイモ男爵').key, 'ジャガイモ');
  assert.strictEqual(N.findCrop('トマト桃太郎').key, 'トマト');
});

t('低温期の日数は、ふつうの日数でまいた日が10〜3月のときに使う', () => {
  const r = N.planTasks({ id: 'l', cropName: 'レタス', ridgeId: 'F1R6', plantDate: '2027-10-26', method: 'seedling' });
  assert.strictEqual(r.days, 32);
  const r2 = N.planTasks({ id: 'l2', cropName: 'レタス', ridgeId: 'F1R6', plantDate: '2027-10-20', method: 'seedling' });
  assert.strictEqual(r2.days, 25);   // 9/25 まき → ふつうの日数
});

t('苗：植付日から育苗日数をさかのぼって播種日を出す', () => {
  const r = N.planTasks({ id: 'a', cropName: 'トマト', ridgeId: 'F1R6', plantDate: '2027-04-25', method: 'seedling', count: 6 });
  assert.ok(r.ok);
  const sow = r.tasks.find(x => x.kind === 'sow');
  assert.strictEqual(sow.date, '2027-02-24');          // 60日前
  assert.strictEqual(sow.place, 'system');             // 2月まき・発芽適温20℃以上
  assert.strictEqual(r.tasks.find(x => x.kind === 'plant').date, '2027-04-25');
});

t('低温期の値がある作物は10〜3月まきで日数を変える', () => {
  const cold = N.planTasks({ id: 'b', cropName: 'レタス', ridgeId: 'F1R6', plantDate: '2027-03-10', method: 'seedling' });
  assert.strictEqual(cold.days, 32);
  const warm = N.planTasks({ id: 'c', cropName: 'レタス', ridgeId: 'F1R6', plantDate: '2027-09-20', method: 'seedling' });
  assert.strictEqual(warm.days, 25);
  assert.strictEqual(warm.slot.place, 'carport');
});

t('育苗日数が表に無い作物は入力を求め、入れれば出す', () => {
  const r = N.planTasks({ id: 'd', cropName: 'ネモフィラ', ridgeId: 'F1R6', plantDate: '2027-03-01', method: 'seedling' });
  assert.ok(!r.ok); assert.deepStrictEqual(r.missing, ['育苗日数']);
  const r2 = N.planTasks({ id: 'd', cropName: 'ネモフィラ', ridgeId: 'F1R6', plantDate: '2027-03-01', method: 'seedling', nurseryDays: '40' });
  assert.ok(r2.ok); assert.strictEqual(r2.tasks[0].date, '2027-01-20');
  assert.strictEqual(r2.slot.place, 'house');          // 1月まき・発芽適温の記載なし
});

t('種いも：温蔵→浴光催芽→切る→植える', () => {
  const r = N.planTasks({ id: 'e', cropName: 'ジャガイモ', ridgeId: 'F2R6', plantDate: '2027-03-01', warmDays: 28 });
  assert.ok(r.ok); assert.strictEqual(r.method, 'tuber');
  const d = k => r.tasks.find(x => x.kind === k).date;
  assert.strictEqual(d('cut'), '2027-02-25');
  assert.strictEqual(d('light'), '2027-02-05');
  assert.strictEqual(d('warm'), '2027-01-08');
  const noWarm = N.planTasks({ id: 'f', cropName: 'ジャガイモ', ridgeId: 'F2R6', plantDate: '2027-03-01' });
  assert.ok(!noWarm.tasks.some(x => x.kind === 'warm'));
});

t('ポリポット：容器とポット数を段取りに書き、場所はトレー何枚分で数える', () => {
  const r = N.planTasks({ id: 'p1', cropName: 'ピーマン', ridgeId: 'F1R3', plantDate: '2027-05-01', method: 'seedling', nurseryDays: 70, container: 'pot', pots: 12, trays: 2 });
  assert.ok(r.ok);
  const sow = r.tasks.find(x => x.kind === 'sow');
  assert.strictEqual(sow.title, '播種（ポットに直接）');
  assert.ok(sow.detail.includes('ポリポット（ポット12個）'));
  assert.strictEqual(r.slot.trays, 2);
  const q = N.cleanPlanFields({ id: 'p2', container: 'bag', pots: '' });
  assert.deepStrictEqual(q, { id: 'p2' });
});

t('植付日・植え方が無い計画は段取りに入れず、足りない項目を返す', () => {
  const b = N.build([{ id: 'g', cropName: 'キャベツ', ridgeId: 'F1R1', startMonth: '2027-03', endMonth: '2027-06' }]);
  assert.strictEqual(b.tasks.length, 0);
  assert.deepStrictEqual(b.skipped[0].missing, ['植付日', '植え方']);
});

t('育苗システム（1枚）の取り合いを見つける', () => {
  const b = N.build([
    { id: 'h', cropName: 'トマト', ridgeId: 'F1R6', plantDate: '2027-04-25', method: 'seedling' },   // 2/24〜
    { id: 'i', cropName: 'ナス', ridgeId: 'F1R5', plantDate: '2027-05-01', method: 'seedling' },     // 2/5〜
    { id: 'j', cropName: 'キャベツ', ridgeId: 'F1R4', plantDate: '2027-03-20', method: 'seedling' }  // 簡易ハウス
  ]);
  assert.strictEqual(b.issues.length, 1);
  const i = b.issues[0];
  assert.strictEqual(i.place, 'system'); assert.strictEqual(i.need, 2);
  assert.strictEqual(i.from, '2027-02-24'); assert.strictEqual(i.to, '2027-04-24');
});

t('年をまたぐ育苗どうしの取り合いも見つけ、関わる計画の id を返す', () => {
  const b = N.build([
    { id: 'y1', cropName: 'キャベツ', ridgeId: 'F1R6', plantDate: '2026-12-25', method: 'seedling', nurseryPlace: 'house', trays: 2 },
    { id: 'y2', cropName: 'キャベツ', ridgeId: 'F1R5', plantDate: '2027-01-10', method: 'seedling', nurseryPlace: 'house', trays: 2 }
  ]);
  assert.strictEqual(b.issues.length, 1);
  assert.deepStrictEqual(b.issues[0].planIds.sort(), ['y1', 'y2']);
});

t('同じ作物名の別の計画が続けて足りないとき、どちらの id も残す', () => {
  const b = N.build([
    { id: 'a1', cropName: 'キャベツ', ridgeId: 'F1R6', plantDate: '2027-01-05', method: 'seedling', nurseryPlace: 'house', trays: 2 },
    { id: 'a2', cropName: 'キャベツ', ridgeId: 'F1R5', plantDate: '2027-01-05', method: 'seedling', nurseryPlace: 'house', trays: 2 },
    { id: 'b1', cropName: 'キャベツ', ridgeId: 'F1R4', plantDate: '2027-02-06', method: 'seedling', nurseryPlace: 'house', trays: 2 },
    { id: 'b2', cropName: 'キャベツ', ridgeId: 'F1R3', plantDate: '2027-02-06', method: 'seedling', nurseryPlace: 'house', trays: 2 }
  ]);
  const ids = [].concat.apply([], b.issues.map(i => i.planIds));
  ['a1', 'a2', 'b1', 'b2'].forEach(id => assert.ok(ids.indexOf(id) >= 0, id));
});

t('保存前の掃除：空・数でない値は項目ごと外す', () => {
  const q = N.cleanPlanFields({ id: 'k', count: '', nurseryDays: 'abc', trays: '2', warmDays: NaN, plantDate: '2027-1-1', method: 'x', nurseryPlace: 'house', u: undefined });
  assert.deepStrictEqual(q, { id: 'k', trays: 2, nurseryPlace: 'house' });
});

t('済の印：作業に済ませた日が付き、掃除で日付でない値と知らない作業を外す', () => {
  const r = N.planTasks({ id: 'm', cropName: 'トマト', ridgeId: 'F1R6', plantDate: '2027-04-25', method: 'seedling', nurseryDone: { sow: '2027-02-26', plant: 'x' } });
  assert.strictEqual(r.tasks.find(x => x.kind === 'sow').done, '2027-02-26');
  assert.strictEqual(r.tasks.find(x => x.kind === 'plant').done, '');
  assert.strictEqual(r.tasks[0].method, 'seedling');
  assert.deepStrictEqual(N.cleanPlanFields({ id: 'm', nurseryDone: { sow: '2027-02-26', plant: 'x', zz: '2027-01-01' } }), { id: 'm', nurseryDone: { sow: '2027-02-26' } });
  assert.deepStrictEqual(N.cleanPlanFields({ id: 'm', nurseryDone: { plant: '' } }), { id: 'm' });
  assert.deepStrictEqual(N.cleanPlanFields({ id: 'm', nurseryDone: 'abc' }), { id: 'm' });
});

t('霜と種袋の時期：霜に弱い作物を霜の時期に畑へ出すと注意、種袋の時期から外れると注意', () => {
  const r = N.planTasks({ id: 'f', cropName: 'トマト', plantDate: '2027-03-10', method: 'seedling', sowFrom: '02-1', sowTo: '03-1', plantFrom: '03-1', plantTo: '03-2' });
  const sow = r.tasks.find(x => x.kind === 'sow'), pl = r.tasks.find(x => x.kind === 'plant');
  assert.ok(sow.warns.some(w => w.includes('種袋のまき時（2月上旬〜3月上旬）')), '1/9まきは種袋の時期から外れる');
  assert.ok(pl.warns.some(w => w.includes('霜の終わり')), '3/10の定植は終霜より前');
  assert.ok(!pl.warns.some(w => w.includes('植え時')), '3月上旬は植え時に入る');
  assert.deepStrictEqual(N.planTasks({ id: 'g', cropName: 'トマト', plantDate: '2027-04-25', method: 'seedling' }).tasks.find(x => x.kind === 'plant').warns, []);
  assert.deepStrictEqual(N.planTasks({ id: 'h', cropName: 'キャベツ', plantDate: '2027-03-01', method: 'seedling' }).tasks.find(x => x.kind === 'plant').warns, [], '霜の資料に無い作物には出さない');
  assert.ok(N.planTasks({ id: 'i', cropName: 'トウモロコシ', plantDate: '2027-03-15', method: 'direct' }).tasks[0].warns.some(w => w.includes('霜')), '直まきもまく日で見る');
  assert.strictEqual(N.inWindow('11-1', '02-3', '2027-01-15'), true, '年をまたぐ時期');
  assert.strictEqual(N.inWindow('11-1', '02-3', '2027-03-01'), false);
  assert.strictEqual(N.inWindow('03-2', '', '2027-03-15'), null, '片方だけなら比べない');
  assert.strictEqual(N.inWindow('03-2', '03-2', '2027-03-11'), true, '11日は中旬');
  assert.strictEqual(N.inWindow('03-2', '03-2', '2027-03-21'), false, '21日は下旬');
  assert.deepStrictEqual(N.cleanPlanFields({ id: 1, sowFrom: '03-2', sowTo: 'x', plantFrom: '04-1', plantTo: '05-3' }), { id: 1, plantFrom: '04-1', plantTo: '05-3' });
  assert.deepStrictEqual(N.cleanPlanFields({ id: 1, sowFrom: '13-1', sowTo: '04-1' }), { id: 1 });
});

// ---- 本体の読み込み（DOM・Firebase をまねる）----
t('本体：計画フォームの育苗欄・育苗段取りの表示・保存', () => {
  const html = fs.readFileSync(path.join(__dirname, '..', 'farm-management-complete.html'), 'utf8');
  const scripts = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(m => m[1]);
  const el = () => ({ style: {}, classList: { add() {}, remove() {}, toggle() {} }, addEventListener() {}, appendChild() {}, querySelector: () => null, querySelectorAll: () => [], setAttribute() {}, innerHTML: '', value: '' });
  const store = {};
  const ctx = {
    console, setTimeout, clearTimeout, Date, JSON, Math, Object, Array, String, Number, Promise, Intl,
    localStorage: { getItem: k => store[k] || null, setItem: (k, v) => { store[k] = String(v); }, removeItem: k => { delete store[k]; } },
    location: { hash: '#plan', href: '' }, navigator: { userAgent: 'node' },
    alert: m => { throw new Error('alert: ' + m); }, confirm: () => true,
    document: { getElementById: () => el(), addEventListener() {}, createElement: el, querySelector: () => null, querySelectorAll: () => [], body: el(), documentElement: el(), visibilityState: 'visible' },
    innerWidth: 1200, addEventListener() {}, scrollTo() {},
    firebase: { initializeApp() {}, auth: Object.assign(() => ({ onAuthStateChanged() {}, signInWithPopup: () => Promise.resolve() }), { GoogleAuthProvider: function () {} }), database: () => ({ ref: () => ({ once: () => Promise.resolve({ val: () => null }), set: () => Promise.resolve() }) }) }
  };
  ctx.window = ctx; ctx.self = ctx;
  vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'farm-common.js'), 'utf8'), ctx);
  vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'nursery.js'), 'utf8'), ctx);
  scripts.forEach(s => vm.runInContext(s + '\n;this.__app = { get s() { return appState; }, savePlan, renderNurseryPlan, renderNurseryFormFields, sanitizeRecords, render, nurserySetPlantDate, nurseryMark, nurseryUnmark, nurseryEditPlan, cancelPlanForm, todayStr };', ctx));
  const A = ctx.__app;
  // フォームに入れて保存
  A.s.showPlanForm = true; A.s.planEditId = null;
  A.s.planForm = { ridgeId: 'F2R6', cropName: 'ジャガイモ', cropFamily: 'ナス科', from: 0, to: 100, startMonth: '2027-03', endMonth: '2027-05', notes: '', plantDate: '2027-03-01', count: '20', warmDays: 28, nurseryDays: '', trays: '' };
  const form = A.renderNurseryFormFields();
  A.s.planForm = Object.assign({}, A.s.planForm, { cropName: 'ナス', method: 'seedling', container: 'pot', pots: 8 });
  assert.ok(A.renderNurseryFormFields().includes('ポット数'), 'ポットのときポット数の欄が出る');
  A.s.planForm = Object.assign({}, A.s.planForm, { cropName: 'ミズナ', method: 'seedling', container: 'pot', pots: 20, nurseryDays: '' });
  assert.ok(A.renderNurseryFormFields().includes('この作物は表に値がありません'), '表に日数が無い作物は育苗日数を必須として目立たせる');
  A.s.planForm = Object.assign({}, A.s.planForm, { cropName: 'ジャガイモ', method: '', container: '', pots: '' });
  assert.ok(form.includes('浴光催芽'), 'フォームに段取りの下見が出る');
  A.savePlan();
  const saved = A.s.plans[A.s.plans.length - 1];
  assert.strictEqual(saved.count, 20); assert.ok(!('nurseryDays' in saved)); assert.ok(!('trays' in saved));
  assert.ok(!JSON.stringify(A.s.plans).includes('null'));
  // 情報の足りない計画と、苗の計画
  A.s.plans.push({ id: 'pl1', ridgeId: 'F1R1', cropName: 'トマト', cropFamily: 'ナス科', from: 0, to: 100, startMonth: '2027-04', endMonth: '2027-09', notes: '', plantDate: '2027-04-25', method: 'seedling', count: 'x' });
  A.s.plans.push({ id: 'pl2', ridgeId: 'F1R2', cropName: 'キャベツ<b>', cropFamily: 'アブラナ科', from: 0, to: 100, startMonth: '2027-03', endMonth: '2027-06', notes: '' });
  A.sanitizeRecords();
  assert.ok(!('count' in A.s.plans.find(p => p.id === 'pl1')), '読み込み時の掃除で数でない株数を外す');
  // 年をまたぐ取り合い：2027年の表示に、2026年12月植えとの取り合いも出る
  A.s.plans.push({ id: 'y1', ridgeId: 'F1R6', cropName: 'キャベツ', cropFamily: 'アブラナ科', from: 0, to: 100, startMonth: '2026-12', endMonth: '2027-03', notes: '', plantDate: '2026-12-25', method: 'seedling', nurseryPlace: 'house', trays: 2 });
  A.s.plans.push({ id: "y2');alert(1);('", ridgeId: 'F1R5', cropName: 'キャベツ', cropFamily: 'アブラナ科', from: 0, to: 100, startMonth: '2027-01', endMonth: '2027-04', notes: '', plantDate: '2027-01-10', method: 'seedling', nurseryPlace: 'house', trays: 2 });
  const view = A.renderNurseryPlan(2027);
  assert.ok(view.includes('簡易ビニールハウス</b>が'), '年をまたぐ取り合いを警告する');
  assert.ok(!view.includes("('y2');alert(1)") && view.includes('&quot;y2'), '引用符を含む id を onclick で壊さない');
  // 植付日を入れると作付け開始月がそろう
  A.s.planForm = { ridgeId: 'F1R1', cropName: 'キャベツ', cropFamily: 'アブラナ科', from: 0, to: 100, startMonth: '2027-04', endMonth: '2027-06', notes: '' };
  A.nurserySetPlantDate('2027-09-10');
  assert.strictEqual(A.s.planForm.startMonth, '2027-04'); assert.strictEqual(A.s.planForm.endMonth, '2027-09');   // 早めの開始月は残し、終了月を広げる
  A.s.planForm.startMonth = '2027-10';
  A.nurserySetPlantDate('2027-09-10');
  assert.strictEqual(A.s.planForm.startMonth, '2027-09');
  assert.ok(view.includes('種いもを切る'));
  assert.ok(view.includes('播種（育苗）'));
  assert.ok(view.includes('段取りに入っていない計画（1件）'));
  assert.ok(view.indexOf('段取りに入っていない計画') < view.indexOf('これから2週間'), '足りない計画の知らせを上に出す');
  assert.ok(view.includes('キャベツ&lt;b&gt;') && !view.includes('キャベツ<b>'), '作物名をエスケープする');
  A.s.planView = 'nursery'; A.s.tab = 'plan'; A.s.showPlanForm = true; A.s.planForm = Object.assign({}, A.s.plans[0]);
  A.render();   // 画面全体を組み立てても止まらない
});

t('本体：育苗タブ・済の印・予定日を過ぎた作業・編集から戻る', () => {
  const html = fs.readFileSync(path.join(__dirname, '..', 'farm-management-complete.html'), 'utf8');
  assert.ok(html.includes("appState.tab='nursery'") && html.includes('🌱 育苗</button>'), 'タブのボタンがある');
  assert.ok(html.includes("'plan', 'nursery', 'guide'"), '#nursery で開ける');
  assert.ok(!html.includes("appState.planView='nursery'"), '作付け計画の中の育苗段取りの切り替えは無くした');
  const scripts = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(m => m[1]);
  const el = () => ({ style: {}, classList: { add() {}, remove() {}, toggle() {} }, addEventListener() {}, appendChild() {}, querySelector: () => null, querySelectorAll: () => [], setAttribute() {}, innerHTML: '', value: '' });
  const store = {}; const app = el();
  const ctx = {
    console, setTimeout, clearTimeout, Date, JSON, Math, Object, Array, String, Number, Promise, Intl,
    localStorage: { getItem: k => store[k] || null, setItem: (k, v) => { store[k] = String(v); }, removeItem: k => { delete store[k]; } },
    location: { hash: '#nursery', href: '' }, navigator: { userAgent: 'node' },
    alert: m => { throw new Error('alert: ' + m); }, confirm: () => true,
    document: { getElementById: id => id === 'app' ? app : el(), addEventListener() {}, createElement: el, querySelector: () => null, querySelectorAll: () => [], body: el(), documentElement: el(), visibilityState: 'visible' },
    innerWidth: 1200, addEventListener() {}, scrollTo() {},
    firebase: { initializeApp() {}, auth: Object.assign(() => ({ onAuthStateChanged() {}, signInWithPopup: () => Promise.resolve() }), { GoogleAuthProvider: function () {} }), database: () => ({ ref: () => ({ once: () => Promise.resolve({ val: () => null }), set: () => Promise.resolve() }) }) }
  };
  ctx.window = ctx; ctx.self = ctx;
  vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'farm-common.js'), 'utf8'), ctx);
  vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'nursery.js'), 'utf8'), ctx);
  scripts.forEach(s => vm.runInContext(s + '\n;this.__app = { get s() { return appState; }, savePlan, renderNurseryPlan, render, nurseryMark, nurseryUnmark, nurseryEditPlan, cancelPlanForm, todayStr };', ctx));
  const A = ctx.__app;
  assert.strictEqual(A.s.tab, 'nursery', '#nursery で育苗タブが開く');
  const today = A.todayStr(), yr = parseInt(today.substring(0, 4), 10);
  const N2 = ctx.Nursery;
  // 10日前が植付日のキャベツ（定植が遅れている）、20日後に植えるトマト（播種は40日前＝遅れ）
  A.s.planYear = yr;
  A.s.plans = [
    { id: 'c1', ridgeId: 'F1R1', cropName: 'キャベツ', cropFamily: 'アブラナ科', from: 0, to: 100, startMonth: today.substring(0, 7), endMonth: today.substring(0, 7), notes: '', plantDate: N2.addDays(today, -10), method: 'seedling', nurseryPlace: 'carport' },
    { id: 't1', ridgeId: 'F1R2', cropName: 'トマト', cropFamily: 'ナス科', from: 0, to: 100, startMonth: today.substring(0, 7), endMonth: today.substring(0, 7), notes: '', plantDate: N2.addDays(today, 5), method: 'direct' }
  ];
  let view = A.renderNurseryPlan(yr);
  assert.ok(view.includes('予定日を過ぎた作業（2件）'), '遅れている作業を上に出す（キャベツの播種と定植）');
  assert.ok(view.includes('✓ 植えた') && view.includes('✓ 済') && view.includes('✓ まいた'), '済・植えた・まいたのボタン');
  A.nurseryMark('c1', 'sow');
  assert.strictEqual(A.s.plans[0].nurseryDone.sow, today);
  view = A.renderNurseryPlan(yr);
  assert.ok(view.includes('予定日を過ぎた作業（1件）') && view.includes('済を取消'), '済にした作業は遅れから外れる');
  assert.ok(/日遅れ/.test(view), '予定とのずれを出す');
  A.nurseryMark('c1', 'bogus');
  assert.ok(!('bogus' in A.s.plans[0].nurseryDone), '知らない作業は印を付けない');
  A.nurseryUnmark('c1', 'sow');
  assert.ok(!('nurseryDone' in A.s.plans[0]), '印を全部外すと項目ごと消す');
  // 育苗タブの「編集」→ 作付け計画で保存 → 育苗タブへ戻る
  A.s.tab = 'nursery';
  A.nurseryEditPlan('c1');
  assert.strictEqual(A.s.tab, 'plan'); assert.ok(A.s.showPlanForm);
  A.s.planForm.count = 12;
  A.savePlan();
  assert.strictEqual(A.s.tab, 'nursery', '保存したら育苗タブへ戻る');
  assert.strictEqual(A.s.plans.find(p => p.id === 'c1').count, 12);
  A.s.tab = 'nursery'; A.nurseryEditPlan('c1'); A.cancelPlanForm();
  assert.strictEqual(A.s.tab, 'nursery', 'キャンセルでも戻る');
  // 作付け計画から開いた編集は戻らない
  A.s.tab = 'plan'; A.nurseryEditPlan('c1'); A.savePlan();
  assert.strictEqual(A.s.tab, 'plan');
  // 済の印は保存前の掃除を通っても残る
  A.nurseryMark('t1', 'sow');
  A.s.tab = 'nursery'; A.nurseryEditPlan('t1'); A.savePlan();
  assert.strictEqual(A.s.plans.find(p => p.id === 't1').nurseryDone.sow, today);
  vm.runInContext("authLoading = false; currentUser = { uid: 'test', displayName: 'テスト' };", ctx);
  A.s.tab = 'nursery'; A.render();
  assert.ok(app.innerHTML.includes('🌱 育苗') && app.innerHTML.includes('植え付けの年'), '育苗タブを画面全体として組み立てられる');
  assert.ok(app.innerHTML.includes('霜の平年日'), '霜の平年日の案内');
  // 計画フォームの種袋の時期の欄と、外れたときの注意
  A.s.tab = 'plan'; A.nurseryEditPlan('c1');
  Object.assign(A.s.planForm, { sowFrom: '01-1', sowTo: '01-1' });
  A.render();
  assert.ok(app.innerHTML.includes('種袋のまき時') && app.innerHTML.includes('種袋の植え時'), '種袋の時期の欄');
  A.savePlan();
  const c1 = A.s.plans.find(p => p.id === 'c1');
  assert.strictEqual(c1.sowFrom, '01-1');
  A.s.tab = 'nursery'; A.render();
  const c1sow = N2.planTasks(c1).tasks.find(x => x.kind === 'sow').date;
  if (c1sow.substring(5, 7) !== '01' || parseInt(c1sow.substring(8), 10) > 10) assert.ok(app.innerHTML.includes('種袋のまき時（1月上旬〜1月上旬）から外れています'), '外れた注意が育苗タブに出る');
});

if (fail) { console.log(fail + ' 件の誤り'); process.exit(1); }
console.log('すべて通りました');
