// ═══ LOGIC NGÀY CỦA GIÁ THỊ TRƯỜNG (R19) — thuần, không React / DOM ═══
// Máy chủ LẤP Ô TRỐNG bằng giá gần nhất: dòng T7/CN/lễ lặp giá SMM phiên trước
// (smm_date cho biết ngày thật), sheet cũ còn dòng trùng ngày. Mọi thống kê phải
// đếm theo PHIÊN thật, không theo dòng.

// Giờ Việt Nam từ đó giá của hôm nay ĐÁNG LẼ đã có
const GIO_SMM = 12;    // SMM công bố buổi trưa
const GIO_TRE_1 = 13;  // LME và SHFE về trễ một phiên: dòng ngày D mang giá ngày D−1

const NGAY_MS = 86400000;
const LECH_VN = 7 * 3600000;

const soNgay = (iso) => Date.parse(`${iso}T00:00:00Z`) / NGAY_MS; // số thứ tự ngày lịch
const isoTuSo = (n) => new Date(n * NGAY_MS).toISOString().slice(0, 10);
const ngayDong = (r) => String(r?.date ?? '').slice(0, 10);
const ngayThuong = (n) => { const t = new Date(n * NGAY_MS).getUTCDay(); return t !== 0 && t !== 6; };
const so = (v) => { const f = parseFloat(v); return Number.isFinite(f) ? f : null; };
const tb = (a) => a.reduce((x, y) => x + y, 0) / a.length;

/** Bỏ dòng trùng ngày (giữ dòng đứng SAU), trả tăng dần theo ngày. */
export const gopTheoNgay = (rowsTangDan) => {
  const m = new Map();
  for (const r of rowsTangDan) m.set(ngayDong(r), r);
  return [...m.keys()].sort().map((k) => m.get(k));
};

/** Dòng có phiên SMM thật. T7/CN chỉ tính khi giá KHÁC phiên trước (ngày làm bù của TQ). */
export const laPhienSMM = (r, giaPhienTruoc) => {
  const gia = so(r?.smm_cny);
  if (!(gia > 0)) return false;
  if (r.smm_date && String(r.smm_date).slice(0, 10) !== ngayDong(r)) return false;
  return ngayThuong(soNgay(ngayDong(r))) || gia !== giaPhienTruoc;
};

export const locPhienSMM = (rowsTangDan) => {
  const kq = [];
  let truoc = null;
  for (const r of gopTheoNgay(rowsTangDan)) {
    if (!laPhienSMM(r, truoc)) continue;
    kq.push(r);
    truoc = so(r.smm_cny);
  }
  return kq;
};

/** Thống kê trên danh sách PHIÊN (tăng dần). d7/d30 và hồi quy tính theo ngày LỊCH. */
export const thongKeSMM = (phienTangDan, heSo) => {
  const ds = phienTangDan
    .map((r) => ({ x: soNgay(ngayDong(r)), y: so(r.smm_usd) }))
    .filter((p) => p.y != null)
    .map((p) => ({ x: p.x, y: p.y * heSo }));
  if (ds.length < 5) return null;
  const vs = ds.map((p) => p.y);
  const { x: xCuoi, y: last } = ds[ds.length - 1];
  const doiSo = (soNgayLui) => {
    for (let i = ds.length - 1; i >= 0; i--) {
      if (ds[i].x <= xCuoi - soNgayLui) return ds[i].y ? (last - ds[i].y) / ds[i].y * 100 : null;
    }
    return null;
  };
  const min = Math.min(...vs), max = Math.max(...vs);
  const w = ds.slice(-30);
  const n = w.length, x0 = w[0].x;
  const xm = tb(w.map((p) => p.x - x0)), ym = tb(w.map((p) => p.y));
  let tu = 0, mau = 0;
  for (const p of w) { const dx = p.x - x0 - xm; tu += dx * (p.y - ym); mau += dx * dx; }
  const doc = mau ? tu / mau : 0; // $/t mỗi ngày lịch
  const chan = ym - doc * xm;
  const sd = Math.sqrt(tb(w.map((p) => (p.y - (chan + doc * (p.x - x0))) ** 2)));
  return {
    last, d7: doiSo(7), d30: doiSo(30), min, max,
    pos: max > min ? (last - min) / (max - min) * 100 : 50,
    sma7: tb(vs.slice(-7)), sma30: tb(vs.slice(-30)),
    slopeW: doc * 7, f7: chan + doc * (xCuoi - x0 + 7), sd, n,
  };
};

