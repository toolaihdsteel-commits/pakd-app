// Kiểm gói dựng ra (chạy SAU `vite build`):  node tools/kiem-bundle.mjs
// Chặn: quay lại Tailwind CDN, mất preflight / sai thứ tự CSS, gói JS mở trang phình lại,
// Chart.js hoặc tab lớn bị kéo ngược vào gói chính.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const DIST = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'dist');
const TRAN_VAO = 500000;       // byte — tệp JS vào
const TRAN_TAI_NGAY = 520000;  // byte — tệp vào + mọi chunk import tĩnh / modulepreload

let loi = 0;
const kiem = (dat, ten, them = '') => { console.log(`${dat ? '✅' : '❌'} ${ten}${them ? ' — ' + them : ''}`); if (!dat) loi++; };
if (!fs.existsSync(path.join(DIST, 'index.html'))) { console.log('❌ chưa có dist/index.html — chạy `vite build` trước'); process.exit(1); }

const doc = (f) => fs.readFileSync(path.join(DIST, 'assets', f), 'utf8');
const co = (f) => fs.statSync(path.join(DIST, 'assets', f)).size;
const html = fs.readFileSync(path.join(DIST, 'index.html'), 'utf8');
const tepJs = fs.readdirSync(path.join(DIST, 'assets')).filter((f) => f.endsWith('.js'));

// ── Tailwind dựng tĩnh ──
kiem(!html.includes('cdn.tailwindcss.com'), 'index.html không còn Tailwind CDN');
const css = [...html.matchAll(/href="[^"]*\/assets\/([^"]+\.css)"/g)].map((m) => doc(m[1])).join('\n');
kiem(/\.font-semibold\{font-weight:600\}/.test(css), 'CSS có .font-semibold');
const viTriPre = css.search(/border-width:0;border-style:solid/);
kiem(viTriPre >= 0 && /:disabled\{cursor:default\}/.test(css), 'CSS có preflight');
kiem(viTriPre > css.indexOf('.modal-box') && css.indexOf('.modal-box') > 0, 'preflight đứng SAU luật của app (như bản CDN)');
kiem(/^\s*(@charset "[^"]*";)?\s*@import/.test(css), '@import font đứng đầu tệp CSS');

// ── Kích thước JS ──
const vao = (html.match(/<script[^>]*type="module"[^>]*src="[^"]*\/assets\/([^"]+\.js)"/) || [])[1];
kiem(!!vao, 'tìm thấy tệp JS vào', vao);
if (vao) {
  const ngay = new Set();
  const di = (f) => {
    if (ngay.has(f) || !tepJs.includes(f)) return;
    ngay.add(f);
    // import tĩnh: import…from"./x.js" · import"./x.js" · export…from"./x.js" (không tính import("./x.js"))
    for (const m of doc(f).matchAll(/(?:\bfrom|\bimport)\s*["']\.\/([^"']+\.js)["']/g)) di(m[1]);
  };
  di(vao);
  for (const m of html.matchAll(/rel="modulepreload"[^>]*href="[^"]*\/assets\/([^"]+\.js)"/g)) di(m[1]);
  const tong = [...ngay].reduce((s, f) => s + co(f), 0);
  kiem(co(vao) <= TRAN_VAO, `tệp JS vào ≤ ${TRAN_VAO} byte`, `${co(vao)} byte`);
  kiem(tong <= TRAN_TAI_NGAY, `tổng JS tải ngay ≤ ${TRAN_TAI_NGAY} byte`, `${tong} byte / ${ngay.size} tệp`);

  // ── Chunk riêng ── (Chart.js nhận theo chuỗi lỗi đặc trưng trong mã của nó, vì tên tệp do Vite đặt)
  const chart = tepJs.filter((f) => doc(f).includes('Canvas is already in use'));
  kiem(chart.length === 1 && !ngay.has(chart[0]), 'Chart.js nằm ở chunk riêng', chart.join(', '));
  for (const t of ['MarketTab', 'EastMoneyChart', 'CashFlowTab']) {
    const c = tepJs.filter((f) => f.startsWith(t + '-'));
    kiem(c.length === 1 && !ngay.has(c[0]), `${t} nằm ở chunk riêng`, c.join(', '));
  }
}

console.log(loi ? `\n❌ ${loi} phép kiểm gói sai` : '\n✅ Gói dựng ra đạt');
process.exit(loi ? 1 : 0);
