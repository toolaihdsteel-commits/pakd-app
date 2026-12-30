// Kiểm GV BQ SAU NHẬP khi CHƯA nhập tỷ giá (R20, 30/12/2026).
// Tình huống thật: tỷ giá trống → giá về kho lô mới gần bằng 0 → "GV BQ sau nhập" hiện 52.973 / 48.824,
// trong khi nhập 26.000 thì đúng là 100.751 / 98.565. Thiếu tỷ giá phải là "chưa tính được" (null), KHÔNG phải số thấp.
//
// Chạy:  npx vite-node tools/kiem-gvbq.mjs
import { JSDOM } from 'jsdom';
const dom=new JSDOM('<!doctype html><html><body><div id="root"></div></body></html>',{url:'https://hdsteel.github.io/pakd-app/'});
for(const k of ['window','document','localStorage','navigator','location','HTMLElement','HTMLCanvasElement','CustomEvent','Event']){try{globalThis[k]=dom.window[k];}catch(e){}}
globalThis.alert=()=>{};globalThis.confirm=()=>false;globalThis.prompt=()=>null;
globalThis.fetch=async()=>({ok:false,status:599,json:async()=>({}),text:async()=>''});

const C=await import('../src/lib/core.js');
const {default:React}=await import('react');
const {renderToString}=await import('react-dom/server');
const {App}=await import('../src/App.jsx');
const {OSoPhuongAn}=await import('../src/components/MarketTab.jsx');

let loi=0;
// JSON.stringify biến NaN thành null → đổi sang chữ để NaN không lọt qua phép so với null
const chuoi=v=>JSON.stringify(v,(k,x)=>x===undefined?'(không có)':typeof x==='number'&&!Number.isFinite(x)?String(x):x);
const gan=(ten,thuc,mong)=>{const ok=chuoi(thuc)===chuoi(mong);if(!ok)loi++;console.log(`${ok?'✅':'❌'} ${ten}: ${chuoi(thuc)}${ok?'':'  ≠ mong '+chuoi(mong)}`);};
const gan2=(ten,thuc,mong,saiSo=1e-6)=>{const ok=typeof thuc==='number'&&Number.isFinite(thuc)&&Math.abs(thuc-mong)<=saiSo;if(!ok)loi++;console.log(`${ok?'✅':'❌'} ${ten}: ${thuc}${ok?'':'  ≠ mong '+mong}`);};
const dung=(ten,dk)=>{if(!dk)loi++;console.log(`${dk?'✅':'❌'} ${ten}`);};

const LO=C.defProducts,TON=C.defInventory;
const GIA_BAN=[{...LO[0],sellCost:103000},{...LO[1],sellCost:99000}];
const tinh=(tyGia,lo=LO,giaBan=GIA_BAN)=>{
  const inp={...C.defInputs,exchangeRate:tyGia};
  const kg=lo.reduce((s,p)=>s+p.qtyKg,0);
  const inv=C.calcInvoice(lo,tyGia),land=C.calcLanded(inv.invoiceVND,kg,inp),fin=C.calcFinance(inv.invoiceVND,land,kg,inp);
  const rows=C.calcProductBreakdown(lo,land,fin,kg,inp);
  const blends=C.calcSkuBlend(TON,rows,giaBan,inp,{},{});
  return{rows,blends,tong:C.calcTongPA?C.calcTongPA(rows,blends,TON,fin,inp):{}};
};
const SUY_RA=['veKhoPerKg','avgAfter','custFin','breakEven','realProfitPerKg','profitPct','grossProfitVND','isRisk'];
const TONG=['globalAvgAfter','globalBreakEven','hasRisk','totalGrossProfit','avgProfitPerKg'];
const rong=ks=>Object.fromEntries(ks.map(k=>[k,null]));
const lay=(o,ks)=>Object.fromEntries(ks.map(k=>[k,o[k]===undefined?'(thiếu trường)':o[k]]));

