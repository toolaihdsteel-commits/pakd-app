// Kiểm LOGIC NGÀY CỦA GIÁ THỊ TRƯỜNG — phiên SMM thật, thống kê theo phiên, giá cũ (R19).
//
// Lỗi gốc: máy chủ lấp ô trống bằng giá phiên trước, sheet cũ còn dòng trùng ngày,
// nên SMA / hồi quy / "Δ 7 ngày" đếm theo DÒNG bị lệch và giá cũ hiện như giá mới.
//
// Chạy:  npx vite-node tools/kiem-giathitruong.mjs
import {
  gopTheoNgay, laPhienSMM, locPhienSMM, thongKeSMM, sma30TheoPhien,
  ngayMongDoi, doCuGia, nhanNgay, ngayGiaSMM, tyGiaHien, taoGopGoi,
} from '../src/lib/giathitruong.js';

let hong = 0;
const ok = (ten, dieu, them = '') => {
  console.log(`${dieu ? '✅' : '❌'} ${ten}${them ? ' — ' + them : ''}`);
  if (!dieu) hong++;
};
const gan = (a, b, e = 1e-6) => a != null && Math.abs(a - b) < e;

const NGAY = 86400000;
const iso = (t) => new Date(t).toISOString().slice(0, 10);
const cuoiTuan = (d) => [0, 6].includes(new Date(d + 'T00:00:00Z').getUTCDay());
const dong = (date, usd, them = {}) => ({ date, smm_cny: usd * 8, smm_usd: usd, smm_date: date, ...them });
const ngayCua = (ds) => ds.map((r) => r.date).join(',');

console.log('── Gộp ngày & lọc phiên ──');
const trung = [dong('2026-12-01', 100), dong('2026-12-02', 101), dong('2026-12-02', 102)];
const g = gopTheoNgay(trung);
ok('gộp trùng ngày giữ dòng đứng sau', g.length === 2 && g[1].smm_usd === 102);

// 04/12/2026 là thứ Sáu, 05 thứ Bảy, 06 Chủ nhật, 07 thứ Hai
const lap = [
  dong('2026-12-04', 100),
  dong('2026-12-05', 100, { smm_date: '2026-12-04' }),
  dong('2026-12-06', 100, { smm_date: '2026-12-04' }),
  dong('2026-12-07', 101),
];
ok('T7/CN lặp giá bị loại', ngayCua(locPhienSMM(lap)) === '2026-12-04,2026-12-07');
ok('T7 giá khác phiên trước, smm_date = date → giữ (ngày làm bù)',
  ngayCua(locPhienSMM([dong('2026-12-04', 100), dong('2026-12-05', 103)])) === '2026-12-04,2026-12-05');
ok('dòng cuối tuần cũ (smm_date = date nhưng giá lặp) bị loại',
  ngayCua(locPhienSMM([dong('2026-12-04', 100), dong('2026-12-05', 100), dong('2026-12-06', 100)])) === '2026-12-04');
const khongTruong = [dong('2026-12-04', 100), dong('2026-12-05', 100), dong('2026-12-07', 100)]
  .map(({ smm_date, ...r }) => r);
ok('không có trường smm_date → chỉ lọc theo ngày thường',
  ngayCua(locPhienSMM(khongTruong)) === '2026-12-04,2026-12-07');
ok('ngày thường nhưng smm_date khác date → không phải phiên',
  !laPhienSMM(dong('2026-12-07', 100, { smm_date: '2026-12-04' }), 800));
ok('smm_date có kèm giờ vẫn so 10 ký tự đầu',
  laPhienSMM(dong('2026-12-07', 100, { smm_date: '2026-12-07 11:30' }), 790));
ok('smm_cny trống hoặc 0 → không phải phiên',
  !laPhienSMM({ date: '2026-12-07', smm_cny: '' }, null) && !laPhienSMM({ date: '2026-12-07', smm_cny: 0 }, null));

