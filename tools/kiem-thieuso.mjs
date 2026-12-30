// Kiểm THIẾU SỐ ĐẦU VÀO của phương án mua (R20): thiếu tỷ giá hoặc thiếu giá CIF thì tiền mua và mọi số suy ra là
// "chưa tính được" (null) + nhắc nhập ĐÚNG số còn thiếu. Không hiện 0, không tự lấy số thay thế, không kết luận "đủ hạn mức".
//
// Chạy:  npx vite-node tools/kiem-thieuso.mjs
import { JSDOM } from 'jsdom';
import {readFileSync} from 'fs';
const dom=new JSDOM('<!doctype html><html><body><div id="root"></div></body></html>',{url:'https://hdsteel.github.io/pakd-app/'});
for(const k of ['window','document','localStorage','navigator','location','HTMLElement','HTMLCanvasElement','CustomEvent','Event']){try{globalThis[k]=dom.window[k];}catch(e){}}
globalThis.alert=()=>{};globalThis.confirm=()=>false;globalThis.prompt=()=>null;
globalThis.fetch=async()=>({ok:false,status:599,json:async()=>({}),text:async()=>''});
const C=await import('../src/lib/core.js');
const {default:React}=await import('react');
const {renderToString}=await import('react-dom/server');
const {App}=await import('../src/App.jsx');
const {CashFlowTab}=await import('../src/components/CashFlowTab.jsx');
const {InDongTien}=await import('../src/components/InDongTien.jsx');

let loi=0;
const chuoi=v=>JSON.stringify(v,(k,x)=>x===undefined?'(không có)':typeof x==='number'&&!Number.isFinite(x)?String(x):x);
const gan=(ten,thuc,mong)=>{const ok=chuoi(thuc)===chuoi(mong);if(!ok)loi++;console.log(`${ok?'✅':'❌'} ${ten}: ${chuoi(thuc)}${ok?'':'  ≠ mong '+chuoi(mong)}`);};
const dung=(ten,dk,them='')=>{if(!dk)loi++;console.log(`${dk?'✅':'❌'} ${ten}${dk?'':'  '+them}`);};
const dem=(h,s)=>h.split(s).length-1;
const TG='⚠ nhập tỷ giá',CIF='⚠ nhập giá CIF';

const [A,B]=C.defProducts,TON=C.defInventory;
const KHONG_TON={...A,id:9,alloy:'A5052',temper:'H32',thickness:'2.0'}; // SKU chưa có trong kho
const GIA_BAN=[{...A,sellCost:103000},{...B,sellCost:99000},{...KHONG_TON,sellCost:120000}];
const LO={du:[A,B],thieuB:[A,{...B,priceFC:0}],thieuHet:[{...A,priceFC:0},{...B,priceFC:0}],
  dongMoi0:[A,B,{...KHONG_TON,qtyKg:0,priceFC:0}],dongMoi0CoTon:[A,{...B,qtyKg:0,priceFC:0}]};
const tinh=(lo,tyGia)=>{
  const inp={...C.defInputs,exchangeRate:tyGia,leadTime:30,holdingTime:15};
  const kg=lo.reduce((s,p)=>s+p.qtyKg,0);
  const inv=C.calcInvoice(lo,tyGia),land=C.calcLanded(inv.invoiceVND,kg,inp),fin=C.calcFinance(inv.invoiceVND,land,kg,inp);
  const rows=C.calcProductBreakdown(lo,land,fin,kg,inp),blends=C.calcSkuBlend(TON,rows,GIA_BAN,inp,{},{});
  return{totalKg:kg,...inv,...land,...fin,rows,blends,...C.calcTongPA(rows,blends,TON,fin,inp),inp};
};
const lay=(o,ks)=>ks.map(k=>o[k]);
const TIEN=['invoiceVND','mgmt','tax','landedVND','landedPerKg','finVND','finPerKg'];
const SO_SKU=['veKhoPerKg','avgAfter','custFin','breakEven','realProfitPerKg','profitPct','grossProfitVND','isRisk'];
const SO_TONG=['globalAvgAfter','globalBreakEven','hasRisk','totalGrossProfit','avgProfitPerKg'];
const nulls=n=>Array(n).fill(null);

