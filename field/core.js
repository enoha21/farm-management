/* ==========================================================
   畑の現場入力（通信なし版）— 画面に依存しない処理
   タブレットはネットにつながない。記録は端末の中に貯め、
   「書き出す」で農園日誌の書き出しファイルと同じ形の JSON を作る。
   携帯（またはPC）の journal.html「読み込む」でそのファイルを取り込む。
   ========================================================== */
(function (root) {
  "use strict";

  var FIELDS = [
    { id: "F1", label: "北側（第1圃場）", short: "北側", rows: 6 },
    { id: "F2", label: "南側（第2圃場）", short: "南側", rows: 6 }
  ];

  // 日誌の tags と同じ言葉。全15種を、実際の日誌でよく使う順に並べる（2026-09 時点の集計）
  var TAGS = ["定植", "播種", "収穫", "潅水", "見回り", "耕耘", "マルチ", "整枝", "追肥",
              "防除", "除草", "土寄せ", "誘引", "敷き藁", "片付け"];
  // 実際の日誌の数量でよく使う単位（株・m・個 が多い）
  var UNITS = ["株", "個", "本", "m", "枚", "kg", "g", "L", "袋"];
  // 一言の定型（手袋・夜でも押すだけで入る）
  var PHRASES = ["発芽した", "生育良好", "虫がいた", "病気らしい", "水不足", "雑草が多い", "雨のあと"];
  // 防除を選んだ記録の本文に入れる印。日誌は、この印が残っている件数を「農薬管理へ未記入」として出す
  var SPRAY_TODO = "【農薬管理へ未記入】";

  function pad(n) { return String(n).padStart(2, "0"); }

  // 端末のタイムゾーン基準の YYYY-MM-DD（toISOString は使わない）
  function todayStr(d) {
    d = d || new Date();
    return d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate());
  }
  function stampStr(d) {
    d = d || new Date();
    return todayStr(d).replace(/-/g, "") + "-" + pad(d.getHours()) + pad(d.getMinutes());
  }

  // 畝ID F1R6 → 第1畝（idの番号と物理の畝番号は逆）
  function uneNo(id) { return 7 - Number(String(id).split("R")[1]); }
  function fieldOf(id) {
    var f = String(id).split("R")[0];
    for (var i = 0; i < FIELDS.length; i++) if (FIELDS[i].id === f) return FIELDS[i];
    return null;
  }
  function bedShort(id) {
    var f = fieldOf(id);
    return f ? f.short + " 第" + uneNo(id) + "畝" : String(id);
  }

  // 横並び（西→東）の描画順：畝6が西、畝1が東 → R1, R2, … R6
  function bedsWestToEast(fieldId) {
    var out = [];
    for (var i = 1; i <= 6; i++) out.push(fieldId + "R" + i);
    return out;
  }

  /* 畝内の範囲：作付けデータと同じく北端=0、南端=100 の％で表す。
     ranges = { "F1R6": [[0,50]], … }（畝全体のときは載せない） */
  function rangeText(list) {
    return list.map(function (r) { return r[0] + "-" + r[1] + "%"; }).join(",");
  }

  // 「北側 第1・2畝／南側 第3畝」の形にまとめる。範囲があれば「北側 第1畝[0-50%]・第2畝」
  function bedsSummary(rows, ranges) {
    ranges = ranges || {};
    var groups = {}, order = [];
    rows.slice().sort().forEach(function (id) {
      var f = fieldOf(id), key = f ? f.short : "?";
      if (!groups[key]) { groups[key] = []; order.push(key); }
      groups[key].push(id);
    });
    return order.map(function (k) {
      var ids = groups[k].sort(function (a, b) { return uneNo(a) - uneNo(b); });
      var partial = ids.some(function (id) { return ranges[id]; });
      if (!partial) return k + " 第" + ids.map(uneNo).join("・") + "畝";
      return k + " " + ids.map(function (id) {
        return "第" + uneNo(id) + "畝" + (ranges[id] ? "[" + rangeText(ranges[id]) + "]" : "");
      }).join("・");
    }).join("／");
  }

  /* その日に畝にあったか（journal.html の cropsOn と同じ決まり）
     - 収穫日（harvestDate）は「予定」、状態（status）が「実際」として扱う
     - 「収穫済」「失敗」：収穫日が空なら終わったもの。収穫日があっても今日以降の表示には出さない
     - 「栽培中」：今日以降の表示では、収穫予定日を過ぎていても植わっているとみなす（overdue）。
       ただし同じ場所に後から別の作付けがあれば終わったもの（cropsOn 側で判定）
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
  // 「タマネギ（ヒーローZ）」→「タマネギ」
  function shortCrop(name) { return String(name || "").split(/[（(]/)[0].trim() || String(name || ""); }
  function pFrom(p) { return p.from == null ? 0 : Number(p.from); }
  function pTo(p) { return p.to == null ? 100 : Number(p.to); }

  // 指定日にその畝で栽培中の作物名（journal.html の cropsOn と同じ判定）。
  // range=[from,to] を渡すと、その範囲に重なる作物だけ
  function cropsOn(plantings, ridgeId, day, range) {
    if (!plantings) return [];
    return activeList(plantings, ridgeId, day)
      .filter(function (p) {
        if (range && !(pFrom(p) < range[1] && pTo(p) > range[0])) return false;
        return true;
      })
      .sort(function (a, b) { return pFrom(a) - pFrom(b); })
      .map(function (p) { return p.cropName; });
  }

  /* 畝を北→南のマスに分ける。基本は4等分（0,25,50,75,100）。
     その日の作付けの境目（from/to）があれば、そこでも区切る（5%未満の細切れは作らない）。
     戻り値 [{from,to,label}]：label はそのマスから始まる作物名 */
  function segmentsFor(plantings, ridgeId, day) {
    var act = activeList(plantings, ridgeId, day);
    var pts = [0, 25, 50, 75, 100];
    act.forEach(function (p) { pts.push(Math.max(0, Math.min(100, pFrom(p)))); pts.push(Math.max(0, Math.min(100, pTo(p)))); });
    pts = pts.filter(function (v) { return !isNaN(v); }).sort(function (a, b) { return a - b; });
    // 作付けの境目を優先して残し、近すぎる等分の点を捨てる
    var real = {}; act.forEach(function (p) { real[pFrom(p)] = 1; real[pTo(p)] = 1; });
    var b = [];
    pts.forEach(function (v) {
      if (b.length && v - b[b.length - 1] < 5) {
        if (real[v] && !real[b[b.length - 1]] && b[b.length - 1] !== 0) b[b.length - 1] = v;
        return;
      }
      b.push(v);
    });
    if (b[b.length - 1] !== 100) { if (100 - b[b.length - 1] < 5 && b.length > 1) b[b.length - 1] = 100; else b.push(100); }
    var segs = [];
    for (var i = 0; i < b.length - 1; i++) {
      var f = b[i], t = b[i + 1];
      // 作物名は、その作物の北端が入るマスに1回だけ出す（かっこ書きの品種は省く）
      var names = act.filter(function (p) {
        var s = Math.max(0, Math.min(99.999, pFrom(p)));
        return s >= f && s < t;
      }).map(function (p) { return shortCrop(p.cropName); });
      segs.push({ from: f, to: t, label: names.join("・") });
    }
    return segs;
  }

  // 選んだマス [[f,t],…] をつなげて範囲にまとめる
  function mergeRanges(list) {
    var a = list.map(function (r) { return [Number(r[0]), Number(r[1])]; })
      .sort(function (x, y) { return x[0] - y[0]; });
    var out = [];
    a.forEach(function (r) {
      var last = out[out.length - 1];
      if (last && r[0] <= last[1]) last[1] = Math.max(last[1], r[1]);
      else out.push(r);
    });
    return out;
  }

  function newId(date, rand) {
    rand = rand || Math.random().toString(36).slice(2, 6);
    return "j_" + date.replace(/-/g, "") + "_" + rand;
  }

  /* 入力から日誌1件を作る。
     input = { date, beds:[] または sel:{畝ID:[[f,t],…]}, tags:[], qty, unit, memo,
               shots:[{thumb,file,taken}], plantings, now, id }
     sel を使うと畝の一部だけを記録できる（[[0,100]] または空でない全域は畝全体扱い）
     戻り値 = { ok, error, id, ym, entry, photos } */
  function buildRecord(input) {
    var date = input.date;
    var ranges = {};
    var beds;
    if (input.sel) {
      beds = [];
      Object.keys(input.sel).forEach(function (id) {
        var m = mergeRanges(input.sel[id] || []);
        if (!m.length) return;
        beds.push(id);
        if (!(m.length === 1 && m[0][0] <= 0 && m[0][1] >= 100)) ranges[id] = m;
      });
      beds.sort();
    } else beds = (input.beds || []).slice().sort();
    var tags = input.tags || [];
    var memo = String(input.memo || "").trim();
    var qty = input.qty === "" || input.qty == null ? "" : String(input.qty).trim();
    var shots = (input.shots || []).filter(function (s) { return s && s.thumb; });

    if (!/^\d{4}-\d{2}-\d{2}$/.test(date || "")) return { ok: false, error: "作業日が正しくありません" };
    if (!beds.length) return { ok: false, error: "畝を選んでください" };
    if (!tags.length && !memo && !shots.length) return { ok: false, error: "作業か一言か写真のどれかを入れてください" };
    if (qty !== "" && !(Number(qty) >= 0)) return { ok: false, error: "数量は数字で入れてください" };

    // 数量があいまいにならないように：単位は必須。作業が複数ならどの作業の数量か、
    // 畝が複数なら「合計」か「1畝あたり」かを選ばせる
    var unit = "", qtyFor = "", qtyPer = "";
    if (qty !== "") {
      unit = input.unit || "";
      if (!unit) return { ok: false, error: "数量の単位を選んでください" };
      if (tags.length > 1) {
        qtyFor = input.qtyFor || "";
        if (tags.indexOf(qtyFor) < 0) return { ok: false, error: "数量がどの作業のものかを選んでください" };
      } else if (tags.length === 1) qtyFor = tags[0];
      if (beds.length > 1) {
        qtyPer = input.qtyPer || "";
        if (qtyPer !== "total" && qtyPer !== "each") return { ok: false, error: "数量が「合計」か「1畝あたり」かを選んでください" };
      }
    }
    var lines = [];
    if (qty !== "") {
      lines.push("数量" + (tags.length > 1 ? "（" + qtyFor + "）" : "") + "：" + qty + " " + unit +
        (qtyPer === "each" ? "（1畝あたり）" : qtyPer === "total" ? "（合計）" : ""));
    }
    if (memo) lines.push(memo);
    if (tags.indexOf("防除") >= 0) lines.push(SPRAY_TODO);

    var crops = {};
    beds.forEach(function (b) {
      var seen = [];
      (ranges[b] || [[0, 100]]).forEach(function (r) {
        cropsOn(input.plantings, b, date, r).forEach(function (n) { if (seen.indexOf(n) < 0) seen.push(n); });
      });
      if (seen.length) crops[b] = seen.join("・");
    });

    var entry = {
      date: date,
      title: (tags.length ? tags.join("・") : "記録") + "（" + bedsSummary(beds, ranges) + "）",
      body: lines.join("\n"),
      rows: beds,
      crops: crops,
      tags: tags.slice(),
      saved: (input.now || new Date()).toISOString(),
      via: "field"
    };
    if (qty !== "") {
      entry.qty = Number(qty); entry.unit = unit;
      if (qtyFor) entry.qtyFor = qtyFor;
      if (qtyPer) entry.qtyPer = qtyPer;
    }
    if (Object.keys(ranges).length) entry.ranges = ranges;

    // 写真の畝：1つだけ選んでいればその畝、複数なら空（journal.html と同じ形）
    var photos = null;
    if (shots.length) {
      photos = {};
      shots.forEach(function (s, i) {
        photos["p" + (i + 1)] = {
          thumb: s.thumb,
          file: s.file || ("field_" + date.replace(/-/g, "") + "_" + (i + 1) + ".jpg"),
          row: beds.length === 1 ? beds[0] : "",
          taken: s.taken || ""
        };
      });
    }

    return { ok: true, id: input.id || newId(date), ym: date.slice(0, 7), entry: entry, photos: photos };
  }

  /* 端末に貯めた記録から、農園日誌の「書き出しファイル」と同じ形を作る。
     journal.html の「読み込む」がそのまま受け付ける（app:"farm-journal", version:1）。
     同じIDは上書きなので、2回読み込んでも記録は増えない。 */
  /* 作業指示書の項目ごとの結果（現場で押した「終わった／途中まで／やめた」）を書き出し用にまとめる。
     done = { 項目id: { status, at, recId } }。押していない項目は "todo"。
     次の相談で Claude が読み、積み残しを引き継ぐ。 */
  function summarizeResults(inst, done) {
    if (!inst) return null;
    done = done || {};
    var items = [];
    inst.sections.forEach(function (s) {
      s.items.forEach(function (it) {
        var d = done[it.id];
        items.push({ id: it.id, label: it.label, title: it.title, where: it.where,
          status: d ? d.status : "todo", at: d ? d.at : "", recId: d && d.recId ? d.recId : "" });
      });
    });
    return { id: inst.id, title: inst.title, items: items };
  }

  function buildExport(recs, now, results) {
    var journal = {}, photos = {}, n = 0, np = 0;
    recs.forEach(function (r) {
      if (!r || !r.id || !r.ym || !r.entry) return;
      if (!journal[r.ym]) journal[r.ym] = {};
      journal[r.ym][r.id] = r.entry;
      n++;
      if (r.photos) { photos[r.id] = r.photos; np += Object.keys(r.photos).length; }
    });
    return {
      payload: {
        app: "farm-journal", version: 1,
        exportedAt: (now || new Date()).toISOString(),
        withPhotos: np > 0,
        entries: n,
        source: "field",
        // 日誌の「読み込む」はこの項目を使わない（相談用）。指示書の項目ごとの結果
        instructionResults: results || null,
        journal: journal, photos: photos
      },
      entries: n, photoCount: np,
      fileName: "hatake-" + stampStr(now) + ".json"
    };
  }

  /* 作付けデータの取り込み（作物名を畝に表示するためだけに使う）。
     農園アプリ本体の「エクスポート」ファイル {exportDate, plantings, plans} を受け付ける。 */
  function parsePlantings(obj) {
    var list = Array.isArray(obj) ? obj : (obj && obj.plantings);
    if (list && !Array.isArray(list) && typeof list === "object") list = Object.keys(list).map(function (k) { return list[k]; });
    if (!Array.isArray(list)) return null;
    var out = list.filter(function (p) { return p && p.ridgeId && p.cropName; }).map(function (p) {
      return { ridgeId: p.ridgeId, cropName: p.cropName, plantDate: p.plantDate || "", harvestDate: p.harvestDate || "",
        status: p.status || "", from: p.from == null ? 0 : Number(p.from), to: p.to == null ? 100 : Number(p.to) };
    });
    return out;
  }
  // 作付けファイルがいつ時点のものか（本体の exportDate）。分からなければ ""
  function plantingsAsOf(obj) {
    var d = obj && (obj.exportDate || obj.exportedAt);
    return typeof d === "string" && /^\d{4}-\d{2}-\d{2}/.test(d) ? d.slice(0, 10) : "";
  }

  function daysSince(iso, now) {
    if (!iso) return Infinity;
    return ((now || new Date()) - new Date(iso)) / 86400000;
  }
  // 片付けてよい記録：ファイルにしてから PURGE_DAYS 日以上たったものだけ
  // （ファイルの送り忘れ・読み込み忘れに気づく猶予を残す）
  var PURGE_DAYS = 7;
  function canPurge(rec, now) { return !!(rec && rec.exportedAt) && daysSince(rec.exportedAt, now) >= PURGE_DAYS; }
  // まだファイルにしていない記録のうち、一番古いものが何日前か（なければ 0）
  function oldestUnsentDays(recs, now) {
    var d = 0;
    recs.forEach(function (r) { if (r && !r.exportedAt && r.queued) d = Math.max(d, daysSince(r.queued, now)); });
    return d;
  }

  /* ---------- 作業指示書 ----------
     チャットの Claude が A4 の PDF と一緒に作る JSON（形式は field/作業指示書の形式.md）。
     { app:"farm-instruction", version:1, id, title, notes:[…],
       sections:[{ name, note, date, items:[{ id, label, title, where, beds:[畝ID], tags:[作業], qty, unit, steps:[…] }] }],
       bring:[{ group, items:[…] }] }
     読めない項目は捨て、画面と記録に必要な形にそろえる。 */
  function str(v) { return v == null ? "" : String(v).trim(); }
  function parseInstruction(obj) {
    if (!obj || obj.app !== "farm-instruction" || !Array.isArray(obj.sections)) return null;
    var seen = {};
    var sections = obj.sections.map(function (s, si) {
      var items = (Array.isArray(s && s.items) ? s.items : []).map(function (it, ii) {
        if (!it || !str(it.title)) return null;
        var id = str(it.id) || ("s" + si + "i" + ii);
        while (seen[id]) id += "_"; seen[id] = 1;
        var beds = (Array.isArray(it.beds) ? it.beds : []).filter(function (b) { return /^F[12]R[1-6]$/.test(b); });
        var tags = (Array.isArray(it.tags) ? it.tags : []).filter(function (t) { return TAGS.indexOf(t) >= 0; });
        var qty = it.qty === "" || it.qty == null || !(Number(it.qty) >= 0) ? "" : Number(it.qty);
        var unit = UNITS.indexOf(str(it.unit)) >= 0 ? str(it.unit) : "";
        if (qty !== "" && !unit) qty = "";   // 単位のない数量は使わない
        return {
          id: id, label: str(it.label), title: str(it.title), where: str(it.where),
          beds: beds, tags: tags, qty: qty, unit: unit,
          qtyFor: tags.indexOf(str(it.qtyFor)) >= 0 ? str(it.qtyFor) : (tags[0] || ""),
          steps: (Array.isArray(it.steps) ? it.steps : [it.steps]).map(str).filter(Boolean),
          date: /^\d{4}-\d{2}-\d{2}$/.test(str(it.date)) ? str(it.date) : ""
        };
      }).filter(Boolean);
      return { name: str(s && s.name), note: str(s && s.note),
        date: /^\d{4}-\d{2}-\d{2}$/.test(str(s && s.date)) ? str(s.date) : "", items: items };
    }).filter(function (s) { return s.items.length; });
    if (!sections.length) return null;
    var bring = (Array.isArray(obj.bring) ? obj.bring : []).map(function (g) {
      return { group: str(g && g.group), items: (Array.isArray(g && g.items) ? g.items : []).map(str).filter(Boolean) };
    }).filter(function (g) { return g.items.length; });
    var title = str(obj.title) || "作業指示書";
    return {
      id: str(obj.id) || title,
      title: title,
      notes: (Array.isArray(obj.notes) ? obj.notes : [obj.notes]).map(str).filter(Boolean),
      sections: sections, bring: bring
    };
  }

  /* 指示書の1項目を「終わった」「途中まで」で日誌の記録にする。
     畝か作業が書かれていない項目は、入力画面で補ってもらう（needForm）。
     数量は指示書の予定の値なので、畝が複数なら「合計」として扱う。 */
  function recordFromItem(item, opts) {
    opts = opts || {};
    if (!item.beds.length || !item.tags.length) return { ok: false, needForm: true, error: "畝か作業が指示書に書かれていません" };
    var part = opts.status === "part";
    var memo = "指示書「" + (item.label ? item.label + " " : "") + item.title + "」" +
      (item.where ? "　場所：" + item.where : "") + (part ? "\n途中まで" : "") + (opts.memo ? "\n" + opts.memo : "");
    var useQty = !part && item.qty !== "";
    return buildRecord({
      date: opts.date, beds: item.beds, tags: item.tags,
      qty: useQty ? item.qty : "", unit: item.unit, qtyFor: item.qtyFor, qtyPer: "total",
      memo: memo, plantings: opts.plantings, now: opts.now, id: opts.id
    });
  }

  var api = {
    parseInstruction: parseInstruction, recordFromItem: recordFromItem, summarizeResults: summarizeResults,
    FIELDS: FIELDS, TAGS: TAGS, UNITS: UNITS, PHRASES: PHRASES, SPRAY_TODO: SPRAY_TODO, PURGE_DAYS: PURGE_DAYS,
    shortCrop: shortCrop, isOverdue: isOverdue, activeList: activeList, plantingsAsOf: plantingsAsOf, daysSince: daysSince, canPurge: canPurge, oldestUnsentDays: oldestUnsentDays,
    todayStr: todayStr, stampStr: stampStr, uneNo: uneNo, bedShort: bedShort, bedsSummary: bedsSummary,
    bedsWestToEast: bedsWestToEast, cropsOn: cropsOn, buildRecord: buildRecord,
    segmentsFor: segmentsFor, mergeRanges: mergeRanges, rangeText: rangeText,
    buildExport: buildExport, parsePlantings: parsePlantings, newId: newId
  };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.FieldCore = api;
})(this);
