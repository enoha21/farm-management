# 農場管理アプリ — Claude Code 引き継ぎドキュメント

## プロジェクト概要

バニラJS + Tailwind CSS（CDN）のシングルファイル HTML 農場管理アプリ。
Firebase（Google認証 + Realtime Database）でクラウド同期し、localStorage をローカルバックアップとして併用する。
GitHub Pages で公開中: https://enoha21.github.io/farm-management/farm-management-complete.html

**メインファイル**: `farm-management-complete.html`（約2,150行）

**リポジトリ**: https://github.com/enoha21/farm-management （公開リポジトリ。
`.gitignore` で家計簿xlsx・エクスポートJSON・作業ドキュメント等を除外している。
**個人情報を含むファイルを追跡対象に追加しないこと**）

---

## アーキテクチャ

### 基本方針
- `appState` オブジェクトで全状態管理
- `render()` 関数が DOM を毎回全再構築（仮想DOMなし）
- テンプレートリテラル（`` ` ` ``）を `html +=` ブロック内で使用
- 独立したレンダー関数（`renderCropSegments`, `renderPlanMap`, `renderPlanGantt`, `renderSuggestTab`, `renderMonthlyOverview`）内では文字列連結を使用（テンプレートリテラルのネスト問題を回避）

### 認証・データ保存の流れ

```
起動 → 認証確認画面 → Googleログイン
  → loadDataFromFirebase():
      1. localStorage を即時表示（loadFromLocal）
      2. Firebase users/{uid}/farmData を取得して上書き
      3. 取得成功時に cloudLoaded = true（これまでクラウド保存は禁止）
      4. ensureDailyBackup() でその日最初の状態を世代バックアップ
編集操作 → autoSave():
      1. localStorage に常に保存
      2. cloudLoaded が true の場合のみ users/{uid}/farmData を set()
```

**他の端末との食い違い防止**（2026-11-27 追加・削除しないこと）:
- 読み込み時に farmData の `lastUpdated` を `cloudStamp` に覚え、`autoSave()` は保存直前にクラウドの lastUpdated と比べる。
  違えば書かずに `handleSaveConflict()`（知らせる・画面の内容を localStorage `farmAppData_conflict_時刻` に控える・読み直す）
- 保存は `_saveChain` で1つずつ順番に行う（自分の続けての保存を取り違えない）。画面に戻ったとき（visibilitychange）も確かめて読み直す

**端末内の未送信の変更**（2026-11-29 追加・削除しないこと）:
- localStorage `farmAppData` は `{plantings, plans, uid, baseStamp, dirty}`。`writeLocal(dirty, base)` で書く
  - autoSave は必ず dirty:true で書き、クラウド保存が成功し後続の変更がなければ dirty:false・baseStamp=新しい lastUpdated
  - 読み込み時、dirty なら：クラウドの lastUpdated === baseStamp → 端末の内容を残してクラウドへ送る／違う → 控え（farmAppData_conflict_）＋知らせてクラウドを使う
  - 以前は「読み込み中に操作した変更」「保存に失敗した変更」が読み込み完了で黙って消えていた（再監査 2026-11-29 重大1）
  - uid が今のアカウントと違う端末データは使わない（uid の無い古い形はそのまま使う）
- `sanitizeRecords()`：区間 from/to が数でない・範囲外なら 0/100 に直す（読み込み時・取り込み時）。
  NaN が1件でもあるとクラウドが保存を断り、以後の変更が全部届かなくなっていた（重大2。計画の区間を空欄で保存すると起きた）
- 収穫済は確認画面（`appState.harvestDialog`：収穫日＝今日/予定日/選ぶ＋一言メモ）、失敗は confirm。
  変えたあと10秒「元に戻す」（`showUndo`/`doUndo`、変える前の1件を戻す）。描画は `renderOverlays()`（render の最後）
- 表示に出す利用者の文字（作物名・品種・メモ・科・警告文）は `escHtml`（title 属性は `cropTip`）を通す

**流れの手間を減らす（2026-11-29 再監査C）**:
- 防除の印：日誌の印つき記録・日誌上部の件数・入口の「農薬の記入」から `pesticide.html#j=月/記録の番号` を開く。
  農薬管理は散布日・畝を入れた状態で開き（`openFromJournal`）、散布を記録すると日誌本文の印を `【農薬管理に記入済み】` に
  書き換える（`clearJournalMark`：transaction で本文だけ・saved を新しくしてタブレットのファイルを読み直しても印が戻らない）。
  除草剤など記入しないものは「記入せずに印だけ外す」。散布記録には `journal:{ym,id}` を残す
- 日誌の上部に「タブレットの記録を取り込む」（importData と同じ。結果は上にも出す）
- 本体を `#input` で開いたら、最初の読み込みのあと一度だけ「日誌から探す」を自動で行う（`_autoImportDone`）
- field/print.html：項目の作物名・品種と、畝の一部のときの範囲（北端からのメートル）を印刷する
- field/index.html：指示書の項目から開いた記録は、保存したら指示書の画面へ戻る

**重要な保護機構**（削除・変更しないこと）:
- `cloudLoaded` フラグ: クラウド読込完了前の保存はローカルのみ。
  新端末（ローカル空）でログイン直後に操作しても空データでクラウドを上書きしない。
  読込失敗時・アカウント切替時は false に戻る。