// 1) LÕI — thiếu tỷ giá
{const r=tinh(LO.du,0);
 gan('[thiếu tỷ giá] tiền mua + CP về kho + CP TC',lay(r,TIEN),nulls(TIEN.length));
 gan('[thiếu tỷ giá] tiền USD vẫn tính được',r.invoiceUSD,65790);
 gan('[thiếu tỷ giá] mã thiếu',[r.thieu,...r.blends.map(b=>b.thieu)],['tygia','tygia','tygia']);}
// 2) LÕI — có tỷ giá, thiếu giá CIF
for(const [ten,lo] of [['một dòng',LO.thieuB],['cả lô',LO.thieuHet]]){const r=tinh(lo,26000);
 gan(`[thiếu CIF ${ten}] tiền mua, kể cả USD`,[r.invoiceUSD,...lay(r,TIEN)],nulls(TIEN.length+1));
 gan(`[thiếu CIF ${ten}] dòng thiếu: chưa tính được`,lay(r.blends[1],SO_SKU),nulls(SO_SKU.length));
 gan(`[thiếu CIF ${ten}] tổng / BQ`,lay(r,SO_TONG),nulls(SO_TONG.length));
 gan(`[thiếu CIF ${ten}] mã thiếu + kết luận`,[r.thieu,r.blends[1].thieu,r.rec.txt],['cif','cif','⚠ NHẬP GIÁ CIF']);}
{const r=tinh(LO.thieuB,26000),b=r.blends[0];
 gan('[thiếu CIF một dòng] dòng ĐỦ số vẫn có GV BQ sau nhập và lãi/kg như khi đủ',lay(b,['thieu','avgAfter','realProfitPerKg']),[null,...lay(tinh(LO.du,26000).blends[0],['avgAfter','realProfitPerKg'])]);
 gan('[thiếu CIF một dòng] dòng đủ số: hoà vốn + rủi ro cần CP TC cả lô nên chưa tính được',lay(b,['breakEven','isRisk']),[null,null]);}
gan('[thiếu cả hai] nhắc tỷ giá trước',[tinh(LO.thieuHet,0).thieu,tinh(LO.thieuB,0).thieu,tinh(LO.thieuB,0).blends[1].thieu,tinh(LO.thieuB,0).rec.txt],['tygia','tygia','tygia','⚠ NHẬP TỶ GIÁ']);
// 3) LÕI — dòng khối lượng 0 không chặn cả lô
{const du=tinh(LO.du,26000);
 for(const [ten,kg] of [['0',0],['trống',undefined],['null',null]]){
  const lo=[A,B,{...KHONG_TON,qtyKg:kg,priceFC:0}],r=tinh(lo.map(p=>({...p,qtyKg:p.qtyKg||0})),26000);
  gan(`[dòng mới KL ${ten}] cả lô vẫn tính như chưa thêm dòng`,lay(r,['thieu','invoiceUSD','invoiceVND','finVND',...SO_TONG]),lay(du,['thieu','invoiceUSD','invoiceVND','finVND',...SO_TONG]));}
 gan('calcInvoice bỏ qua dòng KL trống',[undefined,null,0].map(q=>C.calcInvoice([A,B,{...B,qtyKg:q,priceFC:0}],26000).invoiceVND),Array(3).fill(1710540000));
 const m=tinh(LO.dongMoi0,26000).blends[2];
 gan('[dòng mới KL 0, SKU chưa có tồn] chỉ dòng đó chưa tính được, không ra 0',lay(m,['thieu','veKhoPerKg','avgAfter']),['cif',null,null]);
 const t=tinh(LO.dongMoi0CoTon,26000);
 gan('[dòng mới KL 0, SKU có tồn] GV BQ sau nhập = GV hiện tại',[t.thieu,t.blends[1].thieu,t.blends[1].avgAfter,t.blends[1].veKhoPerKg],[null,null,95000,null]);
 gan('[dòng mới KL 0] thiếu tỷ giá vẫn nhắc tỷ giá',tinh(LO.dongMoi0,0).thieu,'tygia');
 gan('calcAlloySummary: dòng KL 0 không chặn, dòng thiếu CIF thì chặn',[LO.dongMoi0,LO.thieuB].map(l=>{const r=tinh(l,26000);return Number.isFinite(C.calcAlloySummary(TON,0,r.inp,r.rows).globalAvgAfter);}),[true,false]);}

