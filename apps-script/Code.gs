/**
 * PAKD MUA — GĐ2: Ghi 2 chiều GSheet + Email cảnh báo sáng
 * ─────────────────────────────────────────────────────────
 * CÀI ĐẶT (làm 1 lần, xem HuongDan_SuaCode.md mục GĐ2):
 * 1. Mở Google Sheet dữ liệu → Tiện ích mở rộng → Apps Script → dán file này.
 * 2. Project Settings → Script properties, thêm:
 *    - SECRET        : mã bí mật tự đặt (vd chuỗi 20 ký tự ngẫu nhiên) — PHẢI trùng với ô "Mã bí mật" trong app
 *    - ALERT_EMAILS  : email nhận cảnh báo, cách nhau dấu phẩy (vd sep@hdsteel.vn,huy@hdsteel.vn)
 *    - GH_OWNER      : tên user GitHub (cho cảnh báo PA chờ duyệt) — bỏ trống nếu chưa dùng
 *    - GH_REPO       : pakd-data
 *    - GH_TOKEN      : fine-grained token CHỈ quyền đọc Contents repo pakd-data
 * 3. Chạy hàm setupTriggers 1 lần (nút ▶) → cấp quyền → tự tạo lịch 8h sáng.
 * 4. Deploy → New deployment → Web app: Execute as ME, Access: ANYONE → copy URL dán vào app.
 */

const SHEET_ID = '1iNyB0XTf3rqZyHcmujYuuKlXh6QXTQqr-LQ1f6IEGxU';
const GID_INVENTORY = 0;
const GID_MINMAX    = 1080747466;
const GID_PO        = 2015387961;
const GID_CASHFLOW  = 127496102;
const AUDIT_SHEET   = 'AUDIT_LOG';

// ───────────────────────── Tiện ích chung ─────────────────────────
function props_(){ return PropertiesService.getScriptProperties(); }
function ss_(){ return SpreadsheetApp.openById(SHEET_ID); }
function sheetByGid_(gid){
  const sh = ss_().getSheets().find(s => s.getSheetId() === gid);
  if (!sh) throw new Error('Không tìm thấy sheet gid=' + gid);
  return sh;
}
// bỏ dấu tiếng Việt + thường hóa + chỉ giữ a-z0-9 (giống stripVN trong app)
function norm_(s){
  return String(s == null ? '' : s).normalize('NFD').replace(/[̀-ͯ]/g, '')
    .replace(/đ/g, 'd').replace(/Đ/g, 'D').toLowerCase().replace(/[^a-z0-9]/g, '');
}
// chuẩn hóa số đo (1.0 → "1", 1200 → "1200") giống normDim trong app
function normDim_(v){
  const f = parseFloat(String(v == null ? '' : v).replace(',', '.'));
  if (isNaN(f)) return norm_(v);
  return String(f);
}
function skuKey_(o){
  return [norm_(o.alloy), norm_(o.temper), normDim_(o.thickness), normDim_(o.width),
          normDim_(o.length), norm_(o.coating || 'KP')].join('|');
}
// DẤU PHIÊN BẢN — in ra trong mọi thông báo lỗi.
// Ngày 22/08 đã mất một vòng UAT vì tưởng đã deploy bản mới nhưng Web App vẫn
// chạy code cũ (bấm "New deployment" sinh URL MỚI, app vẫn gọi URL cũ).
// Nhìn con số này trong thông báo là biết ngay bản nào đang chạy.
const PHIEN_BAN = '2026-12-25-r19';

// ═══ CHUẨN HOÁ DÙNG CHUNG — bản sao của src/lib/chuanhoa.js ═══
// PHẢI khớp với bản trên trình duyệt. tools/kiem-minmax.mjs so hai bản với
// nhau; lệch là test đỏ.
// Lý do tồn tại: khoá SKU ghép từ 6 thành phần nhập tay ở nhiều nơi. Một dấu
// nhân "×" thay "x", một khoảng trắng NBSP dán từ Excel, hay "cuộn" thay "C"
// là hai bên ra hai khoá khác nhau → app báo "Không tìm thấy SKU" dù dòng đó
// đang nằm trên sheet.
var TRANG_LA_ = /[\u00a0\u1680\u2000-\u200d\u202f\u205f\u3000\ufeff]/g;

function boDau_(s){
  return String(s == null ? '' : s).replace(TRANG_LA_, ' ')
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd').replace(/Đ/g, 'D');
}
function chuanChu_(s){ return boDau_(s).toLowerCase().replace(/[^a-z0-9]/g, ''); }

function chuanSo_(v){
  if (typeof v === 'number') return isFinite(v) ? v : null;
  var t = boDau_(v).trim();
  if (t === '') return null;
  t = t.replace(/\s*(mm|kg|m|tan|tons?|ly)\s*$/i, '').trim().replace(/[()]/g, '').trim();
  if (/^-?\d{1,3}(\.\d{3})+$/.test(t)) t = t.replace(/\./g, '');
  else if (/^-?\d{1,3}(,\d{3})+$/.test(t)) t = t.replace(/,/g, '');
  else t = t.replace(',', '.');
  t = t.replace(/\s+/g, '');
  if (!/^-?\d*\.?\d+$/.test(t)) return null;
  var f = parseFloat(t);
  return isNaN(f) ? null : f;
}
function chuanDo_(v){
  // Ô bị Sheets đổi thành ngày: trả về dạng đọc được thay vì chuỗi Date thô
  // ("sunfeb012026000000gmt0700giodongduong") — vẫn không khớp với số, nhưng
  // người dùng đọc thông báo là hiểu ngay ô nào sai.
  if (laNgay_(v)) return 'ngay:' + taNgay_(v);
  var f = chuanSo_(v); return f === null ? chuanChu_(v) : String(f);
}

var LA_CUON_ = ['', 'c', 'coil', 'cuon', 'cuoncoil', 'coilc', 'dangcuon', 'cuontron', 'roll'];
function chuanDai_(v){
  var t = chuanChu_(v);
  return LA_CUON_.indexOf(t) >= 0 ? 'C' : chuanDo_(v);
}
var LA_PHU_ = ['1e', 'pe', 'yes', 'y', '1', 'true', 'co', 'cophu', 'phu', 'copheu'];
function chuanPhu_(v){ return LA_PHU_.indexOf(chuanChu_(v)) >= 0 ? '1E' : 'KP'; }

// Ô KÍCH THƯỚC BỊ GOOGLE SHEETS ĐỔI THÀNH NGÀY THÁNG
// Gõ "1.2" vào ô định dạng Tự động thì Sheets hiểu là ngày 1 tháng 2 và lưu
// thành Date. Trên màn hình vẫn hiện "1.2", bản xuất CSV cũng ra "1.2" — nên
// nhìn bằng mắt hoàn toàn không phát hiện được. Nhưng getValues() trả về
// đúng cái Date đó, nên khoá SKU ra "sunfeb012026..." và không bao giờ khớp.
// Đây chính là thủ phạm vụ A3003 H14 1.2×1250×cuộn ngày 22/08.
function laNgay_(v){ return Object.prototype.toString.call(v) === '[object Date]'; }
function taNgay_(v){
  if (!laNgay_(v)) return '';
  return Utilities.formatDate(v, Session.getScriptTimeZone(), 'd/M/yyyy');
}
/** Tên các cột kích thước đang giữ Date trong một dòng. */
function oNgayTrongDong_(row, C){
  var ra = [];
  if (laNgay_(row[C.d])) ra.push('độ dày → ' + taNgay_(row[C.d]));
  if (laNgay_(row[C.r])) ra.push('khổ rộng → ' + taNgay_(row[C.r]));
  if (C.l >= 0 && laNgay_(row[C.l])) ra.push('chiều dài → ' + taNgay_(row[C.l]));
  return ra;
}

function khoaSku2_(o){
  return [chuanChu_(o && o.alloy), chuanChu_(o && o.temper), chuanDo_(o && o.thickness),
          chuanDo_(o && o.width), chuanDai_(o && o.length), chuanPhu_(o && o.coating)].join('|');
}
var TEN_PHAN_ = ['mác', 'temper', 'độ dày', 'khổ rộng', 'chiều dài', 'lớp phủ'];
/** Tên các thành phần LỆCH giữa 2 khoá — để báo cho người dùng biết sửa ô nào. */
function khacNhauO_(a, b){
  var x = String(a).split('|'), y = String(b).split('|'), ra = [];
  for (var i = 0; i < 6; i++) if (x[i] !== y[i]) ra.push(TEN_PHAN_[i] + ' (' + y[i] + ' ≠ ' + x[i] + ')');
  return ra;
}

// ═══ TÌM DÒNG SKU TRÊN SHEET MIN/MAX — nhiều tầng + chẩn đoán ═══
function colsMinMax_(H){
  return {
    a: colIdx_(H, ['mac', 'alloy']), t: colIdx_(H, ['temper']),
    d: colIdx_(H, ['day', 'thickness']), r: colIdx_(H, ['rong', 'width']),
    l: colIdx_(H, ['dai', 'length']), p: colIdx_(H, ['phu', 'coating']),
    req: colIdx_(H, ['yeucaumua', 'yeu cau mua']),
    week: colIdx_(H, ['tuanyeucau', 'tuan yeu cau'])
  };
}
/**
 * Trả về { i } nếu tìm thấy (i = chỉ số dòng trong data),
 * hoặc { i:-1, loi:'...' } kèm gợi ý dòng gần đúng.
 * KHÔNG tự khớp khi lệch lớp phủ — PE và KP là hai mặt hàng khác nhau, đoán
 * bừa thì ghi nhầm dòng. Thà báo rõ để người dùng sửa ô trên sheet.
 */
function timDongSku_(data, C, p){
  var muon = khoaSku2_(p);
  var nhan = {};
  nhan[muon] = 1;
  if (p.skuKey) nhan[p.skuKey] = 1;
  var bt = p.skuVariants || [];
  for (var v = 0; v < bt.length; v++) nhan[bt[v]] = 1;

  var gan = [], oNgay = [];
  for (var i = 1; i < data.length; i++){
    var row = data[i];
    if (chuanChu_(row[C.a]) === '') continue;
    var k = khoaSku2_({ alloy: row[C.a], temper: row[C.t], thickness: row[C.d],
                        width: row[C.r], length: row[C.l], coating: row[C.p] });
    if (k === muon || nhan[k]) return { i: i, khoa: k };
    var kh = khacNhauO_(muon, k);
    var ngay = oNgayTrongDong_(row, C);
    if (ngay.length) oNgay.push({ dong: i + 1, o: ngay.join(', ') });
    if (kh.length <= 2) gan.push({ dong: i + 1, so: kh.length, lech: kh.join(', ') });
  }
  // Xep dong LECH IT NHAT len dau — nguoi dung nhin phat ra ngay o nao sai.
  gan.sort(function(x, y){ return x.so - y.so; });
  var msg = 'Không tìm thấy SKU ' + skuLabel_(p) + ' trong sheet Min/Max.'
    + '\n[Apps Script ' + PHIEN_BAN + '] Khoá app gửi: ' + muon;
  if (oNgay.length){
    msg += '\n\n⚠ Ô KÍCH THƯỚC ĐANG LÀ NGÀY THÁNG (Sheets tự đổi "1.2" thành ngày 1/2):';
    for (var z = 0; z < Math.min(5, oNgay.length); z++)
      msg += '\n  • dòng ' + oNgay[z].dong + ': ' + oNgay[z].o;
    msg += '\n  Sửa: bôi đen cột → Định dạng → Số → Văn bản thuần tuý → gõ lại giá trị.';
  }
  if (gan.length){
    msg += '\nDòng gần giống trên sheet:';
    for (var j = 0; j < Math.min(3, gan.length); j++)
      msg += '\n  • dòng ' + gan[j].dong + ' — lệch ' + gan[j].lech;
    msg += '\n→ Sửa ô lệch trên GSheet rồi bấm Sync.';
  }
  return { i: -1, loi: msg };
}