- `ensureDailyBackup()`: 1日1回、`users/{uid}/backups/{YYYY-MM-DD}` に
  その日最初のデータを退避（transaction で同日上書きなし・深いコピーで退避）。
  `BACKUP_KEEP_DAYS`（30日）より古い世代は自動削除。
- `todayStr()`: 端末タイムゾーン基準の "YYYY-MM-DD"。
  **日付初期値に `toISOString().split('T')[0]` を使わないこと**（UTC基準のため
  日本では朝9時まで前日になるバグの原因。過去に全箇所を todayStr() へ置換済み）。
- Firebase セキュリティルールはコンソール側で「本人のuidのみ読み書き可」に設定済み。

### データ構造

```javascript
// 圃場定義（固定2圃場）
const FIELDS = [
  {id:1, name:"北側", loc:"圃場1"},   // 2026-11-29：呼び方を「北側 畝1」に統一したので name と loc を入れ替えた
  {id:2, name:"南側", loc:"圃場2"},
];

// 畝定義（各圃場6畝）。物理的な畝の位置とidの番号は逆（F1R6/F2R6が物理1番畝）。
// RIDGES配列の並び順＝縦一覧（入力/履歴/ガント等）の表示順。1番畝を先頭にするため
// 配列をR6→R1の順に並べ、noを1〜6で割り当てている（idそのものは変更しない）。
// 東西に横並びのマップ（圃場マップ・作付け計画の月別マップ等）は、1番畝が物理的に
// 東側にあるため、配列順をそのまま使うと西/東が逆になる。そのため横並びマップ専用の
// ridgesWestToEast(fieldId) で並びを反転して使う（西→東の描画順に変換）
const RIDGES = [ {id:"F1R6",field:1,no:1}, ... {id:"F1R1",field:1,no:6}, {id:"F2R6",field:2,no:1}, ... {id:"F2R1",field:2,no:6} ];

// 作物科目データベース（輪作年数・色・表記ゆれ含む作物名リスト）
const CROP_FAMILIES = { "ナス科": {minYears:3, color:"#dc2626", crops:[...]}, ... };
```

```javascript
// plantings（作付け実績）1件
{
  id: "p" + Date.now(),
  ridgeId: "F1R1",
  cropName: "トマト",
  cropFamily: "ナス科",
  variety: "桃太郎",      // 品種（任意）
  count: "20",            // 株数（任意）
  from: 0, to: 60,        // 畝内区間 %（北=0, 南=100）
  plantDate: "2026-04-01",
  harvestDate: "2026-07-31",
  year: 2026,             // ※植付日から自動算出（手入力不可）
  season: "春夏",
  status: "active",       // 'planned' | 'active' | 'completed' | 'failed'
  notes: ""
}

// plans（作付け計画）1件
{
  id: "pl" + Date.now(),
  ridgeId: "F1R1", cropName: "キャベツ", cropFamily: "アブラナ科",
  from: 0, to: 100,
  startMonth: "2026-09",  // YYYY-MM
  endMonth: "2026-11",
  notes: "",
  // 以下は任意（育苗段取り、2026-12-08）。空・数でない値は保存前に項目ごと外す（Nursery.cleanPlanFields）
  plantDate: "2026-09-10", // 植付日
  method: "seedling",      // 'seedling'（苗）|'direct'（直まき）|'tuber'（種いも）。空ならジャガイモは種いもとみなす
  count: 20,               // 株数
  nurseryDays: 30,         // 育苗日数（空＝作物表の値）
  nurseryPlace: "house",   // 'system'|'house'|'carport'（空＝自動）
  trays: 1,                // 育苗場所をトレー何枚分使うか（空＝1。ポットもこれで数える）
  container: "pot",        // 'tray'（セルトレイ）|'pot'（ポリポット）|'tray-pot'（トレーにまいて鉢上げ）。空＝tray
  pots: 12,                // ポット数（ポットのとき）
  warmDays: 28,            // 種いもの温蔵日数（空＝温蔵しない）
  sowFrom: "08-1", sowTo: "09-2",   // 種袋のまき時（旬：MM-1上旬/2中旬/3下旬。2つそろわないと保存前に外す、2026-12-09）
  plantFrom: "09-1", plantTo: "10-1", // 種袋の植え時（同じ）
  nurseryDone: { sow: "2026-08-12" } // 済ませた日（2026-12-09）。キーは Nursery.TASK_KINDS（warm/light/cut/sow/plant）、値は日付だけ。空なら項目ごと外す
}
```

### appState の主要フィールド

```javascript
{
  tab: 'map',        // 'map'|'input'|'history'|'warnings'|'plan'|'guide'|'data'
  plantings: [], plans: [],
  showForm, editId, form: {...},          // 実績入力フォーム
  planYear, showPlanForm, planEditId, planForm: {...},
  planView: 'gantt', // 'monthly'|'gantt'|'map'|'list'
  planMapMonth,      // 0=全期間, 1〜12=月フィルター
  planListSort,      // 'ridge'|'time'
  historyYear,       // 0=全年
}
```

---

## タブ構成