// 4) MÀN PAKD MUA + BẢN IN
C.defSP.push(...GIA_BAN);
const goc=[...C.defProducts];
const dungApp=(lo,tg)=>{C.defProducts.splice(0,99,...lo);C.defInputs.exchangeRate=tg;const h=renderToString(React.createElement(App)).replace(/<!-- -->/g,'');C.defProducts.splice(0,99,...goc);C.defInputs.exchangeRate=0;const [man,inA4]=h.split('print-container');return{man,inA4,h};};
const oTien=h=>['Invoice','CP về kho 1.5%','CP TC'].map(n=>{const i=h.indexOf(`>${n}</span>`);return i<0?'(không thấy)':h.slice(i+n.length+8).replace(/^.*?<span[^>]*>/s,'').split('</span>')[0];});
{const a=dungApp(LO.du,0),b=dungApp(LO.thieuB,26000),c=dungApp(LO.du,26000),d=dungApp(LO.dongMoi0,26000);
 gan('[màn, thiếu tỷ giá] Invoice / CP về kho / CP TC',oTien(a.man),[TG,'—','—']);
 gan('[màn, thiếu CIF] Invoice / CP về kho / CP TC',oTien(b.man),[CIF,'—','—']);
 gan('[màn, đủ số] Invoice / CP về kho / CP TC',oTien(c.man),['1.710.540.000','25.658.100','0']);
 gan('[màn, thiếu CIF] không nhắc nhầm tỷ giá, không NaN, không $0.0, không khuyên mua',[TG,'NaN','undefined','$0.0','NÊN MUA','HÒA VỐN','RỦI RO','⚠ LỖ','✓ LÃI'].map(s=>dem(b.h,s)),Array(9).fill(0));
 gan('[màn, thiếu CIF] BQ về kho của lô không bình quân với 0',dem(b.man,' avg'),0);
 dung('[màn + in, thiếu CIF] có nhắc giá CIF ở cả hai',dem(b.man,CIF)>=3&&dem(b.inA4,CIF)>=2&&b.man.includes('⚠ NHẬP GIÁ CIF'),`${dem(b.man,CIF)}/${dem(b.inA4,CIF)}`);
 gan('[bản in, thiếu tỷ giá] ô Tỷ giá USD không ra 0',/Tỷ giá USD<\/div><div[^>]*>([^<]*)</.exec(a.inA4)?.[1],TG);
 gan('[bản in, đủ số] ô Tỷ giá USD',/Tỷ giá USD<\/div><div[^>]*>([^<]*)</.exec(c.inA4)?.[1],'26.000');
 dung('[màn, dòng mới KL 0] lô vẫn ra đủ số, kết luận như cũ',['100.751','98.565','1.710.540.000','⚠ RỦI RO – XEM LẠI'].every(s=>d.man.includes(s))&&!d.h.includes('NaN'));}

