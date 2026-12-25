// Kiểm đường ghi / đọc / cảnh báo GIÁ THỊ TRƯỜNG của Apps Script (R19 25/12/2026).
//
// Canh các lỗi: "23,500" lưu thành 23; giá sai thang lọt vào sheet; thứ 7 / CN
// sinh dòng giả; giá LME cũ mang ngày mới; thiếu giá SMM mà không ai được báo.
//
// Chạy:  npx vite-node tools/kiem-gas-gia.mjs
import fs from 'node:fs';
import { spawnSync } from 'node:child_process';
import { napGas, vn } from './gas-gia.mjs';

let hong = 0;
const ok = (ten, dieu, them = '') => {
  console.log(`${dieu ? '✅' : '❌'} ${ten}${them ? ' — ' + them : ''}`);
  if (!dieu) hong++;
};
const bang = (ten, thuc, mong) => ok(ten, thuc === mong, thuc === mong ? '' : `được ${JSON.stringify(thuc)}, cần ${JSON.stringify(mong)}`);
// Mỗi nhóm bọc try để hàm chưa có chỉ làm đỏ nhóm đó, không dừng cả bài.
const nhom = (ten, fn) => {
  console.log(`\n── ${ten} ──`);
  try { fn(); } catch (e) { ok(`${ten}: chạy được`, false, e.message); }
};

const COT9 = ['date', 'lme_usd', 'shfe_cny', 'smm_cny', 'smm_move', 'smm_usd', 'usd_vnd', 'cny_vnd', 'fetched_at'];
const COT11 = [...COT9, 'lme_date', 'shfe_date'];
const COT = [...COT11, 'usd_vcb', 'cny_vcb'];
const dong = (date, o = {}) => COT.map((c) => (c === 'date' ? date : c === 'fetched_at' ? '12:33' : o[c] ?? ''));
const coSheet = (g, ...ds) => g.taoTab('MARKET_PRICES', [COT, ...ds]);
const T4 = '2026-12-23', T3 = '2026-12-22', T5 = '2026-12-24', T6 = '2026-12-25', T7 = '2026-12-26', CN = '2026-12-27', T2 = '2026-12-28';
const DU = { lme: '2615.00', shfe: '18835.00', smm: 18640, smmMove: -440, usd: 26000, cny: 3600, smmDate: T4, lmeDate: T3, shfeDate: T3 };

nhom('1. soSach_', () => {
  const { GS } = napGas();
  for (const [vao, ra] of [['23,500', 23500], ['23,500.50', 23500.5], [' 18640 ', 18640], ['18\u00a0640', 18640],
    [18640, 18640], ['2615.00', 2615], ['-440', -440], ['18,5', null], ['', null], [null, null], [undefined, null], ['---', null], [NaN, null]])
    bang(`soSach_(${typeof vao === 'number' ? vao : JSON.stringify(vao)})`, GS.soSach_(vao), ra);
});

nhom('2. storeMarket qua doPost', () => {
  const g = napGas();
  coSheet(g, dong(T3, { smm_cny: 23400 }));
  const kq = g.store({ ...DU, smm: '23,500' });
  ok('trả ok + ghi', kq.ok === true && kq.ghi === true && Array.isArray(kq.tuChoi) && !kq.tuChoi.length, JSON.stringify(kq));
  const d = g.dong().at(-1);
  bang('số dòng', g.dong().length, 2);
  bang('smm "23,500" lưu 23500', d.smm_cny, 23500);
  bang('lme', d.lme_usd, 2615);
  bang('lme_date', d.lme_date, T3);
  bang('shfe_date', d.shfe_date, T3);
  bang('smm_usd = smm × cny / usd', d.smm_usd, Math.round(23500 * 3600 / 26000 * 10) / 10);
  const g2 = napGas();
  const sai = g2.store(DU, { secret: 'sai' });
  ok('sai secret ⇒ không ghi', sai.ok === false && g2.dong().length === 0);
});