| tab値 | 表示名 | 内容 |
|-------|--------|------|
| `map` | 圃場マップ | 畝ごとの栽培中作物。スマホ（幅640px未満）は横バー表示、PCは縦型マップ。畝ごとの「🔍 細かく」で5％（45cm）×20段の拡大（`openZoom`/`renderZoom`、2026-12-17） |
| `input` | 作付け入力 | 登録フォーム（作物名datalist・年度自動・区間/NaN検証付き）＋圃場・畝別一覧 |
| `history` | 作付け履歴 | 全履歴、年フィルター、畝別テーブル（作物の隣に品種の列。空は「—」、2026-12-08）、編集・削除 |
| `warnings` | 連作警告 | 連作障害の警告一覧と推奨対策 |
| `nursery` | 🌱 育苗 | 植付日から逆算した、まく日・植える日・種いもの段取り。済の印、予定日を過ぎた作業（60日以内）、場所の取り合い、印刷（2026-12-09） |
| `plan` | 作付け計画 | 年間マップ／ガント／月別マップ／一覧の4ビュー（育苗は専用タブへ移した。古い planView 'nursery' の分岐は残っているが入口ボタンは無い）。「🌱 実績へ」変換 |
| `guide` | 輪作ガイド | 科目別輪作基準・畝別作付け履歴（札に作物名と品種） |
| `data` | データ管理 | JSONエクスポート／インポート（マージ）、最終バックアップ日表示、統計 |

---

## 主要関数

- `render()` — 全DOM再構築。`#app` に innerHTML で反映
- `ridgesWestToEast(fieldId)` — 横並びマップ用に畝を西→東の物理順で取得（RIDGES配列順とは逆）
- `autoSave()` / `loadDataFromFirebase()` / `loadFromLocal()` — 保存・読込（上記の流れ参照）
- `ensureDailyBackup(data)` — 世代バックアップ（1日1回・30日保持）
- `todayStr()` — ローカルタイムゾーンの YYYY-MM-DD
- `saveData()` — 実績保存。検証：作物名・植付日必須、from<to、NaN補正、
  year=植付日の年を自動設定、科目「その他」は confirm で確認
- `savePlan()` / `deletePlan()` / `convertPlanToPlanting()` — 計画のCRUDと実績変換
- `calculateWarnings()` — 実績間の連作警告（同畝・同科目・輪作年数未満）
- `checkPlanRotation(plan)` — 計画の連作チェック（実績・他計画との重複）
- `editPlanting(id)` — 入力タブへ切り替えて編集フォームまでスクロール
- `markCompleted(id)` / `markFailed(id)` — 作付けステータスを収穫済／失敗に変更
- `exportJSON()` — showSaveFilePicker 対応＋ダウンロードフォールバック。
  成功時 `markExported()` で日時記録 → データ管理タブに「最終バックアップ：○日前」
  表示（`getLastExportInfo()`、30日超で警告）
- `importJSON()` — id重複スキップのマージ方式

---

## CSS クラス

```css
.label / .input          /* フォーム部品 */
.btn / .btn-green / .btn-blue / .btn-gray
.warning-critical / .warning-alert
.no-print / .print-only  /* 印刷制御 */
```

---

## 既知の仕様・注意点

1. **作物名入力（実績フォーム）で render() は onchange で呼ぶ**: `oninput` はカーソルが飛ぶ
2. **テンプレートリテラルのネスト禁止**: 独立レンダー関数内は文字列連結
3. **JS構文チェック（編集後必ず実行）**:
   ```bash
   node -e "const fs=require('fs'),html=fs.readFileSync('farm-management-complete.html','utf8'),m=html.match(/<script>([\s\S]*?)<\/script>/);try{new Function(m[1]);console.log('OK')}catch(e){console.error(e.message)}"
   ```
4. **CROP_FAMILIES の参照は必ずガード**: `(CROP_FAMILIES[fam]&&CROP_FAMILIES[fam].color)||'#999'`
   の形にする。直接 `.color` を参照すると辞書外の科目名1件で白画面になる（修正済みバグ）
5. **resize リスナーは横幅変化時のみ再描画**: スマホのキーボード開閉（縦幅のみ変化）で
   再描画すると入力中の内容が消えるため。この条件を外さないこと
6. **起動時の render() は DOMContentLoaded の1回のみ**（末尾の直接呼び出しは削除済み）
7. **輪作警告**（2026-11 に変更）: 同じ畝・同じ科で、**場所（区間）が重なるか間が ROTATION_MARGIN=5% 以内**、かつ
   前作が畝を使い終えた日から次の植付（計画は開始月の1日）まで **minYears×12か月** 未満なら警告（12か月未満は緊急）。
   - 使い終えた日 `rotationEndDate`：収穫済＝収穫日／失敗＝今日までの収穫日、無ければ植付日／栽培中＝収穫予定日、無ければ今日
   - 失敗から2か月以内のまき直しは数えない。並んで育てていたもの（前作の終わりが次の植付より後）は数えない
   - 前作が「栽培中」のままでも、次の植付より前に同じ場所へ植えたものは前作として扱う（使い終えた日＝過ぎた収穫予定日、
     無ければ次の植付日）。植付日の差が2か月未満は数えない（2026-11-27 再監査の重大2）
   - 新規登録（saveData）と取り込み（importRow）では、同じ場所に残る栽培中を `askEndOverlaps` で「収穫済にしますか」と聞く
   - year フィールド（植付日の年）は履歴の年別表示用で、連作の計算には使わない
   - 科「その他」は連作の点検から外れる。`findFamily` は完全一致のあと、品種のかっこ書き・株数を外した名前でも探す。
     読込時（loadFromLocal / loadDataFromFirebase / importJSON）に `normalizeFamilies()` で「その他」の記録を今の作物一覧で付け直す
     （画面の中だけ。次の保存でクラウドへ。世代バックアップには元の data が退避される。その他以外の科は変えない）
   - ヒルガオ科（サツマイモ・空心菜）は何年あけるかを決めていないので未登録（「その他」のまま）