// tìm chỉ số cột theo danh sách tên ứng viên (đã norm)
function colIdx_(headers, cands){
  const hs = headers.map(norm_);
  for (var i = 0; i < cands.length; i++){
    const j = hs.indexOf(norm_(cands[i]));
    if (j >= 0) return j;
  }
  return -1;
}
function json_(obj){
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

// ─────────────────── AUDIT LOG (lưu vết mọi thao tác ghi) ───────────────────
function audit_(by, action, detail, oldVal, newVal){
  const ss = ss_();
  let sh = ss.getSheetByName(AUDIT_SHEET);
  if (!sh){
    sh = ss.insertSheet(AUDIT_SHEET);
    sh.appendRow(['Thời gian', 'Người (PIN)', 'Hành động', 'Chi tiết', 'Giá trị cũ', 'Giá trị mới']);
    sh.setFrozenRows(1);
  }
  sh.appendRow([new Date(), by || '?', action, detail || '', String(oldVal == null ? '' : oldVal), String(newVal == null ? '' : newVal)]);
}

// ───────────────────────── WEB APP: ghi 2 chiều ─────────────────────────
function doPost(e){
  let body;
  try { body = JSON.parse(e.postData.contents); }
  catch (err){ return json_({ ok: false, error: 'Body không phải JSON' }); }

  if (!body.secret || body.secret !== props_().getProperty('SECRET')){
    return json_({ ok: false, error: 'Sai mã bí mật' });
  }
  const by = String(body.by || '?').slice(0, 60); // tên người đã định danh bằng PIN trong app

  const lock = LockService.getScriptLock();
  try { lock.waitLock(15000); }
  catch (err){ return json_({ ok: false, error: 'Sheet đang bận, thử lại sau' }); }

  try {
    if (body.action === 'ping') return json_({ ok: true, msg: 'PAKD Apps Script sẵn sàng' });
    if (body.action === 'markBuyReqDone')    return json_(markBuyReqDone_(body.payload || {}, by));
    if (body.action === 'updatePODelivered') return json_(updatePODelivered_(body.payload || {}, by));
    if (body.action === 'setBuyRequest')     return json_(setBuyRequest_(body.payload || {}, by));
    if (body.action === 'appendFloorHistory') return json_(appendFloorHistory_(body.payload || {}, by));
    if (body.action === 'addImportPrice')     return json_(addImportPrice_(body.payload || {}, by));
    if (body.action === 'setCompetitorPrice') return json_(setCompetitorPrice_(body.payload || {}, by));
    if (body.action === 'addPORows')         return json_(addPORows_(body.payload || {}, by));
    if (body.action === 'updatePORow')        return json_(updatePORow_(body.payload || {}, by));
    if (body.action === 'deletePORow')        return json_(deletePORow_(body.payload || {}, by));
    if (body.action === 'deletePO')           return json_(deletePO_(body.payload || {}, by));
    if (body.action === 'setCashFlow')       return json_(setCashFlow_(body.payload || {}, by));
    if (body.action === 'setInventory')      return json_(setInventory_(body.payload || {}, by));
    if (body.action === 'storeMarket'){ // GĐ3a plan B: GitHub Actions kéo giá rồi đẩy vào đây
      const p = body.payload || {};
      // R19 25/12/2026: soSach_ hiểu "23,500"; kèm ngày thật của từng giá; trả nguyên kết quả (ghi, msg, tuChoi).
      // Tỷ giá gửi qua đây là VCB ⇒ cột usd_vcb / cny_vcb. Workflow bản cũ chỉ gửi usd / cny — cũng là VCB.
      const coVcb = 'usdVcb' in p || 'cnyVcb' in p;
      const kq = writeMarketRow_({ lme: soSach_(p.lme), shfe: soSach_(p.shfe), smm: soSach_(p.smm), smmMove: soSach_(p.smmMove),
        usdVcb: soSach_(coVcb ? p.usdVcb : p.usd), cnyVcb: soSach_(coVcb ? p.cnyVcb : p.cny), smmDate: p.smmDate, lmeDate: p.lmeDate, shfeDate: p.shfeDate }, 'github-actions');
      SpreadsheetApp.flush(); // đẩy hết xuống sheet TRƯỚC khi finally nhả khoá
      return json_(kq);
    }
    if (body.action === 'version')           return json_({ ok: true, msg: 'Apps Script ' + PHIEN_BAN, phienBan: PHIEN_BAN });
    return json_({ ok: false, error: 'Action không hợp lệ: ' + body.action + ' [Apps Script ' + PHIEN_BAN + ']' });
  } catch (err){
    return json_({ ok: false, error: String(err && err.message || err) });
  } finally {
    lock.releaseLock();
  }
}

// Đánh dấu đề xuất mua ĐÃ XỬ LÝ = XÓA ô "yêu cầu mua" + "tuần yêu cầu" (giữ vết trong AUDIT_LOG)
/**
 * RÀ SOÁT CẢ SHEET MIN/MAX: liệt kê mọi ô kích thước đang bị lưu thành NGÀY.
 * Chạy tay từ editor Apps Script: chọn hàm soatONgay → Run → xem Execution log.
 * Dùng để sửa MỘT LẦN cho hết, thay vì mỗi lần bấm nút mới lộ ra một ô.
 */
function soatONgay(){
  const data = sheetByGid_(GID_MINMAX).getDataRange().getValues();
  const C = colsMinMax_(data[0]);
  const loi = [];
  for (var i = 1; i < data.length; i++){
    if (chuanChu_(data[i][C.a]) === '') continue;
    const o = oNgayTrongDong_(data[i], C);
    if (o.length) loi.push('  dòng ' + (i + 1) + ' [' + data[i][C.a] + ' ' + data[i][C.t] + ']: ' + o.join(', '));
  }
  const ra = loi.length
    ? 'Có ' + loi.length + ' dòng bị ô kích thước lưu thành NGÀY:\n' + loi.join('\n')
      + '\n\nSửa: bôi đen cột → Định dạng → Số → Văn bản thuần tuý → gõ lại giá trị.'
    : 'Không có ô kích thước nào bị lưu thành ngày — sheet Min/Max sạch.';
  Logger.log(ra);
  return ra;
}

function markBuyReqDone_(p, by){
  const sh = sheetByGid_(GID_MINMAX);
  const data = sh.getDataRange().getValues();
  const C = colsMinMax_(data[0]);
  if (C.req < 0) return { ok: false, error: 'Sheet Min/Max không có cột yeucaumua' };

  const tim = timDongSku_(data, C, p);
  if (tim.i < 0) return { ok: false, error: tim.loi };
  const i = tim.i, row = data[i];
  const oldReq = row[C.req], oldWeek = C.week >= 0 ? row[C.week] : '';
  if (String(oldReq).trim() === '')
    return { ok: false, error: 'Mã này không có đề xuất mua (có thể đã xử lý rồi — bấm Sync)' };
  sh.getRange(i + 1, C.req + 1).clearContent();
  if (C.week >= 0) sh.getRange(i + 1, C.week + 1).clearContent();
  audit_(by, 'XỬ LÝ ĐỀ XUẤT MUA', skuLabel_(p), 'yêu cầu=' + oldReq + ' tuần=' + oldWeek, '(đã xóa)');
  return { ok: true, msg: 'Đã xóa đề xuất mua của ' + skuLabel_(p) + ' (dòng ' + (i + 1) + ')' };
}

// R6: Sàn duyệt đủ cấp → append vào sheet lich_su_gia_san (1 dòng / nhóm hàng)
const GID_LICH_SU_GIA_SAN = 1612937978;
const GID_UPDATED_IMPORT = 1371908903; // FIX R7: bị rơi khai báo từ R2 — email cảnh báo premium lỗi mục này
function appendFloorHistory_(p, by){
  const sh = sheetByGid_(GID_LICH_SU_GIA_SAN);
  if (sh.getLastRow() === 0){
    sh.appendRow(['Ngày duyệt', 'Tuần', 'Người trình', 'Người duyệt', 'Nhóm hàng', 'Mác', 'Temper', 'Dày min', 'Dày max',
                  'SKUs', 'Tồn kho (kg)', 'BQ GV (đ/kg)', 'Sàn tự động (đ/kg)', 'Sàn ban hành (đ/kg)',
                  'A Group (đ/kg)', 'B Group (đ/kg)', 'C Group (đ/kg)', 'Tỷ giá', 'Ghi chú', 'File nguồn']);
    sh.setFrozenRows(1);
  }
  const groups = Array.isArray(p.groups) ? p.groups : [];
  if (!groups.length) return { ok: false, error: 'Không có nhóm hàng nào trong bản Sàn' };
  const dt = p.approvedAt ? new Date(p.approvedAt) : new Date();
  const dtxt = Utilities.formatDate(dt, 'GMT+7', 'dd/MM/yyyy HH:mm');
  const n = v => { const f = parseFloat(v); return isNaN(f) ? '' : Math.round(f); };
  const rows = groups.map(g => [dtxt, p.weekLabel || '', p.requestedBy || '', p.approvedBy || by || '',
    g.label || '', g.alloy || '', g.temper || '', g.minThick != null ? g.minThick : '', g.maxThick != null ? g.maxThick : '',
    g.skus || '', n(g.totalQty), n(g.avgCost), n(g.autoFloor != null ? g.autoFloor : g.avgFloor), n(g.publishedFloor),
    n(g.corePrice), n(g.loyalPrice), n(g.newPrice), p.exchangeRate || '', p.requestNote || '', p.sourceFile || '']);
  sh.getRange(sh.getLastRow() + 1, 1, rows.length, rows[0].length).setValues(rows);
  audit_(by, 'BAN HÀNH GIÁ SÀN → lich_su_gia_san', 'Sàn ' + (p.weekLabel || '?') + ' — ' + rows.length + ' nhóm', '', p.sourceFile || '');
  return { ok: true, msg: 'Đã ghi ' + rows.length + ' nhóm vào lich_su_gia_san' };
}

// R7: Phòng mua nhập GIÁ CIF MỚI → APPEND dòng mới vào sheet UpdatedImportPrice (gid 1371908903)
function uipCols_(H){
  return {
    d: colIdx_(H, ['updatedate', 'update date']), a: colIdx_(H, ['alloy', 'mac']), t: colIdx_(H, ['temper']),
    mn: colIdx_(H, ['minthick', 'min thick']), mx: colIdx_(H, ['maxthick', 'max thick']),
    f: colIdx_(H, ['pricefc', 'price fc']), note: colIdx_(H, ['note', 'ghichu', 'ghi chu']),
    k: colIdx_(H, ['importcoef', 'import coef', 'heso']),
    cp: colIdx_(H, ['competitorprice', 'competitor price']), cf: colIdx_(H, ['competitorfloorprice', 'competitor floor price']),
  };
}
function uipToIso_(v){
  if (v instanceof Date) return Utilities.formatDate(v, 'GMT+7', 'yyyy-MM-dd');
  const m = String(v || '').match(/(\d{1,2})\/(\d{1,2})\/(\d{4})/);
  return m ? m[3] + '-' + ('0' + m[2]).slice(-2) + '-' + ('0' + m[1]).slice(-2) : '';
}
function uipGroupMatch_(row, c, p){
  return norm_(row[c.a]) === norm_(p.alloy) && norm_(row[c.t]) === norm_(p.temper || '')
    && normDim_(row[c.mn]) === normDim_(p.minThick) && normDim_(row[c.mx]) === normDim_(p.maxThick);
}
function addImportPrice_(p, by){
  const sh = sheetByGid_(GID_UPDATED_IMPORT);
  const data = sh.getDataRange().getValues();
  const H = data[0]; const c = uipCols_(H);
  if (c.f < 0 || c.a < 0) return { ok: false, error: 'Sheet Giá nhập thiếu cột PriceFC/Alloy' };
  const price = parseFloat(p.priceFC);
  if (isNaN(price) || price <= 0) return { ok: false, error: 'Giá CIF không hợp lệ' };
  // importCoef: kế thừa dòng MỚI NHẤT cùng nhóm, mặc định 1.015
  let coef = 1.015, lastIso = '';
  for (var i = 1; i < data.length; i++){
    if (!uipGroupMatch_(data[i], c, p)) continue;
    const iso = uipToIso_(data[i][c.d]);
    if (iso >= lastIso){ lastIso = iso; const k = parseFloat(data[i][c.k]); if (k > 0) coef = k; }
  }
  const row = new Array(H.length).fill('');
  if (c.d >= 0) row[c.d] = Utilities.formatDate(new Date(), 'GMT+7', 'dd/MM/yyyy');
  row[c.a] = p.alloy; if (c.t >= 0) row[c.t] = p.temper || '';
  if (c.mn >= 0) row[c.mn] = p.minThick; if (c.mx >= 0) row[c.mx] = p.maxThick;
  row[c.f] = price; if (c.note >= 0) row[c.note] = p.note || ''; if (c.k >= 0) row[c.k] = coef;
  sh.appendRow(row);
  audit_(by, 'NHẬP GIÁ CIF MỚI', p.alloy + ' ' + (p.temper || '') + ' ' + p.minThick + '-' + p.maxThick + 'mm', '', price + ' USD/t (' + (p.note || '') + ')');
  return { ok: true, msg: 'Đã thêm giá CIF ' + price + ' $/t cho ' + p.alloy + ' ' + (p.temper || '') + ' ' + p.minThick + '-' + p.maxThick + 'mm (hệ số ' + coef + ')' };
}
// R7: TP Kinh doanh ghi giá ĐỐI THỦ vào dòng CIF MỚI NHẤT của nhóm
function setCompetitorPrice_(p, by){
  const sh = sheetByGid_(GID_UPDATED_IMPORT);
  const data = sh.getDataRange().getValues();
  const H = data[0]; const c = uipCols_(H);
  if (c.cp < 0 && c.cf < 0) return { ok: false, error: 'Sheet Giá nhập thiếu cột CompetitorPrice/CompetitorFloorPrice' };
  let bestRow = -1, bestIso = '';
  for (var i = 1; i < data.length; i++){
    if (!uipGroupMatch_(data[i], c, p)) continue;
    const iso = uipToIso_(data[i][c.d]);
    if (iso >= bestIso){ bestIso = iso; bestRow = i; }
  }
  if (bestRow < 0) return { ok: false, error: 'Chưa có dòng giá CIF nào cho nhóm này — nhập "💲 CIF mới" trước' };
  const oldCp = c.cp >= 0 ? data[bestRow][c.cp] : '', oldCf = c.cf >= 0 ? data[bestRow][c.cf] : '';
  if (p.competitorPrice != null && c.cp >= 0) sh.getRange(bestRow + 1, c.cp + 1).setValue(parseFloat(p.competitorPrice));
  if (p.competitorFloorPrice != null && c.cf >= 0) sh.getRange(bestRow + 1, c.cf + 1).setValue(parseFloat(p.competitorFloorPrice));
  audit_(by, 'NHẬP GIÁ ĐỐI THỦ', p.alloy + ' ' + (p.temper || '') + ' ' + p.minThick + '-' + p.maxThick + 'mm (dòng ' + bestIso + ')',
         'CP=' + oldCp + ' CF=' + oldCf, 'CP=' + (p.competitorPrice != null ? p.competitorPrice : oldCp) + ' CF=' + (p.competitorFloorPrice != null ? p.competitorFloorPrice : oldCf));
  return { ok: true, msg: 'Đã ghi giá đối thủ vào dòng CIF ngày ' + bestIso };
}

// R4: GHI/SỬA đề xuất mua từ app (TP Kinh doanh…) → cột yeucaumua + tuanyeucau (lưu vết giá trị cũ)
function setBuyRequest_(p, by){
  const sh = sheetByGid_(GID_MINMAX);
  const data = sh.getDataRange().getValues();
  const C = colsMinMax_(data[0]);
  if (C.req < 0) return { ok: false, error: 'Sheet Min/Max không có cột yeucaumua' };
  const qty = parseFloat(p.request);
  if (isNaN(qty) || qty <= 0) return { ok: false, error: 'Khối lượng đề xuất không hợp lệ' };

  const tim = timDongSku_(data, C, p);
  if (tim.i < 0) return { ok: false, error: tim.loi };
  const i = tim.i, row = data[i];
  const oldReq = row[C.req], oldWeek = C.week >= 0 ? row[C.week] : '';
  sh.getRange(i + 1, C.req + 1).setValue(qty);
  if (C.week >= 0 && p.week) sh.getRange(i + 1, C.week + 1).setValue(String(p.week));
  audit_(by, 'ĐỀ XUẤT MUA (' + (String(oldReq).trim() === '' ? 'mới' : 'sửa') + ')', skuLabel_(p),
         'yêu cầu=' + oldReq + ' tuần=' + oldWeek, 'yêu cầu=' + qty + ' tuần=' + (p.week || oldWeek));
  return { ok: true, msg: 'Đã ghi đề xuất mua ' + qty + ' kg cho ' + skuLabel_(p) + (p.week ? ' (' + p.week + ')' : '') };
}

// R9: BỘ PO 2 CHIỀU ĐẦY ĐỦ — thêm nhiều dòng / sửa / xóa dòng / xóa cả PO (PIN + AUDIT_LOG)
function poCols_(H){
  return {
    po: colIdx_(H, ['sopo', 'so po', 'po']),
    sup: colIdx_(H, ['khachhang', 'khach hang', 'nhacc', 'nha cc', 'supplier', 'customer']),
    date: colIdx_(H, ['ngaypo', 'ngay po', 'date']),
    a: colIdx_(H, ['mac', 'alloy']), t: colIdx_(H, ['temper']),
    d: colIdx_(H, ['day', 'thickness']), r: colIdx_(H, ['rong', 'width']),
    l: colIdx_(H, ['dai', 'length']), ph: colIdx_(H, ['phu', 'coating']),
    ord: colIdx_(H, ['tldat', 'tl dat (kg)', 'tl dat']),
    del: colIdx_(H, ['tldagiao', 'tl da giao (kg)', 'tl da giao']),
    rem: colIdx_(H, ['tonchuagiao', 'ton chua giao (kg)', 'ton chua giao']),
    pr: colIdx_(H, ['dongia', 'don gia (d/kg)', 'don gia', 'price']),
  };
}
function poFindRow_(data, c, p){ // trả index dòng (1-based trong data) khớp PO + SKU, -1 nếu không có
  const want = skuKey_(p);
  for (var i = 1; i < data.length; i++){
    if (norm_(data[i][c.po]) !== norm_(p.po)) continue;
    const key = skuKey_({ alloy: data[i][c.a], temper: data[i][c.t], thickness: data[i][c.d],
                          width: data[i][c.r], length: data[i][c.l], coating: coat_(data[i][c.ph]) });
    if (key === want) return i;
  }
  return -1;
}
// THÊM nhiều dòng vào 1 PO (mới hoặc sẵn có). Dòng trùng PO+SKU bị BỎ QUA, dòng hợp lệ vẫn ghi.
function addPORows_(p, by){
  const sh = sheetByGid_(GID_PO);
  const data = sh.getDataRange().getValues();
  const H = data[0]; const c = poCols_(H);
  if (c.po < 0 || c.a < 0 || c.ord < 0) return { ok: false, error: 'Sheet PO thiếu cột Số PO / Mác / TL đặt' };
  const items = Array.isArray(p.items) ? p.items : [];
  if (!items.length) return { ok: false, error: 'Không có dòng hàng nào' };
  const added = [], skipped = [];
  items.forEach(function(it){
    const ordered = parseFloat(it.ordered);
    if (isNaN(ordered) || ordered <= 0){ skipped.push(skuLabel_(it) + ' (TL đặt sai)'); return; }
    const probe = { po: p.po, alloy: it.alloy, temper: it.temper, thickness: it.thickness, width: it.width, length: it.length, coating: it.coating };
    if (poFindRow_(data, c, probe) >= 0){ skipped.push(skuLabel_(it) + ' (trùng)'); return; }
    const row = new Array(H.length).fill('');
    row[c.po] = p.po; if (c.sup >= 0) row[c.sup] = p.supplier || '';
    if (c.date >= 0) row[c.date] = p.poDate || Utilities.formatDate(new Date(), 'GMT+7', 'dd/MM/yyyy');
    row[c.a] = it.alloy; if (c.t >= 0) row[c.t] = it.temper || '';
    if (c.d >= 0) row[c.d] = it.thickness; if (c.r >= 0) row[c.r] = it.width;
    if (c.l >= 0) row[c.l] = it.length || 'C'; if (c.ph >= 0) row[c.ph] = coat_(it.coating);
    row[c.ord] = ordered; if (c.del >= 0) row[c.del] = 0; if (c.rem >= 0) row[c.rem] = ordered;
    if (c.pr >= 0 && it.price > 0) row[c.pr] = parseFloat(it.price);
    sh.appendRow(row);
    data.push(row); // để check trùng giữa các dòng trong CÙNG lần gửi
    added.push(skuLabel_(it) + ' ' + ordered + 'kg');
  });
  if (added.length) audit_(by, 'THÊM HÀNG VÀO PO', 'PO ' + p.po + ' (' + (p.supplier || '?') + ')', '', added.join(' | '));
  if (!added.length) return { ok: false, error: 'Không ghi được dòng nào: ' + skipped.join(', ') };
  return { ok: true, msg: 'Đã ghi ' + added.length + ' dòng vào PO ' + p.po + (skipped.length ? ' · BỎ QUA ' + skipped.length + ' dòng: ' + skipped.join(', ') : '') };
}
// SỬA TL đặt + đơn giá 1 dòng (SKU giữ nguyên). Tồn chưa giao = TL đặt − đã giao (nếu không phải công thức).
function updatePORow_(p, by){
  const sh = sheetByGid_(GID_PO);
  const data = sh.getDataRange().getValues();
  const H = data[0]; const c = poCols_(H);
  const i = poFindRow_(data, c, p);
  if (i < 0) return { ok: false, error: 'Không tìm thấy PO ' + p.po + ' + SKU ' + skuLabel_(p) };
  const ordered = parseFloat(p.ordered);
  if (isNaN(ordered) || ordered <= 0) return { ok: false, error: 'TL đặt không hợp lệ' };
  const delivered = c.del >= 0 ? (parseFloat(data[i][c.del]) || 0) : 0;
  const oldOrd = data[i][c.ord], oldPr = c.pr >= 0 ? data[i][c.pr] : '';
  sh.getRange(i + 1, c.ord + 1).setValue(ordered);
  if (c.pr >= 0 && p.price > 0) sh.getRange(i + 1, c.pr + 1).setValue(parseFloat(p.price));
  if (c.rem >= 0 && sh.getRange(i + 1, c.rem + 1).getFormula() === ''){
    sh.getRange(i + 1, c.rem + 1).setValue(Math.max(ordered - delivered, 0));
  }
  audit_(by, 'SỬA DÒNG PO', 'PO ' + p.po + ' — ' + skuLabel_(p),
         'TL đặt=' + oldOrd + ' giá=' + oldPr, 'TL đặt=' + ordered + ' giá=' + (p.price > 0 ? p.price : oldPr));
  return { ok: true, msg: 'PO ' + p.po + ' — ' + skuLabel_(p) + ': TL đặt ' + oldOrd + ' → ' + ordered + ' kg' };
}
// XÓA 1 dòng PO (giá trị cũ lưu AUDIT_LOG)
function deletePORow_(p, by){
  const sh = sheetByGid_(GID_PO);
  const data = sh.getDataRange().getValues();
  const H = data[0]; const c = poCols_(H);
  const i = poFindRow_(data, c, p);
  if (i < 0) return { ok: false, error: 'Không tìm thấy PO ' + p.po + ' + SKU ' + skuLabel_(p) };
  const old = 'TL đặt=' + data[i][c.ord] + ' đã giao=' + (c.del >= 0 ? data[i][c.del] : '?') + ' giá=' + (c.pr >= 0 ? data[i][c.pr] : '?');
  sh.deleteRow(i + 1);
  audit_(by, 'XÓA DÒNG PO', 'PO ' + p.po + ' — ' + skuLabel_(p), old, '(đã xóa)');
  return { ok: true, msg: 'Đã xóa dòng ' + skuLabel_(p) + ' khỏi PO ' + p.po };
}
// XÓA CẢ PO — mọi dòng cùng Số PO (xóa từ dưới lên để không lệch index)
function deletePO_(p, by){
  const sh = sheetByGid_(GID_PO);
  const data = sh.getDataRange().getValues();
  const H = data[0]; const c = poCols_(H);
  const idxs = [];
  for (var i = 1; i < data.length; i++){ if (norm_(data[i][c.po]) === norm_(p.po)) idxs.push(i); }
  if (!idxs.length) return { ok: false, error: 'Không tìm thấy PO ' + p.po };
  const summary = idxs.map(function(i){
    return skuLabel_({ alloy: data[i][c.a], temper: data[i][c.t], thickness: data[i][c.d], width: data[i][c.r], length: data[i][c.l], coating: coat_(data[i][c.ph]) })
      + ' đặt=' + data[i][c.ord] + ' giao=' + (c.del >= 0 ? data[i][c.del] : '?');
  }).join(' | ');
  for (var k = idxs.length - 1; k >= 0; k--) sh.deleteRow(idxs[k] + 1);
  audit_(by, 'XÓA CẢ PO', 'PO ' + p.po + ' (' + idxs.length + ' dòng)', summary, '(đã xóa toàn bộ)');
  return { ok: true, msg: 'Đã xóa PO ' + p.po + ' — ' + idxs.length + ' dòng hàng' };
}

// Cập nhật "TL đã giao (kg)" của 1 dòng PO (tìm theo Số PO + SKU)
function updatePODelivered_(p, by){
  const sh = sheetByGid_(GID_PO);
  const data = sh.getDataRange().getValues();
  const H = data[0];
  const cPO = colIdx_(H, ['sopo', 'so po', 'po']),
        cA = colIdx_(H, ['mac', 'alloy']), cT = colIdx_(H, ['temper']),
        cD = colIdx_(H, ['day', 'thickness']), cR = colIdx_(H, ['rong', 'width']),
        cL = colIdx_(H, ['dai', 'length']), cP = colIdx_(H, ['phu', 'coating']),
        cOrd = colIdx_(H, ['tldat', 'tl dat (kg)', 'tl dat']),
        cDel = colIdx_(H, ['tldagiao', 'tl da giao (kg)', 'tl da giao']),
        cRem = colIdx_(H, ['tonchuagiao', 'ton chua giao (kg)', 'ton chua giao']);
  if (cPO < 0 || cDel < 0) return { ok: false, error: 'Sheet PO thiếu cột Số PO / TL đã giao' };

  const newDel = parseFloat(p.delivered);
  if (isNaN(newDel) || newDel < 0) return { ok: false, error: 'TL đã giao không hợp lệ' };
  const want = skuKey_(p);
  for (var i = 1; i < data.length; i++){
    const row = data[i];
    if (norm_(row[cPO]) !== norm_(p.po)) continue;
    const key = skuKey_({ alloy: row[cA], temper: row[cT], thickness: row[cD],
                          width: row[cR], length: row[cL], coating: coat_(row[cP]) });
    if (key !== want) continue;
    const oldDel = row[cDel];
    const ordered = cOrd >= 0 ? (parseFloat(row[cOrd]) || 0) : 0;
    sh.getRange(i + 1, cDel + 1).setValue(newDel);
    // Cột "Tồn chưa giao": chỉ ghi đè nếu KHÔNG phải công thức
    if (cRem >= 0 && sh.getRange(i + 1, cRem + 1).getFormula() === ''){
      sh.getRange(i + 1, cRem + 1).setValue(Math.max(ordered - newDel, 0));
    }
    audit_(by, 'CẬP NHẬT TL ĐÃ GIAO', 'PO ' + p.po + ' — ' + skuLabel_(p), oldDel, newDel);
    return { ok: true, msg: 'PO ' + p.po + ': TL đã giao ' + oldDel + ' → ' + newDel + ' kg' };
  }
  return { ok: false, error: 'Không tìm thấy PO ' + p.po + ' + SKU ' + skuLabel_(p) };
}

function coat_(v){ const u = String(v || '').toUpperCase(); return (u === '1E' || u === 'PE') ? '1E' : 'KP'; }
function skuLabel_(o){ return [o.alloy, o.temper, o.thickness + 'x' + o.width + 'x' + o.length, o.coating].join(' '); }

// ───────────────────────── CẢNH BÁO SÁNG 8H ─────────────────────────
function setupTriggers(){
  ScriptApp.getProjectTriggers().forEach(t => {
    if (['checkDailyAlerts','fetchMarketPrices','fetchSMMSang'].indexOf(t.getHandlerFunction()) >= 0) ScriptApp.deleteTrigger(t);
  });
  ScriptApp.newTrigger('checkDailyAlerts').timeBased().everyDays(1).atHour(8).create();
  ScriptApp.newTrigger('fetchMarketPrices').timeBased().everyDays(1).atHour(12).create(); // GĐ3a: lượt chốt LME/SHFE/SMM ~12h30 VN
  // 14/09: lượt SÁNG chỉ lấy SMM. Trigger 30 phút chạy cả ngày nhưng hàm tự thoát ngoài khung
  // 09:00–12:29 VN ngày làm việc, và thoát ngay khi hôm nay đã có SMM → thực tế chỉ tốn 1–3 lượt/ngày.
  ScriptApp.newTrigger('fetchSMMSang').timeBased().everyMinutes(30).create();
  Logger.log('✓ Đã tạo lịch: checkDailyAlerts ~8h sáng, fetchSMMSang mỗi 30 phút (chỉ chạy 9h–12h29 ngày làm việc), fetchMarketPrices ~12h trưa');
}

function checkDailyAlerts(){
  const alerts = [];
  try { alertCashflow_(alerts); }   catch (e){ alerts.push('⚠ Lỗi đọc dòng tiền: ' + e.message); }
  try { alertLowStock_(alerts); }   catch (e){ alerts.push('⚠ Lỗi đọc tồn kho: ' + e.message); }
  try { alertPendingPA_(alerts); }  catch (e){ alerts.push('⚠ Lỗi đọc PA GitHub: ' + e.message); }
  try { alertCIFvsMarket_(alerts); } catch (e){ alerts.push('⚠ Lỗi so giá CIF/thị trường: ' + e.message); }
  try { alertThieuSMM_(alerts); }   catch (e){ alerts.push('⚠ Lỗi kiểm giá SMM hôm qua: ' + e.message); }
  try { alertGiaBiTuChoi_(alerts); } catch (e){ alerts.push('⚠ Lỗi đọc MARKET_LOG: ' + e.message); }

  if (alerts.length === 0){ Logger.log('Không có cảnh báo — không gửi email.'); return; }
  const to = props_().getProperty('ALERT_EMAILS');
  if (!to){ Logger.log('Chưa cấu hình ALERT_EMAILS'); return; }
  const d = new Date();
  const subject = '⚠ PAKD cảnh báo sáng ' + Utilities.formatDate(d, 'GMT+7', 'dd/MM/yyyy') + ' (' + alerts.length + ' mục)';
  const htmlBody = '<div style="font-family:Arial,sans-serif;font-size:14px">'
    + '<h3 style="color:#b91c1c">Cảnh báo PAKD Mua — ' + Utilities.formatDate(d, 'GMT+7', 'dd/MM/yyyy HH:mm') + '</h3>'
    + '<ul><li>' + alerts.join('</li><li>') + '</li></ul>'
    + '<p style="color:#64748b;font-size:12px">Email tự động từ Google Apps Script (GĐ2). Mở app để xử lý.</p></div>';
  MailApp.sendEmail({ to: to, subject: subject, htmlBody: htmlBody });
}

// 1) Tuần hiện tại hụt dòng (TỔNG HẠN MỨC < 0) — đọc ma trận ngang theo cột KEY
function alertCashflow_(alerts){
  const data = sheetByGid_(GID_CASHFLOW).getDataRange().getValues();
  // tìm hàng header tuần (có ô "TUẦN n")
  let weekRow = -1;
  for (var i = 0; i < Math.min(data.length, 15); i++){
    if (data[i].some(c => /tuan\s*\d+/.test(norm_(String(c)).replace(/(\d)/, ' $1')) || /^tuan\d+$/.test(norm_(c)))){ weekRow = i; break; }
  }
  if (weekRow < 0) throw new Error('không thấy hàng TUẦN');
  let keyCol = data[weekRow].findIndex(c => norm_(c) === 'key');
  if (keyCol < 0) keyCol = 1;
  const byKey = {};
  for (var r = weekRow + 1; r < data.length; r++){ const k = norm_(data[r][keyCol]); if (k) byKey[k] = data[r]; }
  // tuần ISO hiện tại
  const now = new Date(); const tmp = new Date(Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()));
  tmp.setUTCDate(tmp.getUTCDate() + 4 - (tmp.getUTCDay() || 7));
  const week = Math.ceil((((tmp - new Date(Date.UTC(tmp.getUTCFullYear(), 0, 1))) / 86400000) + 1) / 7);
  // cột của tuần hiện tại
  let col = -1;
  data[weekRow].forEach((c, j) => { const m = norm_(c).match(/^tuan(\d+)$/); if (m && parseInt(m[1]) === week) col = j; });
  if (col < 0) return; // sheet chưa có tuần này
  const num = v => { const f = parseFloat(String(v).replace(/\./g, '').replace(/,/g, '.')); return isNaN(f) ? null : f; };
  let hanMuc = byKey['hanmuc'] ? num(byKey['hanmuc'][col]) : null;
  if (hanMuc == null){
    const hd = byKey['hm_hd'] ? num(byKey['hm_hd'][col]) : null;
    const dd = byKey['hm_dd'] ? num(byKey['hm_dd'][col]) : null;
    if (hd != null || dd != null) hanMuc = (hd || 0) + (dd || 0);
  }
  if (hanMuc != null && hanMuc < 0){
    alerts.push('🔴 <b>Tuần ' + week + ' HỤT DÒNG ' + (Math.abs(hanMuc) / 1e9).toFixed(2) + ' tỷ</b> (TỔNG HẠN MỨC âm) — cân nhắc hoãn chi / đẩy thu.');
  }
}