nhom('3. Khoảng hợp lý', () => {
  const g = napGas();
  coSheet(g, dong(T4, { lme_usd: 2600, lme_date: T3 }));
  const kq = g.store({ lme: 26150, lmeDate: T4 });
  bang('ô giữ số cũ', g.dong().at(-1).lme_usd, 2600);
  bang('ngày đi kèm cũng giữ', g.dong().at(-1).lme_date, T3);
  ok('tuChoi trả về', kq.tuChoi?.length === 1 && kq.tuChoi[0].truong === 'lme_usd' && kq.tuChoi[0].giaTri === 26150 && /1000/.test(kq.tuChoi[0].lyDo), JSON.stringify(kq.tuChoi));
  const log = g.dong('MARKET_LOG');
  bang('MARKET_LOG thêm 1 dòng', log.length, 1);
  ok('cột MARKET_LOG', g.tieuDe('MARKET_LOG').join() === 'time,nguon,truong,gia_tri,ly_do' && log[0].nguon === 'github-actions');
  const kq2 = g.store({ smm: 18640, smmMove: 9999 });
  ok('smm_move ngoài khoảng bị từ chối', kq2.tuChoi.some((x) => x.truong === 'smm_move'));
});

nhom('4. Biên độ nhảy', () => {
  const g = napGas();
  coSheet(g, dong(T3, { smm_cny: 19080, usd_vcb: 26000 }));
  const kq = g.store({ smm: 23500, smmMove: 100, usd: 29000 });
  ok('SMM +23% bị từ chối', kq.tuChoi.some((x) => x.truong === 'smm_cny' && /19080/.test(x.lyDo)), JSON.stringify(kq.tuChoi));
  ok('tỷ giá +11,5% bị từ chối', kq.tuChoi.some((x) => x.truong === 'usd_vcb'));
  ok('mọi giá bị từ chối ⇒ không thêm dòng', kq.ghi === false && g.dong().length === 1);
  const g1 = napGas();
  coSheet(g1, dong(T3, { smm_cny: 19080 }));
  g1.store({ smm: 23500, smmMove: 100, lme: 2600 });
  ok('smm bị từ chối ⇒ smm_move bỏ theo', g1.dong().at(-1).smm_cny === '' && g1.dong().at(-1).smm_move === '');
  const g2 = napGas();
  coSheet(g2, dong('2026-11-23', { smm_cny: 19080 }));
  g2.store({ smm: 23500 });
  bang('mốc cách 30 ngày ⇒ nhận', g2.dong().at(-1).smm_cny, 23500);
  const g3 = napGas();
  coSheet(g3, dong('2026-12-15', { smm_cny: 26000 }), dong(T3, { smm_cny: 19080 }), dong(T4, {}));
  g3.store({ smm: 19500 });
  bang('so với giá khác rỗng GẦN NHẤT', g3.dong().at(-1).smm_cny, 19500);
});

nhom('4b. Số sai thang có sẵn trong sheet không được làm mốc', () => {
  const g = napGas();
  coSheet(g, dong(T3, { smm_cny: 19080 }), dong(T4, { smm_cny: 23 })); // 23 = lỗi "23,500" cũ
  const kq = g.store({ smm: 19000, smmMove: 0 });
  ok('bỏ mốc ngoài khoảng ⇒ nhận, smm_move 0 hợp lệ', !kq.tuChoi.length && g.dong().at(-1).smm_cny === 19000 && g.dong().at(-1).smm_move === 0, JSON.stringify(kq.tuChoi));
  const kq2 = g.store({ smm: 25000 });
  ok('vẫn so với mốc đúng gần nhất', kq2.tuChoi.some((x) => x.truong === 'smm_cny'), JSON.stringify(kq2.tuChoi));
});

