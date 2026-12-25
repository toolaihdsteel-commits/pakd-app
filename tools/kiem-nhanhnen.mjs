// Kiểm NHÁNH DỮ LIỆU NẾN — tools/nhanh-nen.mjs (nạp / đẩy ảnh chụp nến).
//
// Lỗi gốc (21/09/2026): job chụp nến push thẳng vào main bằng mã PAT cá nhân;
// mã hết hạn là mọi lượt đều đỏ và ảnh nến đứng im. Nay ảnh nến nằm ở nhánh
// market-data, đẩy bằng token mặc định của Actions. Đây là lệnh ĐẨY ĐÈ nên
// phải kiểm trên kho git thật (dựng tạm trong thư mục tạm, không gọi mạng).
//
// Chạy:  npx vite-node tools/kiem-nhanhnen.mjs
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

let hong = 0;
const ok = (ten, dieu, them = '') => {
  console.log(`${dieu ? '✅' : '❌'} ${ten}${them ? ' — ' + them : ''}`);
  if (!dieu) hong++;
};

const KHO_THAT = fileURLToPath(new URL('../', import.meta.url));
const SCRIPT = path.join(KHO_THAT, 'tools', 'nhanh-nen.mjs');
const NHANH = 'market-data';
const TAM = fs.mkdtempSync(path.join(os.tmpdir(), 'kiem-nhanhnen-'));
const REMOTE = path.join(TAM, 'remote.git');

// Bỏ mọi biến GIT_*: verify mà chạy từ git hook thì GIT_DIR trỏ vào kho THẬT,
// các lệnh dưới đây sẽ ghi nhầm vào đó.
const MOI_TRUONG = Object.fromEntries(
  Object.entries(process.env).filter(([k]) => !/^(GIT_|NEN_)/i.test(k)));

