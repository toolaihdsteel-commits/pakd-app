// Giàn chạy Apps Script GIẢ cho vùng giá thị trường của apps-script/Code.gs (R19 25/12/2026).
// Bảng tính nằm trong bộ nhớ, đồng hồ đặt được, mạng trả lời theo URL — KHÔNG gọi ra ngoài.
// Dùng:  const g = napGas({ now: vn('2026-12-23', '10:00') }); g.GS.writeMarketRow_({...});
import fs from 'node:fs';

const SRC = fs.readFileSync(new URL('../apps-script/Code.gs', import.meta.url), 'utf8');

/** Mốc thời gian (ms) theo giờ Việt Nam. */
export const vn = (ngay, gio = '10:00') => Date.parse(`${ngay}T${gio}:00+07:00`);

const p2 = (x) => String(x).padStart(2, '0');
function formatDate(d, tz, mau) {
  const m = String(tz).match(/^GMT([+-]\d+)$/);
  const lech = m ? Number(m[1]) : 7; // múi giờ của sheet / script giả = VN
  const t = new Date(d.getTime() + lech * 3600000);
  const bang = {
    yyyy: t.getUTCFullYear(), MM: p2(t.getUTCMonth() + 1), dd: p2(t.getUTCDate()),
    HH: p2(t.getUTCHours()), mm: p2(t.getUTCMinutes()),
    M: t.getUTCMonth() + 1, d: t.getUTCDate(), u: t.getUTCDay() || 7,
  };
  return mau.replace(/yyyy|MM|dd|HH|mm|M|d|u/g, (k) => bang[k]);
}

// Sheets thật tự đổi chuỗi dạng ngày thành Date — giả y như vậy để bắt lỗi so chuỗi.
function nhuSheets(v) {
  if (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}( \d{2}:\d{2})?$/.test(v))
    return new Date(Date.parse(v.replace(' ', 'T') + (v.length > 10 ? ':00+07:00' : 'T00:00:00+07:00')));
  return v === undefined || v === null ? '' : v;
}

function taoSheet(ten, gid, env) {
  const o = []; // mảng dòng
  let maxCot = 26;
  const trong = (v) => v === '' || v === undefined || v === null;
  const lastRow = () => { for (let r = o.length - 1; r >= 0; r--) if ((o[r] || []).some((v) => !trong(v))) return r + 1; return 0; };
  const lastCol = () => o.reduce((m, r) => { for (let c = (r || []).length - 1; c >= m; c--) if (!trong(r[c])) return c + 1; return m; }, 0);
  const lay = (r, c) => (o[r] && !trong(o[r][c]) ? o[r][c] : '');
  const dat = (r, c, v) => { while (o.length <= r) o.push([]); while (o[r].length < c) o[r].push(''); o[r][c] = nhuSheets(v); };

  function range(r, c, nr = 1, nc = 1) {
    if (typeof r === 'string') { // "A1", "D1:K600"
      const [a, b] = r.split(':').map((s) => {
        const m = s.match(/^([A-Z])(\d+)$/);
        return { c: m[1].charCodeAt(0) - 64, r: Number(m[2]) };
      });
      return range(a.r, a.c, b ? b.r - a.r + 1 : 1, b ? b.c - a.c + 1 : 1);
    }
    if (r < 1 || c < 1 || nr < 1 || nc < 1 || c + nc - 1 > maxCot) throw new Error(`Range ngoài vùng: ${r},${c},${nr},${nc}`);
    const api = {
      getValue: () => lay(r - 1, c - 1),
      getValues: () => Array.from({ length: nr }, (_, i) => Array.from({ length: nc }, (_, j) => lay(r - 1 + i, c - 1 + j))),
      setValue: (v) => { dat(r - 1, c - 1, v); return api; },
      setValues: (vs) => {
        if (vs.length !== nr || vs.some((x) => x.length !== nc))
          throw new Error(`setValues lệch kích thước: cần ${nr}×${nc}, được ${vs.length}×${vs.map((x) => x.length).join(',')}`);
        vs.forEach((x, i) => x.forEach((v, j) => dat(r - 1 + i, c - 1 + j, v)));
        return api;
      },
      clearContent: () => { for (let i = 0; i < nr; i++) for (let j = 0; j < nc; j++) if (o[r - 1 + i]) dat(r - 1 + i, c - 1 + j, ''); return api; },
      setFormula: (f) => {
        const m = String(f).match(/CURRENCY:(USD|CNY)VND/);
        const v = m ? env.fx[m[1].toLowerCase()] : null;
        dat(r - 1, c - 1, v == null ? '#N/A' : v);
        return api;
      },
      getFormula: () => '',
      setNumberFormat: () => api,
    };
    return api;
  }

  return {
    ten, o,
    getName: () => ten,
    getSheetId: () => gid,
    getRange: range,
    getDataRange: () => range(1, 1, Math.max(lastRow(), 1), Math.max(lastCol(), 1)),
    getLastRow: lastRow,
    getLastColumn: lastCol,
    getMaxColumns: () => maxCot,
    insertColumnsAfter: (_sau, n) => { maxCot += n; },
    datMaxCot: (n) => { maxCot = n; },
    appendRow: (row) => { const r = lastRow(); o.length = r; maxCot = Math.max(maxCot, row.length); o.push(row.map(nhuSheets)); },
    deleteRow: (r) => { o.splice(r - 1, 1); },
    deleteRows: (r, n) => { o.splice(r - 1, n); },
    setFrozenRows: () => {},
    hideSheet: () => {},
  };
}

