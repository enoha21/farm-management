#!/usr/bin/env node
// まき時・植え時の下書き係（Gemini）。品種名と作物名だけを agy に送る。
// 使い方: node tools/gemini-sowing-draft.js "トマト" "桃太郎"
// 結果は 下書き/まき時_作物_品種.json に保存するだけ（Firebase・公開画面には書かない）。
// 旬の表し方は nursery.js と同じ：'03-1'＝3月上旬、'03-2'＝中旬、'03-3'＝下旬。
// 下書きなので、必ず人が種袋で確かめてから計画に入れる。
const { execFileSync } = require('child_process');
const fs = require('fs'), path = require('path'), os = require('os');

const crop = (process.argv[2] || '').trim(), variety = (process.argv[3] || '').trim();
if (!crop || !variety) { console.error('使い方: node tools/gemini-sowing-draft.js "作物名" "品種名"'); process.exit(2); }
// 送るのは作物名と品種名だけ。長すぎる・記号が多いものは送らない
const OK = /^[0-9A-Za-z぀-ヿ㐀-鿿ー・（）() 　\-]{1,30}$/;
if (!OK.test(crop) || !OK.test(variety)) { console.error('作物名か品種名に使えない文字・長すぎる文字があります。送りません。'); process.exit(2); }

const prompt = '日本の中間地（関東以西の平地）の一般的な露地・家庭菜園での栽培について、'
  + '作物「' + crop + '」の品種「' + variety + '」のまき時と植え時を答えてください。'
  + '答えは次の形のJSONだけを1つ返し、ほかの文字は書かないでください。'
  + '{"sowFrom":"MM-J","sowTo":"MM-J","plantFrom":"MM-J","plantTo":"MM-J","note":"短い補足"} '
  + 'MMは月（01〜12）、Jは旬（1=上旬、2=中旬、3=下旬）。直まきで植え替えがない作物は plantFrom と plantTo を空文字にしてください。'
  + '確信が持てないときは note にそう書いてください。';

// 作業場所は空の ~/gemini-box（畑のファイルは見えない場所）
const box = path.join(os.homedir(), 'gemini-box');
let out;
try { out = execFileSync('agy', ['-p', prompt, '--mode', 'plan', '--print-timeout', '5m'], { cwd: box, encoding: 'utf8', timeout: 330000 }); }
catch (e) { console.error('Geminiから答えが得られませんでした：' + (e.message || '').split('\n')[0]); process.exit(1); }

// 答えはただのデータとして扱い、形を確かめる
const m = out.match(/\{[\s\S]*\}/);
let j; try { j = JSON.parse(m ? m[0] : ''); } catch (e) { console.error('答えの形が読めませんでした。\n' + out.slice(0, 300)); process.exit(1); }
const XUN = /^(0[1-9]|1[0-2])-[123]$/;
const bad = ['sowFrom', 'sowTo'].filter(k => !XUN.test(j[k] || ''))
  .concat(['plantFrom', 'plantTo'].filter(k => j[k] !== '' && !XUN.test(j[k] || '')));
if (bad.length) { console.error('旬の形が正しくありません：' + bad.join('、')); process.exit(1); }
const draft = { crop, variety, sowFrom: j.sowFrom, sowTo: j.sowTo, plantFrom: j.plantFrom || '', plantTo: j.plantTo || '',
  note: String(j.note || '').slice(0, 200), source: 'Gemini下書き（未確認）', made: new Date().toISOString().slice(0, 10) };

const dir = path.join(__dirname, '..', '下書き'); fs.mkdirSync(dir, { recursive: true });
const safe = s => s.replace(/[^0-9A-Za-z぀-ヿ㐀-鿿ー]/g, '');
const file = path.join(dir, 'まき時_' + safe(crop) + '_' + safe(variety) + '.json');
fs.writeFileSync(file, JSON.stringify(draft, null, 2) + '\n');
const J = ['', '上旬', '中旬', '下旬'], lab = v => v ? Number(v.slice(0, 2)) + '月' + J[Number(v[3])] : '（なし）';
console.log('【下書き・未確認】' + crop + '「' + variety + '」');
console.log('まき時：' + lab(draft.sowFrom) + '〜' + lab(draft.sowTo));
console.log('植え時：' + (draft.plantFrom ? lab(draft.plantFrom) + '〜' + lab(draft.plantTo) : '（直まき・なし）'));
if (draft.note) console.log('補足：' + draft.note);
console.log('保存：' + file + '\n種袋で確かめてから計画に入れてください。');