const git = (cwd, ...a) => execFileSync('git', a,
  { cwd, env: MOI_TRUONG, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
const gitTho = (cwd, ...a) => execFileSync('git', a, { cwd, env: MOI_TRUONG, stdio: ['ignore', 'pipe', 'pipe'] });

/** Chạy script thật trong kho giả → { ma: mã thoát, ra: stdout + stderr }. */
const chay = (cwd, lenh, env = {}) => {
  try {
    const ra = execFileSync(process.execPath, [SCRIPT, lenh], {
      cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'],
      env: { ...MOI_TRUONG, NEN_REMOTE: 'origin', NEN_NHANH: NHANH, ...env },
    });
    return { ma: 0, ra };
  } catch (e) { return { ma: e.status ?? -1, ra: `${e.stdout || ''}${e.stderr || ''}` }; }
};

const tep = (kho, ten) => path.join(kho, 'public', 'market', ten);
const ghi = (kho, ten, capNhat, gia = 23700) => fs.writeFileSync(tep(kho, ten),
  JSON.stringify({ ten: '沪铝主连', nen: [{ timestamp: 1, close: gia }], capNhat }));
const docHet = (kho) => Object.fromEntries(fs.readdirSync(path.join(kho, 'public', 'market')).sort()
  .map((f) => [f, fs.readFileSync(tep(kho, f), 'utf8')]));
const nhuNhau = (a, b) => JSON.stringify(a) === JSON.stringify(b);

function dungKho(ten, remote = REMOTE) {
  const kho = path.join(TAM, ten);
  fs.mkdirSync(path.join(kho, 'public', 'market'), { recursive: true });
  git(kho, 'init', '-q', '-b', 'main');
  git(kho, 'remote', 'add', 'origin', remote);
  return kho;
}
const commitHet = (kho) => {
  git(kho, 'add', '-A');
  git(kho, '-c', 'user.name=kiem', '-c', 'user.email=kiem@example.invalid', 'commit', '-q', '-m', 'dung kho');
};
const refRemote = () => git(REMOTE, 'for-each-ref', '--format=%(refname) %(objectname)');
const dinhNhanh = () => {
  try { return git(REMOTE, 'rev-parse', '--verify', '-q', `refs/heads/${NHANH}`); } catch { return ''; }
};
const soCommit = () => { try { return Number(git(REMOTE, 'rev-list', '--count', NHANH)); } catch { return 0; } };
const tepRemote = () => { try { return git(REMOTE, 'ls-tree', '-r', '--name-only', NHANH).split('\n'); } catch { return []; } };
const byteRemote = (ten) => { try { return gitTho(REMOTE, 'cat-file', 'blob', `${NHANH}:market/${ten}`); } catch { return Buffer.alloc(0); } };

try {
  fs.mkdirSync(REMOTE);
  git(REMOTE, 'init', '-q', '--bare');
  const A = dungKho('kho-a');
  ghi(A, 'alm_101.json', '2026-12-20');
  ghi(A, 'alm_60.json', '2026-12-20');
  // CRLF + không xuống dòng cuối: git mà chuẩn hoá xuống dòng là lệch byte ngay
  fs.writeFileSync(tep(A, 'aom_101.json'), '{"nen":[1],\r\n"capNhat":"2026-12-19"}');
  fs.writeFileSync(path.join(A, 'khac.txt'), 'tep ngoai pham vi\n');
  fs.writeFileSync(tep(A, 'ghi-chu.txt'), 'khong phai json\n');
  commitHet(A);

  // ═══ 1. Lượt đầu: chưa có nhánh ═══════════════════════════════════════
  console.log('── nap khi remote chưa có nhánh ──');
  const truoc1 = docHet(A);
  const r1 = chay(A, 'nap');
  ok('nap thoát 0', r1.ma === 0, `mã ${r1.ma}`);
  ok('Báo đúng "chưa có nhánh dữ liệu"', r1.ra.includes('chưa có nhánh dữ liệu'));
  ok('Không đổi tệp nào', nhuNhau(truoc1, docHet(A)));

  // ═══ 2. Đẩy lần đầu ════════════════════════════════════════════════════
  console.log('\n── day lần đầu ──');
  const st2 = git(A, 'status', '--porcelain');
  const r2 = chay(A, 'day');
  const st2sau = git(A, 'status', '--porcelain');
  const dinh2 = dinhNhanh();
  ok('day thoát 0', r2.ma === 0, `mã ${r2.ma}`);
  ok('Nhánh xuất hiện, đúng 1 commit', soCommit() === 1, `${soCommit()} commit`);
  ok('Commit không có cha', !!dinh2 && !/^parent /m.test(git(REMOTE, 'cat-file', 'commit', NHANH)));
  ok('Chứa đúng 3 tệp market/*.json, không lẫn tệp khác',
     tepRemote().sort().join(',') === 'market/alm_101.json,market/alm_60.json,market/aom_101.json', tepRemote().join(','));
  ok('Nội dung khớp từng byte', ['alm_101.json', 'alm_60.json', 'aom_101.json']
    .every((f) => byteRemote(f).equals(fs.readFileSync(tep(A, f)))));
  ok('Tác giả là github-actions[bot]', !!dinh2 && git(REMOTE, 'log', '-1', '--format=%an <%ae>', NHANH)
    === 'github-actions[bot] <41898282+github-actions[bot]@users.noreply.github.com>');

  // ═══ 3. Không có gì mới ════════════════════════════════════════════════
  console.log('\n── day lần hai, không đổi gì ──');
  const r3 = chay(A, 'day');
  ok('Mã commit trên remote KHÔNG đổi', r3.ma === 0 && !!dinh2 && dinhNhanh() === dinh2);
  ok('Báo "không có nến mới"', r3.ra.includes('không có nến mới'));

  // ═══ 4. Có nến mới → đẩy đè, vẫn 1 commit ══════════════════════════════
  console.log('\n── day sau khi sửa một tệp ──');
  ghi(A, 'alm_60.json', '2026-12-22', 23900);
  const st4 = git(A, 'status', '--porcelain');
  const r4 = chay(A, 'day');
  ok('Commit mới, vẫn đúng 1 commit mồ côi',
     r4.ma === 0 && dinhNhanh() !== dinh2 && soCommit() === 1, `${soCommit()} commit`);
  ok('Nội dung là bản mới', byteRemote('alm_60.json').equals(fs.readFileSync(tep(A, 'alm_60.json'))));

  // ═══ 6. Không làm bẩn kho làm việc ═════════════════════════════════════
  console.log('\n── day không đụng cây làm việc / chỉ mục / nhánh ──');
  ok('git status trước và sau như nhau (cây sạch)', r2.ma === 0 && st2 === '' && st2sau === '');
  ok('git status trước và sau như nhau (cây có sửa)', r4.ma === 0 && git(A, 'status', '--porcelain') === st4, st4);
  ok('Vẫn đứng ở nhánh main, không sinh nhánh mới ở kho làm việc',
     r4.ma === 0 && git(A, 'branch', '--format=%(refname:short)') === 'main');

  // ═══ 5. Nạp vào kho khác ═══════════════════════════════════════════════
  console.log('\n── nap: cũ thì thay, mới thì giữ ──');
  const B = dungKho('kho-b');
  ghi(B, 'alm_60.json', '2026-09-21', 1);       // cũ hơn nhánh (22/12)
  ghi(B, 'alm_101.json', '2026-12-24', 2);      // mới hơn nhánh (20/12)
  fs.writeFileSync(tep(B, 'aom_101.json'), '{hỏng');   // không đọc được
  const giuB = fs.readFileSync(tep(B, 'alm_101.json'), 'utf8');
  const r5 = chay(B, 'nap');
  ok('nap thoát 0', r5.ma === 0, `mã ${r5.ma}`);
  ok('Bản CŨ hơn → được thay', fs.readFileSync(tep(B, 'alm_60.json')).equals(byteRemote('alm_60.json')));
  ok('Bản MỚI hơn nhánh → giữ nguyên', r5.ma === 0 && fs.readFileSync(tep(B, 'alm_101.json'), 'utf8') === giuB);
  ok('Bản đang có bị hỏng → được thay', fs.readFileSync(tep(B, 'aom_101.json')).equals(byteRemote('aom_101.json')));
  ghi(B, 'alm_60.json', '2026-12-22', 7);       // cùng ngày với nhánh
  fs.rmSync(tep(B, 'aom_101.json'));
  chay(B, 'nap');
  ok('Cùng ngày → lấy bản trên nhánh', fs.readFileSync(tep(B, 'alm_60.json')).equals(byteRemote('alm_60.json')));
  ok('Tệp đang thiếu → được chép về',
     fs.existsSync(tep(B, 'aom_101.json')) && fs.readFileSync(tep(B, 'aom_101.json')).equals(byteRemote('aom_101.json')));

  console.log('\n── nap: bản trên nhánh hỏng JSON ──');
  fs.writeFileSync(tep(A, 'alm_60.json'), '{"nen":[1,2');
  chay(A, 'day');
  const truocHong = fs.readFileSync(tep(B, 'alm_60.json'), 'utf8');
  const r5b = chay(B, 'nap');
  ok('Bỏ qua tệp hỏng, giữ bản đang có, có cảnh báo', r5b.ma === 0 && /cảnh báo|::warning::/i.test(r5b.ra)
    && fs.readFileSync(tep(B, 'alm_60.json'), 'utf8') === truocHong);

  // ═══ 7. Chốt chặn đẩy đè nhầm chỗ ══════════════════════════════════════
  console.log('\n── Chốt chặn của lệnh đẩy đè ──');
  const ref7 = refRemote();
  for (const n of ['main', 'master', 'refs/heads/main']) {
    const r = chay(A, 'day', { NEN_NHANH: n });
    ok(`NEN_NHANH=${n} → từ chối, remote không đổi`,
       r.ma !== 0 && r.ra.includes('NEN_NHANH') && refRemote() === ref7, `mã ${r.ma}`);
  }
  const C = dungKho('kho-c');
  const r7 = chay(C, 'day');
  ok('Không có public/market/*.json → thoát 1, không đẩy nhánh rỗng',
     r7.ma === 1 && r7.ra.includes('public/market') && refRemote() === ref7, `mã ${r7.ma}`);
  // Không với tới remote KHÁC với "chưa có nhánh": nạp hụt mà cứ chạy tiếp thì
  // lệnh day sẽ đẩy bản cũ của main đè lên nến mới trên nhánh.
  const D = dungKho('kho-d', path.join(TAM, 'khong-ton-tai.git'));
  ghi(D, 'alm_60.json', '2026-12-22');
  const r8 = chay(D, 'nap'), r9 = chay(D, 'day');
  ok('Remote không với tới → nap và day đều thoát 1 kèm ::error::',
     r8.ma === 1 && r9.ma === 1 && r8.ra.includes('::error::') && r9.ra.includes('::error::'), `mã ${r8.ma}/${r9.ma}`);
} finally {
  fs.rmSync(TAM, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
}

// ═══ 8. Khoá đồng bộ tên: workflow ↔ script ↔ trình duyệt ═════════════════
console.log('\n── Ba nơi phải nói cùng một tên nhánh ──');
const yml = fs.readFileSync(path.join(KHO_THAT, '.github', 'workflows', 'market-fetch.yml'), 'utf8');
ok('market-fetch.yml không còn PUSH_NEN', !yml.includes('PUSH_NEN'));
const viTri = ['nhanh-nen.mjs nap', 'chup-nen.mjs', 'nhanh-nen.mjs day'].map((s) => yml.indexOf(`run: node tools/${s}`));
ok('market-fetch.yml chạy đúng thứ tự nap → chụp → day',
   viTri[0] > 0 && viTri[0] < viTri[1] && viTri[1] < viTri[2], viTri.join(' < '));
const maScript = fs.existsSync(SCRIPT) ? fs.readFileSync(SCRIPT, 'utf8') : '';
ok('nhanh-nen.mjs mặc định đẩy lên market-data', /process\.env\.NEN_NHANH \|\| 'market-data'/.test(maScript));
// Soi URL trình duyệt THẬT SỰ gọi, không soi chữ trong mã nguồn.
const { layNen } = await import('../src/lib/eastmoney.js');
const daGoi = [];
globalThis.fetch = async (u) => { daGoi.push(String(u)); return { ok: false, status: 404 }; };
await layNen('alm', '60').catch(() => {});
ok('Trình duyệt đọc ảnh nến từ /market-data/market/',
   daGoi.some((u) => u.startsWith('https://raw.githubusercontent.com/') && u.endsWith('/market-data/market/alm_60.json')),
   daGoi.join(' · '));

console.log(hong ? `\n${hong} phép kiểm SAI` : '\nToàn bộ phép kiểm ĐÚNG');
process.exit(hong ? 1 : 0);