// 1) Thiếu tỷ giá (trống / 0 / không phải số) → mọi số suy ra là null
for(const tg of [0,undefined,null,NaN]){
  const {rows,blends,tong}=tinh(tg);
  rows.forEach((r,i)=>gan(`[tỷ giá ${tg}] dòng ${i+1} về kho`,lay(r,['physPerKg','econPerKg']),rong(['physPerKg','econPerKg'])));
  blends.forEach((b,i)=>gan(`[tỷ giá ${tg}] SKU ${i+1} chưa tính được`,lay(b,SUY_RA),rong(SUY_RA)));
  gan(`[tỷ giá ${tg}] tổng / BQ chưa tính được`,lay(tong,TONG),rong(TONG));
  dung(`[tỷ giá ${tg}] kết luận đòi nhập tỷ giá, không khuyên mua`,/TỶ GIÁ/.test(tong.rec?.txt||''));
}
{ // Số không phụ thuộc tỷ giá vẫn phải có
  const {blends,tong}=tinh(0);
  gan('[thiếu] tồn sau nhập + giá bán + GV hiện tại vẫn có',[blends[0].qtyAfter,blends[0].sellPrice,Math.round(blends[0].avgCurrent)],[24986,103000,99478]);
  gan2('[thiếu] BQ trước nhập vẫn có',tong.globalAvgBefore,C.weightedAvg(TON));
}
{ // Lô trộn: một dòng chưa điền giá CIF → chỉ dòng CÓ giá là thiếu tỷ giá; tổng vẫn chưa tính được
  const {blends,tong}=tinh(0,[LO[0],{...LO[1],priceFC:0}]);
  gan('[lô trộn] cờ thiếu tỷ giá từng dòng',blends.map(b=>b.thieuTyGia),[true,false]);
  gan('[lô trộn] tổng chưa tính được',tong.globalAvgAfter,null);
}
{ // Bảng theo mác
  const inp=tg=>({...C.defInputs,exchangeRate:tg});
  const m=tg=>C.calcAlloySummary(TON,0,inp(tg),tinh(tg).rows);
  gan('[thiếu] calcAlloySummary không pha giá 0',[m(0).globalAvgAfter,m(0).globalBreakEven,m(0).alloyStats[0].avgAfter,m(0).alloyStats[0].breakEven],[null,null,null,null]);
  gan2('[26.000] calcAlloySummary BQ sau',m(26000).globalAvgAfter,100511.20465434634);
}

// 2) Có tỷ giá → y nguyên số của bản R19 (ghim từ commit 3232afa)
{
  const {rows,blends,tong}=tinh(26000);
  const CHUAN=[
    {phys:104776.3588235294,ve:102129.3,af:100751.30553109742,be:102942.21801039267,lai:2248.694468902584,pct:2.2319258862690496,g:26984333.62683101,r:false},
    {phys:104776.3588235294,ve:102129.3,af:98564.65,be:100681.54392054793,lai:435.35,pct:0.4416897944648572,g:2176750,r:true},
  ];
  CHUAN.forEach((c,i)=>{const b=blends[i],n=`[26.000] SKU ${i+1}`;
    gan2(n+' physPerKg',rows[i].physPerKg,c.phys);gan2(n+' về kho',b.veKhoPerKg,c.ve);gan2(n+' GV BQ sau nhập',b.avgAfter,c.af);
    gan2(n+' hoà vốn',b.breakEven,c.be);gan2(n+' lãi/kg',b.realProfitPerKg,c.lai);gan2(n+' % lãi',b.profitPct,c.pct);
    gan2(n+' tổng lãi',b.grossProfitVND,c.g,1e-3);gan(n+' cờ rủi ro',b.isRisk,c.r);});
  gan2('[26.000] BQ sau toàn kho',tong.globalAvgAfter,100511.20465434634);
  gan2('[26.000] hoà vốn toàn kho',tong.globalBreakEven,102296.0526614403);
  gan2('[26.000] tổng lãi',tong.totalGrossProfit,29161083.62683104,1e-3);
  gan2('[26.000] lãi BQ/kg',tong.avgProfitPerKg,29161083.62683104/17000);
  gan('[26.000] cờ + kết luận',[tong.hasRisk,tong.allPriced,tong.rec?.txt],[true,true,'⚠ RỦI RO – XEM LẠI']);
}

