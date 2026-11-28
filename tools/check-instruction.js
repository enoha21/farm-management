// 作業指示書 JSON の点検（読むだけ）
//   node tools/check-instruction.js 指示書/作業指示書_MMDD.json
// 畝ID・作業名・単位の誤りなど、タブレットで捨てられてしまう項目を知らせる。誤りがあれば終了コード1。
const fs = require("fs"), path = require("path");
const C = require(path.join(__dirname, "..", "field", "core.js"));
const file = process.argv[2];
if (!file) { console.error("使い方：node tools/check-instruction.js <ファイル>"); process.exit(2); }

let raw;
try { raw = JSON.parse(fs.readFileSync(file, "utf8")); }
catch (e) { console.error("NG  JSON として読めません：" + e.message); process.exit(1); }

const errs = [], warns = [];
if (raw.app !== "farm-instruction") errs.push('app が "farm-instruction" ではありません');
if (raw.version !== 1) warns.push("version が 1 ではありません");
if (!raw.id) warns.push("id がありません（タイトルを id の代わりに使います）");
const inst = C.parseInstruction(raw);
if (!inst) errs.push("項目が1つも読めません");

const ids = {};
(raw.sections || []).forEach((s, si) => (s.items || []).forEach((it, ii) => {
  const where = `${s.name || "区分" + (si + 1)} / ${it.label || ""} ${it.title || "(題名なし)"}`;
  if (!it.title) errs.push(`${where}：title がありません（この項目は捨てられます）`);
  if (!it.id) warns.push(`${where}：id がありません`);
  else if (ids[it.id]) errs.push(`${where}：id「${it.id}」が重なっています`);
  ids[it.id] = 1;
  (it.beds || []).forEach(b => { if (!/^F[12]R[1-6]$/.test(b)) errs.push(`${where}：畝ID「${b}」は使えません（F1R1〜F2R6）`); });
  (it.tags || []).forEach(t => { if (C.TAGS.indexOf(t) < 0) errs.push(`${where}：作業「${t}」は日誌の作業にありません（${C.TAGS.join("・")}）`); });
  if (it.qty != null && it.qty !== "") {
    if (!(Number(it.qty) >= 0)) errs.push(`${where}：qty が数字ではありません`);
    if (C.UNITS.indexOf(it.unit) < 0) errs.push(`${where}：単位「${it.unit || ""}」は使えません（${C.UNITS.join("・")}）`);
    if ((it.tags || []).length > 1 && (it.tags || []).indexOf(it.qtyFor) < 0) warns.push(`${where}：作業が複数なのに qtyFor がありません（最初の作業の数量として扱います）`);
  }
  if (!(it.beds || []).length || !(it.tags || []).length) warns.push(`${where}：畝か作業が空 →「終わった」で入力画面に回ります`);
  // 畝内の範囲 ranges：{ 畝ID: [[from,to],…] }（％、0〜100、from<to、beds にある畝だけ）
  if (it.ranges != null) {
    if (typeof it.ranges !== "object" || Array.isArray(it.ranges)) errs.push(`${where}：ranges は { "畝ID": [[始まり,終わり]] } の形で書く`);
    else Object.keys(it.ranges).forEach(b => {
      if ((it.beds || []).indexOf(b) < 0) errs.push(`${where}：ranges の畝「${b}」が beds にありません`);
      (Array.isArray(it.ranges[b]) ? it.ranges[b] : [null]).forEach(r => {
        if (!Array.isArray(r) || !(Number(r[0]) >= 0 && Number(r[1]) <= 100 && Number(r[0]) < Number(r[1])))
          errs.push(`${where}：範囲 ${JSON.stringify(r)} は 0〜100 で「始まり < 終わり」にする`);
      });
    });
  }
  const kindItem = (it.tags || []).includes("定植") || (it.tags || []).includes("播種");
  if (kindItem && !it.cropName) warns.push(`${where}：定植・播種なのに cropName（作物名）がない → 現場で入力が必要`);
  if (kindItem && (it.beds || []).length && !(it.ranges && Object.keys(it.ranges).length))
    warns.push(`${where}：定植・播種なのに ranges（畝内の範囲）がない → 畝全体として出る（現場で確かめて直す）`);
  if ((it.tags || []).includes("防除")) warns.push(`${where}：防除。希釈倍率などは農薬登録情報で確かめた値だけを書くこと`);
}));

if (inst) {
  const n = inst.sections.reduce((a, s) => a + s.items.length, 0);
  console.log(`「${inst.title}」 id:${inst.id}　区分 ${inst.sections.length}・項目 ${n}・持ち物 ${inst.bring.reduce((a, g) => a + g.items.length, 0)}`);
  inst.sections.forEach(s => s.items.forEach(it => {
    console.log(`  ${it.label || "-"}　${it.title}　→ ${it.beds.length ? it.beds.map(C.bedShort).join("・") : "畝は現場で選ぶ"}／${it.tags.join("・") || "作業は現場で選ぶ"}${it.qty !== "" ? "／" + it.qty + it.unit : ""}`);
  }));
}
warns.forEach(w => console.log("注意  " + w));
errs.forEach(e => console.log("NG    " + e));
console.log(errs.length ? `\n誤り ${errs.length} 件。直してください。` : "\n誤りなし。印刷：field\\print.html／タブレット：入口ページの「指示書を選ぶ」→「作る」で作ったファイルを USB で Download へ");
process.exit(errs.length ? 1 : 0);