nhom('5. Cuối tuần', () => {
  const g = napGas({ now: vn(T7) });
  coSheet(g, dong(T6, { smm_cny: 18640, lme_usd: 2600 }));
  const kq = g.store({ lme: 2615, shfe: 18835, usd: 26000, cny: 3600, lmeDate: T6, shfeDate: T6 });
  ok('T7 không SMM ⇒ không thêm dòng', g.dong().length === 1 && kq.ghi === false && /cuối tuần/.test(kq.msg), JSON.stringify(kq));
  g.store({ smm: 18700, smmDate: T7, lme: 2615 });
  ok('T7 có SMM đúng ngày ⇒ có dòng', g.dong().length === 2 && g.dong().at(-1).date === T7);
});

nhom('6. smmDate khác hôm nay', () => {
  const g = napGas();
  const kq = g.store({ ...DU, smmDate: T3 });
  const d = g.dong().at(-1);
  ok('SMM và smm_move không ghi', d.smm_cny === '' && d.smm_move === '' && d.smm_usd === '');
  bang('LME vẫn ghi', d.lme_usd, 2615);
  bang('không tính là từ chối', kq.tuChoi.length, 0);
  const g2 = napGas();
  g2.store({ smm: 18640, smmDate: 'hôm nay', lme: 2615, lmeDate: '2020-01-01', shfe: 18800, shfeDate: '2027-06-01' });
  const d2 = g2.dong().at(-1);
  ok('ngày sai dạng / quá cũ / tương lai ⇒ coi như không có', d2.smm_cny === 18640 && d2.lme_date === '' && d2.shfe_date === '');
});

nhom('7. Ghi đè cùng ngày', () => {
  const g = napGas();
  g.store(DU);
  g.store({ lme: null, smm: null });
  let d = g.dong().at(-1);
  ok('giá rỗng không xoá số cũ (cả ngày)', g.dong().length === 1 && d.lme_usd === 2615 && d.smm_cny === 18640 && d.lme_date === T3);
  g.store({ lme: 2630, lmeDate: T4 });
  d = g.dong().at(-1);
  ok('LME mới đi kèm ngày mới', d.lme_usd === 2630 && d.lme_date === T4 && d.shfe_date === T3);
  g.store({ lme: 2640 });
  d = g.dong().at(-1);
  ok('LME mới không kèm ngày ⇒ lme_date rỗng', d.lme_usd === 2640 && d.lme_date === '');
});

nhom('8. Sheet tiêu đề cũ 9 cột', () => {
  const g = napGas();
  const cu = [T3, 2600, 18900, 19080, 10, 2641.8, 26000, 3600, '12:33'];
  const sh = g.taoTab('MARKET_PRICES', [COT9, cu]);
  sh.datMaxCot(9);
  const truoc = JSON.stringify(g.dong()[0]);
  g.store(DU);
  ok('hàng 1 có thêm lme_date, shfe_date', g.tieuDe().join() === COT.join(), g.tieuDe().join());
  const sau = g.dong()[0];
  delete sau.lme_date; delete sau.shfe_date; delete sau.usd_vcb; delete sau.cny_vcb;
  bang('dữ liệu cũ nguyên vẹn', JSON.stringify(sau), truoc);
});