// 2) SKU tồn (kho + đang về) dưới Min
function alertLowStock_(alerts){
  const inv = sheetByGid_(GID_INVENTORY).getDataRange().getValues();
  const Hi = inv[0];
  const iA = colIdx_(Hi, ['alloy', 'mac']), iT = colIdx_(Hi, ['temper']), iD = colIdx_(Hi, ['thickness', 'day']),
        iR = colIdx_(Hi, ['width', 'rong']), iL = colIdx_(Hi, ['length', 'dai']), iP = colIdx_(Hi, ['coating', 'phu']),
        iQ = colIdx_(Hi, ['qtykg', 'qty kg']), iS = colIdx_(Hi, ['status']);
  const stockByKey = {};
  for (var r = 1; r < inv.length; r++){
    const row = inv[r]; if (!row[iA]) continue;
    const key = skuKey_({ alloy: row[iA], temper: row[iT], thickness: row[iD], width: row[iR], length: row[iL], coating: coat_(row[iP]) });
    const q = parseFloat(row[iQ]) || 0;
    const st = norm_(iS >= 0 ? row[iS] : 'instock');
    if (!stockByKey[key]) stockByKey[key] = { stock: 0, transit: 0 };
    if (st.indexOf('transit') >= 0) stockByKey[key].transit += q; else stockByKey[key].stock += q;
  }
  const mm = sheetByGid_(GID_MINMAX).getDataRange().getValues();
  const Hm = mm[0];
  const mA = colIdx_(Hm, ['mac', 'alloy']), mT = colIdx_(Hm, ['temper']), mD = colIdx_(Hm, ['day', 'thickness']),
        mR = colIdx_(Hm, ['rong', 'width']), mL = colIdx_(Hm, ['dai', 'length']), mP = colIdx_(Hm, ['phu', 'coating']),
        mMin = colIdx_(Hm, ['minstockkg', 'min stock kg']);
  const low = [];
  for (var r2 = 1; r2 < mm.length; r2++){
    const row2 = mm[r2]; if (!row2[mA]) continue;
    const min = parseFloat(row2[mMin]) || 0; if (min <= 0) continue;
    const key2 = skuKey_({ alloy: row2[mA], temper: row2[mT], thickness: row2[mD], width: row2[mR], length: row2[mL], coating: coat_(row2[mP]) });
    const s = stockByKey[key2] || { stock: 0, transit: 0 };
    if (s.stock + s.transit < min){
      low.push(skuLabel_({ alloy: row2[mA], temper: row2[mT], thickness: row2[mD], width: row2[mR], length: row2[mL], coating: row2[mP] })
        + ': tồn ' + Math.round(s.stock) + ' + đang về ' + Math.round(s.transit) + ' &lt; Min ' + Math.round(min) + ' kg');
    }
  }
  if (low.length) alerts.push('📦 <b>' + low.length + ' SKU dưới tồn Min</b>:<br>• ' + low.slice(0, 15).join('<br>• ') + (low.length > 15 ? '<br>… và ' + (low.length - 15) + ' mã nữa' : ''));
}