console.log('── Thống kê theo phiên ──');
// Chuỗi phiên: mọi ngày thường từ 01/10/2026, giá = 2000 + 10 × số ngày lịch
const T0 = Date.UTC(2026, 9, 1);
const phien = [];
for (let i = 0; i < 71; i++) {
  const d = iso(T0 + i * NGAY);
  if (!cuoiTuan(d)) phien.push(dong(d, 2000 + 10 * i));
}
const cuoi = phien[phien.length - 1];
const k = thongKeSMM(locPhienSMM(phien), 1);

const tho = [];
phien.forEach((r, i) => {
  if (i % 7 === 3) tho.push({ ...r, smm_usd: 1, smm_cny: 8 }); // dòng trùng ngày đứng trước, bị đè
  tho.push(r);
  if (new Date(r.date + 'T00:00:00Z').getUTCDay() === 5) {
    const t = Date.parse(r.date + 'T00:00:00Z');
    tho.push({ ...r, date: iso(t + NGAY) }, { ...r, date: iso(t + 2 * NGAY), smm_date: iso(t + 2 * NGAY) });
  }
});
const k2 = thongKeSMM(locPhienSMM(tho), 1);
const KHOA = ['last', 'd7', 'd30', 'min', 'max', 'pos', 'sma7', 'sma30', 'slopeW', 'f7', 'sd', 'n'];
ok('đủ đúng các khoá cũ', k && KHOA.every((x) => x in k) && Object.keys(k).length === KHOA.length);
ok('chèn T7/CN lặp giá + dòng trùng ngày → không khoá nào đổi',
  k && k2 && KHOA.every((x) => k[x] === k2[x]), KHOA.filter((x) => k?.[x] !== k2?.[x]).join(','));
ok('d7 so với phiên ≤ 7 ngày lịch trước', k && gan(k.d7, 70 / (cuoi.smm_usd - 70) * 100));
ok('tăng 10 $/ngày lịch → slopeW ≈ 70', k && gan(k.slopeW, 70), `${k?.slopeW}`);
ok('  f7 ≈ last + 70', k && gan(k.f7, k.last + 70), `${k?.f7}`);
ok('  sd ≈ 0', k && gan(k.sd, 0), `${k?.sd}`);
ok('  n = 30 phiên', k?.n === 30);
ok('sma7 = trung bình 7 phiên cuối', k && gan(k.sma7, phien.slice(-7).reduce((a, r) => a + r.smm_usd, 0) / 7));
ok('heSo áp vào giá', gan(thongKeSMM(phien, 0.5)?.last, cuoi.smm_usd / 2));
ok('dưới 5 phiên → null', thongKeSMM(phien.slice(0, 4), 1) === null);
ok('không có phiên ≥ 30 ngày trước → d30 = null', thongKeSMM(phien.slice(0, 10), 1)?.d30 === null);
// d7 lùi qua ngày không có phiên: lấy phiên gần nhất TRƯỚC mốc
const ho = [dong('2026-12-01', 100), dong('2026-12-02', 110), dong('2026-12-09', 120),
  dong('2026-12-10', 130), dong('2026-12-11', 143)];
ok('mốc −7 ngày không có phiên → lấy phiên liền trước mốc', gan(thongKeSMM(ho, 1)?.d7, 30));

console.log('── SMA30 theo phiên ──');
const coT7 = gopTheoNgay(tho);
const s = sma30TheoPhien(coT7, 1);
ok('cùng độ dài với đầu vào', s.length === coT7.length);
ok('dòng không phải phiên là null', coT7.every((r, i) => !cuoiTuan(r.date) || s[i] === null));
ok('dưới 5 phiên là null, từ phiên thứ 5 có số', s[3] === null && s.filter((v) => v != null).length === phien.length - 4);
ok('giá trị cuối = trung bình 30 phiên, 1 chữ số thập phân',
  s[s.length - 1] === null || gan(s.filter((v) => v != null).pop(),
    Math.round(phien.slice(-30).reduce((a, r) => a + r.smm_usd, 0) / 30 * 10) / 10));