8. **検証方法**: ブラウザを対話的に開かず、Firebase/DOMをモックした Node
   シミュレーションで行う（過去の作業でテストハーネス構築の実績あり）

---

## 育苗段取り（nursery.js）— 2026-12-08

作付け計画の植付日から、播種日・種いも準備の日を逆算して「🌱 育苗」タブ（2026-12-09 に作付け計画のビューから独立）に出す。処理は `nursery.js`（`Nursery`、Node では require）に置き、
本体は `renderNurseryFormFields`（計画フォームの任意欄と段取りの下見）・`renderNurseryPlan`・`printNursery` で表示だけする。
- **作物表 `CROPS` には公式情報で確かめた値だけを入れ、出典 `src` を書く**。確かめられない育苗日数は null にして、計画ごとに入れてもらう（推測で埋めない）
- 苗：播種日＝植付日−育苗日数。低温期の値（daysCold）がある作物は、ふつうの日数でまいたときの播種日が10〜3月ならそちらを使う（播種日が9月下旬にずれることがある）
- 種いも：切る＝植付の4日前（切り口を4日乾かす）、浴光催芽＝その20日前（20〜30日、30日以上は老化）、温蔵（任意・既定28日）はその前
- 育苗の場所と枚数（`PLACES`、ユーザーの設備）：ガレージの育苗システム（加温マット＋LED一体）1枚、簡易ビニールハウス3枚、カーポート下は制限なし。
  自動：11〜4月まき・発芽適温の下限20℃以上→育苗システム、11〜3月まき→簡易ハウス、それ以外→カーポート下。播種〜定植まで使う前提で数え、枚数を超える期間を警告
- 容器（2026-12-09）：セルトレイ／ポリポット／トレー→ポット鉢上げ。場所の取り合いは容器に関係なく「トレー何枚分」（trays）で数える
- findCrop：完全一致→語の終わり（長崎こがねジャガイモ）→語の頭で後ろがカタカナでない（ジャガイモ男爵）。ナスタチウムはナスにしない
- 本体は nursery.js が読めなくても止まらない（`typeof Nursery` で確かめる）。nursery.js を変えたら本体の `?v=` を変える。onclick に計画の id を入れるときは `nurseryJsArg`。植付日を入れると作付け期間が植付の月を含むように広げる（早めの開始月は残す、`nurserySetPlantDate`）。場所の取り合いは全計画で数えて年で絞る（年をまたぐ育苗も比べる）
- 育苗タブ（2026-12-09）：計画の追加・編集は作付け計画タブのフォームを使い、`appState.planReturn={id,tab:'nursery'}` で保存・キャンセル後に育苗タブへ戻す（`planReturnTab`・`cancelPlanForm`。作付け計画タブを離れたら忘れる）
- 済の印：`nurseryMark(planId, kind)` で `plan.nurseryDone[kind]=todayStr()`、`nurseryUnmark` で外す。定植（苗）・播種（直まき）は「植えた」「まいた」で既存の `convertPlanToPlanting`（確認あり・計画は実績へ移る）
- 霜と種袋の時期（2026-12-09）：`FROST`＝気象庁 大分の平年値（終霜3/20〔参考値〕・初霜12/8）。作物表の `frost` は県の晩霜・低温対策の資料で名前が挙がった作物だけ（出典を書く。エダマメ等は未確認で空）。
  霜に弱い作物を畑に出す日（苗は定植日・直まきは播種日。種いもは出さない）が終霜より前か初霜以後なら、作業の `warns` に注意を入れる。
  まき時・植え時は品種で違うので作物表に入れず、計画ごとに種袋の時期を旬で入れる（外れると注意）。のちにミニPCの Gemini 係が品種ごとの下書きを作る予定
- 点検：`node tools/test-nursery.js`（DOM・Firebase をまねて本体の欄・表示・保存、育苗タブ・済の印・編集から戻る・霜と種袋の時期も確かめる）

## 農薬管理ページ（pesticide.html）

- 別ページ。Firebase `users/{uid}/pesticide` に保存（farmData の兄弟ノード。本体の set() で消えない）
  - `owned/{登録番号}`：手持ち　`units/{登録番号}`：ml/g　`purchases/{id}`：購入　`sprays/{id}`：散布
  - 在庫＝購入計−散布の使用量計（展着剤は spreader として散布記録に同梱）
- 適用表は `pesticide-data.json`（FAMIC 農薬登録情報提供システムから取得。ハードコードしない）
  - 更新・追加：`tools/fetch_pesticides.py` の `REG_NOS` を編集して `python tools/fetch_pesticides.py`
  - 作物名は半角カナ・ひらがな混在。照合は `normCrop()`（NFKC＋ひらがな→カタカナ＋別名）
