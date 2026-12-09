// 育苗段取り（作付け計画の植付日から、播種・種いも準備の日を逆算する）
// 画面に依存しない処理だけを置く。本体（farm-management-complete.html）と Node のテストから使う。
// 個人情報は入れない（公開リポジトリ）。
(function (root) {
  'use strict';

  // 作物ごとの育苗の目安。数値は出典(src)で確かめたものだけを入れ、確かめられないものは null（計画ごとに日数を入れてもらう）。
  //  days：育苗日数（播種→定植）。daysCold：10〜3月にまくときの日数（出典に低温期の値があるものだけ）
  //  germ：発芽適温の表示。germMin：発芽適温の下限（加温が要るかの判定に使う）
  //  note：苗の仕上がりの目安
  //  frost：霜に弱い作物の出典（県の晩霜・低温対策の資料で名前が挙がっているものだけ。無いものは確かめていない）
  var CROPS = [
    { key: 'トマト', names: ['トマト', 'ミニトマト', '中玉トマト', '大玉トマト'], frost: '長野県「低温と遅霜に関わる農作物への技術対策」（H22.5.11）／茨城県「晩霜・低温対策について」（R4.4.4）', days: 60, germ: '20〜30℃', germMin: 20,
      note: '本葉3枚ほどで鉢上げ', src: 'タキイ「育苗のポイント・コツ 果菜類の種まき」' },
    { key: 'ナス', names: ['ナス', 'なす', '茄子', '長ナス', '米ナス'], frost: '栃木県 芳賀農業振興事務所「夏秋なす 育苗後半から定植までの管理」（R4.5）', days: 85, daysText: '80〜90日', germ: '20〜30℃', germMin: 20,
      note: '', src: 'タキイ「育苗のポイント・コツ 果菜類の種まき」' },
    { key: 'ピーマン', names: ['ピーマン', 'パプリカ', 'シシトウ', 'ししとう', 'トウガラシ', '唐辛子', '万願寺'], frost: '長野県「低温と遅霜に関わる農作物への技術対策」（H22.5.11）', days: null, germ: '28〜30℃', germMin: 28,
      note: '12〜15cmポットに鉢上げし、1番花が開く3〜4日前に定植', src: '長野県 果菜類の温度管理／タキイ ピーマン栽培マニュアル（育苗日数の記載なし）' },
    { key: 'キュウリ', names: ['キュウリ', 'きゅうり', '胡瓜'], frost: '長野県「低温と遅霜に関わる農作物への技術対策」（H22.5.11）', days: 30, germ: '25〜30℃', germMin: 25,
      note: '', src: 'タキイ「育苗のポイント・コツ 果菜類の種まき」' },
    { key: 'スイカ', names: ['スイカ', 'すいか', '小玉スイカ'], frost: '長野県「低温と遅霜に関わる農作物への技術対策」（H22.5.11）／茨城県「晩霜・低温対策について」（R4.4.4）', days: 30, germ: '25〜30℃', germMin: 25,
      note: '接ぎ木苗は10〜20日長くかかる', src: 'タキイ「育苗のポイント・コツ 果菜類の種まき」' },
    { key: 'カボチャ', names: ['カボチャ', 'かぼちゃ', '南瓜', 'ズッキーニ'], frost: '茨城県「晩霜・低温対策について」（R4.4.4）', days: 30, germ: '25〜30℃', germMin: 25,
      note: '', src: 'タキイ「育苗のポイント・コツ 果菜類の種まき」' },
    { key: 'キャベツ', names: ['キャベツ', 'きゃべつ', '芽キャベツ'], days: 25, daysCold: 32, daysText: 'セル苗25〜30日、低温期30〜35日', germ: '15〜30℃', germMin: 15,
      note: '本葉2.5〜3.5枚で定植', src: '農水省 野菜栽培技術指針（キャベツ）／長野県 葉洋菜類の温度管理' },
    { key: 'ブロッコリー', names: ['ブロッコリー', 'スティックセニョール', 'カリフラワー'], days: 25, daysCold: 32, daysText: 'セル苗 夏25日前後、春30〜35日', germ: '25℃前後', germMin: 25,
      note: '本葉3〜3.5枚で定植', src: '農水省 野菜栽培技術指針（ブロッコリー）／長野県 葉洋菜類の温度管理' },
    { key: 'レタス', names: ['レタス', 'サニーレタス', 'リーフレタス', 'サンチュ'], days: 25, daysCold: 32, daysText: '高温期25〜30日、低温期30〜35日', germ: '18〜20℃', germMin: 18,
      note: '本葉2〜3枚で定植（低温期は大苗）', src: '農水省 野菜栽培技術指針（レタス）／長野県 葉洋菜類の温度管理' },
    { key: 'ハクサイ', names: ['ハクサイ', '白菜', 'はくさい'], days: null, germ: '18〜22℃', germMin: 18,
      note: '', src: '長野県 葉洋菜類の温度管理（育苗日数の記載なし）' },
    // germMin は入れない：自動の場所決めで1枚しかない育苗システムに回さないため（寒さに強い葉物。加温したいときは計画で場所を選ぶ）
    { key: 'ミズナ', names: ['ミズナ', '水菜', 'みずな'], days: null, germ: '20〜25℃', germMin: null,
      note: '本葉2枚で1本に間引き、本葉4〜5枚で定植', src: 'タキイ ミズナ・ミブナ栽培マニュアル（育苗日数の記載なし）' },
    { key: 'エンドウ', names: ['エンドウ', 'スナップエンドウ', 'スナックエンドウ', 'サヤエンドウ', '絹さや', '絹サヤ', 'グリーンピース', '実エンドウ'], days: 30, germ: '18〜20℃', germMin: 18,
      note: '6cmポット、本葉3〜4枚で定植', src: 'タキイ エンドウ栽培マニュアル' },
    { key: 'タマネギ', names: ['タマネギ', '玉ねぎ', '玉葱', 'たまねぎ'], days: 55, germ: '15〜20℃', germMin: 15,
      note: 'ポットまきは本葉3〜4枚で定植', src: 'タキイ タマネギ栽培マニュアル' },
    { key: 'ネギ', names: ['ネギ', '長ネギ', '白ネギ', '葉ネギ', '九条ネギ'], days: null, germ: '18〜20℃', germMin: 18,
      note: '', src: '長野県 葉洋菜類の温度管理（育苗日数の記載なし）' },
    { key: 'トウモロコシ', names: ['トウモロコシ', 'とうもろこし', 'スイートコーン'], frost: '長野県「低温と遅霜に関わる農作物への技術対策」（H22.5.11）／茨城県「晩霜・低温対策について」（R4.4.4）', days: null, germ: '32〜36℃', germMin: 32,
      note: '', src: '長野県 果菜類の温度管理（育苗日数の記載なし）' },
    { key: 'エダマメ', names: ['エダマメ', '枝豆', 'えだまめ'], days: null, germ: '30〜35℃', germMin: 30,
      note: '', src: '長野県 果菜類の温度管理（育苗日数の記載なし）' },
    { key: 'ネモフィラ', names: ['ネモフィラ'], days: null, germ: null, germMin: null,
      note: '本葉3枚ほどで9cmポットへ、草丈5〜7cmで定植', src: '大田区 花づくりマニュアル（ネモフィラ）' },
    { key: 'ジャガイモ', names: ['ジャガイモ', 'じゃがいも', '馬鈴薯', 'ばれいしょ'], tuber: true, days: null, germ: null, germMin: null,
      note: '', src: '農水省 こどもページ（じゃがいも）／長崎県 普及情報 F-19-10' }
  ];

  // 種いもの段取りの日数
  var TUBER = {
    cutBefore: 4,       // 切った切り口を4日ほど乾かす（農水省）→ 植付の4日前に切る
    lightDays: 20,      // 浴光催芽20〜30日（農水省）。30日以上は種いもが老化する（長崎県 F-19-10）
    warmDefault: 28     // 温蔵の既定日数（2026-12-08 の相談で決めた段取り：22〜25℃で4週間）。計画ごとに直せる
  };

  // 育苗の場所。cap はトレーの枚数（2026-12-08 ユーザー回答）
  var PLACES = {
    system: { name: 'ガレージの育苗システム', short: '育苗システム', icon: '🔥💡', cap: 1 },
    house: { name: '簡易ビニールハウス', short: '簡易ハウス', icon: '🏠', cap: 3 },
    carport: { name: 'カーポート下', short: 'カーポート下', icon: '🅿️', cap: null }
  };

  // 霜の平年日（気象庁 大分〔大分地方気象台〕の平年値。2026-12-09 確認）。終日は「参考値」の印付き。
  // 大分市の値なので、標高や地形がちがう畑とは日がずれることがある
  var FROST = {
    last: '03-20', first: '12-08',
    src: '気象庁 平年値（大分）霜の終日3月20日〔1991〜2019・参考値〕／初日12月8日〔1991〜2020〕'
  };

  // 種袋のまき時・植え時（旬で入れる。'03-2'＝3月中旬）。計画ごとに種袋を見て入れる（品種で違うため作物表には入れない）
  var WIN_FIELDS = [['sowFrom', 'sowTo'], ['plantFrom', 'plantTo']];
  function isJun(v) { return typeof v === 'string' && /^(0[1-9]|1[0-2])-[123]$/.test(v); }
  function junOf(day) { var d = parseInt(day.substring(8, 10), 10); return day.substring(5, 7) + '-' + (d <= 10 ? 1 : d <= 20 ? 2 : 3); }
  function junIdx(j) { return (parseInt(j.substring(0, 2), 10) - 1) * 3 + parseInt(j.charAt(3), 10) - 1; }
  function junLabel(j) { return parseInt(j.substring(0, 2), 10) + '月' + ['上旬', '中旬', '下旬'][parseInt(j.charAt(3), 10) - 1]; }
  // from〜to（年をまたいでもよい）に day が入るか。from・to のどちらかが無ければ null（比べない）
  function inWindow(from, to, day) {
    if (!isJun(from) || !isJun(to) || !isDate(day)) return null;
    var a = junIdx(from), b = junIdx(to), x = junIdx(junOf(day));
    return a <= b ? (x >= a && x <= b) : (x >= a || x <= b);
  }
  // 霜に弱い作物を畑に出す日が、平年の霜の時期に入るか（'last'：終霜より前、'first'：初霜以後、''：入らない）
  function frostRisk(day) {
    var md = day.substring(5);
    if (md < FROST.last) return 'last';
    if (md >= FROST.first) return 'first';
    return '';
  }

  var METHODS = { seedling: '苗を作って植える', direct: '畑に直まき', tuber: '種いもを植える' };

  // 育苗の容器（2026-12-09 ユーザー：トレーのほかにポリポットでも育苗する）
  var CONTAINERS = { tray: 'セルトレイ', pot: 'ポリポット', 'tray-pot': 'トレーにまいてポットへ鉢上げ' };

  function norm(s) {
    s = String(s == null ? '' : s);
    if (s.normalize) s = s.normalize('NFKC');
    // かっこ書き（品種）と空白を外す
    return s.replace(/[（(][^）)]*[）)]/g, '').replace(/\s+/g, '');
  }

  // 作物名から作物表を引く。かっこを外した名前・かっこの中・空白などで区切った語のそれぞれで、
  // ①完全に一致 ②語の終わりが作物名（「長崎こがねジャガイモ」）③語の頭が作物名で、続く文字がカタカナでない
  // （「ジャガイモ男爵」「トマト桃太郎」）の順に探す。「ナスタチウム」のように作物名の後にカタカナが続くものは別の名前とみなす
  function findCrop(name) {
    var raw = String(name == null ? '' : name);
    if (raw.normalize) raw = raw.normalize('NFKC');
    var cands = [norm(raw)];
    raw.split(/[\s()（）・、,\/]+/).forEach(function (w) { if (w && cands.indexOf(w) < 0) cands.push(w); });
    cands = cands.filter(Boolean);
    if (!cands.length) return null;
    var i, j, k;
    for (k = 0; k < cands.length; k++)
      for (i = 0; i < CROPS.length; i++) if (CROPS[i].names.indexOf(cands[k]) >= 0) return CROPS[i];
    var best = null, bestLen = 0;
    for (k = 0; k < cands.length; k++) {
      for (i = 0; i < CROPS.length; i++) {
        for (j = 0; j < CROPS[i].names.length; j++) {
          var c = CROPS[i].names[j], w = cands[k];
          if (c.length > bestLen && w.length > c.length && w.slice(-c.length) === c) { best = CROPS[i]; bestLen = c.length; }
        }
      }
    }
    if (best) return best;
    for (k = 0; k < cands.length; k++) {
      for (i = 0; i < CROPS.length; i++) {
        for (j = 0; j < CROPS[i].names.length; j++) {
          var c2 = CROPS[i].names[j], w2 = cands[k];
          if (c2.length > bestLen && w2.length > c2.length && w2.indexOf(c2) === 0 && !/[\u30A0-\u30FF]/.test(w2.charAt(c2.length))) { best = CROPS[i]; bestLen = c2.length; }
        }
      }
    }
    return best;
  }

  function isDate(s) { return typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s); }
  function addDays(day, n) {
    var d = new Date(day + 'T00:00:00'); d.setDate(d.getDate() + n);
    var y = d.getFullYear(), m = d.getMonth() + 1, dd = d.getDate();
    return y + '-' + (m < 10 ? '0' : '') + m + '-' + (dd < 10 ? '0' : '') + dd;
  }
  function diffDays(a, b) { // b - a（日）
    return Math.round((new Date(b + 'T00:00:00') - new Date(a + 'T00:00:00')) / 86400000);
  }
  function month(day) { return parseInt(day.substring(5, 7), 10); }
  function isColdMonth(m) { return m >= 10 || m <= 3; }
  function posInt(v) { var n = Number(v); return (Number.isFinite(n) && n > 0) ? Math.round(n) : null; }

  // 計画の植え方（未入力なら作物から推す：ジャガイモ→種いも、それ以外は未決）
  function methodOf(plan) {
    if (plan && METHODS[plan.method]) return plan.method;
    var c = findCrop(plan && plan.cropName);
    if (c && c.tuber) return 'tuber';
    return '';
  }

  // 育苗日数：計画で入れた日数＞作物表（低温期の値があり、まく月が10〜3月ならそれ）
  function nurseryDaysOf(plan, crop) {
    var own = posInt(plan.nurseryDays);
    if (own) return { days: own, from: '計画で入力' };
    if (!crop || !crop.days) return { days: null, from: '' };
    // 決め方：ふつうの日数でまいたとしたときの播種日が10〜3月なら、低温期の値を使う
    // （その結果、播種日が9月下旬にずれることがある。育苗の大半が10月以降の低い気温になるため長いほうを取る）
    if (crop.daysCold && isDate(plan.plantDate)) {
      var sowWarm = addDays(plan.plantDate, -crop.days);
      if (isColdMonth(month(sowWarm))) return { days: crop.daysCold, from: crop.src };
    }
    return { days: crop.days, from: crop.src };
  }

  // 育苗の場所（計画で選んだもの＞自動）。自動：11〜4月にまき、発芽適温の下限が20℃以上→育苗システム、
  // 11〜3月にまく→簡易ハウス、それ以外→カーポート下
  function placeOf(plan, crop, sowDate) {
    if (plan.nurseryPlace && PLACES[plan.nurseryPlace]) return { key: plan.nurseryPlace, auto: false };
    var m = month(sowDate);
    var winter = (m >= 11 || m <= 4);
    if (winter && crop && crop.germMin != null && crop.germMin >= 20) return { key: 'system', auto: true, why: '発芽適温' + crop.germ + '・冬まき' };
    if (m >= 11 || m <= 3) return { key: 'house', auto: true, why: '冬まき' };
    return { key: 'carport', auto: true, why: '' };
  }

  // 1件の計画から段取りを作る。返り値：{ ok, missing:[…], tasks:[…], slot }
  //  task：{ date, kind, title, detail, planId, cropName, place, icon }
  //  slot：育苗中に場所を使う期間 { place, from, to(定植日・含まない), trays, planId, cropName }
  function planTasks(plan) {
    var res = { ok: false, missing: [], tasks: [], slot: null, method: methodOf(plan) };
    var crop = findCrop(plan.cropName);
    res.crop = crop;
    if (!isDate(plan.plantDate)) res.missing.push('植付日');
    if (!res.method) res.missing.push('植え方');
    if (res.missing.length) return res;
    var pd = plan.plantDate, name = plan.cropName;
    var count = posInt(plan.count);
    var base = { planId: plan.id, cropName: name, ridgeId: plan.ridgeId, method: res.method };
    // 済の印（育苗タブの「済」で付ける。値は済ませた日）
    var doneMap = (plan.nurseryDone && typeof plan.nurseryDone === 'object') ? plan.nurseryDone : {};
    function push(t) { res.tasks.push(Object.assign({}, base, t, { done: isDate(doneMap[t.kind]) ? doneMap[t.kind] : '', warns: t.warns || [] })); }
    // 注意書き：種袋の時期から外れる、霜に弱い作物を霜の時期に畑へ出す
    function winWarn(kind, day) {
      var f = kind === 'sow' ? plan.sowFrom : plan.plantFrom, t = kind === 'sow' ? plan.sowTo : plan.plantTo;
      if (inWindow(f, t, day) === false) return '種袋の' + (kind === 'sow' ? 'まき時' : '植え時') + '（' + junLabel(f) + '〜' + junLabel(t) + '）から外れています';
      return '';
    }
    function fieldWarns(kind, day) {   // 畑に出す日（定植・直まき・植え付け）の注意
      var w = [], ww = winWarn(kind, day);
      if (ww) w.push(ww);
      if (crop && crop.frost) {
        var r = frostRisk(day);
        if (r === 'last') w.push('霜に弱い作物です。大分市の平年の霜の終わり（3月20日ごろ）より前に畑へ出ます。霜よけを用意するか、日を遅らせてください');
        if (r === 'first') w.push('霜に弱い作物です。大分市の平年の初霜（12月8日ごろ）より後に畑へ出ます');
      }
      return w;
    }

    if (res.method === 'direct') {
      push({ date: pd, kind: 'sow', title: '播種（直まき）', detail: count ? count + '株分' : '', warns: fieldWarns('sow', pd) });
      res.ok = true; return res;
    }

    if (res.method === 'tuber') {
      var cut = addDays(pd, -TUBER.cutBefore);
      var light = addDays(cut, -TUBER.lightDays);
      var warm = posInt(plan.warmDays);
      if (warm) {
        push({ date: addDays(light, -warm), kind: 'warm', title: '種いもの温蔵を始める（22〜25℃・' + warm + '日）',
          detail: '休眠が残る種いも（秋作の自家採種など）だけ。日数は計画で直せます' });
      }
      push({ date: light, kind: 'light', title: '浴光催芽を始める（' + TUBER.lightDays + '〜30日）',
        detail: '直射日光に当て、7〜10日ごとに上下を返す。30日以上は種いもが老化する' });
      push({ date: cut, kind: 'cut', title: '種いもを切る（1片50g目安）',
        detail: '芽が4〜5mmになっていれば切る。切り口を4日ほど乾かす' + (count ? '。' + count + '株分' : '') });
      push({ date: pd, kind: 'plant', title: '植え付け', detail: count ? count + '株' : '', warns: (function () { var w = winWarn('plant', pd); return w ? [w] : []; })() });
      res.ok = true; return res;
    }

    // 苗を作って植える
    var nd = nurseryDaysOf(plan, crop);
    if (!nd.days) { res.missing.push('育苗日数'); return res; }
    var sow = addDays(pd, -nd.days);
    var place = placeOf(plan, crop, sow);
    var P = PLACES[place.key];
    var trays = posInt(plan.trays) || 1;
    var cont = CONTAINERS[plan.container] ? plan.container : 'tray';
    var pots = posInt(plan.pots);
    var detail = [];
    detail.push('育苗' + nd.days + '日' + (nd.from && nd.from !== '計画で入力' ? '' : '（計画で入力）'));
    if (crop && crop.germ) detail.push('発芽適温 ' + crop.germ);
    detail.push(CONTAINERS[cont] + (pots && cont !== 'tray' ? '（ポット' + pots + '個）' : ''));
    detail.push(P.short + (place.auto ? '（自動' + (place.why ? '：' + place.why : '') + '）' : '') + '・トレー' + trays + '枚分の場所');
    if (count) detail.push(count + '株分');
    if (crop && crop.note) detail.push(crop.note);
    var sw = winWarn('sow', sow);
    push({ date: sow, kind: 'sow', title: cont === 'pot' ? '播種（ポットに直接）' : '播種（育苗）', detail: detail.join('／'), place: place.key, icon: P.icon, warns: sw ? [sw] : [] });
    push({ date: pd, kind: 'plant', title: '定植', detail: count ? count + '株' : '', warns: fieldWarns('plant', pd) });
    res.slot = { place: place.key, from: sow, to: pd, trays: trays, planId: plan.id, cropName: name, container: cont };
    res.days = nd.days; res.daysFrom = nd.from;
    res.ok = true; return res;
  }

  // 場所ごとに、トレーが足りない期間を探す。返り値：[{ place, from, to(含む), need, cap, crops:[…] }]
  function capacityIssues(slots) {
    var out = [];
    Object.keys(PLACES).forEach(function (key) {
      var cap = PLACES[key].cap;
      if (cap == null) return;
      var list = slots.filter(function (s) { return s && s.place === key; });
      if (!list.length) return;
      // 境目の日を並べて、区間ごとに使う枚数を数える
      var pts = [];
      list.forEach(function (s) { pts.push(s.from, s.to); });
      pts = pts.filter(function (v, i, a) { return a.indexOf(v) === i; }).sort();
      var cur = null;
      for (var i = 0; i < pts.length - 1; i++) {
        var a = pts[i], b = pts[i + 1];
        var on = list.filter(function (s) { return s.from <= a && s.to > a; });
        var need = on.reduce(function (t, s) { return t + s.trays; }, 0);
        var names = on.map(function (s) { return s.cropName; });
        var ids = on.map(function (s) { return s.planId; });
        if (need > cap) {
          var sig = ids.slice().sort().join('|') + '#' + need;   // 同じ計画の組だけをつなげる（別の計画の id を落とさない）
          if (cur && cur.sig === sig && cur.toEx === a) { cur.toEx = b; }
          else { cur = { place: key, from: a, toEx: b, need: need, cap: cap, crops: names, planIds: ids, sig: sig }; out.push(cur); }
        } else cur = null;
      }
    });
    return out.map(function (o) {
      return { place: o.place, from: o.from, to: addDays(o.toEx, -1), need: o.need, cap: o.cap, crops: o.crops, planIds: o.planIds };
    });
  }

  // 計画の一覧から段取り全体を作る
  function build(plans) {
    var tasks = [], slots = [], skipped = [];
    (plans || []).forEach(function (p) {
      if (!p) return;
      var r = planTasks(p);
      if (r.ok) { tasks = tasks.concat(r.tasks); if (r.slot) slots.push(r.slot); }
      else skipped.push({ plan: p, missing: r.missing, method: r.method });
    });
    tasks.sort(function (a, b) { return a.date < b.date ? -1 : a.date > b.date ? 1 : 0; });
    return { tasks: tasks, slots: slots, skipped: skipped, issues: capacityIssues(slots) };
  }

  // 保存前の掃除：数でない値・空の値は項目ごと消す（クラウドは NaN や undefined を受け付けない）
  var NUM_FIELDS = ['count', 'nurseryDays', 'trays', 'warmDays', 'pots'];
  // 段取りの作業の種類（nurseryDone の鍵）：温蔵・浴光催芽・種いも切り・播種・定植
  var TASK_KINDS = ['warm', 'light', 'cut', 'sow', 'plant'];
  function cleanPlanFields(p) {
    var q = Object.assign({}, p);
    NUM_FIELDS.forEach(function (k) {
      if (!(k in q)) return;
      var n = posInt(q[k]);
      if (n) q[k] = n; else delete q[k];
    });
    if ('plantDate' in q && !isDate(q.plantDate)) delete q.plantDate;
    if ('method' in q && !METHODS[q.method]) delete q.method;
    if ('nurseryPlace' in q && !PLACES[q.nurseryPlace]) delete q.nurseryPlace;
    if ('container' in q && !CONTAINERS[q.container]) delete q.container;
    WIN_FIELDS.forEach(function (pair) {   // まき時・植え時は2つそろって正しいときだけ残す
      if (!(pair[0] in q) && !(pair[1] in q)) return;
      if (!isJun(q[pair[0]]) || !isJun(q[pair[1]])) { delete q[pair[0]]; delete q[pair[1]]; }
    });
    if ('nurseryDone' in q) {
      var dn = {}, src = q.nurseryDone;
      if (src && typeof src === 'object') TASK_KINDS.forEach(function (k) { if (isDate(src[k])) dn[k] = src[k]; });
      if (Object.keys(dn).length) q.nurseryDone = dn; else delete q.nurseryDone;
    }
    Object.keys(q).forEach(function (k) { if (q[k] === undefined) delete q[k]; });
    return q;
  }

  var api = {
    CROPS: CROPS, TUBER: TUBER, PLACES: PLACES, METHODS: METHODS, CONTAINERS: CONTAINERS,
    findCrop: findCrop, methodOf: methodOf, posInt: posInt, planTasks: planTasks, build: build,
    capacityIssues: capacityIssues, cleanPlanFields: cleanPlanFields, addDays: addDays, diffDays: diffDays,
    TASK_KINDS: TASK_KINDS, FROST: FROST, inWindow: inWindow, junLabel: junLabel, frostRisk: frostRisk
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.Nursery = api;
})(typeof window !== 'undefined' ? window : this);