// 3) Giao diện: màn PAKD Mua + bản in (App dựng cả hai trong một lượt)
C.defSP.push(...GIA_BAN);
const dungApp=tg=>{C.defInputs.exchangeRate=tg;const h=renderToString(React.createElement(App));C.defInputs.exchangeRate=0;return h.replace(/<!-- -->/g,'');};
const man=dungApp(0),manCo=dungApp(26000);
const dem=(h,s)=>h.split(s).length-1;
gan('[màn, thiếu] không còn số thấp sai',['52.973','48.824','NaN','undefined'].map(s=>dem(man,s)),[0,0,0,0]);
gan('[màn, thiếu] không kết luận lãi / lỗ',['✓ LÃI','⚠ LỖ','≈ HÒA','>LÃI<','>LỖ<','>HÒA<','NÊN MUA','HÒA VỐN','RỦI RO'].map(s=>dem(man,s)),Array(9).fill(0));
dung('[màn, thiếu] có "⚠ nhập tỷ giá" ở thẻ SKU và bản in',dem(man.split('print-container')[0],'⚠ nhập tỷ giá')>=2&&dem(man.split('print-container')[1]||'','⚠ nhập tỷ giá')>=2);
dung('[màn, 26.000] đủ số đúng, không còn nhắc tỷ giá',['100.751','98.565','102.129','100.511','+2.249','⚠ LỖ','✓ LÃI'].every(s=>manCo.includes(s))&&!manCo.includes('⚠ nhập tỷ giá')&&!manCo.includes('NaN'));

// 4) Ô số của phương án đã lưu (bảng so sánh ở tab Thị trường): null = lưu lúc chưa có tỷ giá
const oPA=s=>renderToString(React.createElement('table',null,React.createElement('tbody',null,React.createElement('tr',null,React.createElement(OSoPhuongAn,{s}))))).replace(/<!-- -->/g,'');
const chuPA=s=>oPA(s).split('</td>').slice(0,-1).map(x=>x.replace(/<[^>]*>/g,''));
const PA_NULL={globalAvgAfter:null,avgProfitPerKg:null,totalGrossProfit:null,hasRisk:null};
gan('[PA lưu, thiếu tỷ giá] không ra 0, không "An toàn"',chuPA(PA_NULL),['⚠ nhập tỷ giá','—','—','—']);
gan('[PA lưu, thiếu tỷ giá] không tô xanh như có lãi / an toàn',['#15803d','tag tg'].map(m=>dem(oPA(PA_NULL),m)),[0,0]);
// Phương án có số: HTML ghim từ bản R19, phải y nguyên
const PA_GHIM=[
  [{"globalAvgAfter":100511.2,"avgProfitPerKg":1715.36,"totalGrossProfit":29161083.6,"hasRisk":true},"<table><tbody><tr><td class=\"mono\" style=\"text-align:right;padding-right:9px;color:#1d4ed8;font-weight:800\">100.511</td><td class=\"mono\" style=\"text-align:right;padding-right:9px;font-weight:800;color:#15803d\">+1.715</td><td class=\"mono\" style=\"text-align:right;padding-right:9px;font-weight:800;color:#15803d\">+29.161.084</td><td style=\"text-align:center\"><span class=\"tag tr\">⚠ Rủi ro</span></td></tr></tbody></table>"],
  [{"globalAvgAfter":98000,"avgProfitPerKg":-250,"totalGrossProfit":-4250000,"hasRisk":false},"<table><tbody><tr><td class=\"mono\" style=\"text-align:right;padding-right:9px;color:#1d4ed8;font-weight:800\">98.000</td><td class=\"mono\" style=\"text-align:right;padding-right:9px;font-weight:800;color:#dc2626\">-250</td><td class=\"mono\" style=\"text-align:right;padding-right:9px;font-weight:800;color:#dc2626\">-4.250.000</td><td style=\"text-align:center\"><span class=\"tag tg\">✓ An toàn</span></td></tr></tbody></table>"],
  [{"globalAvgAfter":98000,"avgProfitPerKg":null,"totalGrossProfit":0,"hasRisk":false},"<table><tbody><tr><td class=\"mono\" style=\"text-align:right;padding-right:9px;color:#1d4ed8;font-weight:800\">98.000</td><td class=\"mono\" style=\"text-align:right;padding-right:9px;font-weight:800;color:#94a3b8\">—</td><td class=\"mono\" style=\"text-align:right;padding-right:9px;font-weight:800;color:#15803d\">+0</td><td style=\"text-align:center\"><span class=\"tag tg\">✓ An toàn</span></td></tr></tbody></table>"],
];
PA_GHIM.forEach(([s,html],i)=>dung(`[PA lưu, có số ${i+1}] HTML y như R19`,oPA(s)===html));

console.log(loi?`\n${loi} phép kiểm GV BQ lỗi`:'\nTất cả phép kiểm GV BQ sau nhập đạt');
process.exit(loi?1:0);