- 散布記録は適用（作物×使用時期×回数）のスナップショットを保存し、対象作付け（plantingId）単位で集計
  - 収穫前日数：「収穫N日前まで」→N、「収穫前日まで」→1（但し書き内も対象）。収穫可能日＝散布日＋N
  - 回数：本剤回数と「○○を含む農薬の総使用回数」（成分ごと）を別々に数える
- 畝番号は本体と同じ対応（`bedNo = 7 - Rの番号`、F1R6＝畝1）

## 入口ページ（index.html）— 2026-11-27

GitHub Pages のいちばん上（…/farm-management/）は入口ページ。ログイン後に farmData・journal・importIgnored と
各世代バックアップの最新1件（backups / journalBackups / pesticideBackups を limitToLast(1)）を**読むだけ**で集めて表示する。
- やること：取り込み待ちの定植・播種（FarmCommon.importCandidates）／農薬管理へ未記入の防除（本文の FarmCommon.SPRAY_TODO）。
  各カードから本体の該当タブ（#input など）や各ページへ。
  「状態の更新」（収穫予定日を過ぎた栽培中など）は**出さない**（2026-11-27 ユーザー判断：収穫予定日は予定なので無視してよい。
  植え替え時は本体が前作を収穫済にするか聞き、付け忘れは「今の畑」に残った名前で気づける）。tools/farm-status.js も同じ
- バックアップの最終日、日誌の書き出し日（localStorage journalLastExport）
- タブレット用の作付けファイル：本体のエクスポートと同じ形を作る（localStorage tabletPlantingsAt と lastExport を記録）。
  作ったあとに farmData.lastUpdated が新しければ作り直しを促す
- 今の畑：12本の畝ごとに今の作物名（FarmCommon.cropsOn）を北から文字で並べるだけ。空きは土の色の点線枠。
  狭い画面は3列×2段。絵で範囲を描く版は「込み合ってわからない」とユーザーが判断し、文字に戻した（2026-11-27）。
  画面に戻ったら読み直す
- 見た目（2026-11-27 作り直し）：文字を減らし絵と色で出す。空の挨拶の下にやることを名前と件数のボタンで並べる（数だけだとどれかわからないため。押すとそのタイルを開いて移動）、やることは絵のタイル（タップで中身）、
  バックアップは緑・黄のランプ、説明は「くわしい説明」の中へ。前の見た目は backup_20261127\home_v1 にある
- クラウドには一切書き込まない。本体は `#map|#input|#history|#warnings|#nursery|#plan|#guide|#data` でタブを指定して開ける
- 本体・日誌・農薬管理の上に「🏠 入口」リンク。以前の index.html（本体へ移動するだけ）は backup_20261127 にある

## 共通の決まり（farm-common.js）— 2026-11-27

「その日に植わっている作物」の判定は **farm-common.js（`FarmCommon`）だけ**に置く。本体（圃場マップ）・journal.html（cropsOn）・
pesticide.html（plantingsOn）・field/core.js（Node では require、ブラウザでは window.FarmCommon）・tools/ がこれを使う。
判定を変えるときはここだけを直す（以前は4通りあって結果が食い違っていた）。個人情報は入れない（公開リポジトリ）。
- 各ページは `<script src="farm-common.js?v=日付">`（field は `../farm-common.js`）。**GitHub に上げるときは farm-common.js も一緒に上げる**（無いと本体・日誌・農薬管理が動かない）
  - **farm-common.js を変えたら、公開4ページ（本体・入口・日誌・農薬管理）の `?v=` を変える**。GitHub Pages は10分ほど控えを使わせるので、
    変えないと新しいページと古い共通部品が組み合わさって動かなくなる（2026-11-29 に実際に起きかけた）
- field/build.js が hatake.html に埋め込む。hatake.html には作った日時（版）が出る
- `isOverdue`・`isLongNoHarvest`：予定日超え／収穫予定日が空のまま6か月以上の判定（isOverdue は activeList の内部で使う。isLongNoHarvest は今どこからも使っていない。「状態の更新」の一覧はもう出さない）
- ほかに `importCandidates`（取り込み候補。本体と入口ページで共通）・`SPRAY_TODO`（防除の印。日誌・タブレット・入口で共通）・
  `encodeIgnoreKey`/`decodeIgnoreKey`・`bedName`（F1R6→「北側 畝1」）・`bedNo`・`sideName`、
  `phiDays`/`addDays`/`noHarvest(sprays, plantings, day)`（散布後まだ収穫できない作付け。農薬管理・入口・タブレットで共通）。説明書きにも「firebase」の語を書かない（タブレット版の点検で外部参照と区別するため）

## 世代バックアップ（日誌・農薬管理）— 2026-11-27
- journal.html：ログイン時に `ensureJournalBackup()` → users/{uid}/journalBackups/{日付}（写真を除く文字だけ、1日1回、30日分）。
  「最後に書き出した日」（localStorage journalLastExport）を表示し、30日超で注意
- pesticide.html：ログイン時に `ensurePesticideBackup()` → users/{uid}/pesticideBackups/{日付}（1日1回、30日分）
- 本体の取り込みの「外す」は users/{uid}/importIgnored/{キー} にも保存（farmData とは別の場所なので作付けの保存で消えない）
- Firebase のセキュリティルールは 2026-12-06 にコンソールで確認済み：users/$uid 以下を本人だけ読み書き可（"auth != null && auth.uid === $uid"）、それ以外はすべて不可。
  新しい保存場所も users/{uid} の下に作れば、ルールを変えずにそのまま守られる