// 3) PA mua chờ duyệt quá 24h (đọc repo pakd-data /plans qua GitHub API)
function alertPendingPA_(alerts){
  const P = props_();
  const owner = P.getProperty('GH_OWNER'), repo = P.getProperty('GH_REPO'), token = P.getProperty('GH_TOKEN');
  if (!owner || !repo || !token) return; // chưa cấu hình → bỏ qua mục này
  const gh = path => JSON.parse(UrlFetchApp.fetch('https://api.github.com/repos/' + owner + '/' + repo + '/' + path,
    { headers: { Authorization: 'Bearer ' + token, Accept: 'application/vnd.github+json' }, muteHttpExceptions: false }).getContentText());
  let files;
  try { files = gh('contents/plans'); } catch (e){ return; } // chưa có thư mục plans
  const pend = [];
  (files || []).filter(f => f.name.endsWith('.json')).sort((a, b) => b.name.localeCompare(a.name)).slice(0, 20).forEach(f => {
    try {
      const pa = JSON.parse(UrlFetchApp.fetch(f.download_url).getContentText());
      if (pa.status !== 'pending') return;
      const ageH = (Date.now() - new Date(pa.savedAt).getTime()) / 3600000;
      if (ageH >= 24) pend.push(f.name + ' — trình bởi ' + (pa.requestedBy || '?') + ', chờ ' + Math.floor(ageH) + 'h');
    } catch (e){}
  });
  if (pend.length) alerts.push('⏳ <b>' + pend.length + ' PA mua chờ duyệt quá 24h</b>:<br>• ' + pend.join('<br>• '));
}

// ═══════════════════ GĐ3a: GIÁ THỊ TRƯỜNG (LME / SHFE / SMM) + TỶ GIÁ ═══════════════════
// Nguồn chính: worthwillaluminium.com/api/price/{smm|lme|shfe} (miễn phí, JSON sạch).
// Dự phòng: LME → westmetall.com ; SHFE → shfe.com.cn .dat. SMM miễn phí chỉ có nguồn chính.
// Tỷ giá (R19 25/12/2026) — HAI cặp cột, không nguồn nào đè nguồn nào:
//   usd_vnd / cny_vnd : CHỈ đường Apps Script (fetchFxRates_: GOOGLEFINANCE, dự phòng er-api — giữa thị trường).
//   usd_vcb / cny_vcb : CHỈ storeMarket (giá Transfer Vietcombank do GitHub Actions gửi; Apps Script không
//                       tự gọi VCB được vì portal treo với IP Google).
// Script properties (tùy chọn): CIF_ALERT_PCT — ngưỡng %% premium đợt mới vượt TB các đợt trước thì cảnh báo (mặc định 10).
const MARKET_SHEET = 'MARKET_PRICES';
const WW_API = 'https://www.worthwillaluminium.com/api/price/';
// ── R19 25/12/2026: cột sheet giá + chốt chặn trước khi ghi ──
// 9 cột đầu GIỮ NGUYÊN THỨ TỰ (nhiều hàm tra theo chỉ số). Các cột sau đó (ngày giá, VCB) dò THEO TÊN
// trên hàng tiêu đề — người dùng tự thêm cột vào sheet thì không lệch và không bị đè.
const COT_GIA = ['date', 'lme_usd', 'shfe_cny', 'smm_cny', 'smm_move', 'smm_usd', 'usd_vnd', 'cny_vnd', 'fetched_at',
                 'lme_date', 'shfe_date', 'usd_vcb', 'cny_vcb'];
const CAP_TY_GIA = [['usd_vnd', 'cny_vnd'], ['usd_vcb', 'cny_vcb']]; // theo thứ tự ưu tiên khi tính smm_usd
const KHOANG_GIA = { lme_usd: [1000, 8000], shfe_cny: [8000, 45000], smm_cny: [8000, 45000],
                     smm_move: [-3000, 3000], usd_vnd: [20000, 40000], cny_vnd: [2500, 6000],
                     usd_vcb: [20000, 40000], cny_vcb: [2500, 6000] };
// Lệch tối đa so với giá khác rỗng gần nhất trong 10 ngày lịch (smm_move không kiểm nhảy).
const NHAY_TOI_DA = { lme_usd: 0.20, shfe_cny: 0.20, smm_cny: 0.20, usd_vnd: 0.08, cny_vnd: 0.08, usd_vcb: 0.08, cny_vcb: 0.08 };
const MARKET_LOG_SHEET = 'MARKET_LOG';
const MARKET_LOG_TOI_DA = 500;
// Bộ đệm đường đọc action=market (CacheService: tối đa 100 KB / giá trị nên cắt khúc).
// Khúc tính theo KÝ TỰ còn trần tính theo BYTE: chữ Việt tới 3 byte / ký tự ⇒ 30 000 ký tự ≤ 90 KB.
const DEM_GIA_GIAY = 120, DEM_GEN_GIAY = 21600, DEM_KHUC = 30000, DEM_KHUC_TOI_DA = 12;

// Số từ nguồn ngoài: "23,500" → 23500 (parseFloat cũ ra 23). Không chắc nghĩa (vd "18,5") ⇒ null, không đoán.
function soSach_(x){
  if (typeof x === 'number') return isFinite(x) ? x : null;
  if (x == null) return null;
  let t = String(x).replace(/[\s\u00a0\u200b\u202f\ufeff]/g, '');
  if (/^[-+]?\d{1,3}(,\d{3})+(\.\d+)?$/.test(t)) t = t.replace(/,/g, '');
  return /^[-+]?\d+(\.\d+)?$/.test(t) ? Number(t) : null;
}
// Số học ngày trên chuỗi yyyy-MM-dd (không dính múi giờ). Sai dạng ⇒ null.
function soNgay_(iso){
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(iso || ''));
  if (!m) return null;
  const t = Date.UTC(+m[1], +m[2] - 1, +m[3]);
  return new Date(t).toISOString().slice(0, 10) === iso ? t / 86400000 : null;
}
function congNgay_(iso, k){ return new Date((soNgay_(iso) + k) * 86400000).toISOString().slice(0, 10); }
function laCuoiTuan_(iso){ const d = new Date(soNgay_(iso) * 86400000).getUTCDay(); return d === 0 || d === 6; }
function ngayVN_(iso){ return iso.slice(8, 10) + '/' + iso.slice(5, 7) + '/' + iso.slice(0, 4); }
// Ngày đi kèm giá: sai dạng / tương lai quá 1 ngày / cũ hơn 400 ngày ⇒ '' (coi như không có).
function ngayGia_(x, today){
  const d = soNgay_(x);
  if (d == null) return '';
  const lech = d - soNgay_(today);
  return (lech > 1 || lech < -400) ? '' : String(x);
}