nhom('9. docGiaThiTruong_', () => {
  const g = napGas({ now: vn(T2) });
  const sh = g.taoTab('MARKET_PRICES', [COT9,
    [T5, 2600, 18900, 19000, 5, 2600, 26000, 3600, '12:33']]);
  let r = g.GS.docGiaThiTruong_(30);
  ok('sheet chưa có cột ngày ⇒ lme_date, shfe_date = ""', r[0].lme_date === '' && r[0].shfe_date === '');
  sh.getRange(1, 10, 1, 2).setValues([['lme_date', 'shfe_date']]);
  sh.appendRow(dong(T6, { lme_usd: 2610, lme_date: T5, smm_cny: 19080, shfe_cny: 18950, shfe_date: T5 }));
  sh.appendRow(dong(T7, { lme_usd: 2620 }));           // dòng cuối tuần cũ: SMM rỗng, LME không rõ ngày
  sh.appendRow(dong(CN, { shfe_date: '2026-12-01' })); // giá rỗng ⇒ bỏ ngày lẻ loi
  r = g.GS.docGiaThiTruong_(30);
  bang('mới nhất trước', r.map((x) => x.date).join(), [CN, T7, T6, T5].join());
  bang('SMM được lấp', r[0].smm_cny, 19080);
  bang('smm_date là phiên trước', r[0].smm_date, T6);
  bang('dòng cũ không ngày LME', r[3].lme_date, '');
  ok('giá riêng không ngày ⇒ "" (không mượn ngày trên)', r[1].lme_usd === 2620 && r[1].lme_date === '');
  ok('giá rỗng ⇒ lấp cả giá lẫn ngày', r[0].lme_usd === 2620 && r[0].lme_date === '' && r[0].shfe_cny === 18950 && r[0].shfe_date === T5,
    JSON.stringify([r[0].lme_usd, r[0].lme_date, r[0].shfe_cny, r[0].shfe_date]));
  bang('n cắt đúng', g.GS.docGiaThiTruong_(2).map((x) => x.date).join(), [CN, T7].join());
  const kq = g.get({ action: 'market', secret: 'bi-mat', n: '3' });
  ok('doGet market dùng cùng dữ liệu', kq.ok && kq.rows.length === 3 && kq.rows[0].shfe_date === T5);
});

nhom('10. Mọi giá rỗng', () => {
  const g = napGas();
  coSheet(g, dong(T3, { lme_usd: 2600 }));
  const kq = g.store({ lme: null, smm: '', usd: '---' });
  ok('không thêm dòng', kq.ok && kq.ghi === false && g.dong().length === 1, JSON.stringify(kq));
});

nhom('11. smm_usd theo dòng đã gộp', () => {
  const g = napGas();
  g.store({ smm: 18640, usd: 26000, cny: 3600 });
  g.store({ usd: 26500, cny: 3700 });
  bang('tính lại theo tỷ giá mới', g.dong().at(-1).smm_usd, Math.round(18640 * 3700 / 26500 * 10) / 10);
});

const WW = (ds) => ['price/smm', { code: 200, data: { current: ds[0] || {}, historical: ds } }];
const baoSMM = (g) => { const a = []; g.GS.alertThieuSMM_(a); return a; };

nhom('12. Cảnh báo', () => {
  let g = napGas({ now: vn(T6, '08:00') });
  coSheet(g, dong(T4, { smm_cny: 19080 }));
  g.env.urls.push(WW([{ date: T6, average: 18700 }, { date: T5, average: 18888 }]));
  let a = baoSMM(g);
  ok('(a) nguồn có giá ⇒ cảnh báo nặng', a.length === 1 && a[0].includes('24/12/2026') && a[0].includes('18888') && a[0].includes('fetchSMMSang') && a[0].includes('MARKET_LOG'), a[0]);

  g = napGas({ now: vn(T6, '08:00') });
  coSheet(g, dong(T4, { smm_cny: 19080 }));
  g.env.urls.push(WW([{ date: T4, average: 19080 }]));
  a = baoSMM(g);
  ok('(b) nguồn không có, hôm trước có ⇒ đúng 1 dòng nhẹ', a.length === 1 && a[0].includes('không đăng giá ngày 24/12/2026') && a[0].includes('23/12/2026'), a.join(' | '));

  g = napGas({ now: vn(T7, '08:00') });
  coSheet(g, dong(T4, { smm_cny: 19080 }));
  g.env.urls.push(WW([{ date: T4, average: 19080 }]));
  bang('(c) ngày thứ hai của đợt nghỉ ⇒ im lặng', baoSMM(g).length, 0);

  for (const ngay of [CN, T2]) {
    g = napGas({ now: vn(ngay, '08:00') });
    coSheet(g, dong(T4, { smm_cny: 19080 }));
    bang(`(d) sáng ${ngay} ⇒ không cảnh báo`, baoSMM(g).length, 0);
  }

  g = napGas({ now: vn(T6, '08:00') });
  coSheet(g, dong(T5, { smm_cny: 19080 }));
  bang('(e) hôm qua có SMM ⇒ không cảnh báo', baoSMM(g).length, 0);

  g = napGas({ now: vn(T6, '08:00') });
  coSheet(g, dong(T4, { smm_cny: 19080 }));
  a = baoSMM(g); // không khai URL ⇒ mạng giả ném lỗi
  ok('không gọi được nguồn ⇒ cảnh báo', a.length === 1 && a[0].includes('không gọi được nguồn'), a[0]);

  g = napGas({ now: vn(T5, '10:00') });
  coSheet(g, dong(T4, { smm_cny: 19080 }));
  for (let i = 1; i <= 7; i++) g.store({ lme: 26000 + i });
  g.env.now = vn(T6, '08:00');
  a = [];
  g.GS.alertGiaBiTuChoi_(a);
  ok('(f) MARKET_LOG hôm qua ⇒ cảnh báo, tối đa 5 mục', a.length === 1 && a[0].includes('7') && a[0].includes('24/12/2026')
    && (a[0].match(/lme_usd = /g) || []).length === 5, a[0]);
  g.env.urls.push(WW([{ date: T4, average: 19080 }]));
  g.GS.checkDailyAlerts();
  ok('checkDailyAlerts gửi thư có cả hai cảnh báo', g.env.thu.length === 1 && g.env.thu[0].htmlBody.includes('không đăng giá ngày')
    && g.env.thu[0].htmlBody.includes('lme_usd = '));
});

