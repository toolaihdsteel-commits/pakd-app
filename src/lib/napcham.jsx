// ─── NẠP CHẬM (code splitting) ────────────────────────────────────
// Gom một chỗ: nạp động Chart.js, các tab lớn, và cách xử lý khi tệp chunk
// không còn trên máy chủ (người dùng để tab mở qua một lần deploy).
import React from 'react';
const {Component,Suspense,useEffect,useState}=React;

const SU_KIEN_LOI='pakd:chunk-loi';

// Chỉ bọc lỗi TẢI tệp; lỗi khi render vẫn đi tới ErrorBoundary chung như trước
const loiTai=(goc)=>{
  console.error('Không tải được một phần của app:',goc);
  const e=new Error('Không tải được một phần của app: '+(goc&&goc.message||goc));
  e.laLoiChunk=true;
  return e;
};

// ── Chart.js: một promise dùng chung; lỗi thì bỏ promise để lần vẽ sau thử lại ──
let _chart=null;
export const taiChart=()=>_chart||(_chart=import('chart.js/auto').then(m=>m.default,goc=>{
  _chart=null;
  window.dispatchEvent(new Event(SU_KIEN_LOI));
  throw loiTai(goc);
}));

// ── Nạp một-promise: dùng chung cho mọi lần gọi; lỗi thì KHÔNG nhớ, lần sau thử lại ──
export const motPromise=(nap)=>{
  let p=null;
  return()=>p||(p=nap().catch(goc=>{p=null;throw loiTai(goc);}));
};
// klinecharts chỉ nạp khi tab Biểu đồ Kỹ thuật dựng (chạm `window` ngay lúc import)
export const taiKLine=motPromise(()=>import('klinecharts'));

// ── Lớp dữ liệu EastMoney chỉ nạp cùng tab Biểu đồ Kỹ thuật ──
// App đặt URL Apps Script từ lúc khởi động: nhớ lại ở đây, trao cho eastmoney.js
// ngay khi nó tải xong — trước khi tab được render nên trước mọi lần gọi mạng.
let _gasUrl='';
let _em=null;
export const datGasUrl=(u)=>{_gasUrl=u;if(_em) _em.datGasUrl(u);};
const napEastMoney=()=>import('./eastmoney').then(m=>{_em=m;m.datGasUrl(_gasUrl);});

const tabCham=(nap)=>React.lazy(()=>nap().catch(goc=>{throw loiTai(goc);}));
export const MarketTab=tabCham(()=>import('../components/MarketTab').then(m=>({default:m.MarketTab})));
export const CashFlowTab=tabCham(()=>import('../components/CashFlowTab').then(m=>({default:m.CashFlowTab})));
export const EastMoneyChart=tabCham(()=>Promise.all([import('../components/EastMoneyChart'),napEastMoney()]).then(([m])=>({default:m.EastMoneyChart})));

const nutTaiLai={background:'#2563eb',color:'#fff',border:'none',padding:'8px 18px',borderRadius:'6px',fontWeight:800,cursor:'pointer'};
const NutTaiLai=()=><button onClick={()=>location.reload()} style={nutTaiLai}>🔄 Đã có bản mới — bấm để tải lại trang</button>;

class RanhGioiChunk extends Component{
  constructor(props){super(props);this.state={loi:null};}
  static getDerivedStateFromError(loi){return{loi};}
  render(){
    const {loi}=this.state;
    if(!loi) return this.props.children;
    if(!loi.laLoiChunk) throw loi;
    return <div style={{flex:1,padding:'18px',background:this.props.nen,textAlign:'center'}}><NutTaiLai/></div>;
  }
}

// Khung cho một tab nạp chậm: chỗ giữ chỗ cùng nền, chiếm đúng phần thân của tab
export const KhungTab=({nen,children})=>(
  <RanhGioiChunk nen={nen}>
    <Suspense fallback={<div style={{flex:1,padding:'18px',background:nen,color:'#64748b',fontWeight:700}}>Đang tải…</div>}>{children}</Suspense>
  </RanhGioiChunk>
);

// Dải báo khi Chart.js không tải được (trang vẫn dùng được, chỉ thiếu biểu đồ)
export const BaoBanMoi=()=>{
  const [hien,setHien]=useState(false);
  useEffect(()=>{
    const bat=()=>setHien(true);
    window.addEventListener(SU_KIEN_LOI,bat);
    return()=>window.removeEventListener(SU_KIEN_LOI,bat);
  },[]);
  if(!hien) return null;
  return <div className="no-print" role="alert" style={{position:'fixed',left:0,right:0,bottom:72,zIndex:8200,textAlign:'center',pointerEvents:'none'}}><span style={{pointerEvents:'auto'}}><NutTaiLai/></span></div>;
};