// 5) TAB DÒNG TIỀN + MỤC IV BẢN IN
const TUAN={thang:'Tháng 8',tuan:'Tuần 33',week:33,nhapNgoai:2e9,muaNoi:3e8,chiKhac:1e8,tongChi:2.4e9,thuCN:1.1e9,dtTM:2.2e9,tongThu:3.3e9,rong:9e8,hmHD:3e9,hmDD:2.5e9,hanMuc:5.5e9,balance:5.5e9};
const nop=()=>{};
const tabCF=r=>renderToString(React.createElement(CashFlowTab,{result:r,inputs:r.inp,cashFlowData:[TUAN],cfMode:'manual',setCFMode:nop,cfManualWeek:'Tuần 33',setCFManualWeek:nop,limitsData:C.defLimits,syncGoogleSheet:nop,dbStatus:{},ghVerified:false,bg1:'#fff',bg2:'#fff',border1:'#ccc',border2:'#ccc'})).replace(/<!-- -->/g,'');
const inIV=r=>renderToString(React.createElement(InDongTien,{result:r,cashFlowData:[TUAN],targetWeek:'Tuần 33'})).replace(/<!-- -->/g,'');
const KET_LUAN=['vẫn DƯ DÒNG','HỤT DÒNG','Còn dư','VƯỢT HẠN MỨC','nằm trong KH','vượt KH','đủ nguồn lực','Hạn mức tín dụng đủ','Công nợ sau mua vượt','Đã dùng:','tổng thu KH tuần'];
for(const [ten,lo,tg,nhac,kia] of [['thiếu tỷ giá',LO.du,0,TG,CIF],['thiếu CIF',LO.thieuB,26000,CIF,TG]]){
 const r=tinh(lo,tg),h=tabCF(r),p=inIV(r);
 gan(`[Dòng Tiền, ${ten}] không kết luận hạn mức`,KET_LUAN.map(s=>dem(h,s)),nulls(KET_LUAN.length).fill(0));
 gan(`[Dòng Tiền, ${ten}] không NaN, không nhắc nhầm`,['NaN','undefined',kia].map(s=>dem(h,s)),[0,0,0]);
 dung(`[Dòng Tiền, ${ten}] có nhắc đúng số thiếu`,dem(h,nhac)>=3,String(dem(h,nhac)));
 dung(`[Dòng Tiền, ${ten}] không còn ô tiền bằng 0`,!/>[-+]?0(\.0+)?( tỷ| triệu|đ)?</.test(h),(h.match(/.{60}>[-+]?0(\.0+)?( tỷ| triệu|đ)?</)||[])[0]);
 dung(`[Dòng Tiền, ${ten}] số có sẵn (KH tuần, công nợ) vẫn hiện`,['5.5 tỷ','2.4 tỷ','3.3 tỷ','1.1 tỷ','15 tỷ'].every(s=>h.includes(s)));
 gan(`[in mục IV, ${ten}] PA mua + hạn mức sau khi mua`,[dem(p,nhac)>=2,dem(p,kia),dem(p,'>0đ'),dem(p,'NaN'),dem(p,'HỤT'),dem(p,'5.500.000.000đ')],[true,0,0,0,0,1]);}
gan('[Dòng Tiền, thiếu tỷ giá] không tự lấy 26.000 (1.21 tỷ / 503.1 triệu)',['1.21 tỷ','503.1 triệu'].map(s=>dem(tabCF(tinh(LO.du,0)),s)),[0,0]);
{const r=tinh(LO.du,26000),h=tabCF(r),p=inIV(r);
 dung('[Dòng Tiền, đủ số] tiền mua + kết luận như cũ',['1.71 tỷ','171.1 triệu','1.88 tỷ','1.21 tỷ','503.1 triệu','vẫn DƯ DÒNG 3.62 tỷ','Còn dư 7.79 tỷ','nằm trong KH','đủ nguồn lực'].every(s=>h.includes(s))&&!h.includes('⚠ nhập'));
 dung('[in mục IV, đủ số]',p.includes('1.881.594.000đ')&&p.includes('3.618.406.000đ')&&!p.includes('⚠'));}

// 6) DANH SÁCH DUYỆT / NHÁP: tiền của phương án trình lúc thiếu số (chỉ đổi cách hiện)
const cc=(...a)=>C.chuaCoTien?C.chuaCoTien(...a):'(chưa có hàm)';
gan('[duyệt] bản cũ totalVND=0, có KL, thiếu tỷ giá',[0,'',undefined].map(t=>cc(0,17000,LO.du,t)),Array(3).fill('chưa có tỷ giá'));
gan('[duyệt] bản mới totalVND=null',[cc(null,17000,LO.du,0),cc(null,17000,LO.thieuB,26000),cc(null,17000,LO.thieuB,0)],['chưa có tỷ giá','chưa có giá CIF','chưa có tỷ giá']);
gan('[duyệt] bản cũ không lưu products',cc(0,17000,undefined,0),'chưa có tỷ giá');
gan('[duyệt] đã có tiền → giữ số đã lưu; KL 0 → giữ cách hiện cũ',[cc(1.7e9,17000,LO.du,26000),cc(1.7e9,17000,LO.thieuB,26000),cc(0,0,[],0)],[null,null,null]);
{const nguon=readFileSync('src/App.jsx','utf8').split('\n').filter(l=>/_totalVND\/1e|snapshot\.totalVND/.test(l));
 gan('[duyệt] mọi chỗ in tiền phương án đều qua chuaCoTien',[nguon.length,nguon.filter(l=>l.includes('chuaCoTien(')).length],[4,4]);}

console.log(loi?`\n${loi} phép kiểm thiếu số lỗi`:'\nTất cả phép kiểm thiếu số đầu vào đạt');
process.exit(loi?1:0);