/** Mảng cùng độ dài với rowsTangDan (đã gộp ngày): SMA30 theo phiên, dòng không phải phiên = null. */
export const sma30TheoPhien = (rowsTangDan, heSo) => {
  const phien = new Set(locPhienSMM(rowsTangDan));
  const cua = [];
  return rowsTangDan.map((r) => {
    const v = phien.has(r) ? so(r.smm_usd) : null;
    if (v == null) return null;
    cua.push(v * heSo);
    if (cua.length > 30) cua.shift();
    return cua.length >= 5 ? Math.round(tb(cua) * 10) / 10 : null;
  });
};

/** Ngày (yyyy-MM-dd) mà giá mới nhất đáng lẽ phải có. loai: 'smm' | 'shfe' | 'lme'. */
export const ngayMongDoi = (loai, bayGio) => {
  const vn = new Date(Number(bayGio) + LECH_VN);
  const homNay = Math.floor(vn.getTime() / NGAY_MS);
  const thuongTruoc = (n) => { let d = n - 1; while (!ngayThuong(d)) d--; return d; };
  const W = (gio) => (ngayThuong(homNay) && vn.getUTCHours() >= gio ? homNay : thuongTruoc(homNay));
  return isoTuSo(loai === 'smm' ? W(GIO_SMM) : thuongTruoc(W(GIO_TRE_1)));
};

/** Giá ghi ngày `ngayGia` đã lỡ bao nhiêu phiên (ngày thường; chưa trừ ngày lễ). */
export const doCuGia = (loai, ngayGia, bayGio) => {
  const ngay = String(ngayGia ?? '').slice(0, 10);
  const tu = /^\d{4}-\d{2}-\d{2}$/.test(ngay) ? soNgay(ngay) : NaN;
  if (!Number.isFinite(tu)) return { khongRo: true, cu: false, soPhien: 0, ngay: '' };
  const den = soNgay(ngayMongDoi(loai, bayGio));
  let soPhien = 0;
  for (let d = tu + 1; d <= den; d++) if (ngayThuong(d)) soPhien++;
  return { khongRo: false, cu: soPhien >= 1, soPhien, ngay };
};

/** Tỷ giá để hiển thị: VCB chuyển khoản đúng ngày, không có thì giữa thị trường. */
export const tyGiaHien = (r, loai) => {
  const vcb = so(r?.[`${loai}_vcb`]);
  if (vcb > 0) return { v: vcb, nguon: 'vcb' };
  const tt = so(r?.[`${loai}_vnd`]);
  return tt > 0 ? { v: tt, nguon: 'tt' } : { v: null, nguon: '' };
};

/**
 * Gộp lời gọi trùng: cùng khoá đang dở → chung promise (kể cả epBuoc); vừa THÀNH
 * CÔNG dưới ttlMs và không epBuoc → trả lại kết quả đó; lỗi thì không nhớ.
 * Chỉ nhớ khoá gần nhất.
 */
export const taoGopGoi = (fn, { ttlMs = 15000, bayGio = () => Date.now() } = {}) => {
  let nho = null; // { khoa, hua, xongLuc }
  return (khoa, epBuoc = false) => {
    if (nho?.khoa === khoa && (nho.xongLuc == null || (!epBuoc && bayGio() - nho.xongLuc < ttlMs))) return nho.hua;
    const muc = { khoa, xongLuc: null };
    muc.hua = new Promise((r) => r(fn(khoa, epBuoc))).then(
      (kq) => { muc.xongLuc = bayGio(); return kq; },
      (e) => { if (nho === muc) nho = null; throw e; });
    nho = muc;
    return muc.hua;
  };
};

export const nhanNgay = (iso) => {
  const m = /^\d{4}-(\d{2})-(\d{2})/.exec(String(iso || ''));
  return m ? `${m[2]}/${m[1]}` : '';
};

/**
 * Ngày thật của giá SMM trên dòng `r`, theo smm_date ('' nếu máy chủ không cho).
 * Dòng cuối tuần cũ ghi smm_date = date nhưng chỉ lặp giá ⇒ lấy ngày phiên liền trước.
 */
export const ngayGiaSMM = (r, phienTangDan) => {
  const sm = String(r?.smm_date || '').slice(0, 10);
  if (!sm) return '';
  const d = ngayDong(r);
  if (sm !== d || phienTangDan.some((p) => ngayDong(p) === d)) return sm;
  const truoc = phienTangDan.filter((p) => ngayDong(p) < d).pop();
  return truoc ? ngayDong(truoc) : '';
};