function fetchJson_(url){
  try {
    const txt = UrlFetchApp.fetch(url, { muteHttpExceptions: true, followRedirects: true,
      headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)' } }).getContentText();
    return JSON.parse(txt);
  } catch (e){ return null; }
}
function wwCurrent_(kind){
  const r = fetchJson_(WW_API + kind);
  return (r && r.code === 200 && r.data && r.data.current) ? r.data.current : null;
}
// Tỷ giá USD/VND + CNY/VND. SỬA 10/06: portal Vietcombank TREO ~6 phút khi gọi từ IP Google
// (testMarketSources đo được 359s) → chuyển sang GOOGLEFINANCE (nội bộ Google, không thể bị chặn)
// qua sheet phụ ẩn FX_HELPER; dự phòng open.er-api.com. Lưu ý: tỷ giá GIỮA THỊ TRƯỜNG, lệch nhẹ giá Transfer VCB.
function fetchFxRates_(){
  // 1) GOOGLEFINANCE qua sheet phụ ẩn
  try {
    const ss = ss_();
    let sh = ss.getSheetByName('FX_HELPER');
    if (!sh){ sh = ss.insertSheet('FX_HELPER'); try { sh.hideSheet(); } catch (e){} }
    sh.getRange('A1').setFormula('=GOOGLEFINANCE("CURRENCY:USDVND")');
    sh.getRange('A2').setFormula('=GOOGLEFINANCE("CURRENCY:CNYVND")');
    sh.getRange('B1').setValue('VND/USD (GOOGLEFINANCE)'); sh.getRange('B2').setValue('VND/CNY (GOOGLEFINANCE)');
    SpreadsheetApp.flush();
    for (var i = 0; i < 10; i++){
      const usd = soSach_(sh.getRange('A1').getValue());
      const cny = soSach_(sh.getRange('A2').getValue());
      if (usd > 0 && cny > 0) return { usd: usd, cny: cny, src: 'GOOGLEFINANCE' };
      Utilities.sleep(1000); // chờ công thức tính xong
    }
  } catch (e){}
  // 2) Dự phòng: open.er-api.com (miễn phí, thân thiện IP Google)
  try {
    const r = fetchJson_('https://open.er-api.com/v6/latest/USD');
    if (r && r.rates && r.rates.VND){
      return { usd: r.rates.VND, cny: r.rates.CNY ? r.rates.VND / r.rates.CNY : null, src: 'er-api' };
    }
  } catch (e){}
  return { usd: null, cny: null, src: null };
}
// Dự phòng LME: bảng westmetall (cash settlement mới nhất, USD/tấn)
function fetchLMEFallback_(){
  try {
    const html = UrlFetchApp.fetch('https://www.westmetall.com/en/markdaten.php?action=table&field=LME_Al_cash',
      { muteHttpExceptions: true, headers: { 'User-Agent': 'Mozilla/5.0' } }).getContentText();
    const m = html.match(/<td[^>]*>\s*\d{2}\.\s*\w+\s*\d{4}\s*<\/td>\s*<td[^>]*>\s*([\d,]+\.?\d*)\s*<\/td>/);
    return m ? soSach_(m[1]) : null;
  } catch (e){ return null; }
}
// Dự phòng SHFE: file .dat công khai (close của hợp đồng nhôm gần nhất, CNY/tấn)
function fetchSHFEFallback_(){
  try {
    for (var back = 0; back < 2; back++){ // chỉ lùi 2 ngày — tránh treo lâu
      const d = new Date(Date.now() - back * 86400000);
      const ds = Utilities.formatDate(d, 'GMT+8', 'yyyyMMdd');
      const r = fetchJson_('https://www.shfe.com.cn/data/tradedata/future/dailydata/kx' + ds + '.dat');
      if (!r || !r.o_curinstrument) continue;
      const al = r.o_curinstrument.filter(x => String(x.PRODUCTID).indexOf('al_f') === 0 && x.CLOSEPRICE > 0);
      if (al.length) return soSach_(al[0].CLOSEPRICE);
    }
  } catch (e){}
  return null;
}

// Chạy hằng ngày ~12h trưa VN (sau khi SMM công bố 10:30 VN). Ghi/cập nhật 1 dòng/ngày.
// CHỐNG TIMEOUT (sửa 10/06): một số nguồn có thể TREO khi gọi từ máy chủ Google (chặn IP datacenter),
// mỗi request treo ~60s → quá giới hạn 6 phút. Giải pháp: quỹ thời gian — hết quỹ thì BỎ QUA nguồn
// còn lại và ghi những gì đã lấy được. Chạy testMarketSources để biết đích danh nguồn nào treo.
function fetchMarketPrices(){
  const t0 = Date.now();
  const leftMs = () => 270000 - (Date.now() - t0); // quỹ 4.5 phút (chừa 1.5 phút an toàn)
  const step = (name, fn) => {
    if (leftMs() < 75000){ Logger.log('⏭ BỎ QUA ' + name + ' — hết quỹ thời gian'); return null; }
    const s = Date.now();
    try {
      const v = fn();
      Logger.log((v != null ? '✓ ' : '✗ ') + name + ' (' + Math.round((Date.now() - s) / 1000) + 's)');
      return v;
    } catch (e){ Logger.log('✗ ' + name + ' lỗi: ' + e.message + ' (' + Math.round((Date.now() - s) / 1000) + 's)'); return null; }
  };
  const fx   = step('Tỷ giá (GOOGLEFINANCE)', fetchFxRates_) || { usd: null, cny: null };
  const smm  = step('SMM (worthwill)',  function(){ return wwCurrent_('smm'); });
  const lme  = step('LME (worthwill)',  function(){ return wwCurrent_('lme'); });
  const shfe = step('SHFE (worthwill)', function(){ return wwCurrent_('shfe'); });
  let lmeCash   = lme  ? soSach_(lme.average || lme.end) : null;
  let shfeClose = shfe ? soSach_(shfe.close_price || shfe.settlement_price) : null;
  // R19 25/12/2026: chỉ giá worthwill mới có ngày — giá lấy từ nguồn dự phòng để trống ngày.
  const lmeDate  = lmeCash   != null ? String(lme.date  || '').slice(0, 10) : '';
  const shfeDate = shfeClose != null ? String(shfe.date || '').slice(0, 10) : '';
  if (lmeCash == null)   lmeCash   = step('LME dự phòng (westmetall)',  fetchLMEFallback_);
  if (shfeClose == null) shfeClose = step('SHFE dự phòng (shfe.com.cn)', fetchSHFEFallback_);
  // 14/09: worthwill 'current' chỉ là giá MỚI NHẤT, không hứa là hôm nay. Thứ 7/CN/lễ TQ nó vẫn trả
  // giá phiên trước → trước đây ghi thành giá "hôm nay" (12–13/09 mang giá 11/09). Nay chỉ nhận
  // khi date == hôm nay; không thì để trống, doGet tự lấp bằng giá gần nhất cho app.
  const homNay = Utilities.formatDate(new Date(), 'GMT+7', 'yyyy-MM-dd');
  const smmOk  = !!(smm && String(smm.date).slice(0, 10) === homNay);
  if (smm && !smmOk) Logger.log('⚠ SMM worthwill còn ngày ' + smm.date + ' ≠ ' + homNay + ' (chưa đăng / nghỉ) — để trống');
  const smmAvg  = smmOk ? soSach_(smm.average)   : null;
  const smmMove = smmOk ? soSach_(smm.move || 0) : null;
  const kq = ghiGiaCoKhoa_({ lme: lmeCash, shfe: shfeClose, smm: smmAvg, smmMove: smmMove, usd: fx.usd, cny: fx.cny,
    smmDate: smmOk ? homNay : '', lmeDate: lmeDate, shfeDate: shfeDate }, 'fetchMarketPrices');
  Logger.log('KẾT QUẢ: LME=' + lmeCash + ' SHFE=' + shfeClose + ' SMM=' + smmAvg + ' USD=' + fx.usd + ' CNY=' + fx.cny + ' — ' + kq.msg + ' — tổng ' + Math.round((Date.now() - t0) / 1000) + 's');
}

// Tên 4 cột nối thêm được nhận cả khi lệch hoa thường / thừa khoảng trắng; cột khác giữ nguyên tên.
function tenCot_(h){
  const c = String(h).trim().toLowerCase();
  return COT_GIA.indexOf(c) >= 9 ? c : h;
}
// Trả bản đồ { tên cột → chỉ số (từ 0) }. 9 cột đầu theo thứ tự cũ; cột còn lại tìm theo tên, chưa có thì
// thêm ngay SAU cột cuối cùng đang có nội dung (kể cả cột có dữ liệu mà không tiêu đề).
function damBaoCotGia_(sh){
  const H = sh.getRange(1, 1, 1, Math.max(sh.getLastColumn(), 1)).getValues()[0].map(tenCot_);
  const cot = {};
  COT_GIA.forEach(function(ten, i){
    if (i < 9){ cot[ten] = i; return; }
    let j = H.indexOf(ten);
    if (j < 0){
      j = Math.max(sh.getLastColumn(), 9);
      if (j + 1 > sh.getMaxColumns()) sh.insertColumnsAfter(sh.getMaxColumns(), j + 1 - sh.getMaxColumns());
      sh.getRange(1, j + 1).setValue(ten);
    }
    cot[ten] = j;
  });
  return cot;
}
// Một dòng sheet → object theo tên cột giá.
function docDongGia_(r, cot){
  const o = {};
  COT_GIA.forEach(function(ten){ o[ten] = r[cot[ten]] == null ? '' : r[cot[ten]]; });
  return o;
}
// Loại giá ngoài khoảng hợp lý / nhảy bất thường: sửa `gia` tại chỗ, trả danh sách bị từ chối.
function chotChanGia_(gia, ds, today){
  const tuChoi = [], homNay = soNgay_(today);
  Object.keys(KHOANG_GIA).forEach(function(truong){
    const x = gia[truong];
    if (x == null) return;
    const k = KHOANG_GIA[truong];
    let lyDo = '';
    if (x < k[0] || x > k[1]) lyDo = 'ngoài khoảng hợp lý ' + k[0] + '–' + k[1];
    else if (NHAY_TOI_DA[truong]){
      let moc = null;
      for (var i = 0; i < ds.length; i++){
        const ngay = isoNgay_(ds[i].date), d = soNgay_(ngay), y = soSach_(ds[i][truong]);
        // Số sai thang đang nằm sẵn trong sheet (ngoài khoảng) không được làm mốc.
        if (d == null || y == null || y < k[0] || y > k[1] || homNay - d < 0 || homNay - d > 10) continue;
        if (!moc || d >= moc.d) moc = { d: d, y: y, ngay: ngay };
      }
      if (moc){
        const lech = Math.abs(x - moc.y) / moc.y;
        if (lech > NHAY_TOI_DA[truong]) lyDo = 'lệch ' + (lech * 100).toFixed(1) + '% so với ' + moc.y + ' (ngày ' + moc.ngay
          + '), quá ngưỡng ' + Math.round(NHAY_TOI_DA[truong] * 100) + '%; nếu giá mới mới là giá đúng: gõ giá đúng vào ô '
          + truong + ' của dòng ngày ' + ngayVN_(moc.ngay) + ' trong tab ' + MARKET_SHEET;
      }
    }
    if (lyDo){ tuChoi.push({ truong: truong, giaTri: x, lyDo: lyDo }); gia[truong] = null; }
  });
  if (tuChoi.some(function(t){ return t.truong === 'smm_cny'; })) gia.smm_move = null;
  return tuChoi;
}
// Cặp tỷ giá USD / CNY hợp lệ của một dòng (null nếu thiếu một vế hoặc ngoài khoảng).
function capTyGia_(o, cap){
  const ra = cap.map(function(c){
    const x = soSach_(o[c]), k = KHOANG_GIA[c];
    return x != null && x >= k[0] && x <= k[1] ? x : null;
  });
  return ra[0] != null && ra[1] != null ? { usd: ra[0], cny: ra[1] } : null;
}
// Tỷ giá để tính smm_usd: (1) cặp giữa thị trường của dòng, (2) cặp VCB của dòng, (3) cặp gần nhất
// trong 10 ngày lịch — tìm cặp giữa thị trường trước, không có mới tới VCB.
function tyGiaTinhSmm_(dong, ds, today){
  const homNay = soNgay_(today);
  for (var a = 0; a < CAP_TY_GIA.length; a++){
    const x = capTyGia_(dong, CAP_TY_GIA[a]);
    if (x) return x;
  }
  for (var b = 0; b < CAP_TY_GIA.length; b++){
    let moc = null;
    for (var i = 0; i < ds.length; i++){
      const d = soNgay_(isoNgay_(ds[i].date));
      if (d == null || homNay - d < 0 || homNay - d > 10) continue;
      const y = capTyGia_(ds[i], CAP_TY_GIA[b]);
      if (y && (!moc || d >= moc.d)) moc = { d: d, cap: y };
    }
    if (moc) return moc.cap;
  }
  return null;
}
function ghiLogGia_(nguon, tuChoi){
  if (!tuChoi.length) return;
  tuChoi.forEach(function(t){ Logger.log('🚫 Từ chối ' + t.truong + ' = ' + t.giaTri + ' (' + nguon + '): ' + t.lyDo); });
  const ss = ss_();
  let sh = ss.getSheetByName(MARKET_LOG_SHEET);
  if (!sh){
    sh = ss.insertSheet(MARKET_LOG_SHEET);
    sh.appendRow(['time', 'nguon', 'truong', 'gia_tri', 'ly_do']);
    sh.setFrozenRows(1);
  }
  const luc = Utilities.formatDate(new Date(), 'GMT+7', 'yyyy-MM-dd HH:mm');
  // Cùng trường + cùng giá đã ghi trong hôm nay thì thôi (trigger 30 phút không nhân dòng).
  const daCo = {};
  if (sh.getLastRow() > 1) sh.getDataRange().getValues().slice(1).forEach(function(r){
    if (isoNgay_(r[0]) === luc.slice(0, 10)) daCo[r[2] + '|' + r[3]] = true;
  });
  tuChoi.forEach(function(t){
    const k = t.truong + '|' + t.giaTri;
    if (daCo[k]) return;
    daCo[k] = true;
    sh.appendRow([luc, nguon, t.truong, t.giaTri, t.lyDo]);
  });
  const du = sh.getLastRow() - 1 - MARKET_LOG_TOI_DA;
  if (du > 0) sh.deleteRows(2, du);
}

// Ghi/cập nhật dòng giá của HÔM NAY vào tab MARKET_PRICES (giữ giá trị cũ nếu giá mới null)
// R19 25/12/2026: chốt chặn khoảng/nhảy giá, ghi kèm ngày thật, không sinh dòng giả cuối tuần / rỗng.
// v = { lme, shfe, smm, smmMove, usd, cny, usdVcb, cnyVcb, smmDate, lmeDate, shfeDate }. Người gọi phải giữ ScriptLock.
// usd / cny = tỷ giá giữa thị trường; usdVcb / cnyVcb = Transfer Vietcombank.
function writeMarketRow_(v, nguon){
  const ss = ss_();
  let sh = ss.getSheetByName(MARKET_SHEET);
  if (!sh){
    sh = ss.insertSheet(MARKET_SHEET);
    sh.appendRow(COT_GIA);
    sh.setFrozenRows(1);
  }
  const cot = damBaoCotGia_(sh);
  const today = Utilities.formatDate(new Date(), 'GMT+7', 'yyyy-MM-dd');
  const gia = { lme_usd: soSach_(v.lme), shfe_cny: soSach_(v.shfe), smm_cny: soSach_(v.smm), smm_move: soSach_(v.smmMove),
                usd_vnd: soSach_(v.usd), cny_vnd: soSach_(v.cny), usd_vcb: soSach_(v.usdVcb), cny_vcb: soSach_(v.cnyVcb) };
  // Có gửi smmDate mà không phải đúng hôm nay (kể cả sai dạng) ⇒ bỏ SMM; không gửi thì nhận như cũ.
  if (v.smmDate != null && v.smmDate !== '' && String(v.smmDate) !== today){
    Logger.log('SMM mang ngày "' + v.smmDate + '" ≠ ' + today + ' — không ghi SMM');
    gia.smm_cny = gia.smm_move = null;
  }
  const ds = sh.getDataRange().getValues().slice(1).map(function(r){ return docDongGia_(r, cot); });
  const tuChoi = chotChanGia_(gia, ds, today);
  ghiLogGia_(nguon || '?', tuChoi);

  const last = sh.getLastRow();
  // SỬA 14/09: Sheets tự đổi ô date thành kiểu Date → String(Date) = "Wed Sep 10 2026…", so với
  // "2026-09-10" không bao giờ khớp → mỗi lượt lại append 1 dòng (25/08–13/09 mỗi ngày 2–4 dòng trùng)
  // và cơ chế "null không xoá số cũ" cũng chết theo. isoNgay_ đưa cả hai về yyyy-MM-dd trước khi so.
  const coHomNay = last > 1 && isoNgay_(sh.getRange(last, 1).getValue()) === today;
  if (!coHomNay){
    if (laCuoiTuan_(today) && gia.smm_cny == null)
      return { ok: true, ghi: false, msg: 'Không thêm dòng ' + today + ': cuối tuần, không có giá SMM mới', tuChoi: tuChoi };
    if (['lme_usd', 'shfe_cny', 'smm_cny', 'usd_vnd', 'cny_vnd', 'usd_vcb', 'cny_vcb'].every(function(k){ return gia[k] == null; }))
      return { ok: true, ghi: false, msg: 'Không thêm dòng ' + today + ': không có giá nào dùng được', tuChoi: tuChoi };
  }
  // cùng ngày → ghi đè, nhưng KHÔNG xóa giá trị cũ bằng null (nguồn tạm chết vẫn giữ số buổi trước)
  const old = coHomNay ? ds[last - 2] : null;
  // Ngày đi theo CẶP với giá. Giá không có ngày (nguồn dự phòng) không được đè giá đang có ngày.
  const cap = [['lme_usd', 'lme_date', ngayGia_(v.lmeDate, today)], ['shfe_cny', 'shfe_date', ngayGia_(v.shfeDate, today)]];
  cap.forEach(function(c){
    if (old && old[c[0]] !== '' && old[c[1]] !== '' && !c[2]) gia[c[0]] = null;
  });
  const dong = {};
  COT_GIA.forEach(function(ten){ dong[ten] = gia[ten] != null ? gia[ten] : (old ? old[ten] : ''); });
  dong.date = today;
  dong.fetched_at = Utilities.formatDate(new Date(), 'GMT+7', 'HH:mm');
  cap.forEach(function(c){ if (gia[c[0]] != null) dong[c[1]] = c[2]; });
  // smm_usd tính SAU khi gộp, từ đúng số của dòng kết quả.
  const smm = soSach_(dong.smm_cny);
  const fx = smm != null ? tyGiaTinhSmm_(dong, ds, today) : null;
  if (fx) dong.smm_usd = Math.round(smm * fx.cny / fx.usd * 10) / 10;
  // 9 cột đầu ghi một khối; cột còn lại ghi vào đúng vị trí đã dò.
  const chin = COT_GIA.slice(0, 9).map(function(ten){ return dong[ten]; });
  let r = last;
  if (coHomNay) sh.getRange(r, 1, 1, 9).setValues([chin]);
  else { sh.appendRow(chin); r = sh.getLastRow(); }
  COT_GIA.slice(9).forEach(function(ten){
    if (coHomNay || dong[ten] !== '') sh.getRange(r, cot[ten] + 1).setValue(dong[ten]);
  });
  SpreadsheetApp.flush(); // phải xuống sheet rồi mới đổi thế hệ bộ đệm
  lamMoiDemGia_();
  return { ok: true, ghi: true, msg: 'Đã ghi giá ngày ' + today, tuChoi: tuChoi };
}
// R19 25/12/2026: trigger tự giữ khoá (đường doPost đã giữ sẵn) để hai lượt không ghi chồng nhau.
function ghiGiaCoKhoa_(v, nguon){
  const lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    const kq = writeMarketRow_(v, nguon);
    SpreadsheetApp.flush();
    return kq;
  } finally {
    lock.releaseLock();
  }
}
function isoNgay_(v){
  if (v instanceof Date) return Utilities.formatDate(v, 'GMT+7', 'yyyy-MM-dd');
  return String(v == null ? '' : v).slice(0, 10);
}