- Firebase の鍵（Browser key）は 2026-12-06 に Google Cloud の認証情報で「ウェブサイト」制限済み：
  `https://enoha21.github.io/*` と `https://farm-management-29ad7.firebaseapp.com/*`（Googleログイン用）のみ。
  別のアドレスで動かす・試すときは、ここに追加しないとログインや読み書きができない。鍵の削除・無効化はアプリが止まるのでしない

## 畑の現場入力（field/）— 2026-11 試作・通信なし版

> **field/ は手元だけで使う（.gitignore 済み・GitHub に上げない）。** 公開サイトに載せないため。
> `tools/farm-status.js`・`tools/check-instruction.js` は `field/core.js` を読むので、手元の field/ がある環境でだけ動く。

- 古いタブレット（FZ-L1、Android 8.1）を**ネットに出さない**運用のための別ページ。Firebase も外部ファイルも使わない
  - `field/index.html`（画面の元）＋ `field/core.js`（画面に依存しない処理）
  - `node field/build.js` で1ファイル版 `field/hatake.html` を作る（core.js を埋め込み、通信禁止の CSP を入れる）。タブレットに入れるのはこれだけ
- 記録は端末内（IndexedDB、だめなら localStorage）に貯め、「送るファイルを作る」で
  **journal.html の書き出し形式**（`app:"farm-journal", version:1, journal:{ym:{id:entry}}, photos:{id:{…}}`）の JSON を作る。
  携帯/PC の journal.html「読み込む」で取り込む（同じIDは上書きなので重複しない）。journal.html 側の変更はなし
- 日誌の既存項目（date,title,body,rows,crops,tags,saved）に加え `qty`・`unit`・`via:"field"`、
  畝の一部のときは `ranges:{畝ID:[[from,to],…]}`（％、北端=0・南端=100、作付けの from/to と同じ）。**farmData には書かない**
- 畝内のマス：基本4等分＋その日の作付けの境目（`segmentsFor`）。5%未満の細切れは作らない
- 選んだ場所は畝ごとに範囲（％）で持つ（`st.sel = {畝ID: [[from,to],…]}`、`addRange`/`subRange`/`coverage`）。
  一覧のマスは全部覆われれば塗り、一部なら縞。「🔍細かく」で1本を全画面・5％（45cm）刻み20マスで、2回押し（始まり→終わり）で範囲を選ぶ
- 作業の言葉は20語（`TAGS_MAIN` よく使う12：見回り〜片付け／`TAGS_SUB` ときどき8：耕耘・元肥・草刈り・播種・定植・整枝・マルチ・敷き藁）。
  journal.html の `CONFIG.tags` と同じ言葉にそろえる（2026-11-27 に 元肥・防虫ネット・間引き・支柱立て・草刈り を追加、旧15語は残す）
- 畝長は全畝 9m（`BED_LENGTH_M`）。一部の記録は本文に「場所：北側 第1畝 7.2〜8.6m（畝長9m）」とメートルでも書く
- 作物名の表示用に、本体の「エクスポート」ファイル（`{plantings}`）を読み込める（`parsePlantings`、`exportDate` を時点として表示）
- 想定端末：FZ-L1（7型）。明るい配色が既定、夜用に切替可。夜用はほぼ黒＋温かい色の明るい線と文字、選択は琥珀色
  （2026-11-27 に赤一色から変更。線／背景のコントラスト比は昼3.7・夜6.8、文字4.5以上・線3以上を基準に配色する）
- 数量：単位必須。作業が複数なら `qtyFor`、畝が複数なら `qtyPer`（"total"|"each"）。本文にも「数量（定植）：10 株（1畝あたり）」と書く
- 防除を含む記録の本文には `【農薬管理へ未記入】` を入れる。journal.html は一覧の上にこの印が残る件数を出す（`showSprayTodo`）。
  農薬管理で記入すると `【農薬管理に記入済み】` に書き換わる
- 片付け（端末から削除）は「ファイルにして7日後」から（`canPurge`）
- 出発前の持ち物（2026-11-29）：指示書に持ち物があればタブの先頭に「🎒 持ち物 n/N」。その指示書でまだ「作業へ」を押していなければ
  開いたとき（画面に戻ったときも、記録の入力中を除く）持ち物の画面から始める（`field.instDepart`）。#mochi で開くといつでも持ち物から。
  指示書の画面には一行のリンクだけ（以前は一番下に表があった）。チェックは `field.instBring`
- 昼用の配色（2026-11-29 ユーザー選択）：ボタン・選択中は青 `--on:#2f6fae`（白文字 5.2）、地は青みの灰 `--panel:#f0f3f7`・線 `#77818f`。
  「できた・切断中」などの良い知らせ（--ok）だけ緑 `#27744b` のまま。橙・赤は注意・エラー専用。夜用（黒＋琥珀）は変えていない
- 指示書のカード（2026-11-29）：区分は帯の見出し（.sec）、案件は「見出しの帯 .chead（印・案件名・📍場所）＋中身 .cbody（手順・ボタン）」、
  左の太線で1件ずつ区切る。ボタンは「終わった」を横いっぱい、下に3つ同じ幅（grid）。済んだ案件は左線を灰色・中身を薄く
