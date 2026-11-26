// 農園の相談を始める前の「今の状況」まとめ（読むだけ。何も書き換えない）
//   node tools/farm-status.js [拠点フォルダ] [基準日 YYYY-MM-DD]
// 拠点フォルダ（既定：このファイルの1つ上 = 農園アプリ）の
//   指示書\  現場の記録\  作付け\（無ければ直下の farm-plantings-*.json）  相談メモ\
// を読み、積み残し・現場の記録・農薬未記入・作付けの鮮度・前回の相談メモを表示する。
const fs = require("fs"), path = require("path");
const base = path.resolve(process.argv[2] || path.join(__dirname, ".."));
const C = require(path.join(base, "field", "core.js"));
const today = /^\d{4}-\d{2}-\d{2}$/.test(process.argv[3] || "") ? process.argv[3] : C.todayStr();

function list(dir, re) {
  const d = path.join(base, dir);
  if (!fs.existsSync(d)) return [];
  return fs.readdirSync(d).filter(f => re.test(f)).map(f => {
    const p = path.join(d, f);
    return { name: f, path: p, mtime: fs.statSync(p).mtimeMs };
  }).sort((a, b) => a.mtime - b.mtime);   // 古い→新しい
}
function readJson(p) { try { return JSON.parse(fs.readFileSync(p, "utf8")); } catch (e) { return null; } }
const out = [];
const h = s => out.push("\n■ " + s);
const p = s => out.push(s);

out.push(`農園の状況（基準日 ${today}）  拠点：${base}`);

// ---- 指示書 ----
// 作業指示書_YYYYMMDD.json（年つき・推奨）と、以前の 作業指示書_MMDD.json の両方を読む
const insts = list("指示書", /^作業指示書_.*\.json$/i);
const lastInstFile = insts[insts.length - 1];
const inst = lastInstFile ? C.parseInstruction(readJson(lastInstFile.path)) : null;
h("前回の作業指示書");
// 指示書の日付：id が YYYY-MM-DD ならそれ、なければファイルの更新日時。30日より古ければ「前回」として扱わない
const instDate = inst ? (/^\d{4}-\d{2}-\d{2}/.test(inst.id) ? inst.id.slice(0, 10) : new Date(lastInstFile.mtime).toLocaleDateString("sv-SE")) : "";
const instAge = inst ? Math.floor((new Date(today) - new Date(instDate)) / 86400000) : 0;
const instOld = inst && instAge > 30;
if (!inst) p(lastInstFile ? `${lastInstFile.name}：読めませんでした` : "指示書\\ にファイルがありません");
else p(`${lastInstFile.name}「${inst.title}」（id: ${inst.id}、${inst.sections.reduce((a, s) => a + s.items.length, 0)} 項目・${instDate}・${instAge} 日前）` +
  (instOld ? "\n  ★30日より古いので「前回」としては扱わない（下の積み残しは参考）" : ""));

// ---- 現場の記録（タブレットの書き出し） ----
const fieldFiles = list("現場の記録", /\.json$/i);
const results = {};          // 指示書id → 項目id → {status, at, file}
const entries = {};          // 記録id → entry（後のファイルで上書き）
fieldFiles.forEach(f => {
  const d = readJson(f.path);
  if (!d || d.app !== "farm-journal") return;
  Object.values(d.journal || {}).forEach(m => Object.entries(m || {}).forEach(([id, e]) => { entries[id] = e; }));
  // instructionResults は1つの指示書（以前の形）か、複数の指示書の配列
  const rs = Array.isArray(d.instructionResults) ? d.instructionResults : (d.instructionResults ? [d.instructionResults] : []);
  rs.forEach(r => {
    if (!r || !r.id || !Array.isArray(r.items)) return;
    results[r.id] = results[r.id] || {};
    r.items.forEach(it => {
      // 未着手(todo)は、前のファイルの結果を消さない
      if (it.status === "todo" && results[r.id][it.id]) return;
      results[r.id][it.id] = { status: it.status, at: it.at, file: f.name };
    });
  });
});

h(instOld ? "前回の指示書の結果（古い指示書なので参考）" : "前回の指示書の結果（積み残し）");
if (!inst) p("（指示書がないので省略）");
else {
  const res = results[inst.id] || {};
  if (!Object.keys(res).length) p("現場の記録に、この指示書の結果がありません（タブレットの「送るファイルを作る」→ 現場の記録\\ に置く）");
  const label = { done: "終わった", part: "途中まで", skip: "やめた", todo: "手つかず" };
  const left = [];
  inst.sections.forEach(s => s.items.forEach(it => {
    const st = (res[it.id] || {}).status || "todo";
    if (st !== "done") left.push(`  - ${label[st] || st}：${it.label ? it.label + " " : ""}${it.title}${it.where ? "（" + it.where + "）" : ""}`);
  }));
  const done = inst.sections.reduce((a, s) => a + s.items.filter(it => (res[it.id] || {}).status === "done").length, 0);
  p(`終わった ${done} 件／残り ${left.length} 件`);
  left.forEach(x => p(x));
}

