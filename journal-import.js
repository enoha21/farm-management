/* 畑の現場入力（タブレット）の書き出しを日誌へ入れるときの決まり（画面に依存しない。Node では require）
   - 一度取り込んだ記録・日誌で消した記録は、取り込み直しても戻さない（seen）
   - 同じ日・畝・品種の定植/播種で数が違う記録は、どちらを残すか聞く（conflicts）
   - 同じまとまり（作業の始め〜終わり。無ければ日付）の記録は日誌1件にまとめる。元の1件ずつは parts に残す
     （作付けの候補は parts から作るので、番号はタブレットの記録のまま）。防除は農薬管理とつながるのでまとめない */
(function (root) {
  var list = function (journal) {
    var out = [];
    Object.keys(journal || {}).forEach(function (ym) {
      Object.keys(journal[ym] || {}).forEach(function (id) { if (journal[ym][id]) out.push({ ym: ym, id: id, v: journal[ym][id] }); });
    });
    return out;
  };
  var idsOf = function (id, v) { return [id].concat(((v && v.parts) || []).map(function (p) { return p.id; })); };
  var clone = function (o) { return JSON.parse(JSON.stringify(o)); };
  var uniq = function (a) { return a.filter(function (x, i) { return a.indexOf(x) === i; }); };

  // 定植・播種の1件×畝の目印と数
  function plantKeys(r) {
    var e = r.v, tags = e.tags || [];
    var kind = tags.indexOf("定植") >= 0 ? "定植" : tags.indexOf("播種") >= 0 ? "播種" : "";
    if (!kind || !e.crop || !e.crop.cropName || e.qty == null || (e.qtyFor && e.qtyFor !== kind)) return [];
    return (e.rows || []).map(function (bed) {
      return [e.date, bed, kind, e.crop.cropName, (e.crop.variety || "").replace(/[・･\s]/g, "")].join("|");
    });
  }

  // 1回目：何を飛ばすか、どれを聞くかを決める
  function analyze(data, current, seen) {
    seen = seen || {};
    var have = {}, existing = [];
    list(current).forEach(function (c) {
      idsOf(c.id, c.v).forEach(function (i) { have[i] = 1; });
      if (c.v.parts) c.v.parts.forEach(function (p) { existing.push({ ym: c.ym, id: p.id, v: p, entryId: c.id }); });
      else existing.push({ ym: c.ym, id: c.id, v: c.v, entryId: c.id });
    });
    var fresh = [], skipped = [];
    list(data.journal).forEach(function (r) { (have[r.id] || seen[r.id] ? skipped : fresh).push(r); });
    var by = {};
    existing.forEach(function (r) { plantKeys(r).forEach(function (k) { (by[k] = by[k] || []).push({ r: r, here: true }); }); });
    fresh.forEach(function (r) { plantKeys(r).forEach(function (k) { (by[k] = by[k] || []).push({ r: r, here: false }); }); });
    var conflicts = [], asked = {};
    Object.keys(by).forEach(function (k) {
      var m = by[k];
      if (!m.some(function (x) { return !x.here; })) return;
      if (uniq(m.map(function (x) { return x.r.v.qty + (x.r.v.unit || ""); })).length < 2) return;
      var sig = m.map(function (x) { return x.r.id; }).sort().join(",");
      if (asked[sig]) return; asked[sig] = 1;
      var a = k.split("|");
      conflicts.push({ date: a[0], bed: a[1], kind: a[2], cropName: a[3], variety: (m[0].r.v.crop || {}).variety || "",
        options: m.map(function (x) { return { id: x.r.id, here: x.here, qty: x.r.v.qty, unit: x.r.v.unit || "", ranges: (x.r.v.ranges || {})[a[1]] || [[0, 100]] }; }) });
    });
    return { fresh: fresh, skipped: skipped, conflicts: conflicts };
  }

  function section(p, bedName) {
    return "【" + ((p.tags || []).join("・") || "記録") + "】" + (p.rows || []).map(bedName).join("・") + (p.body ? "\n" + p.body : "");
  }
  function autoTitle(e, bedName) {
    return "現場作業：" + ((e.tags || []).join("・") || "記録") + "（" + (e.rows || []).map(bedName).join("・") + "）";
  }
  // 範囲：まとめた中に畝全体の記録がある畝には付けない
  function unionRanges(parts) {
    var whole = {}, out = {};
    parts.forEach(function (p) {
      (p.rows || []).forEach(function (b) {
        var r = p.ranges && p.ranges[b];
        if (!r) whole[b] = 1; else out[b] = (out[b] || []).concat(r);
      });
    });
    Object.keys(out).forEach(function (b) {
      if (whole[b]) { delete out[b]; return; }
      var m = [];
      out[b].slice().sort(function (x, y) { return x[0] - y[0]; }).forEach(function (r) {
        var l = m[m.length - 1];
        if (l && r[0] <= l[1]) l[1] = Math.max(l[1], r[1]); else m.push([r[0], r[1]]);
      });
      out[b] = m;
    });
    return out;
  }
  function addPhotos(target, add) {
    var files = {}, n = 0;
    Object.keys(target).forEach(function (k) { files[target[k].file] = 1; n = Math.max(n, Number(k.slice(1)) || 0); });
    Object.keys(add || {}).forEach(function (k) { if (!files[add[k].file]) { files[add[k].file] = 1; target["p" + (++n)] = add[k]; } });
    return target;
  }

  // 2回目：choices = { 聞いた番号: 残す記録のid | "both" } から、書き込む内容を作る
  function build(data, current, curPhotos, a, choices, opts) {
    var bedName = opts.bedName, now = opts.now || new Date().toISOString();
    var drop = {};
    a.conflicts.forEach(function (c, i) {
      var keep = choices[i];
      if (keep && keep !== "both") c.options.forEach(function (o) { if (o.id !== keep) drop[o.id] = c; });
    });
    var cur = list(current), writes = {}, photos = {}, removes = [], idMap = {};
    var newPhotos = data.photos || {};
    // 今の日誌の側を捨てると選んだもの
    cur.forEach(function (c) {
      if (c.v.parts) {
        var left = c.v.parts.filter(function (p) { return !drop[p.id]; });
        if (left.length === c.v.parts.length) return;
        var e = clone(c.v);
        c.v.parts.forEach(function (p) { if (drop[p.id]) e.body = String(e.body || "").replace(section(p, bedName), "").replace(/\n{3,}/g, "\n\n").trim(); });
        e.parts = left; e.saved = now; c.v = e; writes[c.id] = { ym: c.ym, v: e };
      } else if (drop[c.id]) { removes.push({ ym: c.ym, id: c.id }); c.gone = true; }
    });
    var groups = {}, order = [];
    a.fresh.forEach(function (r) {
      if (drop[r.id]) return;
      var solo = (r.v.tags || []).indexOf("防除") >= 0 || r.v.via !== "field";
      var key = solo ? "solo:" + r.id : (r.v.group || "d:" + r.v.date) + "@" + r.v.date;
      if (!groups[key]) { groups[key] = []; order.push(key); }
      groups[key].push(r);
    });
    order.forEach(function (key) {
      var rs = groups[key].sort(function (x, y) { return String(x.v.saved).localeCompare(String(y.v.saved)); });
      var solo = key.indexOf("solo:") === 0;
      var host = solo ? null : cur.filter(function (c) { return !c.gone && c.v.mergeKey === key; })[0];
      var id, ym = rs[0].v.date.slice(0, 7), entry, pics;
      if (!host && rs.length === 1) {          // 1件だけならそのまま（後から同じまとまりが来たら足せる目印を付ける）
        id = rs[0].id; entry = clone(rs[0].v); if (!solo) entry.mergeKey = key;
        pics = addPhotos({}, newPhotos[id]);
      } else {
        var parts = [], oldBody = "";
        if (host) {
          id = host.id; ym = host.ym; entry = clone(host.v); pics = clone((curPhotos || {})[id] || {});
          parts = entry.parts || [Object.assign({ id: id }, clone(host.v))];
          oldBody = entry.parts ? entry.body : section(parts[0], bedName);
        } else { id = rs[0].id + "_g"; entry = { date: rs[0].v.date, via: "field", mergeKey: key, crops: {} }; pics = {}; }
        var added = rs.map(function (r) { addPhotos(pics, newPhotos[r.id]); return Object.assign({ id: r.id }, r.v); });
        var keepTitle = host && entry.title && entry.title !== entry.autoTitle && entry.parts;
        entry.parts = parts.concat(added);
        entry.tags = uniq((entry.tags || []).concat.apply(entry.tags || [], added.map(function (p) { return p.tags || []; })));
        entry.rows = uniq((entry.rows || []).concat.apply(entry.rows || [], added.map(function (p) { return p.rows || []; }))).sort();
        entry.crops = entry.crops || {};
        added.forEach(function (p) { Object.keys(p.crops || {}).forEach(function (b) {
          entry.crops[b] = uniq((entry.crops[b] ? entry.crops[b].split("・") : []).concat(p.crops[b].split("・"))).join("・"); }); });
        var rg = unionRanges(entry.parts);
        if (Object.keys(rg).length) entry.ranges = rg; else delete entry.ranges;
        entry.body = [oldBody].concat(added.map(function (p) { return section(p, bedName); })).filter(Boolean).join("\n\n");
        entry.autoTitle = autoTitle(entry, bedName);
        if (!keepTitle) entry.title = entry.autoTitle;
        ["qty", "unit", "qtyFor", "qtyPer", "crop", "group"].forEach(function (k) { delete entry[k]; });
        entry.saved = now;
      }
      writes[id] = { ym: ym, v: entry };
      if (Object.keys(pics).length) photos[id] = pics;
      rs.forEach(function (r) { idMap[r.id] = id; });
    });
    // 捨てた記録の写真は、残した方へ移す
    a.conflicts.forEach(function (c, i) {
      var keep = choices[i]; if (!keep || keep === "both") return;
      var target = idMap[keep] || (cur.filter(function (x) { return idsOf(x.id, x.v).indexOf(keep) >= 0; })[0] || {}).id;
      if (!target) return;
      c.options.forEach(function (o) {
        var src = o.id === keep ? null : (newPhotos[o.id] || (curPhotos || {})[o.id]);
        if (src) photos[target] = addPhotos(photos[target] || clone((curPhotos || {})[target] || {}), src);
      });
    });
    // 次からは戻さない番号（飛ばした分・取り込んだ分・捨てた分）
    var seenAdd = uniq(list(data.journal).map(function (r) { return r.id; }).concat(Object.keys(drop)));
    var results = data.instructionResults ? clone([].concat(data.instructionResults)) : null;
    (results || []).forEach(function (r) { (r.items || []).forEach(function (it) { if (idMap[it.recId]) it.recId = idMap[it.recId]; }); });
    return { writes: writes, photos: photos, removes: removes, seenAdd: seenAdd, instructionResults: results };
  }

  var api = { analyze: analyze, build: build, idsOf: idsOf };
  if (typeof module !== "undefined" && module.exports) module.exports = api; else root.JournalImport = api;
})(this);
