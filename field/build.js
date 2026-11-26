// タブレットに入れる1ファイル版 hatake.html を作る
//   node field/build.js
// index.html の <script src="core.js"> を中身に置き換え、通信を一切禁止する設定（CSP）を入れる。
const fs = require("fs"), path = require("path");
const dir = __dirname;
let html = fs.readFileSync(path.join(dir, "index.html"), "utf8");
const core = fs.readFileSync(path.join(dir, "core.js"), "utf8");

const tag = '<script src="core.js"></script>';
if (!html.includes(tag)) throw new Error("core.js の読み込みが見つかりません");
html = html.replace(tag, () => "<script>\n" + core + "\n</script>");

const csp = `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:; connect-src 'none'; form-action 'none'">`;
if (!html.includes("<!--CSP-->")) throw new Error("CSP の差し込み位置が見つかりません");
html = html.replace("<!--CSP-->", csp);

if (/<script[^>]+src=|<link[^>]+href=|https?:\/\//i.test(html.replace(/<!--[\s\S]*?-->/g, "")))
  throw new Error("外部への参照が残っています");

fs.writeFileSync(path.join(dir, "hatake.html"), html);
console.log("hatake.html を作りました（" + Math.round(html.length / 1024) + "KB）");