h("現場の記録ファイル");
if (!fieldFiles.length) p("現場の記録\\ にファイルがありません");
else {
  p(`${fieldFiles.length} ファイル（最新：${fieldFiles[fieldFiles.length - 1].name}）・記録 ${Object.keys(entries).length} 件`);
  const recent = Object.entries(entries).sort((a, b) => (b[1].date || "").localeCompare(a[1].date || "")).slice(0, 8);
  recent.forEach(([id, e]) => p(`  - ${e.date}　${e.title}`));
}

h("農薬管理へ未記入の防除（現場の記録ファイル上）");
const spray = Object.values(entries).filter(e => String(e.body || "").includes(C.SPRAY_TODO));
p(spray.length ? `${spray.length} 件（日誌側で印を消していれば記入済み。日誌の一覧の上の表示で確認）` : "なし");
spray.forEach(e => p(`  - ${e.date}　${e.title}`));

// ---- 作付け ----
h("作付け（作物名の元）");
let pf = list("作付け", /^farm-plantings-.*\.json$/i);
let where = "作付け\\";
if (!pf.length) { pf = fs.readdirSync(base).filter(f => /^farm-plantings-.*\.json$/i.test(f)).map(f => ({ name: f, path: path.join(base, f), mtime: fs.statSync(path.join(base, f)).mtimeMs })).sort((a, b) => a.mtime - b.mtime); where = "拠点の直下の "; }
const lastPf = pf[pf.length - 1];
const pobj = lastPf ? readJson(lastPf.path) : null;
const plantings = pobj ? C.parsePlantings(pobj) : null;
if (!plantings) p("作付けファイルがありません（農園アプリ →「データ管理」→「エクスポート」→ 作付け\\ に置く）");
else {
  const asof = C.plantingsAsOf(pobj) || "日付不明";
  const age = asof === "日付不明" ? Infinity : Math.floor((new Date(today) - new Date(asof)) / 86400000);
  p(`${where}${lastPf.name}（${asof} 時点${age === Infinity ? "" : "・" + age + " 日前"}）${age > 30 ? "　★古いので、新しく書き出してもらう" : ""}`);
  C.FIELDS.forEach(f => {
    const row = [];
    for (let no = 1; no <= 6; no++) {
      const id = f.id + "R" + (7 - no);
      const c = C.cropsOn(plantings, id, today).map(C.shortCrop).filter((x, i, a) => a.indexOf(x) === i);
      row.push(`畝${no}:${c.length ? c.join("・") : "空き"}`);
    }
    p(`  ${f.short}　${row.join("　")}`);
  });

  // 収穫予定日を過ぎて「栽培中」のまま → 本体で状態を更新してもらう
  const bedName = id => (id[1] === "1" ? "北畝" : "南畝") + (7 - Number(id[3]));
  const overdue = plantings.filter(x => C.isOverdue(x, today));
  // 収穫予定日が空のまま「栽培中」で、植えてから6か月以上（共通の決まり farm-common.js の isLongNoHarvest）
  const FC = require(path.join(base, "farm-common.js"));
  const noHarvest = plantings.filter(x => FC.isLongNoHarvest(x, today, 6));
  if (noHarvest.length) {
    h("収穫予定日が空のまま「栽培中」の作付け（植えて6か月以上）");
    noHarvest.forEach(x => p(`  - ${bedName(x.ridgeId)} ${x.cropName}（${x.from}-${x.to}%・${x.plantDate}植付）：続いているなら収穫予定日を入れる／終わったなら収穫済に`));
  }
  if (overdue.length) {
    h("状態の更新が必要な作付け（収穫予定日を過ぎて「栽培中」のまま）");
    overdue.forEach(x => {
      const shown = C.activeList(plantings, x.ridgeId, today).indexOf(x) >= 0;
      p(`  - ${bedName(x.ridgeId)} ${x.cropName}（${x.from}-${x.to}%・予定 ${x.harvestDate}）：` +
        (shown ? "まだ植わっている扱い。続いているなら収穫予定日を延ばす／終わったなら収穫済に"
               : "同じ場所に後から別の作物 → 終わった扱い。本体で収穫済（または失敗）に"));
    });
  }
}

// ---- 相談メモ ----
h("前回の相談メモ");
const memos = list("相談メモ", /^\d{4}-\d{2}-\d{2}.*\.md$/).sort((a, b) => a.name.localeCompare(b.name));
if (!memos.length) p("まだありません");
else {
  const m = memos[memos.length - 1];
  p(`${m.name}（全 ${memos.length} 件）`);
  fs.readFileSync(m.path, "utf8").split(/\r?\n/).slice(0, 40).forEach(l => p("  " + l));
}
const readme = path.join(base, "相談メモ", "README.md");
if (fs.existsSync(readme)) {
  const s = fs.readFileSync(readme, "utf8").match(/天気を調べる地点：(.*)/);
  h("設定");
  p("天気の地点：" + (s ? s[1].trim() : "未設定"));
}

console.log(out.join("\n"));
