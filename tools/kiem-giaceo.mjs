// Kiểm khối "GIÁ HÔM NAY" của bảng Giám đốc (R19) — khối này chỉ hiện sau đăng nhập
// nên UAT trình duyệt không tới được; dựng thẳng component với giờ cố định.
//
// Chạy:  npx vite-node tools/kiem-giaceo.mjs
import React from 'react';
import { renderToString } from 'react-dom/server';

const M = await import('../src/components/GiaHomNayCEO.jsx').catch(() => ({}));

let hong = 0;
const ok = (ten, dieu, them = '') => {
  console.log(`${dieu ? '✅' : '❌'} ${ten}${them ? ' — ' + them : ''}`);
  if (!dieu) hong++;
};

/** Mốc theo giờ Việt Nam (UTC+7). 21/12/2026 là thứ Hai. */
const vn = (ngay, gio) => Date.UTC(2026, 11, ngay, gio - 7);
/** HTML đã bỏ chú thích ngăn text của react-dom/server; null nếu không dựng được. */
const ve = (marketData, { mo = false, bayGio = vn(23, 14) } = {}) => {
  if (!M.GiaHomNayCEO) return null;
  try {
    return renderToString(React.createElement(M.GiaHomNayCEO, { marketData, mo, onDoi: () => {}, bayGio }))
      .replace(/<!-- -->/g, '');
  } catch (e) { console.log(e.message); return null; }
};
const dong = (ngay, smm, them = {}) => ({
  date: `2026-12-${ngay}`, smm_date: `2026-12-${ngay}`, smm_cny: smm, smm_move: 35,
  lme_usd: 3000, usd_vnd: 26050, ...them,
});
const MUITEN = /▲\+|▼\d/;

console.log('── Dòng đầu ──');
const a = ve([dong('23', 20100), dong('22', 20065)]);
ok('SMM mới → có mũi tên smm_move', !!a && a.includes('▲+35'));
ok('  …không có chữ "(ngày"', !!a && !a.includes('(ngày'));
ok('  …tiêu đề ghi ngày dòng mới nhất', !!a && a.includes('GIÁ NHÔM 2026-12-23') && a.includes('▼ 7 ngày'));
const b = ve([dong('23', 20000, { smm_date: '2026-12-21' }), dong('22', 20000, { smm_date: '2026-12-21' }), dong('21', 20000)]);
ok('SMM cũ 2 phiên → có "(ngày 21/12)"', !!b && b.includes('(ngày 21/12)'));
ok('  …KHÔNG có mũi tên', !!b && !MUITEN.test(b));

console.log('── LME & USD ──');
const c = ve([dong('23', 20100, { lme_date: '2026-12-22' })]);
ok('có lme_date → "LME (22/12):"', !!c && c.includes('LME (22/12):'));
ok('máy chủ cũ không có lme_date → "LME:"', !!a && a.includes('LME:') && !a.includes('LME ('));
const d = ve([dong('23', 20100, { usd_vcb: 26100 })]);
ok('USD lấy VCB khi có, kèm title Vietcombank',
  !!d && d.includes('title="Vietcombank chuyển khoản"') && d.includes('26.100') && !d.includes('26.050'));
ok('không có VCB → giữa thị trường',
  !!a && a.includes('title="tỷ giá giữa thị trường"') && a.includes('26.050'));

console.log('── Bảng 7 ngày ──');
// thứ tự máy chủ: mới nhất trước; 19/12 là thứ Bảy lặp giá, 18/12 có hai dòng
const bang = [dong('21', 20100), dong('19', 20000), dong('18', 20000), dong('18', 19000), dong('17', 19900),
  dong('16', 19800), dong('15', 19700), dong('14', 19600), dong('11', 19500)];
const e = ve(bang, { mo: true, bayGio: vn(21, 14) });
const hang = [...(e || '').matchAll(/<tr [^>]*>(.*?)<\/tr>/g)].map((m) => m[1]).filter((h) => /\d\d-\d\d<\/td>/.test(h));
const ngay = hang.map((h) => h.match(/(\d\d-\d\d)<\/td>/)[1]);
ok('7 dòng, mỗi ngày một dòng dù dữ liệu trùng ngày',
  ngay.join() === '12-21,12-19,12-18,12-17,12-16,12-15,12-14', ngay.join());
const t7 = hang[1] || '';
ok('thứ Bảy lặp giá → cột "±" là "—"', t7.includes('>—</td>'));
ok('  …ô SMM có title "giá SMM ngày 18/12"', t7.includes('title="giá SMM ngày 18/12"'));
ok('dòng phiên thật → có "+35", không title', !!hang[0]?.includes('>+35</td>') && !hang[0].includes('title='));
ok('đóng → không có bảng, có "▼ 7 ngày"; mở → "▲ thu gọn"', !!a && !a.includes('<table') && !!e && e.includes('▲ thu gọn'));

console.log('── Không có dữ liệu ──');
ok('marketData rỗng → không dựng gì, không ném lỗi', ve([]) === '');

console.log(hong ? `\n${hong} phép kiểm SAI` : '\nToàn bộ phép kiểm ĐÚNG');
process.exit(hong ? 1 : 0);