- FZ-L1 の Chrome は 101（Play で入る最新）。古い Chrome 向けに `inset` を使わず、横並びの gap は効かない端末だけ html.nogap で余白を付ける

- 作業指示書：チャットで作る PDF と同じ内容の JSON（`app:"farm-instruction"`、形式は `field/作業指示書の形式.md`）を読み込み、
  「終わった／途中まで」で `recordFromItem` が日誌の記録を作る（畝・作業が無い項目は入力画面へ）。印は localStorage `field.instDone`
- 運用：デスクトップで Claude と相談して作業を決め、指示書 JSON を1つ作る → `field/print.html` で A4 印刷、同じファイルをタブレットへ（紙とタブレットの内容を一致させるため、PDF を別に作らない）
- `作業指示書_*.json`・`hatake-*.json` は営農記録なので .gitignore 済み

## 農園の相談の拠点（2026-11）

このフォルダが農園の相談の拠点。相談は `/farm-consult` スキル（`~/.claude/skills/farm-consult/SKILL.md`）で行う。

| フォルダ | 中身 |
|---|---|
| `指示書\` | 作業指示書_MMDD.json（印刷 field/print.html・タブレット hatake.html の元） |
| `現場の記録\` | タブレットの書き出し hatake-….json（`instructionResults` に指示書の項目ごとの結果） |
| `作付け\` | 本体のエクスポート farm-plantings-….json |
| `相談メモ\` | 相談ごとの YYYY-MM-DD.md と README.md（天気の地点などの設定） |

4つとも営農記録なので .gitignore 済み。道具（読むだけ）：
- `node tools/farm-status.js [拠点] [基準日]`：前回の指示書の積み残し（複数の書き出しファイルを合算、todo は前の結果を消さない）・現場の記録・未記入の防除・作付けの鮮度と畝ごとの作物・前回の相談メモ
- `node tools/check-instruction.js <指示書>`：畝ID・作業名・単位・IDの重なりを点検（誤りで終了コード1）

### 定植・播種の取り込み（2026-11-27）
- 現場入力で「定植」「播種」を選ぶと作物名・品種の欄が出る（候補：選んだ畝の今月の作付け計画→最近植えた作物。品種は過去の作付けから）。
  記録に `crop:{cropName, variety, kind}`。作付けファイルの plans も読み込む（`parsePlans`）。作業指示書の項目にも `cropName`・`variety` を書ける
- 本体の「作付け入力」タブ上部「現場の定植・播種を取り込む」→「日誌から探す」で、日誌の `via:"field"` かつ定植/播種の記録を候補にする
  （`buildImportCandidates`：日誌1件×畝×範囲、`plantingFromCandidate`：科は findFamily、季節は3〜9月=春夏）。
  登録した作付けに `sourceJournalKey`（日誌id|畝、同じ畝の2か所目以降は |2…。以前の形 id|畝|from-to も取り込み済みとして扱う）を残して二重登録を防ぐ。
  同じ畝・同じ作物・前後14日・場所が重なる作付けがあれば「登録済みかも」（dupOf）。「外す」は localStorage と users/{uid}/importIgnored
- 読み込み時の科の付け直し（normalizeFamilies）は appState.familyNotice に一覧を残し、画面の上で知らせる。
  クラウドから読んで付け直しがあれば、その場で一度だけ autoSave する（2026-11-27。以前は画面の中だけで、保存するまで開くたびに知らせが出続けた）。
  世代バックアップには付け直す前の姿が残る
- 現場入力：画面に戻ると作業日を今日に（自分で変えた日は残す）、今日以外は「○月○日（曜日）の記録です」。
  前に読み込んだ指示書は field.instHistory に10件まで残し、ファイルにしていない結果は書き出しに全部入れる（instructionResults は配列）
- farm-status：instructionResults は配列も読む。30日より古い指示書は「前回」として扱わない。作業指示書は `作業指示書_YYYYMMDD.json`（以前の _MMDD も読む）
- 現場から作付け（farmData）へは直接書かない方針は変えない（画面で確かめて人が登録する）
- 取り込みのカードで範囲（％）も直せる（0〜100・始まり<終わりを確認）
- 作業指示書の項目に `ranges:{畝ID:[[from,to]]}` を書ける。定植・播種の項目は現場で「終わった（確かめて記録）」→
  記録画面に範囲と作物名が入った状態で開き、確かめて保存（`needsConfirm`）。tools/check-instruction.js は範囲の誤りを止め、
  定植・播種の作物名・範囲がなければ注意を出す

### journal.html 側の取り決め（2026-11 監査対応）
- 編集の更新（save）は、画面で扱わない項目（qty・unit・ranges・via など）を元の記録から引き継ぐ。外した畝の ranges は捨て、範囲つきの畝は元の crops を残す
- 読み込み（importData）は、日誌側の `saved` のほうが新しい記録とその写真を上書きしない。別の月に同じIDがあれば古い方を消す（二重防止）
- 作物判定（cropsOn）：収穫日は「予定」、status が「実際」（field/core.js の activeOn・activeList と同じ）
  - completed/failed：収穫日が空なら終わり。収穫日があっても今日以降の表示には出さない
  - active：今日以降の表示では収穫予定日を過ぎても植わっている扱い。ただし同じ区間に後から植えた作付けがあれば終わり
  - 収穫日が空で植えて365日超は出さない。過去の日付は植付日・収穫日で判定
  - 「予定日を過ぎた栽培中」を状態の更新として一覧に出すことはしない（入口ページ・tools/farm-status.js とも。2026-11-27）


## 再監査D（2026-11-29）：大きめの改善
- **畝の呼び方は全画面で「北側 畝1」**（ユーザー判断）。共通は `FarmCommon.bedName`。field/core.js の `bedShort`・`bedsSummary`（「北側 畝1・2」）、
  journal.html の `bedLabel`/`bedShort`、pesticide.html の `bedName` も同じ形。過去の日誌本文に残る「第1畝」はそのまま
- **タブレット用ファイル（入口ページで作る）**：`{app:"farm-tablet", version:1, exportDate, plantings, plans, pesticide, instruction?}`。
  plantings/plans は本体のエクスポートと同じ。`pesticide = {asOf, owned:[{regNo,name,unit,spreader}], noHarvest:[{ridgeId,cropName,until,name,sprayed}]}`
  （手持ちは users/{uid}/pesticide/owned、名前は pesticide-data.json）。「指示書を選ぶ」で作業指示書を `instruction` に入れられる。
  ファイル名は以前と同じ farm-plantings-日付.json。入口は読むだけ（クラウドに書かない）
- **タブレットの読み込み口は1つ**（`importAny`）：farm-instruction／farm-tablet（作付け＋農薬＋指示書）／本体のエクスポート を中身で振り分ける
- **タブレットの防除**：手持ちの農薬・展着剤を押して選び、倍率・液量を入れる → 日誌の記録に `spray:{regNo,name,dil,liqL,spreader}` と本文「農薬：…」。
  農薬管理を日誌から開くと（#j=）`prefillFromField` で農薬・倍率・液量・展着剤が入る
- **まだ収穫できない作物**：入口に「🚫 まだ収穫できない作物」のタイル。タブレットは「収穫」を選んだ畝にあれば注意を出し、保存時にも確かめる
- **本体のスマホ表示**：タブは1列で横に送る（`.tabrow`、描き直し後に今のタブまで送る）、上の説明（`.hdr-sub`）は隠す。
  圃場マップの作物を押すと中身の画面（`showDetail`、編集・収穫済へ）。帯の作物名は白地の黒文字14px、「＋ 追加」は高さ44px
- 受け渡しの案内は USB に統一（Bluetooth の記述をなくした）。相談スキル（~/.claude/skills/farm-consult/SKILL.md）の手順も入口でまとめる形に直した


## 過去の作業指示書の閲覧（2026-11-30）
- 日誌の表示切り替えに「作業指示書」（`journal.html#inst` で直接開ける。入口の「アプリを開く」にも「過去の作業指示書」）
- 保存先：users/{uid}/instructions/{キー} = `{id, title, date, content:{指示書}, results:{項目id:{status,at,recId}}, updated}`。
  キーは id の . # $ [ ] / を _ に。中身と結果は update で別々に足し込む（片方だけ入れても消さない）
