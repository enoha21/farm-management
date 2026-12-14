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

  // 防除を含む記録の本文に入れる印。日誌・入口ページは、この印が残っている件数を「農薬管理へ未記入」として出す
  var SPRAY_TODO = "【農薬管理へ未記入】";

  /* ---------- 現場の定植・播種の取り込み候補（本体の「取り込む」と入口ページで共通） ----------
     日誌の記録のうち、現場入力（via:"field"）で「定植」「播種」のものを、日誌1件 × 畝 × 範囲 に分けて候補にする。
     目印（作付けの sourceJournalKey）は「日誌の番号|畝」。同じ畝の2か所目以降は「|2」「|3」…
     以前の形「番号|畝|始-終」も取り込み済みとして扱う。ignored は「外す」を押した目印の一覧。
     同じ畝・同じ作物・植付日が前後14日以内・場所が重なる作付けがあれば dupOf に入れる（登録済みかも） */
  // 両方に品種があって違えば、別の作付け（表記の「・」や空白の違いは同じとみなす）
  function differentVariety(a, b) {
    var n = function (s) { return String(s || "").normalize("NFKC").replace(/[・･\s]/g, ""); };
    return !!(n(a) && n(b) && n(a) !== n(b));
  }
  function importCandidates(journal, plantings, ignored) {
    var done = {}, skip = {};
    (plantings || []).forEach(function (p) { if (p && p.sourceJournalKey) done[p.sourceJournalKey] = 1; });
    (ignored || []).forEach(function (k) { skip[k] = 1; });
    var dayDiff = function (a, b) { return Math.abs((new Date(a) - new Date(b)) / 86400000); };
    var out = [];
    Object.keys(journal || {}).forEach(function (ym) {
      var month = journal[ym] || {};
      // まとめた日誌（parts）は、元の1件ずつを見る（番号はタブレットの記録のまま。日誌で外した畝は出さない）
      var items = [];
      Object.keys(month).forEach(function (id) {
        var m = month[id];
        if (m && m.parts) m.parts.forEach(function (p) {
          items.push({ id: p.id, e: Object.assign({}, p, { rows: (p.rows || []).filter(function (b) { return (m.rows || []).indexOf(b) >= 0; }) }) });
        }); else items.push({ id: id, e: m });
      });
      items.forEach(function (item) {
        var id = item.id, e = item.e;
        if (!e || e.via !== "field") return;
        var tags = e.tags || [];
        var kind = tags.indexOf("定植") >= 0 ? "定植" : tags.indexOf("播種") >= 0 ? "播種" : "";
        if (!kind || !Array.isArray(e.rows)) return;
        var crop = e.crop || {};
        var pieces = [];
        e.rows.forEach(function (bed) {
          var rs = (e.ranges && e.ranges[bed]) || [[0, 100]];
          rs.forEach(function (r, k) { pieces.push({ bed: bed, k: k, from: Number(r[0]), to: Number(r[1]) }); });
        });
        // 数量：定植・播種の数量で単位が株なら株数へ。畝・範囲が複数で「合計」のときはメモに残す
        var qtyForKind = e.qty != null && (!e.qtyFor || e.qtyFor === kind);
        pieces.forEach(function (pc) {
          var key = id + "|" + pc.bed + (pc.k ? "|" + (pc.k + 1) : "");
          var oldKey = id + "|" + pc.bed + "|" + pc.from + "-" + pc.to;   // 以前の形
          if (done[key] || done[oldKey] || skip[key] || skip[oldKey]) return;
          var cname = crop.cropName || "";
          var dup = null;
          if (cname) (plantings || []).some(function (p) {
            if (p.ridgeId === pc.bed && shortCrop(p.cropName) === shortCrop(cname) && !differentVariety(p.variety, crop.variety) && p.plantDate && e.date &&
                dayDiff(p.plantDate, e.date) <= 14 && pFrom(p) < pc.to && pc.from < pTo(p)) { dup = p; return true; }
            return false;
          });
          var count = "", qtyNote = "";
          if (qtyForKind) {
            if (pieces.length === 1 || e.qtyPer === "each") {
              if (e.unit === "株") count = String(e.qty); else qtyNote = e.qty + (e.unit || "");
            } else qtyNote = "合計" + e.qty + (e.unit || "") + "（" + pieces.length + "か所）";
          }
          out.push({ key: key, journalId: id, date: e.date, kind: kind, ridgeId: pc.bed, from: pc.from, to: pc.to,
            cropName: cname, variety: crop.variety || "", count: count, qtyNote: qtyNote, title: e.title || "",
            dupOf: dup ? (dup.cropName + "（" + dup.plantDate + "植付・" + pFrom(dup) + "〜" + pTo(dup) + "%）") : "" });
        });
      });
    });
    return out.sort(function (a, b) { return (a.date + a.ridgeId).localeCompare(b.date + b.ridgeId); });
  }
  // 「外す」の目印をクラウドの保存場所の名前にするとき、使えない文字（. # $ [ ] /）を逃がす
  function encodeIgnoreKey(k) { return encodeURIComponent(k).replace(/\./g, "%2E"); }
  function decodeIgnoreKey(k) { try { return decodeURIComponent(k); } catch (e) { return k; } }
  // 畝の呼び方（全画面で統一：2026-11-29 ユーザー判断）。畝番号と ID は逆順：F1R6 = 北側 畝1
  function bedNo(id) { return 7 - Number(String(id).split("R")[1]); }
  function sideName(id) { return String(id).charAt(1) === "1" ? "北側" : "南側"; }
  function bedName(id) { return sideName(id) + " 畝" + bedNo(id); }

  /* ---------- 農薬：散布後まだ収穫できない作物（農薬管理・入口・タブレットで共通） ---------- */
  // 収穫前日数：「収穫N日前まで」→N、「収穫前日まで」→1（但し書きの中も対象）、それ以外は null
  function phiDays(timing) {
    var t = String(timing || "").normalize ? String(timing || "").normalize("NFKC") : String(timing || "");
    var m = t.match(/収穫(\d+)日前まで/);
    if (m) return Number(m[1]);
    if (/収穫前日まで/.test(t)) return 1;
    return null;
  }
  function addDays(day, n) {
    var d = new Date(day + "T00:00:00"); d.setDate(d.getDate() + n);
    return d.toLocaleDateString("sv-SE");
  }
  // sprays：農薬管理の散布記録（{date, name, app:{timing}, targets:[{plantingId, ridgeId, cropName}]}）の配列またはオブジェクト。
  // その日（day）にまだ収穫できない作付けを、収穫できる日（until）の遅い順で返す
  function noHarvest(sprays, plantings, day) {
    var list = Array.isArray(sprays) ? sprays : Object.keys(sprays || {}).map(function (k) { return sprays[k]; });
    var by = {};
    list.forEach(function (s) {
      if (!s || !s.date || !s.app) return;
      var n = phiDays(s.app.timing);
      if (n == null) return;
      var until = addDays(s.date, n);
      if (until <= day) return;
      (s.targets || []).forEach(function (t) {
        if (!t || !t.plantingId) return;
        var cur = by[t.plantingId];
        if (!cur || until > cur.until) by[t.plantingId] = { plantingId: t.plantingId, ridgeId: t.ridgeId, cropName: t.cropName, until: until, name: s.name || "", sprayed: s.date };
      });
    });
    // 収穫済・失敗になった作付けは出さない
    var done = {};
    (plantings || []).forEach(function (p) { if (p && (p.status === "completed" || p.status === "failed")) done[p.id] = 1; });
    return Object.keys(by).map(function (k) { return by[k]; }).filter(function (x) { return !done[x.plantingId]; })
      .sort(function (a, b) { return b.until.localeCompare(a.until); });
  }

  var api = {
    todayStr: todayStr, pFrom: pFrom, pTo: pTo, shortCrop: shortCrop,
    activeOn: activeOn, isOverdue: isOverdue, isLongNoHarvest: isLongNoHarvest, activeList: activeList, cropsOn: cropsOn,
    SPRAY_TODO: SPRAY_TODO, importCandidates: importCandidates, encodeIgnoreKey: encodeIgnoreKey, decodeIgnoreKey: decodeIgnoreKey,
    bedName: bedName, bedNo: bedNo, sideName: sideName, phiDays: phiDays, addDays: addDays, noHarvest: noHarvest
  };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.FarmCommon = api;
})(this);