nhom('13. MARKET_LOG tối đa 500 dòng', () => {
  const g = napGas();
  for (let i = 0; i < 520; i++) g.store({ lme: 10000 + i });
  const log = g.dong('MARKET_LOG');
  bang('số dòng', log.length, 500);
  bang('giữ dòng mới nhất', log.at(-1).gia_tri, 10519);
});

const wwNguon = (g, smmNgay) => g.env.urls.push(
  ['price/smm', { code: 200, data: { current: { date: smmNgay, average: 18640, move: -440 } } }],
  ['price/lme', { code: 200, data: { current: { date: T3, average: '2,615.00' } } }],
  ['price/shfe', { code: 200, data: { current: { date: T3, close_price: '18835.00' } } }]);

nhom('Trigger Apps Script (ngày thật + khoá)', () => {
  let g = napGas({ now: vn(T4, '12:30') });
  wwNguon(g, T4);
  g.GS.fetchMarketPrices();
  let d = g.dong().at(-1);
  ok('fetchMarketPrices ghi đủ + ngày', d.smm_cny === 18640 && d.lme_usd === 2615 && d.shfe_cny === 18835 && d.lme_date === T3 && d.shfe_date === T3, JSON.stringify(d));
  ok('có lấy khoá và đã nhả', g.env.khoa.soLan === 1 && !g.env.khoa.dangGiu);

  g = napGas({ now: vn(T4, '12:30') });
  g.env.urls.push(['westmetall', '<td>23. December 2026</td><td>2,590.50</td>']);
  g.GS.fetchMarketPrices();
  d = g.dong().at(-1);
  ok('nguồn dự phòng ⇒ không có ngày', d.lme_usd === 2590.5 && d.lme_date === '', JSON.stringify(d));

  g = napGas({ now: vn(T4, '10:00') });
  wwNguon(g, T4);
  g.GS.fetchSMMSang();
  bang('fetchSMMSang ghi SMM', g.dong().at(-1)?.smm_cny, 18640);
  ok('fetchSMMSang lấy khoá và đã nhả', g.env.khoa.soLan === 1 && !g.env.khoa.dangGiu);
});