- 入る道：①タブレットの記録を取り込むとき、書き出しの `instructions`（中身）と `instructionResults`（結果）を自動で保存
  （field の doExport が 2026-11-30 から中身も入れる）②「📄 指示書のファイルを読み込む」で farm-instruction／farm-tablet／hatake の JSON を複数選ぶ
- 結果の無い指示書は「結果の記録なし」（0件終わったように見せない）。recId があれば日誌の記録の題名を出す
- 過去の PDF・CSV は 指示書\（一覧.md）に集め、閲覧用に 指示書\過去分\ へ JSON で書き起こした（farm-status は直下だけ読むので混ざらない）

## 運用メモ

- commit / push はユーザーの動作確認と明示的な指示を待ってから行う
- 修正前に `D:\claude作業フォルダ\backup_YYYYMMDD` 形式でリポジトリ外バックアップを取る
- `動作確認手順書_*.md` はユーザー向けチェックリスト（gitignore対象）

## 今後の改善候補（未実装）

- スマホの操作ボタン拡大・屋外向けコントラスト改善
- ユーザー入力のHTMLエスケープ：本体は 2026-11-29 に対応済み（日誌・農薬管理は esc で対応済み）
- 印刷レイアウトの改善
- 圃場・畝の追加・削除機能（現在は固定2圃場×6畝）
- 収量記録機能

## タブレットの記録の取り込み（2026-12-14）
- `journal-import.js`：現場入力の書き出し（source:"field"）を日誌へ入れる決まり。取り込んだ・消した番号は users/{uid}/journalSeen に残し、取り込み直しても戻さない。
  同じ日・畝・品種の定植/播種で数が違えば聞く。同じまとまり（entry.group、無ければ日付）は日誌1件にまとめ、元の1件ずつは `parts` に残す（防除はまとめない）。
  取り込み候補（farm-common.js）は parts を見る。**GitHub に上げるときは journal-import.js も一緒に**。点検：`node tools/test-journal-import.js`
- 本体の取り込みは「まとめて登録（確認1回）」あり。両方に品種があって違えば「登録済みかも」にしない