console.log('── Ngày mong đợi & giá cũ ──');
/** Mốc theo giờ Việt Nam (UTC+7), không phụ thuộc múi giờ máy. */
const vn = (ngay, gio, phut = 0) => Date.UTC(2026, 11, ngay, gio - 7, phut);
// 23/12/2026 thứ Tư, 26 thứ Bảy, 28 thứ Hai
ok('T4 11:00 → SMM mong đợi T3', ngayMongDoi('smm', vn(23, 11)) === '2026-12-22');
ok('T4 12:30 → SMM mong đợi T4', ngayMongDoi('smm', vn(23, 12, 30)) === '2026-12-23');
ok('SHFE về trễ một phiên như LME: T4 12:59 → T2, 13:00 → T3',
  ngayMongDoi('shfe', vn(23, 12, 59)) === '2026-12-21' && ngayMongDoi('shfe', vn(23, 13)) === '2026-12-22');
ok('T7 → SMM mong đợi T6', ngayMongDoi('smm', vn(26, 15)) === '2026-12-25');
ok('T7 → LME, SHFE mong đợi T5',
  ngayMongDoi('lme', vn(26, 15)) === '2026-12-24' && ngayMongDoi('shfe', vn(26, 20)) === '2026-12-24');
ok('T2 10:00 → SMM T6', ngayMongDoi('smm', vn(28, 10)) === '2026-12-25');
ok('T2 10:00 → LME T5', ngayMongDoi('lme', vn(28, 10)) === '2026-12-24');
ok('T2 14:00 → LME, SHFE T6',
  ngayMongDoi('lme', vn(28, 14)) === '2026-12-25' && ngayMongDoi('shfe', vn(28, 14)) === '2026-12-25');
ok('giá SHFE T5 24/12 xem T6 25/12 17:30 → không cũ', doCuGia('shfe', '2026-12-24', vn(25, 17, 30)).cu === false);
ok('qua nửa đêm VN (UTC còn hôm trước) tính theo ngày VN', ngayMongDoi('smm', vn(23, 0, 30)) === '2026-12-22');
ok('giá SMM T6 xem T2 10:00 → không cũ', doCuGia('smm', '2026-12-25', vn(28, 10)).cu === false);
const c = doCuGia('smm', '2026-12-25', vn(29, 13));
ok('giá SMM T6 xem T3 13:00 → cũ 2 phiên', c.cu === true && c.soPhien === 2 && c.ngay === '2026-12-25' && c.khongRo !== true);
const r = doCuGia('smm', '', vn(29, 13));
ok('ngày rỗng → khongRo', r.khongRo === true && r.cu === false && r.soPhien === 0 && r.ngay === '');
ok('ngày không hợp lệ → khongRo', doCuGia('lme', 'abc', vn(29, 13)).khongRo === true);
const cuKy = { date: '2026-12-25', lme_usd: 3000, shfe_cny: 20000 };
let loi = null, a, b;
try { a = doCuGia('lme', cuKy.lme_date, vn(29, 13)); b = doCuGia('shfe', cuKy.shfe_date, vn(29, 13)); }
catch (e) { loi = e; }
ok('máy chủ cũ (không lme_date / shfe_date) → khongRo, không ném lỗi', !loi && a?.khongRo && b?.khongRo);
ok('nhanNgay', nhanNgay('2026-12-24') === '24/12' && nhanNgay('') === '' && nhanNgay(undefined) === '');

console.log('── Ngày thật của giá SMM trên một dòng ──');
const p = [dong('2026-12-04', 100)];
ok('dòng phiên → smm_date', ngayGiaSMM(p[0], p) === '2026-12-04');
ok('dòng lấp giá → smm_date gốc', ngayGiaSMM(dong('2026-12-07', 100, { smm_date: '2026-12-04' }), p) === '2026-12-04');
ok('dòng cuối tuần cũ ghi smm_date = date → ngày phiên liền trước', ngayGiaSMM(dong('2026-12-05', 100), p) === '2026-12-04');
ok('không có smm_date → rỗng', ngayGiaSMM({ date: '2026-12-07', smm_cny: 800 }, p) === '');