export function napGas({ now = vn('2026-12-23'), fx = { usd: 26000, cny: 3600 }, secret = 'bi-mat' } = {}) {
  const env = { now, fx, urls: [], mang: [], thu: [], log: [], khoa: { dangGiu: false, soLan: 0, han: null },
    flush: [],              // mỗi lần flush: lúc đó có đang giữ khoá không
    dem: new Map(), demHong: false }; // CacheService: khoá → { v, het }

  // CacheService như thật: có hạn sống (theo đồng hồ giả), giá trị > 100 KB thì ném lỗi.
  const hong = () => { if (env.demHong) throw new Error('CacheService hỏng'); };
  const datDem = (k, v, giay = 600) => {
    if (Buffer.byteLength(String(v), 'utf8') > 100 * 1024) throw new Error('Argument too large: value');
    env.dem.set(k, { v: String(v), het: env.now + giay * 1000 });
  };
  const layDem = (k) => { const x = env.dem.get(k); return x && x.het > env.now ? x.v : null; };
  const boDem = {
    get: (k) => { hong(); return layDem(k); },
    getAll: (ks) => { hong(); return Object.fromEntries(ks.map((k) => [k, layDem(k)]).filter(([, v]) => v !== null)); },
    put: (k, v, giay) => { hong(); datDem(k, v, giay); },
    putAll: (o, giay) => { hong(); Object.entries(o).forEach(([k, v]) => datDem(k, v, giay)); },
    remove: (k) => { hong(); env.dem.delete(k); },
  };
  const sheets = new Map();
  let gid = 100;

  const RealDate = Date;
  class FakeDate extends RealDate {
    constructor(...a) { if (a.length) super(...a); else super(env.now); }
    static now() { return env.now; }
    static [Symbol.hasInstance](x) { return x instanceof RealDate; }
  }

  const ss = {
    getName: () => 'PAKD giả',
    getSheetByName: (t) => sheets.get(t) || null,
    insertSheet: (t) => { const s = taoSheet(t, gid++, env); sheets.set(t, s); return s; },
    getSheets: () => [...sheets.values()],
    getSpreadsheetTimeZone: () => 'Asia/Ho_Chi_Minh',
  };
  const traLoi = (url) => {
    env.mang.push(url);
    const hit = env.urls.find(([mau]) => url.includes(mau));
    if (!hit) throw new Error('Mạng giả: không có trả lời cho ' + url);
    const body = typeof hit[1] === 'string' ? hit[1] : JSON.stringify(hit[1]);
    return { getContentText: () => body };
  };

  const doGia = {
    Date: FakeDate,
    SpreadsheetApp: { openById: () => ss, getActive: () => ss, flush: () => { env.flush.push(env.khoa.dangGiu); } },
    PropertiesService: { getScriptProperties: () => ({ getProperty: (k) => ({ SECRET: secret, ALERT_EMAILS: 'a@example.test' })[k] || null }) },
    LockService: { getScriptLock: () => ({
      waitLock: (ms) => { env.khoa.han = ms; if (env.khoa.dangGiu) throw new Error('khoá đang giữ'); env.khoa.dangGiu = true; env.khoa.soLan++; },
      releaseLock: () => { env.khoa.dangGiu = false; },
    }) },
    CacheService: { getScriptCache: () => boDem },
    UrlFetchApp: { fetch: traLoi },
    MailApp: { sendEmail: (m) => env.thu.push(m) },
    Logger: { log: (s) => env.log.push(String(s)) },
    ScriptApp: {},
    ContentService: { MimeType: { JSON: 'json' }, createTextOutput: (s) => ({ noiDung: s, mime: null, setMimeType(m) { this.mime = m; return this; } }) },
    Utilities: { formatDate, sleep: () => {} },
    Session: { getScriptTimeZone: () => 'Asia/Ho_Chi_Minh' },
  };

  const TEN = ['soSach_', 'doPost', 'doGet', 'writeMarketRow_', 'fetchMarketPrices', 'fetchSMMSang', 'backfillMarketHistory',
    'checkDailyAlerts', 'docGiaThiTruong_', 'alertThieuSMM_', 'alertGiaBiTuChoi_'];
  const GS = new Function(...Object.keys(doGia),
    `${SRC}\nreturn { ${TEN.map((t) => `${t}: typeof ${t} === 'function' ? ${t} : undefined`).join(', ')} };`
  )(...Object.values(doGia));

  const iso = (v) => (v instanceof RealDate ? formatDate(v, 'GMT+7', 'yyyy-MM-dd') : v);
  return {
    GS, env, ss,
    /** Dựng tab với các dòng cho sẵn (dòng đầu là tiêu đề). */
    taoTab(ten, dong) {
      const s = ss.insertSheet(ten);
      dong.forEach((r) => s.appendRow(r));
      return s;
    },
    /** Các dòng dữ liệu của tab dưới dạng object theo tiêu đề; ô ngày đổi về yyyy-MM-dd. */
    dong(ten = 'MARKET_PRICES') {
      const s = ss.getSheetByName(ten);
      if (!s || s.getLastRow() < 2) return [];
      const [H, ...rest] = s.getDataRange().getValues();
      return rest.map((r) => Object.fromEntries(H.map((h, i) => [h, iso(r[i])])));
    },
    tieuDe(ten = 'MARKET_PRICES') { const s = ss.getSheetByName(ten); return s ? s.getDataRange().getValues()[0] : []; },
    post(body) { return JSON.parse(GS.doPost({ postData: { contents: JSON.stringify(body) } }).noiDung); },
    store(payload, them = {}) { return this.post({ secret, action: 'storeMarket', by: 'github-actions', payload, ...them }); },
    get(parameter) { return JSON.parse(GS.doGet({ parameter }).noiDung); },
    /** Đối tượng trả về nguyên bản (soát kiểu nội dung và chuỗi trả thẳng). */
    getTho(parameter) { return GS.doGet({ parameter }); },
  };
}