nhom('fetchSMMSang lấy kèm LME / SHFE', () => {
  let g = napGas({ now: vn(T2, '10:00') });
  coSheet(g, dong(T6, { smm_cny: 18600 }));
  g.env.urls.push(
    ['price/smm', { code: 200, data: { current: { date: T2, average: 18640, move: -440 } } }],
    ['price/lme', { code: 200, data: { current: { date: T6, average: '2,615.00' } } }],
    ['price/shfe', { code: 200, data: { current: { date: T6, close_price: '18835.00' } } }]);
  g.GS.fetchSMMSang();
  let d = g.dong().at(-1);
  ok('dòng thứ Hai có SMM + LME / SHFE của thứ Sáu', d.date === T2 && d.smm_cny === 18640 && d.lme_usd === 2615 && d.lme_date === T6
    && d.shfe_cny === 18835 && d.shfe_date === T6, JSON.stringify(d));
  g = napGas({ now: vn(T2, '10:00') });
  g.env.urls.push(['price/smm', { code: 200, data: { current: { date: T2, average: 18640, move: 0 } } }]);
  g.GS.fetchSMMSang();
  d = g.dong().at(-1);
  ok('nguồn LME / SHFE hỏng vẫn ghi SMM', d?.smm_cny === 18640 && d.lme_usd === '' && d.lme_date === '' && d.shfe_cny === '', JSON.stringify(d));
});

nhom('backfillMarketHistory không làm lệch cột', () => {
  const g = napGas();
  const sh = g.taoTab('MARKET_PRICES', [COT9, [T3, 2600, 18900, 19080, 10, 2641.8, 26000, 3600, '12:33']]);
  g.store(DU);
  g.env.urls.push(
    ['price/smm', { data: { historical: [{ date: '2026-12-21', average: 19000, move: 5 }] } }],
    ['price/', { data: { historical: [] } }],
    ['westmetall', ''], ['frankfurter', { rates: {} }]);
  g.GS.backfillMarketHistory();
  const d = g.dong();
  bang('3 dòng', d.length, 3);
  ok('dòng hằng ngày giữ lme_date', d.at(-1).date === T4 && d.at(-1).lme_date === T3 && d.at(-1).shfe_date === T3, JSON.stringify(d.at(-1)));
  ok('dòng backfill để trống ngày', d[0].date === '2026-12-21' && d[0].lme_date === '' && d[0].fetched_at.startsWith('backfill'));
  bang('tiêu đề', sh.getDataRange().getValues()[0].join(), COT.join());
});

nhom('14. market-fetch.yml — job fetch', () => {
  const yml = fs.readFileSync(new URL('../.github/workflows/market-fetch.yml', import.meta.url), 'utf8').replace(/\r/g, '');
  const job = yml.slice(yml.indexOf('\n  fetch:'), yml.indexOf('\n  chup-nen:'));
  for (const chu of ['smmDate', 'lmeDate', 'shfeDate', 'sys.exit(1)', 'tuChoi', "'usdVcb'", "'cnyVcb'", "'usd': usd, 'cny': cny"]) ok(`có "${chu}"`, job.includes(chu));
  const m = job.match(/python3 - <<'EOF'\n([\s\S]*?)\n[ ]*EOF\b/);
  ok('trích được khối Python', !!m);
  if (!m) return;
  const lui = m[1].match(/^ */)[0].length;
  const py = m[1].split('\n').map((l) => l.slice(lui)).join('\n');
  const bin = ['python3', 'python'].find((b) => spawnSync(b, ['--version']).status === 0);
  if (!bin) { console.log('⏭ Bỏ qua kiểm cú pháp Python (máy không có Python)'); return; }
  const r = spawnSync(bin, ['-I', '-c', "import sys; compile(sys.stdin.buffer.read().decode('utf-8'), 'fetch', 'exec')"], { input: py, encoding: 'utf8' });
  ok('cú pháp Python đúng', r.status === 0, r.status === 0 ? '' : r.stderr);
  // Chạy riêng hàm num (cùng luật với soSach_) — chỉ hàm này, không chạy phần gọi mạng.
  const num = py.match(/^def num\(v\):\n(?:[ \t]+.*\n)+/m);
  ok('trích được hàm num', !!num);
  if (!num) return;
  const thu = "import re\n" + num[0] + "\nimport json\nprint(json.dumps([num(x) for x in ['25,720.00','3220,25',' 18640 ',18640,-440,'2,615',None,'-','18,5']]))";
  const r2 = spawnSync(bin, ['-I', '-'], { input: thu, encoding: 'utf8' });
  bang('num() cùng luật soSach_', (r2.stdout || r2.stderr).trim(), '[25720.0, null, 18640.0, 18640.0, -440.0, 2615.0, null, null, null]');
});