// ═══ 14/09: LƯỢT SÁNG — canh SMM, mỗi 30 phút trong khung 09:00–12:29 VN ngày làm việc ═══
// VÌ SAO CÓ HÀM NÀY: đo 2 tuần (01–13/09) cột fetched_at + lịch sử chạy trên GitHub: cron 9:45 và
// 10:30 của market-fetch.yml thực tế chạy ~14:30 và ~15:15 (GitHub trễ đều 4,5–5 giờ, ngày nào cũng
// vậy), còn trigger fetchMarketPrices chỉ nổ ~12:33. Kết quả: trước 12:33 KHÔNG có gì ghi SMM, dù
// worthwill đã có giá hôm nay từ ~09:30–11:00. Trigger Apps Script chạy đúng giờ và worthwill sống 1s
// từ IP Google (testMarketSources 10/06) → lấy thẳng từ đây, không nhờ GitHub nữa.
function fetchSMMSang(){
  const now  = new Date();
  const dow  = parseInt(Utilities.formatDate(now, 'GMT+7', 'u'), 10);  // 1=T2 … 7=CN
  const phut = parseInt(Utilities.formatDate(now, 'GMT+7', 'HH'), 10) * 60 + parseInt(Utilities.formatDate(now, 'GMT+7', 'mm'), 10);
  if (dow > 5 || phut < 9 * 60 || phut >= 12 * 60 + 30) return;   // ngoài khung → thoát im lặng
  const today = Utilities.formatDate(now, 'GMT+7', 'yyyy-MM-dd');
  const sh = ss_().getSheetByName(MARKET_SHEET);
  if (sh && sh.getLastRow() > 1){
    const last = sh.getRange(sh.getLastRow(), 1, 1, 4).getValues()[0];
    if (isoNgay_(last[0]) === today && parseFloat(last[3]) > 0){ Logger.log('SMM ' + today + ' đã có (' + last[3] + ') — bỏ qua'); return; }
  }
  const smm = smmHomNay_(today);
  if (!smm){ Logger.log('SMM chưa đăng giá ' + today + ' — chờ lượt 30 phút sau'); return; }
  const fx = fetchFxRates_();
  // R19 25/12/2026: cuối tuần không ghi dòng nữa ⇒ lấy kèm LME/SHFE để giá đóng cửa thứ Sáu vào được
  // dòng thứ Hai ngay lượt sáng. Nguồn hỏng thì để rỗng, không ảnh hưởng việc ghi SMM.
  const lme = wwCurrent_('lme'), shfe = wwCurrent_('shfe');
  const kq = ghiGiaCoKhoa_({
    lme:  lme  ? soSach_(lme.average || lme.end) : null,
    shfe: shfe ? soSach_(shfe.close_price || shfe.settlement_price) : null,
    smm: smm.avg, smmMove: smm.move, usd: fx.usd, cny: fx.cny, smmDate: smm.date,
    lmeDate:  lme  ? String(lme.date  || '').slice(0, 10) : '',
    shfeDate: shfe ? String(shfe.date || '').slice(0, 10) : '' }, 'fetchSMMSang');
  if (kq.tuChoi.some(function(t){ return t.truong === 'smm_cny'; })){ Logger.log('✗ SMM ' + today + ' = ' + smm.avg + ' bị từ chối — xem MARKET_LOG'); return; }
  Logger.log('✓ SMM ' + today + ' = ' + smm.avg + ' (' + (smm.move >= 0 ? '+' : '') + smm.move + ') ghi lúc ' + Utilities.formatDate(now, 'GMT+7', 'HH:mm'));
}
// worthwill 'current' là giá MỚI NHẤT, không hứa là hôm nay. Chỉ nhận khi date == hôm nay (giờ VN).
function smmHomNay_(today){
  const c = wwCurrent_('smm');
  if (!c) return null;
  if (String(c.date).slice(0, 10) !== today){ Logger.log('worthwill SMM còn ngày ' + c.date + ' ≠ ' + today); return null; }
  const avg = soSach_(c.average);
  if (!(avg > 0)) return null;
  return { avg: avg, move: soSach_(c.move || 0), date: today };
}

// ═══ R3: BACKFILL lịch sử giá (chạy tay 1 lần; chạy lại = xóa & dựng lại các dòng backfill) ═══
// SỬA so với R2 (anh Huy phát hiện SMM quá khứ cao bất thường):
//  1. Quy đổi SMM→USD bằng TỶ GIÁ LỊCH SỬ TỪNG NGÀY (USD/CNY từ API Frankfurter/ECB) — không dùng tỷ giá hôm nay
//     (tỷ lệ SMM¥/LME$ đổi từ 7.8 → 6.6 trong 9 tháng, dùng tỷ giá nay làm SMM cũ bị thổi phồng 10-18%).
//  2. LME ưu tiên bảng cash settlement CHÍNH THỐNG Westmetall (worthwill thấp hơn ~1-3%), thiếu mới dùng worthwill.
function backfillMarketHistory(){
  const tz = ss_().getSpreadsheetTimeZone();
  const iso = v => Utilities.formatDate(v instanceof Date ? v : new Date(v), tz, 'yyyy-MM-dd');
  // 1) Giá lịch sử từ worthwill
  const get = kind => { const r = fetchJson_(WW_API + kind); return (r && r.data && r.data.historical) ? r.data.historical : []; };
  const num = v => soSach_(v);
  const byDate = {};
  get('smm').forEach(h => { const d = String(h.date).slice(0, 10); if (!d) return; (byDate[d] = byDate[d] || {}).smm = num(h.average); byDate[d].smmMove = num(h.move); });
  get('lme').forEach(h => { const d = String(h.date).slice(0, 10); if (!d) return; (byDate[d] = byDate[d] || {}).lmeWW = num(h.average || h.end); });
  get('shfe').forEach(h => { const d = String(h.date).slice(0, 10); if (!d) return; (byDate[d] = byDate[d] || {}).shfe = num(h.close_price || h.settlement_price); });
  // 2) LME chính thống từ Westmetall (toàn bộ bảng)
  const wmLME = {};
  try {
    const html = UrlFetchApp.fetch('https://www.westmetall.com/en/markdaten.php?action=table&field=LME_Al_cash',
      { muteHttpExceptions: true, headers: { 'User-Agent': 'Mozilla/5.0' } }).getContentText();
    const MON = { January:1, February:2, March:3, April:4, May:5, June:6, July:7, August:8, September:9, October:10, November:11, December:12 };
    const re = /<td >(\d{2})\.\s*(\w+)\s*(\d{4})<\/td>\s*<td >([\d,.]+)<\/td>/g; let m;
    while ((m = re.exec(html)) !== null){
      if (MON[m[2]]) wmLME[m[3] + '-' + ('0' + MON[m[2]]).slice(-2) + '-' + m[1]] = soSach_(m[4]);
    }
  } catch (e){ Logger.log('⚠ Westmetall lỗi (' + e.message + ') — dùng LME worthwill'); }
  // 3) Tỷ giá LỊCH SỬ — v2.2: BỎ GOOGLEFINANCE (lỗi #ERROR! do locale tiếng Việt của sheet
  // dùng dấu ; trong công thức). Dùng API Frankfurter (tỷ giá ECB, miễn phí, JSON, thân thiện IP Google):
  // USD→CNY lịch sử là đủ để quy SMM→USD. Cột usd_vnd/cny_vnd của dòng backfill để trống
  // (app tự suy tỷ lệ từ smm_usd/smm_cny cùng dòng khi cần quy đổi SHFE).
  const ss = ss_();
  const fxh0 = ss.getSheetByName('FX_HELPER');
  if (fxh0){ try { fxh0.getRange('D1:K600').clearContent(); } catch (e){} } // dọn công thức #ERROR! cũ
  let ucMap = {};
  try {
    const fr = fetchJson_('https://api.frankfurter.dev/v1/2025-08-01..?base=USD&symbols=CNY');
    if (fr && fr.rates) Object.keys(fr.rates).forEach(d => { const v = soSach_(fr.rates[d].CNY); if (v > 0) ucMap[d] = v; });
  } catch (e){}
  const dUC = Object.keys(ucMap).sort();
  const haveUC = dUC.length > 10;
  Logger.log('FX lịch sử USD→CNY (Frankfurter/ECB): ' + dUC.length + ' ngày' + (haveUC ? ' (' + dUC[0] + ' → ' + dUC[dUC.length - 1] + ')' : ''));
  const fxAt = (d, map, ds) => { let best = null; for (var i = 0; i < ds.length; i++){ if (ds[i] <= d) best = map[ds[i]]; else break; } return best; };
  let fxNow = null;
  if (!haveUC){
    fxNow = fetchFxRates_();
    if (!fxNow.usd){ Logger.log('✗ Không lấy được tỷ giá nào — dừng. Thử chạy lại sau vài phút.'); return; }
    Logger.log('⚠ Frankfurter không trả dữ liệu — dùng tỷ giá HÔM NAY cho quá khứ (XẤP XỈ, SMM cũ có thể lệch vài %).');
  }
  // 4) Dựng lại sheet: GIỮ dòng daily (fetched_at là giờ), XÓA dòng backfill cũ, thêm bản mới
  let sh = ss.getSheetByName(MARKET_SHEET);
  if (!sh){
    sh = ss.insertSheet(MARKET_SHEET);
    sh.appendRow(COT_GIA);
    sh.setFrozenRows(1);
  }
  damBaoCotGia_(sh); // R19 25/12/2026
  const all = sh.getDataRange().getValues();
  const header = all[0];
  const kept = []; const keptDates = {};
  for (var r = 1; r < all.length; r++){
    if (String(all[r][8]).indexOf('backfill') === 0) continue; // bỏ mọi dòng backfill cũ
    kept.push(all[r]); keptDates[iso(all[r][0])] = true;
  }
  const newRows = [];
  Object.keys(byDate).sort().slice(-220).forEach(d => {
    if (keptDates[d]) return;
    const v = byDate[d];
    const lme = (wmLME[d] != null) ? wmLME[d] : v.lmeWW;
    let usd = null, cny = null, smmUsd = null, tag = 'backfill-usdcny';
    if (haveUC){
      const uc = fxAt(d, ucMap, dUC);
      if (v.smm != null && uc) smmUsd = Math.round(v.smm / uc * 10) / 10; // USD/CNY lịch sử từng ngày (ECB)
    } else if (fxNow && fxNow.usd && fxNow.cny){
      usd = fxNow.usd; cny = fxNow.cny;
      if (v.smm != null) smmUsd = Math.round(v.smm * cny / usd * 10) / 10;
      tag = 'backfill-fxnay'; // tỷ giá hôm nay — xấp xỉ
    }
    newRows.push([d, lme || null, v.shfe || null, v.smm || null, v.smmMove || null, smmUsd, usd, cny, tag]);
  });
  const merged = kept.concat(newRows).sort((a, b) => (iso(a[0]) < iso(b[0]) ? -1 : 1));
  if (sh.getLastRow() > 1) sh.getRange(2, 1, sh.getLastRow() - 1, header.length).clearContent();
  // R19 25/12/2026: dòng backfill chỉ có 9 ô, đệm cho đủ bề ngang tiêu đề (ngày giá để trống).
  merged.forEach(r => { while (r.length < header.length) r.push(''); });
  if (merged.length) sh.getRange(2, 1, merged.length, header.length).setValues(merged);
  SpreadsheetApp.flush();
  lamMoiDemGia_(); // R19 25/12/2026
  Logger.log('✓ Backfill v2.2 (' + (haveUC ? 'tỷ giá USD/CNY lịch sử ECB ' + dUC.length + ' ngày' : 'tỷ giá HÔM NAY — xấp xỉ') + '): ' + newRows.length + ' dòng mới, LME Westmetall ' + Object.keys(wmLME).length + ' ngày, giữ ' + kept.length + ' dòng daily.');
}

