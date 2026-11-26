/* ==========================================================
   農園システムの共通の決まり（1か所にまとめる）
   読むページ：農園アプリ本体・農園日誌・農薬管理・畑の現場入力（field/core.js 経由。
   タブレット用 hatake.html には build.js が埋め込む）・相談の道具（tools/）
   ここを変えれば、全部の画面の判定が同じように変わる。個人の情報は入れないこと（公開リポジトリ）。
   ========================================================== */
(function (root) {
  "use strict";

  // 端末のタイムゾーン基準の YYYY-MM-DD（toISOString は UTC なので使わない）
  function todayStr(d) {
    d = d || new Date();
    var p = function (n) { return String(n).padStart(2, "0"); };
    return d.getFullYear() + "-" + p(d.getMonth() + 1) + "-" + p(d.getDate());
  }
  function pFrom(p) { return p.from == null ? 0 : Number(p.from); }
  function pTo(p) { return p.to == null ? 100 : Number(p.to); }
  // 「タマネギ（ヒーローZ）」→「タマネギ」
  function shortCrop(name) { return String(name || "").split(/[（(]/)[0].trim() || String(name || ""); }

  /* その日に畝にあったか
     - 収穫日（harvestDate）は「予定」、状態（status）が「実際」として扱う
     - 「収穫済」「失敗」：収穫日が空なら終わったもの。収穫日があっても今日以降の表示には出さない
     - 「栽培中」：今日以降の表示では、収穫予定日を過ぎていても植わっているとみなす（overdue）。
       ただし同じ場所に後から別の作付けがあれば終わったもの（activeList で判定）
     - 収穫日が空で植えてから1年を超えたら出さない（状態の付け忘れ対策）
     - 過去の日付は日付で判定 */
  function activeOn(p, ridgeId, day) {
    if (!p || p.ridgeId !== ridgeId || !p.cropName) return false;
    var s = (p.plantDate || "").slice(0, 10), e = (p.harvestDate || "").slice(0, 10);
    if (!s && !e) return false;
    var now = day >= todayStr();
    if (p.status === "completed" || p.status === "failed") {
      if (!e || now) return false;
    }
    if (!e && s && (new Date(day) - new Date(s)) / 86400000 > 365) return false;
    if (s && day < s) return false;
    if (e && day > e) {
      if (!(now && (p.status === "active" || !p.status))) return false;
      if (s && (new Date(day) - new Date(s)) / 86400000 > 365) return false;
    }
    return true;
  }
  // 収穫予定日を過ぎて「栽培中」のまま（状態の更新を促す対象）
  function isOverdue(p, day) {
    var e = (p.harvestDate || "").slice(0, 10);
    return !!e && day > e && (p.status === "active" || !p.status);
  }
  // 収穫予定日が空のまま「栽培中」で、植えてから months か月以上たったもの（状態の更新を促す対象）
  function isLongNoHarvest(p, day, months) {
    var s = (p.plantDate || "").slice(0, 10);
    if (p.harvestDate || !s || !(p.status === "active" || !p.status)) return false;
    return (new Date(day) - new Date(s)) / 86400000 >= (months || 6) * 30;
  }
  // その日に畝にある作付け。予定日を過ぎた栽培中は、同じ場所に後から植えた作付けがあれば外す
  function activeList(plantings, ridgeId, day) {
    var act = (plantings || []).filter(function (p) { return activeOn(p, ridgeId, day); });
    var all = (plantings || []).filter(function (q) { return q && q.ridgeId === ridgeId && q.cropName; });
    return act.filter(function (p) {
      if (!isOverdue(p, day)) return true;
      return !all.some(function (q) {
        return q !== p && (q.plantDate || "") > (p.plantDate || "") && (q.plantDate || "") <= day &&
          pFrom(q) < pTo(p) && pFrom(p) < pTo(q);
      });
    });
  }
  // その日にその畝で植わっている作物名（北から順）。range=[from,to] を渡すとその範囲に重なるものだけ
  function cropsOn(plantings, ridgeId, day, range) {
    if (!plantings) return [];
    return activeList(plantings, ridgeId, day)
      .filter(function (p) { return !range || (pFrom(p) < range[1] && pTo(p) > range[0]); })
      .sort(function (a, b) { return pFrom(a) - pFrom(b); })
      .map(function (p) { return p.cropName; });
  }

  var api = {
    todayStr: todayStr, pFrom: pFrom, pTo: pTo, shortCrop: shortCrop,
    activeOn: activeOn, isOverdue: isOverdue, isLongNoHarvest: isLongNoHarvest, activeList: activeList, cropsOn: cropsOn
  };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.FarmCommon = api;
})(this);
