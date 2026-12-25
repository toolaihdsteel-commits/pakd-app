// Nạp / đẩy ảnh chụp nến ở nhánh dữ liệu riêng `market-data`.
//
// VÌ SAO KHÔNG PUSH VÀO main NỮA: main có ruleset bắt qua pull request, muốn
// push thẳng phải mượn mã PAT cá nhân. Mã đó hết hạn 21/09/2026 → mọi lượt
// chụp nến đều đỏ, ảnh nến đứng im 3 tháng. Nhánh khác main không bị chặn nên
// token mặc định của Actions là đủ, không còn thứ gì để hết hạn.
//
//   node tools/nhanh-nen.mjs nap   nhánh dữ liệu → public/market/ (trước khi
//                                  chụp, để chup-nen.mjs biết tệp nào đã tươi)
//   node tools/nhanh-nen.mjs day   public/market/ → nhánh dữ liệu, luôn đúng
//                                  MỘT commit mồ côi, đẩy đè (kho không phình)
//
// Chạy từ gốc kho. Biến môi trường (để thử với kho giả): NEN_REMOTE, NEN_NHANH.
// Kiểm:  npx vite-node tools/kiem-nhanhnen.mjs
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const REMOTE = process.env.NEN_REMOTE || 'origin';
const NHANH = process.env.NEN_NHANH || 'market-data';
const THU_MUC = path.join('public', 'market');
const BOT = 'github-actions[bot]';
const BOT_MAIL = '41898282+github-actions[bot]@users.noreply.github.com';

/** Chạy git → { ma, ra: Buffer, loi: chuỗi stderr }. Không ném lỗi. */
function goiGit(a, env = {}) {
  const r = spawnSync('git', a, {
    env: { ...process.env, GIT_TERMINAL_PROMPT: '0', ...env }, maxBuffer: 64 * 1024 * 1024,
  });
  if (r.error) throw r.error;
  return { ma: r.status, ra: r.stdout, loi: r.stderr.toString('utf8').trim() };
}
function git(a, env) {
  const r = goiGit(a, env);
  if (r.ma !== 0) throw new Error(`git ${a[0]} lỗi (mã ${r.ma}): ${r.loi}`);
  return r.ra;
}
const chu = (b) => b.toString('utf8').trim();

/**
 * Tải nhánh dữ liệu về FETCH_HEAD. false = remote CHƯA CÓ nhánh.
 * Không với tới remote thì NÉM LỖI, không coi như "chưa có nhánh": nạp hụt mà
 * chạy tiếp thì lệnh day sẽ đẩy bản cũ của main đè lên nến mới trên nhánh.
 */
function taiNhanh() {
  const r = goiGit(['ls-remote', '--exit-code', REMOTE, `refs/heads/${NHANH}`]);
  if (r.ma === 2) return false;
  if (r.ma !== 0) throw new Error(`không đọc được remote ${REMOTE}: ${r.loi}`);
  git(['fetch', '--quiet', '--depth=1', REMOTE, `refs/heads/${NHANH}`]);
  return true;
}

/** Ngày chụp của một gói JSON ('' nếu không ghi). Ném lỗi khi JSON hỏng. */
function ngayChup(buf) {
  const g = JSON.parse(buf.toString('utf8'));
  if (!g || typeof g !== 'object') throw new Error('không phải gói nến');
  return String(g.capNhat || '');
}

function nap() {
  if (!taiNhanh()) { console.log('chưa có nhánh dữ liệu — lượt đầu'); return; }
  fs.mkdirSync(THU_MUC, { recursive: true });
  const ds = chu(git(['ls-tree', '--name-only', 'FETCH_HEAD', 'market/'])).split('\n')
    .filter((f) => /^market\/[\w.-]+\.json$/.test(f));
  for (const f of ds) {
    const ten = path.posix.basename(f);
    const dich = path.join(THU_MUC, ten);
    const moi = git(['cat-file', 'blob', `FETCH_HEAD:${f}`]);
    let ngayMoi;
    try { ngayMoi = ngayChup(moi); }
    catch (e) { console.log(`::warning::${ten} trên nhánh ${NHANH} bị hỏng (${e.message}) — bỏ qua.`); continue; }
    let ngayCu = null;                     // null = chưa có / không đọc được
    try { ngayCu = ngayChup(fs.readFileSync(dich)); } catch { /* thay bằng bản trên nhánh */ }
    if (ngayCu !== null && ngayMoi < ngayCu) {
      console.log(`= ${ten}: giữ bản đang có (${ngayCu}), nhánh cũ hơn (${ngayMoi || '?'})`);
      continue;
    }
    fs.writeFileSync(dich, moi);
    console.log(`↓ ${ten}: ${ngayMoi || '?'}`);
  }
}

function day() {
  const ds = fs.existsSync(THU_MUC)
    ? fs.readdirSync(THU_MUC).filter((f) => f.endsWith('.json')).sort() : [];
  if (!ds.length) throw new Error('không có tệp public/market/*.json nào — không đẩy nhánh rỗng.');

  // Chỉ mục TẠM: cây làm việc, chỉ mục thật và nhánh hiện tại không bị đụng.
  const tam = fs.mkdtempSync(path.join(os.tmpdir(), 'nhanh-nen-'));
  let cay;
  try {
    const env = { GIT_INDEX_FILE: path.join(tam, 'index') };
    for (const f of ds) {
      // --no-filters: ghi đúng từng byte, không để git đổi kiểu xuống dòng
      const ma = chu(git(['hash-object', '-w', '--no-filters', path.join(THU_MUC, f)]));
      git(['update-index', '--add', '--cacheinfo', `100644,${ma},market/${f}`], env);
    }
    cay = chu(git(['write-tree'], env));
  } finally { fs.rmSync(tam, { recursive: true, force: true }); }

  if (taiNhanh() && chu(git(['rev-parse', 'FETCH_HEAD^{tree}'])) === cay) {
    console.log('không có nến mới — bỏ qua');
    return;
  }
  const commit = chu(git(['commit-tree', cay, '-m', 'chore(market): ảnh chụp nến'], {
    GIT_AUTHOR_NAME: BOT, GIT_AUTHOR_EMAIL: BOT_MAIL,
    GIT_COMMITTER_NAME: BOT, GIT_COMMITTER_EMAIL: BOT_MAIL,
  }));
  git(['push', '--quiet', '--force', REMOTE, `${commit}:refs/heads/${NHANH}`]);
  console.log(`Đã đẩy ${ds.length} tệp lên nhánh ${NHANH} (${commit.slice(0, 7)}).`);
}

try {
  // Lệnh day ĐẨY ĐÈ — tuyệt đối không cho trỏ vào nhánh mã nguồn.
  if (/^(refs\/.*|main|master)$/i.test(NHANH)) {
    throw new Error(`NEN_NHANH=${NHANH} bị cấm: đây là lệnh đẩy đè, chỉ dùng cho nhánh dữ liệu.`);
  }
  const lenh = { nap, day }[process.argv[2]];
  if (!lenh) throw new Error('Cách dùng: node tools/nhanh-nen.mjs nap|day');
  lenh();
} catch (e) {
  // ::error:: của Actions chỉ nhận một dòng
  console.log(`::error::${e.message.replace(/\s*\n\s*/g, ' · ')}`);
  process.exitCode = 1;
}