// ═══ R3: THẨM ĐỊNH dữ liệu giá — chạy tay, xem Nhật ký thực thi ═══
// So LME worthwill vs Westmetall (chuẩn cash settlement) các ngày trùng + soát tỷ lệ SMM/LME bất thường.
function verifyMarketHistory(){
  const r = fetchJson_(WW_API + 'lme');
  const ww = {}; ((r && r.data && r.data.historical) || []).forEach(h => { const f = soSach_(h.average || h.end); if (f) ww[String(h.date).slice(0, 10)] = f; });
  const html = UrlFetchApp.fetch('https://www.westmetall.com/en/markdaten.php?action=table&field=LME_Al_cash',
    { muteHttpExceptions: true, headers: { 'User-Agent': 'Mozilla/5.0' } }).getContentText();
  const MON = { January:1, February:2, March:3, April:4, May:5, June:6, July:7, August:8, September:9, October:10, November:11, December:12 };
  const re = /<td >(\d{2})\.\s*(\w+)\s*(\d{4})<\/td>\s*<td >([\d,.]+)<\/td>/g; let m; const wm = {};
  while ((m = re.exec(html)) !== null){ if (MON[m[2]]) wm[m[3] + '-' + ('0' + MON[m[2]]).slice(-2) + '-' + m[1]] = soSach_(m[4]); }
  const common = Object.keys(ww).filter(d => wm[d]).sort().slice(-30);
  if (!common.length){ Logger.log('✗ Không có ngày trùng để so'); return; }
  let sum = 0, worst = 0, worstD = '';
  common.forEach(d => { const diff = ww[d] - wm[d]; sum += Math.abs(diff); if (Math.abs(diff) > Math.abs(worst)){ worst = diff; worstD = d; } });
  Logger.log('LME worthwill vs Westmetall (' + common.length + ' ngày gần nhất): lệch TB ' + Math.round(sum / common.length) + ' $/t, lệch lớn nhất ' + Math.round(worst) + ' $/t (' + worstD + ')');
  Logger.log('→ Backfill đã ưu tiên số Westmetall; lệch <120 $/t (~3%) là bình thường (worthwill lấy trung bình phiên, WM lấy cash settlement).');
  // Soát MARKET_PRICES: tỷ lệ smm_cny/lme_usd phải nằm trong 6.0–8.5
  const sh = ss_().getSheetByName(MARKET_SHEET);
  if (sh && sh.getLastRow() > 1){
    const data = sh.getDataRange().getValues(); let bad = 0;
    for (var i = 1; i < data.length; i++){
      const lme = parseFloat(data[i][1]), smm = parseFloat(data[i][3]);
      if (lme > 0 && smm > 0){ const ratio = smm / lme; if (ratio < 6.0 || ratio > 8.5) bad++; }
    }
    Logger.log(bad === 0 ? '✓ Tỷ lệ SMM¥/LME$ toàn bộ dữ liệu trong vùng hợp lý 6.0–8.5' : ('⚠ ' + bad + ' dòng có tỷ lệ SMM/LME bất thường — kiểm tra tay tab MARKET_PRICES'));
  }
}

// CHẨN ĐOÁN: chạy hàm này để biết nguồn nào sống/chết/treo từ máy chủ Google (xem Nhật ký thực thi)
function testMarketSources(){
  const tests = [
    ['Tỷ giá GOOGLEFINANCE', function(){ const r = fetchFxRates_(); return r && r.usd ? 'USD=' + r.usd + ' CNY=' + Math.round(r.cny) + ' (' + r.src + ')' : null; }],
    ['SMM (worthwill)',     function(){ const r = wwCurrent_('smm');  return r ? r.date + ' avg=' + r.average : null; }],
    ['LME (worthwill)',     function(){ const r = wwCurrent_('lme');  return r ? r.date + ' avg=' + r.average : null; }],
    ['SHFE (worthwill)',    function(){ const r = wwCurrent_('shfe'); return r ? r.date + ' close=' + r.close_price : null; }],
    ['LME westmetall',      function(){ return fetchLMEFallback_(); }],
    ['SHFE shfe.com.cn',    function(){ return fetchSHFEFallback_(); }],
  ];
  tests.forEach(function(tt){
    const s = Date.now();
    try {
      const v = tt[1]();
      Logger.log((v != null ? '✓ SỐNG  ' : '✗ KHÔNG DỮ LIỆU  ') + tt[0] + ' → ' + v + ' (' + Math.round((Date.now() - s) / 1000) + 's)');
    } catch (e){
      Logger.log('✗ LỖI  ' + tt[0] + ': ' + e.message + ' (' + Math.round((Date.now() - s) / 1000) + 's)');
    }
  });
}

// App đọc giá: GET <url>?action=market&secret=...  → {ok, rows:[{date,lme_usd,...}]} (mới nhất TRƯỚC)
function doGet(e){
  const p = (e && e.parameter) || {};
  // KIỂM TRA PHIÊN BẢN — trả lời TRƯỚC bước hỏi mã bí mật.
  // Chuỗi phiên bản không phải bí mật, mà để sau mã bí mật thì phải dán
  // secret vào thanh địa chỉ — nó sẽ nằm lại trong lịch sử trình duyệt.
  // Nhờ vậy chỉ cần dán <URL /exec>?action=version vào một tab là biết
  // Web App đang chạy bản nào, không cần đợi app deploy:
  //   bản MỚI → {"ok":true,"phienBan":"..."}
  //   bản CŨ → {"ok":false,"error":"Sai mã bí mật"}  (vì nó hỏi secret trước)
  if (p.action === 'version') return json_({ ok: true, msg: 'Apps Script ' + PHIEN_BAN, phienBan: PHIEN_BAN });
  // ── PROXY NẾN PHÚT (dữ liệu gốc Sina Finance) — KHÔNG cần mã bí mật ───────
  // Vì sao tồn tại: Sina không mở CORS nên trình duyệt không gọi thẳng được;
  // EastMoney thì trả lịch sử trong ngày hỏng hệ thống (nến cũ ≈ giá × 500,
  // chốt điều tra 22/08/2026). UrlFetchApp của Google không vướng CORS và IP
  // Google không bị chặn. Dữ liệu thị trường công khai nên đặt TRƯỚC bước kiểm
  // secret — nhờ vậy URL trên thanh địa chỉ không bao giờ phải chứa mã bí mật.
  // CHỐNG LẠM DỤNG: whitelist cứng symbol + type, không cho fetch URL tùy ý.
  if (p.action === 'nenSina'){
    var symOk = { AL0: 1 };                       // thêm mã khi có nhu cầu thật
    var typeOk = { '15': 1, '60': 1 };
    var sym = String(p.symbol || 'AL0'), typ = String(p.type || '60');
    if (!symOk[sym] || !typeOk[typ]) return json_({ ok: false, error: 'symbol/type ngoài whitelist' });
    var khoaCache = 'nenSina:' + sym + ':' + typ;
    var cache = CacheService.getScriptCache();
    var cu2 = cache.get(khoaCache);
    if (cu2) return json_(JSON.parse(cu2));
    try {
      var raw = UrlFetchApp.fetch(
        'https://stock2.finance.sina.com.cn/futures/api/jsonp.php/var%20_=/InnerFuturesNewService.getFewMinLine?symbol=' + sym + '&type=' + typ,
        { muteHttpExceptions: true, followRedirects: true,
          headers: { Referer: 'https://finance.sina.com.cn' } }).getContentText();
      var m2 = raw.match(/\((\[[\s\S]*\])\)/);
      if (!m2) return json_({ ok: false, error: 'Sina trả về định dạng lạ' });
      var arr = JSON.parse(m2[1]);
      if (!arr.length) return json_({ ok: false, error: 'Sina trả về rỗng' });
      var ra = { ok: true, ten: 'Nhôm SHFE ' + sym + ' (Sina)', soNen: arr.length,
                 nen: arr.map(function(x){ return { d: x.d, o: x.o, h: x.h, l: x.l, c: x.c, v: x.v }; }) };
      // 120 giây: đủ tươi cho nến 15 phút, và cả phòng cùng mở app cũng chỉ
      // tốn 1 request Sina mỗi 2 phút — không bao giờ bị chặn vì dồn dập.
      try { cache.put(khoaCache, JSON.stringify(ra), 120); } catch (e2){ /* >100KB thì thôi, vẫn trả về */ }
      return json_(ra);
    } catch (err2){ return json_({ ok: false, error: 'UrlFetchApp: ' + String(err2 && err2.message || err2) }); }
  }
  if (p.secret !== props_().getProperty('SECRET')) return json_({ ok: false, error: 'Sai mã bí mật' });
  // App gửi moi=1 khi người dùng bấm "Tải lại giá": bỏ qua bản đệm, đọc sheet thật.
  if (p.action === 'market') return jsonChuoi_(giaThiTruongJson_(p.n, p.moi === '1'));
  return json_({ ok: false, error: 'Action không hợp lệ' });
}

// ── R19 25/12/2026: bộ đệm 2 phút cho action=market. Mọi lỗi CacheService đều bỏ qua, đọc sheet thật.
// Khoá gồm "thế hệ" (đổi mỗi lần ghi giá) + n ⇒ dữ liệu vừa ghi không bao giờ bị trả bản cũ.
// Sửa tay trên sheet thì tối đa 2 phút sau app mới thấy (trừ khi bấm tải lại).
function jsonChuoi_(s){
  return ContentService.createTextOutput(s).setMimeType(ContentService.MimeType.JSON);
}
function lamMoiDemGia_(){
  try { CacheService.getScriptCache().put('gia:gen', String(Date.now()), DEM_GEN_GIAY); } catch (e){}
}
function chuanN_(n){
  const x = parseInt(n, 10);
  return isNaN(x) ? 30 : Math.min(Math.max(x, 1), 2000);
}
// Mỗi lần ghi đệm mang một mã riêng nằm trong khoá từng khúc ⇒ hai lượt đọc cùng lúc không ghép lẫn nhau.
// Khoá mục lục giữ { ma, so (số khúc), dai (tổng độ dài) }.
function docDem_(cache, khoa){
  const muc = JSON.parse(cache.get(khoa) || 'null');
  if (!muc) return null;
  const ks = [];
  for (var i = 0; i < muc.so; i++) ks.push(khoa + ':' + muc.ma + ':' + i);
  const m = cache.getAll(ks);
  if (ks.some(function(k){ return m[k] == null; })) return null;
  const s = ks.map(function(k){ return m[k]; }).join('');
  return s.length === muc.dai ? s : null;
}
function ghiDem_(cache, khoa, s){
  const ma = Math.random().toString(36).slice(2, 8);
  const o = {};
  let so = 0;
  for (var a = 0; a < s.length; so++){
    let b = Math.min(a + DEM_KHUC, s.length);
    const c = s.charCodeAt(b - 1);
    if (b < s.length && c >= 0xD800 && c <= 0xDBFF) b--; // không cắt đôi ký tự ghép
    o[khoa + ':' + ma + ':' + so] = s.slice(a, b);
    a = b;
  }
  if (so > DEM_KHUC_TOI_DA) return;
  o[khoa] = JSON.stringify({ ma: ma, so: so, dai: s.length });
  cache.putAll(o, DEM_GIA_GIAY);
}
function giaThiTruongJson_(n, boQuaDem){
  const so = chuanN_(n);
  let cache = null, khoa = '';
  try {
    cache = CacheService.getScriptCache();
    khoa = 'gia:' + (cache.get('gia:gen') || '0') + ':' + so; // đọc thế hệ TRƯỚC khi đọc sheet
    const cu = boQuaDem ? null : docDem_(cache, khoa);
    if (cu) return cu;
  } catch (e){ Logger.log('Bộ đệm lỗi khi đọc: ' + e.message); }
  const s = JSON.stringify({ ok: true, rows: docGiaThiTruong_(so) });
  if (cache && khoa) try { ghiDem_(cache, khoa, s); } catch (e){ Logger.log('Bộ đệm lỗi khi ghi: ' + e.message); }
  return s;
}

// Dựng danh sách giá cho app (mới nhất TRƯỚC).
function docGiaThiTruong_(n){
  const sh = ss_().getSheetByName(MARKET_SHEET);
  if (!sh || sh.getLastRow() < 2) return [];
  const data = sh.getDataRange().getValues();
  const H = data[0].map(tenCot_);
  const so = Math.min(parseInt(n) || 30, data.length - 1);
  // 14/09: LẤP Ô TRỐNG bằng giá gần nhất phía trên (forward-fill) cho mọi cột giá.
  // Từ nay sheet ghi trung thực: sáng có thể thiếu LME/SHFE, lễ TQ SMM trống. App đọc marketData[0]
  // thẳng → nếu không lấp sẽ hiện "0 ¥/t". Lấp ở đây cho app giữ đúng ngữ nghĩa cũ "giá gần nhất
  // đã biết"; kèm smm_date để biết SMM đó thật ra của ngày nào.
  // R19 25/12/2026: lme_date / shfe_date lấp theo CẶP với giá ('' = không rõ ngày).
  const CAP = { lme_date: 'lme_usd', shfe_date: 'shfe_cny' };
  // Tỷ giá VCB KHÔNG lấp: dòng không có thì '' để không bị hiểu là VCB của ngày đó.
  const KHONG_LAP = CAP_TY_GIA[1];
  const chuoi = v => v instanceof Date ? Utilities.formatDate(v, 'GMT+7', 'yyyy-MM-dd') : v;
  const iD = H.indexOf('date'), iS = H.indexOf('smm_cny'), iF = H.indexOf('fetched_at');
  const mang = {}; let smmDate = '';
  const full = data.slice(1).map(r => {
    const o = {};
    H.forEach((h, i) => {
      // Bỏ cột không tiêu đề; tên trùng thì chỉ lấy cột ĐẦU (khớp phía ghi).
      if (h === '' || H.indexOf(h) !== i) return;
      let v = chuoi(r[i]);
      if (i !== iD && i !== iF && !CAP[h] && KHONG_LAP.indexOf(h) < 0){
        if (v === '' || v == null){ v = (mang[h] != null ? mang[h] : ''); }
        else mang[h] = v;
      }
      o[h] = v;
    });
    Object.keys(CAP).forEach(cotNgay => {
      const iG = H.indexOf(CAP[cotNgay]), iN = H.indexOf(cotNgay);
      if (iG >= 0 && r[iG] !== '' && r[iG] != null) mang[cotNgay] = iN >= 0 ? chuoi(r[iN]) : '';
      o[cotNgay] = mang[cotNgay] || '';
    });
    KHONG_LAP.forEach(h => { if (o[h] == null) o[h] = ''; });
    if (iS >= 0 && r[iS] !== '' && r[iS] != null) smmDate = o[H[iD]];
    o.smm_date = smmDate;
    return o;
  });
  return full.slice(-so).reverse();
}

// R19 25/12/2026: thiếu giá SMM hôm qua (ngày thường). Đợt nghỉ lễ chỉ báo một lần.
function alertThieuSMM_(alerts){
  const H = congNgay_(Utilities.formatDate(new Date(), 'GMT+7', 'yyyy-MM-dd'), -1);
  if (laCuoiTuan_(H)) return;
  const coSMM = {};
  const sh = ss_().getSheetByName(MARKET_SHEET);
  if (sh && sh.getLastRow() > 1)
    sh.getDataRange().getValues().slice(1).forEach(r => { if (soSach_(r[3]) > 0) coSMM[isoNgay_(r[0])] = true; });
  if (coSMM[H]) return;
  const r = fetchJson_(WW_API + 'smm');
  if (!(r && r.code === 200 && r.data)){
    alerts.push('🔴 <b>Thiếu giá SMM ngày ' + ngayVN_(H) + '</b> và không gọi được nguồn để đối chiếu.');
    return;
  }
  const hit = [r.data.current].concat(r.data.historical || [])
    .filter(x => x && String(x.date).slice(0, 10) === H && soSach_(x.average) > 0)[0];
  if (hit){
    alerts.push('🔴 <b>Thiếu giá SMM ngày ' + ngayVN_(H) + ' dù nguồn có giá</b> (trung bình ' + soSach_(hit.average)
      + ' ¥/t) — kiểm trigger fetchSMMSang và tab ' + MARKET_LOG_SHEET + '.');
    return;
  }
  let truoc = congNgay_(H, -1);
  while (laCuoiTuan_(truoc)) truoc = congNgay_(truoc, -1);
  if (!coSMM[truoc]) return; // đã báo từ ngày đầu của đợt nghỉ
  const dangHien = Object.keys(coSMM).filter(d => d < H).sort().pop();
  alerts.push('ℹ SMM không đăng giá ngày ' + ngayVN_(H) + ' (nghỉ lễ Trung Quốc hoặc nguồn chậm) — app đang hiện giá ngày ' + ngayVN_(dangHien) + '.');
}