// ── Mốc 2: hai cặp cột tỷ giá ──────────────────────────────────────────────
const quy = (smm, cny, usd) => Math.round(smm * cny / usd * 10) / 10;
const bonO = (d) => JSON.stringify([d.usd_vnd, d.cny_vnd, d.usd_vcb, d.cny_vcb]);

nhom('15a. storeMarket usdVcb / cnyVcb', () => {
  const g = napGas();
  coSheet(g, dong(T4, { usd_vnd: 26000, cny_vnd: 3600 }));
  g.store({ usdVcb: 26300, cnyVcb: 3650, usd: 26300, cny: 3650 });
  bang('vào cột VCB, ô giữa thị trường không đổi', bonO(g.dong().at(-1)), '[26000,3600,26300,3650]');
  g.store({ usdVcb: '26,310', cnyVcb: 3651, usd: 99999, cny: 1 });
  bang('có khoá Vcb thì bỏ qua usd / cny', bonO(g.dong().at(-1)), '[26000,3600,26310,3651]');
});

nhom('15b. payload kiểu cũ (workflow trên main)', () => {
  const g = napGas();
  g.store({ usd: 26300, cny: 3650 });
  bang('usd / cny vào cột VCB', bonO(g.dong().at(-1)), '["","",26300,3650]');
});

nhom('15c. Sáng GOOGLEFINANCE, chiều VCB', () => {
  const g = napGas({ now: vn(T4, '10:00'), fx: { usd: 26000, cny: 3600 } });
  wwNguon(g, T4);
  g.GS.fetchSMMSang();
  g.env.now = vn(T4, '16:30');
  g.store({ usdVcb: 26300, cnyVcb: 3650 });
  const d = g.dong().at(-1);
  bang('bốn ô bốn giá trị', bonO(d), '[26000,3600,26300,3650]');
  bang('smm_usd vẫn theo cặp giữa thị trường', d.smm_usd, quy(18640, 3600, 26000));
});

nhom('15d. smm_usd theo thứ tự ưu tiên', () => {
  let g = napGas();
  g.store({ smm: 18640, usdVcb: 26300, cnyVcb: 3650 });
  bang('(2) chỉ có VCB trong dòng', g.dong().at(-1).smm_usd, quy(18640, 3650, 26300));
  g.GS.writeMarketRow_({ usd: 26000, cny: 3600 }, 'fetchMarketPrices');
  bang('(1) có cặp giữa thị trường thì ưu tiên', g.dong().at(-1).smm_usd, quy(18640, 3600, 26000));

  g = napGas();
  coSheet(g, dong('2026-12-21', { usd_vnd: 26000, cny_vnd: 3600 }), dong(T3, { usd_vcb: 26300, cny_vcb: 3650 }));
  g.store({ smm: 18640 });
  bang('(3) mượn cặp gần nhất ≤10 ngày, ưu tiên cặp giữa thị trường', g.dong().at(-1).smm_usd, quy(18640, 3600, 26000));
  g = napGas();
  coSheet(g, dong('2026-12-01', { usd_vnd: 26000, cny_vnd: 3600 }), dong('2026-12-21', { usd_vcb: 26200, cny_vcb: 3640 }),
    dong(T3, { usd_vcb: 26300, cny_vcb: 3650, usd_vnd: 26000 }));
  g.store({ smm: 18640 });
  bang('(3) không có cặp giữa thị trường còn hạn ⇒ cặp VCB mới nhất', g.dong().at(-1).smm_usd, quy(18640, 3650, 26300));
  g = napGas();
  coSheet(g, dong('2026-12-01', { usd_vnd: 26000, cny_vnd: 3600 }), dong(T3, { usd_vnd: 26, cny_vnd: 3600 }));
  g.store({ smm: 18640 });
  bang('cặp quá hạn / ngoài khoảng ⇒ để trống', g.dong().at(-1).smm_usd, '');
});