console.log('── Tỷ giá hiển thị ──');
const tg = (r, l) => JSON.stringify(tyGiaHien(r, l));
ok('có tỷ giá VCB đúng ngày → nguồn vcb', tg({ usd_vcb: 26100, usd_vnd: 26050 }, 'usd') === '{"v":26100,"nguon":"vcb"}');
ok('_vcb rỗng → giữa thị trường', tg({ cny_vcb: '', cny_vnd: '3650' }, 'cny') === '{"v":3650,"nguon":"tt"}');
ok('máy chủ cũ không có trường _vcb → giữa thị trường', tg({ usd_vnd: 26050 }, 'usd') === '{"v":26050,"nguon":"tt"}');
ok('không có gì → null', tg({ usd_vcb: 0, usd_vnd: '' }, 'usd') === '{"v":null,"nguon":""}');

console.log('── Gộp lời gọi tải giá ──');
{
  let gio = 0, so = 0, loiKe = false;
  const fn = async (khoa) => { const lan = ++so; await null; if (loiKe) throw new Error('mạng'); return `${khoa}#${lan}`; };
  const goi = taoGopGoi(fn, { bayGio: () => gio });
  const a = goi('k'), b = goi('k');
  ok('hai lời gọi liền nhau cùng khoá → dùng chung promise, fn chạy 1 lần', a === b && so === 1 && await a === 'k#1' && await b === 'k#1');
  gio = 14999;
  ok('xong rồi, trong 15 giây → không gọi lại', await goi('k') === 'k#1' && so === 1);
  gio = 15000;
  ok('quá 15 giây → gọi lại', await goi('k') === 'k#2' && so === 2);
  ok('epBuoc → gọi lại dù còn trong hạn', await goi('k', true) === 'k#3' && so === 3);
  const c = goi('k', true), d = goi('k', true);
  ok('đang dở mà epBuoc → vẫn dùng chung promise', c === d && so === 4 && await d === 'k#4');
  loiKe = true;
  const e = await goi('k', true).catch((x) => x.message);
  loiKe = false;
  ok('lỗi → không nhớ (kể cả kết quả cũ), lần sau gọi lại', e === 'mạng' && await goi('k') === 'k#6' && so === 6);
  ok('đổi khoá → gọi mới', await goi('m') === 'm#7' && so === 7);
  ok('  …và chỉ nhớ khoá mới', await goi('k') === 'k#8' && so === 8);
  const thay = [];
  const goiEp = taoGopGoi(async (khoa, epBuoc) => { thay.push(epBuoc); }, { bayGio: () => gio });
  await goiEp('k'); await goiEp('k', true);
  ok('fn biết lời gọi có ép buộc không (để gửi moi=1)', thay.join() === 'false,true', thay.join());
  const cu = goi('x'); const moi = goi('y');
  await cu; await moi;
  ok('lời gọi khoá cũ xong muộn không đè khoá mới', await goi('y') === 'y#10' && so === 10);
}

console.log('── Nạp chunk một-promise ──');
{
  const { motPromise } = await import('../src/lib/napcham.jsx');
  let so = 0, loiKe = true;
  const nap = motPromise?.(async () => { so++; if (loiKe) throw new Error('404'); return { so }; });
  const e = await nap?.().catch((x) => x);
  ok('lỗi → ném lỗi đánh dấu laLoiChunk (ranh giới chunk bắt được)', e?.laLoiChunk === true && /404/.test(e.message));
  loiKe = false;
  const a = nap?.(), b = nap?.();
  ok('không nhớ promise hỏng → lần sau nạp lại', (await a)?.so === 2);
  ok('  …đang nạp / đã xong thì dùng chung, không nạp lại', !!a && a === b && nap() === a && so === 2);
}

console.log(hong ? `\n${hong} phép kiểm SAI` : '\nToàn bộ phép kiểm ĐÚNG');
process.exit(hong ? 1 : 0);