// R19 25/12/2026: giá bị chốt chặn từ chối trong ngày hôm qua.
function alertGiaBiTuChoi_(alerts){
  const sh = ss_().getSheetByName(MARKET_LOG_SHEET);
  if (!sh || sh.getLastRow() < 2) return;
  const H = congNgay_(Utilities.formatDate(new Date(), 'GMT+7', 'yyyy-MM-dd'), -1);
  const ds = sh.getDataRange().getValues().slice(1).filter(r => isoNgay_(r[0]) === H);
  if (!ds.length) return;
  const nhom = {};
  ds.forEach(r => { (nhom[r[2]] = nhom[r[2]] || []).push(r); });
  alerts.push('🚫 <b>Giá thị trường bị từ chối ngày ' + ngayVN_(H) + ': ' + ds.length + ' dòng</b> (xem tab ' + MARKET_LOG_SHEET + '):<br>• '
    + Object.keys(nhom).map(k => {
        const g = nhom[k], cuoi = g[g.length - 1];
        return k + ' = ' + cuoi[3] + ' (' + cuoi[4] + ')' + (g.length > 1 ? ' — ' + g.length + ' dòng, trên là mới nhất' : '');
      }).join('<br>• '));
}

// 4) R2: Premium ĐỘNG theo quy cách — cảnh báo khi premium đợt CIF MỚI NHẤT của 1 quy cách
// cao hơn premium TRUNG BÌNH các đợt trước của CHÍNH quy cách đó > CIF_ALERT_PCT % (mặc định 10).
// premium_i = priceFC_i − SMM quy đổi USD tại ngày đợt i (đọc tab MARKET_PRICES — cần backfill).
function alertCIFvsMarket_(alerts){
  const sh = ss_().getSheetByName(MARKET_SHEET);
  if (!sh || sh.getLastRow() < 2) return;
  const md = sh.getDataRange().getValues();
  const Hm = md[0];
  const cD = Hm.indexOf('date'), cS = Hm.indexOf('smm_usd');
  if (cD < 0 || cS < 0) return;
  const smmSeries = [];
  for (var i = 1; i < md.length; i++){
    const d = md[i][cD] instanceof Date ? Utilities.formatDate(md[i][cD], 'GMT+7', 'yyyy-MM-dd') : String(md[i][cD]).slice(0, 10);
    const v = parseFloat(md[i][cS]);
    if (d && !isNaN(v) && v > 0) smmSeries.push({ d: d, v: v });
  }
  if (!smmSeries.length) return;
  smmSeries.sort(function(a, b){ return a.d < b.d ? -1 : 1; });
  const smmAt = function(iso){ var best = null; for (var x = 0; x < smmSeries.length; x++){ if (smmSeries[x].d <= iso) best = smmSeries[x].v; else break; } return best != null ? best : smmSeries[0].v; };

  const ui = sheetByGid_(GID_UPDATED_IMPORT).getDataRange().getValues();
  const Hu = ui[0];
  const uD = colIdx_(Hu, ['updatedate', 'update date', 'ngaycapnhat']),
        uA = colIdx_(Hu, ['alloy', 'mac']), uT = colIdx_(Hu, ['temper']),
        uMin = colIdx_(Hu, ['minthick', 'min thick']), uMax = colIdx_(Hu, ['maxthick', 'max thick']),
        uF = colIdx_(Hu, ['pricefc', 'price fc', 'giacif']);
  if (uF < 0 || uD < 0) return;
  const toIso = function(v){
    if (v instanceof Date) return Utilities.formatDate(v, 'GMT+7', 'yyyy-MM-dd');
    const m = String(v || '').match(/(\d{1,2})\/(\d{1,2})\/(\d{4})/);
    return m ? m[3] + '-' + ('0' + m[2]).slice(-2) + '-' + ('0' + m[1]).slice(-2) : null;
  };
  const groups = {};
  for (var r = 1; r < ui.length; r++){
    const cif = parseFloat(ui[r][uF]) || 0; if (cif <= 0) continue;
    const iso = toIso(ui[r][uD]); if (!iso) continue;
    const key = [ui[r][uA], ui[r][uT], ui[r][uMin], ui[r][uMax]].join('|');
    (groups[key] = groups[key] || []).push({ iso: iso, cif: cif, label: ui[r][uA] + ' ' + ui[r][uT] + ' ' + ui[r][uMin] + '-' + ui[r][uMax] + 'mm' });
  }
  const pct = parseFloat(props_().getProperty('CIF_ALERT_PCT')) || 10;
  const over = [];
  Object.keys(groups).forEach(function(key){
    const es = groups[key].sort(function(a, b){ return a.iso < b.iso ? -1 : 1; });
    if (es.length < 2) return; // cần ít nhất 2 đợt mới so được xu hướng
    const prems = es.map(function(e){ return e.cif - smmAt(e.iso); });
    const last = prems[prems.length - 1];
    const prior = prems.slice(0, -1);
    const avg = prior.reduce(function(a, b){ return a + b; }, 0) / prior.length;
    if (avg > 0 && (last - avg) / avg * 100 > pct){
      over.push(es[es.length - 1].label + ': premium đợt mới <b>' + Math.round(last) + ' $/t</b> vs TB trước ' + Math.round(avg) + ' $/t (+' + ((last - avg) / avg * 100).toFixed(1) + '%)');
    }
  });
  if (over.length) alerts.push('📈 <b>' + over.length + ' quy cách bị NCC tăng premium &gt;' + pct + '%</b> so các đợt trước:<br>• ' + over.join('<br>• '));
}

// ── HÀM DÒ NHANH: chạy hàm này đầu tiên khi gặp "lỗi không xác định".
// Nếu CHÍNH NÓ cũng lỗi → vấn đề ở phiên đăng nhập/hạ tầng Google, KHÔNG phải code.
function testNhanh(){
  Logger.log('✓ Apps Script chạy bình thường lúc ' + new Date());
  Logger.log('✓ Đọc được spreadsheet: ' + ss_().getName());
}

// ═══ PATCH dong_bo_he_thong.py — ghi de CashFlow (gid 127496102) ═══
function setCashFlow_(p, by){
  const values = Array.isArray(p.values) ? p.values : [];
  if (values.length < 3) return { ok: false, error: 'Thiếu dữ liệu (cần ≥3 hàng: tháng, header, các dòng KEY)' };
  const width = Math.max.apply(null, values.map(function(r){ return r.length; }));
  const grid = values.map(function(r){
    const o = r.slice();
    while (o.length < width) o.push('');
    return o;
  });
  const h2 = grid[1].map(function(c){ return String(c || '').trim().toUpperCase(); });
  if (h2.indexOf('KEY') < 0) return { ok: false, error: 'Hàng header (hàng 2) thiếu cột KEY — sai bố cục' };
  const sh = sheetByGid_(GID_CASHFLOW);
  const oldRows = sh.getDataRange().getNumRows();
  sh.clearContents();                                   // tab CashFlow chỉ chứa dữ liệu, không công thức
  sh.getRange(1, 1, grid.length, width).setValues(grid);
  audit_(by, 'GHI ĐÈ CASHFLOW', 'Tab CashFlow (dong_bo_he_thong.py)',
         oldRows + ' hàng cũ', grid.length + ' hàng mới × ' + width + ' cột');
  return { ok: true, msg: 'Đã ghi ' + grid.length + ' hàng × ' + width + ' cột vào tab CashFlow' };
}

// ═══ PATCH dong_bo_he_thong.py — ghi de Inventory (gid 0), co chot chan ═══
function setInventory_(p, by){
  const HDR = ['ID','alloy','temper','thickness','width','length','Coating',
               'status','qtyKg','avgCost','ExpectedDeliveryDate'];
  const NCOL = HDR.length;
  const values = Array.isArray(p.values) ? p.values : [];
  if (values.length < 2) return { ok:false, error:'Thiếu dữ liệu (cần ≥ 1 hàng header + 1 dòng hàng)' };

  // ── 1. Tìm tab gid 0 (không dùng sheetByGid_ vì gid 0 là giá trị falsy) ──
  const ss = SpreadsheetApp.getActive();
  const all = ss.getSheets();
  let sh = null;
  for (let i = 0; i < all.length; i++) { if (all[i].getSheetId() === 0) { sh = all[i]; break; } }
  if (!sh) sh = ss.getSheetByName('Inventory');
  if (!sh) return { ok:false, error:'Không tìm thấy tab Inventory (gid 0)' };

  // ── 2. Header gửi lên phải khớp CHUẨN và khớp header đang có trên tab ──
  const hIn = values[0].map(function(c){ return String(c == null ? '' : c).trim(); });
  if (hIn.length !== NCOL) return { ok:false, error:'Header gửi lên có ' + hIn.length + ' cột, cần đúng ' + NCOL };
  for (let i = 0; i < NCOL; i++) {
    if (hIn[i] !== HDR[i]) return { ok:false, error:'Header cột ' + (i+1) + ' là "' + hIn[i] + '", chuẩn phải là "' + HDR[i] + '"' };
  }
  const hTab = sh.getRange(1, 1, 1, NCOL).getValues()[0]
                 .map(function(c){ return String(c == null ? '' : c).trim(); });
  for (let i = 0; i < NCOL; i++) {
    if (hTab[i] !== HDR[i]) {
      return { ok:false, error:'Header TRÊN TAB cột ' + (i+1) + ' là "' + hTab[i] + '" ≠ "' + HDR[i] +
                              '" — tab đã bị đổi cấu trúc, DỪNG để anh Huy kiểm tra' };
    }
  }

  // ── 3. Kiểm từng dòng dữ liệu ──
  const body = values.slice(1);
  const OK_STATUS = { 'IN_STOCK':1, 'IN_TRANSIT':1 };
  const seenStock = {};
  const loi = [];
  const grid = [];
  for (let r = 0; r < body.length; r++) {
    const row = body[r].slice();
    while (row.length < NCOL) row.push('');
    if (row.length > NCOL) return { ok:false, error:'Dòng ' + (r+2) + ' có ' + row.length + ' cột, cần đúng ' + NCOL };
    const id = String(row[0] == null ? '' : row[0]).trim();
    const st = String(row[7] == null ? '' : row[7]).trim();
    const th = row[3];
    const qty = row[8], cost = row[9];
    if (id.length !== 26)          loi.push('dòng ' + (r+2) + ': ID "' + id + '" dài ' + id.length + ' ≠ 26 ký tự');
    else if (!OK_STATUS[st])       loi.push('dòng ' + (r+2) + ': status "' + st + '" không hợp lệ');
    else if (typeof qty !== 'number' || !(qty > 0))  loi.push('dòng ' + (r+2) + ' (' + id + '): qtyKg = ' + qty + ' (phải là số > 0)');
    else if (typeof cost !== 'number' || !(cost > 0)) loi.push('dòng ' + (r+2) + ' (' + id + '): avgCost = ' + cost + ' (phải là số > 0)');
    else if (typeof th !== 'string' || th.indexOf('.') < 0) loi.push('dòng ' + (r+2) + ' (' + id + '): thickness = ' + JSON.stringify(th) + ' (phải là CHUỖI có dấu chấm)');
    else if (st === 'IN_STOCK') {
      if (seenStock[id]) loi.push('dòng ' + (r+2) + ': ID ' + id + ' bị lặp trong IN_STOCK');
      seenStock[id] = 1;
    }
    grid.push(row);
    if (loi.length >= 8) break;      // báo tối đa 8 lỗi cho gọn
  }
  if (loi.length) return { ok:false, error:'Dữ liệu KHÔNG hợp lệ, không ghi gì cả — ' + loi.join(' | ') };

  // ── 4. Chốt chặn co ngót: mất quá nửa danh mục là dấu hiệu build hỏng ──
  const lastRow = sh.getLastRow();
  const oldRows = Math.max(0, lastRow - 1);
  if (!p.force && oldRows >= 10 && grid.length < oldRows * 0.5) {
    return { ok:false, error:'Dữ liệu mới chỉ có ' + grid.length + ' dòng trong khi tab đang có ' + oldRows +
                            ' dòng (mất >50%). Nghi build hỏng nên KHÔNG ghi. Muốn ghi thật thì gửi kèm force:true.' };
  }

  // ── 5. Xoá vùng dữ liệu cũ (giữ header) rồi ghi mới ──
  if (oldRows > 0) sh.getRange(2, 1, oldRows, NCOL).clearContent();
  const n = grid.length;
  // Định dạng TRƯỚC khi ghi, nếu không Sheets tự nuốt "0.17" -> 0,17 số và "C" -> lỗi
  sh.getRange(2, 1, n, 1).setNumberFormat('@');   // A  ID
  sh.getRange(2, 4, n, 1).setNumberFormat('@');   // D  thickness  (BẮT BUỘC text)
  sh.getRange(2, 5, n, 1).setNumberFormat('0');   // E  width
  sh.getRange(2, 7, n, 2).setNumberFormat('@');   // G,H Coating + status
  sh.getRange(2, 9, n, 2).setNumberFormat('0');   // I,J qtyKg + avgCost (KHÔNG dấu phân cách)
  sh.getRange(2, 11, n, 1).setNumberFormat('@');  // K  ExpectedDeliveryDate
  sh.getRange(2, 1, n, NCOL).setValues(grid);

  let stock = 0, transit = 0, kgStock = 0, kgTransit = 0;
  for (let i = 0; i < grid.length; i++) {
    if (grid[i][7] === 'IN_STOCK') { stock++; kgStock += grid[i][8]; }
    else { transit++; kgTransit += grid[i][8]; }
  }
  const tomTat = stock + ' IN_STOCK (' + Math.round(kgStock) + ' kg) + ' +
                 transit + ' IN_TRANSIT (' + Math.round(kgTransit) + ' kg)';
  audit_(by, 'GHI ĐÈ INVENTORY', 'Tab Inventory gid 0 (dong_bo_he_thong.py)',
         oldRows + ' dòng cũ', n + ' dòng mới — ' + tomTat);
  return { ok:true, msg:'Đã ghi đè ' + oldRows + ' → ' + n + ' dòng: ' + tomTat };
}