nhom('15e. docGiaThiTruong_ không lấp cột VCB', () => {
  const g = napGas();
  coSheet(g, dong(T3, { usd_vnd: 26000, usd_vcb: 26300, cny_vcb: 3650 }), dong(T4, { smm_cny: 19080 }));
  const r = g.GS.docGiaThiTruong_(30);
  ok('dòng không có VCB ⇒ ""', r[0].usd_vcb === '' && r[0].cny_vcb === '' && r[1].usd_vcb === 26300 && r[1].cny_vcb === 3650, JSON.stringify(r[0]));
  bang('cột khác vẫn lấp', r[0].usd_vnd, 26000);
  const g2 = napGas();
  g2.taoTab('MARKET_PRICES', [COT9, [T3, 2600, 18900, 19080, 10, 2641.8, 26000, 3600, '12:33']]);
  const r2 = g2.GS.docGiaThiTruong_(30);
  ok('sheet chưa có cột ⇒ ""', r2[0].usd_vcb === '' && r2[0].cny_vcb === '');
});

nhom('15f. Sheet tiêu đề 11 cột (Mốc 1)', () => {
  const g = napGas();
  const sh = g.taoTab('MARKET_PRICES', [COT11, [T3, 2600, 18900, 19080, 10, 2641.8, 26000, 3600, '12:33', T3, T3]]);
  sh.datMaxCot(11);
  const truoc = JSON.stringify(Object.values(g.dong()[0]));
  g.store({ usdVcb: 26300, cnyVcb: 3650 });
  bang('tiêu đề 13 cột', g.tieuDe().join(), COT.join());
  bang('dữ liệu cũ nguyên vẹn', JSON.stringify(Object.values(g.dong()[0]).slice(0, 11)), truoc);
  bang('dòng mới có VCB', g.dong().at(-1).usd_vcb, 26300);
});

nhom('15g. Chốt chặn cột VCB', () => {
  const g = napGas();
  coSheet(g, dong(T3, { usd_vcb: 26000, cny_vcb: 3600, usd_vnd: 29000 }));
  const kq = g.store({ usdVcb: 29000, cnyVcb: 9999 });
  ok('usd_vcb nhảy >8% và cny_vcb ngoài khoảng bị từ chối', kq.tuChoi.some((x) => x.truong === 'usd_vcb' && /26000/.test(x.lyDo))
    && kq.tuChoi.some((x) => x.truong === 'cny_vcb' && /2500/.test(x.lyDo)), JSON.stringify(kq.tuChoi));
  ok('không thêm dòng, có ghi MARKET_LOG', kq.ghi === false && g.dong().length === 1
    && g.dong('MARKET_LOG').map((x) => x.truong).join() === 'usd_vcb,cny_vcb');
});

nhom('workflow — phiên bản action', () => {
  const MOI = { 'actions/checkout': 'v7', 'actions/setup-node': 'v7', 'actions/upload-pages-artifact': 'v5', 'actions/deploy-pages': 'v5' };
  const thay = new Set();
  for (const tep of ['deploy.yml', 'kiem-tra.yml', 'market-fetch.yml']) {
    const yml = fs.readFileSync(new URL('../.github/workflows/' + tep, import.meta.url), 'utf8');
    for (const [, ten, tag] of yml.matchAll(/^\s*-?\s*uses:\s*([^@\s]+)@(\S+)/gm)) {
      if (!MOI[ten]) continue;
      thay.add(ten);
      ok(`${tep}: ${ten}@${tag}`, tag === MOI[ten], tag === MOI[ten] ? '' : `cần @${MOI[ten]}`);
    }
  }
  bang('gặp đủ 4 action', thay.size, 4);
});

console.log(hong ? `\n❌ ${hong} phép kiểm SAI` : '\n✅ Toàn bộ phép kiểm ĐÚNG');
process.exit(hong ? 1 : 0);
