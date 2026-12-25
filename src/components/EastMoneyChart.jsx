import React from 'react';
const {useState,useEffect,useRef,useCallback,useMemo}=React;
import {KHUNG_TG,MA_NHOM,khungTuPeriod,layGiaHienTai,layNen,timKhung,timMa,trangThaiPhien} from '../lib/eastmoney';
import {CONG_CU,KIEU_VE,OVERLAY_GANN,demVe,khoiPhucVe,luuVe,xoaHet} from '../lib/vekythuat';
import {CHI_BAO_SMM,KHUNG_CO_SMM,NGUON,VAT_TQ,dungTraCuu,taoTraSMM,vungCoSMM} from '../lib/lopphu';
import {doCuGia,locPhienSMM,ngayGiaSMM,nhanNgay} from '../lib/giathitruong';
import {taiKLine} from '../lib/napcham';
import {BO_MA,CHI_BAO_ICHIMOKU,DICH_ICHIMOKU,apChiBao,docChiBao,luuChiBao} from '../lib/chibao';

// ═══ TAB 📊 BIỂU ĐỒ KỸ THUẬT — nến nhôm SHFE (GĐ2) ═══
// klinecharts chạm `window` NGAY LÚC IMPORT → phải nạp động trong useEffect,
// nếu import ở đầu file thì smoke test (render phía máy chủ) sẽ vỡ và
// bundle chính phình thêm ~150 KB dù người dùng chưa mở tab này.

const NHAN_NGUON={mang:'trực tiếp',ram:'nhớ tạm',phien:'phiên trước',tinh:'ảnh chụp tĩnh'};

// Giữ module ở cấp file để lúc dọn dẹp gọi dispose() ĐỒNG BỘ được.
// Nếu dọn bằng import() (bất đồng bộ) thì lần mount sau đã kịp tạo chart mới
// trước khi chart cũ bị hủy → thừa pane chỉ báo, rò rỉ instance.
let _kc=null;
const napKLine=async()=>(_kc||(_kc=await taiKLine()));

let _daDangKy=false;   // registerIndicator/registerOverlay là toàn cục, chỉ đăng ký 1 lần

export const EastMoneyChart=({marketData=[],bg1,bg2,border2})=>{
  const [ma,setMa]=useState('alm');
  const [khungK,setKhungK]=useState('101');
  const [dangTai,setDangTai]=useState(true);
  const [loi,setLoi]=useState(null);
  const [loiNap,setLoiNap]=useState(null);   // không tải được tệp klinecharts
  const [canhBao,setCanhBao]=useState(null);
  const [nguon,setNguon]=useState(null);
  const [soNen,setSoNen]=useState(0);
  const [gia,setGia]=useState(null);
  const [phien,setPhien]=useState(()=>trangThaiPhien());
  const [congCu,setCongCu]=useState('');      // '' | 'xh' | 'ng' | 'kg' | 'fb' | 'gn'
  const [toanManHinh,setToanManHinh]=useState(false);
  const [demNet,setDemNet]=useState({ngang:0,xuHuong:0,tong:0});
  const [dangChon,setDangChon]=useState(null);// id nét đang chọn (để xoá bằng phím Delete)
  const [hienSMM,setHienSMM]=useState(true);
  const [bocVat,setBocVat]=useState(false);   // 14/09: mặc định TẮT (yêu cầu anh Huy) — đọc nến SHFE và đường SMM theo giá gồm VAT như bảng gốc; xem mục VAT trong lopphu.js
  // Chỉ báo MA / MACD / Ichimoku — lưu localStorage 'pakd_chart_chibao', mở lại tab là khôi phục
  const [chiBao,setChiBao]=useState(()=>docChiBao());

  const boxRef=useRef(null);
  const manHinhRef=useRef(null);   // vùng đưa lên toàn màn hình (gồm cả thanh công cụ)
  const chartRef=useRef(null);
  const huyRef=useRef(null);
  const epTaiRef=useRef(false);   // true = bỏ qua nhớ tạm, gọi thẳng mạng (nút Làm mới)
  // Các callback của overlay sống ngoài vòng render của React → phải đọc mã và
  // khung qua ref, không thể bắt qua closure (sẽ dính giá trị cũ).
  const maRef=useRef('alm');
  const khungRef=useRef('101');
  const chonRef=useRef(null);
  const vatRef=useRef(true);
  const loaderRef=useRef(null);   // giữ để ép nạp lại (xem napLai)
  const chiBaoRef=useRef(chiBao); // effect khởi tạo (bất đồng bộ) đọc trạng thái MỚI NHẤT qua ref
  const lechGocRef=useRef(null);  // khoảng trống bên phải mặc định của klinecharts (80px) — trả lại khi tắt Ichimoku
  const daLechRef=useRef(false);  // true = đang nới khoảng trống phải cho mây Ichimoku

  const kh=timKhung(khungK);
  const mInfo=timMa(ma);
  maRef.current=ma; khungRef.current=khungK; chiBaoRef.current=chiBao;
  const heSoVat=bocVat?1/(1+VAT_TQ):1;
  vatRef.current=heSoVat;
  const khungHoTro=KHUNG_CO_SMM.includes(khungK);
  const batSMM=hienSMM&&khungHoTro;

  const traCuu=useMemo(()=>dungTraCuu(marketData),[marketData]);
  const vung=useMemo(()=>vungCoSMM(traCuu),[traCuu]);

  const capNhatDem=useCallback(()=>setDemNet(demVe(maRef.current,khungRef.current)),[]);

  // Mây Ichimoku vẽ TỚI 26 nến sau nến cuối → phải chừa khoảng trống bên phải
  // đủ ~26 nến, nếu không phần mây tương lai nằm ngoài khung nhìn.
  // setOffsetRightDistance tính bằng PIXEL nên phải đặt lại khi độ rộng nến
  // hoặc bề ngang khung đổi. Trần 50% bề ngang để điện thoại vẫn còn chỗ cho nến.
  // Đọc trạng thái qua ref → gọi được từ ResizeObserver (sống ngoài vòng render).
  const datLech=useCallback(()=>{
    const chart=chartRef.current;
    if(!chart) return;
    if(lechGocRef.current==null) lechGocRef.current=chart.getOffsetRightDistance();
    if(chiBaoRef.current.ichimoku){
      const w=chart.getSize('candle_pane')?.width||0;
      const can=(DICH_ICHIMOKU+3)*(chart.getBarSpace()?.bar||8);
      chart.setOffsetRightDistance(Math.max(lechGocRef.current,w>0?Math.min(can,w*.5):can));
      daLechRef.current=true;
    }else if(daLechRef.current){
      chart.setOffsetRightDistance(lechGocRef.current);   // tắt Ichimoku → trả lại khoảng trống cũ
      daLechRef.current=false;
    }
  },[]);

  // ── Toast góc màn hình ──────────────────────────────────────────────────
  // Trước đây mất mạng là hiện một dải VÀNG to và một dải ĐỎ to đè lên đầu
  // biểu đồ, đẩy cả trang xuống. Lỗi mạng EastMoney là chuyện thường ngày
  // (bên đó chặn theo IP khi cả phòng cùng mở app) — nó KHÔNG được phép trông
  // như sự cố nghiệp vụ. Nay: báo nhẹ ở góc, tự tắt, biểu đồ vẫn chạy bằng
  // dữ liệu lùi về.
  const [toasts,setToasts]=useState([]);
  const soToast=useRef(0);
  const bao=useCallback((chu,kieu='tin',giay=7)=>{
    if(!chu) return;
    const id=++soToast.current;
    setToasts(t=>[...t.slice(-2),{id,chu,kieu}]);      // giữ tối đa 3 cái
    setTimeout(()=>setToasts(t=>t.filter(x=>x.id!==id)),giay*1000);
  },[]);
  const dongToast=useCallback((id)=>setToasts(t=>t.filter(x=>x.id!==id)),[]);

  // ── Khởi tạo biểu đồ 1 lần (nạp động klinecharts) ──
  useEffect(()=>{
    let huy=false,chart=null;
    (async()=>{
      let kc;
      try{ kc=await napKLine(); }catch(e){ if(!huy) setLoiNap(e); return; }
      const {init,dispose,registerIndicator,registerOverlay}=kc;
      // series:'price' -> chỉ báo dùng CHUNG thang giá với nến, không cần trục phụ.
      // Ichimoku + quạt Gann là template thuần trong lib/, chỉ đăng ký ở đây
      // (SAU napKLine) — import klinecharts ở đầu file sẽ làm vỡ smoke test.
      if(!_daDangKy){
        registerIndicator(CHI_BAO_SMM);
        registerIndicator(CHI_BAO_ICHIMOKU);
        registerOverlay(OVERLAY_GANN);
        _daDangKy=true;
      }
      if(huy||!boxRef.current) return;
      // Phòng khi vùng chứa còn chart cũ (hot-reload, mount lại): hủy trước
      // rồi mới tạo, tránh chồng 2 biểu đồ + 2 pane VOL trùng nhau.
      try{ dispose(boxRef.current); }catch{}
      chart=init(boxRef.current,{
        locale:'en-US',
        // PHẢI là giờ sàn (Bắc Kinh), KHÔNG phải giờ VN. Nến NGÀY được EastMoney
        // đóng dấu lúc 00:00 Bắc Kinh; nếu quy về giờ VN thì thành 23:00 hôm
        // trước → trục hoành lùi mất 1 ngày (nến 21/8 hiện thành 20/8).
        timezone:'Asia/Shanghai',
        styles:{
          grid:{horizontal:{color:'#eef2f7'},vertical:{color:'#eef2f7'}},
          candle:{
            // Quy ước VIỆT NAM: xanh = tăng, đỏ = giảm (ngược app Trung Quốc)
            bar:{upColor:'#16a34a',downColor:'#dc2626',noChangeColor:'#94a3b8',
                 upBorderColor:'#16a34a',downBorderColor:'#dc2626',
                 upWickColor:'#16a34a',downWickColor:'#dc2626'},
            priceMark:{last:{upColor:'#16a34a',downColor:'#dc2626'}},
            tooltip:{legend:{template:[
              {title:'Mở ',value:'{open}'},{title:'Cao ',value:'{high}'},
              {title:'Thấp ',value:'{low}'},{title:'Đóng ',value:'{close}'},
              {title:'KL ',value:'{volume}'},
            ]}},
          },
          indicator:{lastValueMark:{show:false}},
        },
      });
      if(!chart) return;
      chartRef.current=chart;
      // v10: createIndicator(value, isStack) chỉ có 2 tham số. Muốn đè MA lên
      // nến phải truyền paneId TRONG object, không phải tham số thứ 3 — trước
      // đó MA bị đẩy xuống pane riêng nên nhìn như "mất" MA trên biểu đồ nến.
      // Tham số thứ 2 isStack=true BẮT BUỘC: mặc định false khiến chỉ báo mới
      // THAY THẾ chỉ báo cũ trên cùng pane (MA từng bị SMM đè mất).
      // MA (và Ichimoku) tạo trong apChiBao với đúng quy tắc trên + bộ chu kỳ đã lưu.
      // VOL tạo TRƯỚC để pane MACD (nếu anh đã bật) nằm dưới VOL.
      chart.createIndicator({name:'VOL'});
      lechGocRef.current=chart.getOffsetRightDistance();   // mặc định 80px, đo trước khi có nến
      apChiBao(chart,chiBaoRef.current);

      // setDataLoader phải đặt ĐÚNG MỘT LẦN. Nếu gọi lại mỗi lần đổi khung,
      // KLineChart v10 CỘNG DỒN dữ liệu cũ thay vì thay thế — nến 1 giờ từng
      // hiện giá ≈ giá thật × 500 (tổng 500 nến ngày trước đó).
      // Cách đúng: đổi khung = setSymbol()/setPeriod(), để chart tự gọi getBars.
      loaderRef.current={
        getBars:async({type,symbol,period,callback})=>{
          if(type!=='init'){ callback([],false); return; }   // không nạp thêm quá khứ
          const maHT=symbol?.ticker||'alm';
          const khHT=khungTuPeriod(period);
          huyRef.current?.abort();
          const ac=new AbortController(); huyRef.current=ac;
          setDangTai(true); setLoi(null); setCanhBao(null);
          try{
            const g=await layNen(maHT,khHT,{signal:ac.signal,boQuaCache:epTaiRef.current});
            epTaiRef.current=false;
            if(ac.signal.aborted) return;
            // Trong ngày là đường 1 giá/phút → vẽ dạng vùng cho đúng bản chất
            chart.setStyles({candle:{type:g.kieu==='trongNgay'?'area':'candle_solid'}});
            // Bóc VAT: chia nến cho 1,13 để đọc theo mặt bằng không thuế.
            // KHÔNG đụng volume/turnover — chỉ giá mới chịu thuế.
            const f=vatRef.current;
            const nen=f===1?g.nen:g.nen.map(n=>({...n,
              open:n.open*f,high:n.high*f,low:n.low*f,close:n.close*f}));
            callback(nen,false);
            setSoNen(nen.length); setNguon(g.nguon); setCanhBao(g.canhBao||null);
            if(g.canhBao) bao(g.canhBao,'nhac');
            // Nét vẽ phải dựng lại SAU khi có nến, vì toạ độ neo theo timestamp
            khoiPhucVe(chart,maHT,khHT,f);
            setDemNet(demVe(maHT,khHT));
            requestAnimationFrame(()=>chartRef.current?.resize());
            setTimeout(()=>chartRef.current?.resize(),80);
          }catch(e){
            if(!ac.signal.aborted){
              callback([],false); setSoNen(0); setLoi(e.message);
              bao('Chưa lấy được nến khung này — bấm ↻ Làm mới để thử lại.','loi',9);
            }
          }finally{
            if(!ac.signal.aborted) setDangTai(false);
          }
        },
      };
      chart.setDataLoader(loaderRef.current);
      chart.setSymbol({ticker:ma,pricePrecision:0,volumePrecision:0});
      chart.setPeriod(timKhung(khungK).period);
      // Canvas của klinecharts giữ nguyên 300x150 nếu vùng chứa chưa có kích
      // thước lúc init (tab vừa mount, layout chưa xong). Ép vẽ lại sau layout.
      requestAnimationFrame(()=>chartRef.current?.resize());
      setTimeout(()=>chartRef.current?.resize(),120);
      // Hook chẩn đoán khi chạy npm run dev: mở Console gõ __bieuDo.getDataList()
      if(import.meta.env?.DEV) window.__bieuDo=chart;
    })();
    // Đổi cỡ cửa sổ / mở-đóng panel → vẽ lại cho khớp.
    // Riêng khi BỀ NGANG đổi (xoay điện thoại, kéo cửa sổ) thì tính lại khoảng
    // trống cho mây Ichimoku — đợi 1 nhịp vì layout của klinecharts chạy sau.
    let rongCu=0;
    const ro=typeof ResizeObserver!=='undefined'
      ? new ResizeObserver((ds)=>{
          chartRef.current?.resize();
          const r=ds?.[0]?.contentRect?.width||0;
          if(rongCu&&Math.abs(r-rongCu)>1) requestAnimationFrame(datLech);
          rongCu=r;
        }) : null;
    if(ro&&boxRef.current) ro.observe(boxRef.current);
    return()=>{
      huy=true;
      ro?.disconnect();
      huyRef.current?.abort();
      if(chartRef.current&&_kc){ _kc.dispose(chartRef.current); }
      chartRef.current=null;
    };
  },[]);

  // ── Đổi mã / khung → chỉ báo cho chart, chart tự gọi getBars ở trên ──
  useEffect(()=>{
    const chart=chartRef.current;
    if(!chart) return;                       // lần đầu đã set trong effect khởi tạo
    chart.setSymbol({ticker:ma,pricePrecision:0,volumePrecision:0});
    chart.setPeriod(kh.period);
    // Đổi khung = số nến và biên độ giá đổi hẳn. Ép vẽ lại 2 nhịp (ngay sau
    // layout, rồi sau khi nến về) để canvas không giữ kích thước của khung cũ.
    requestAnimationFrame(()=>chartRef.current?.resize());
    const t=setTimeout(()=>chartRef.current?.resize(),160);
    return()=>clearTimeout(t);
  },[ma,kh.period]);

  // ĐÚNG cách ép nạp lại: gọi lại setDataLoader với CHÍNH loader cũ.
  // setPeriod/setSymbol với giá trị y hệt bị KLineChart bỏ qua (đã đo: gạt công
  // tắc VAT chỉ đổi nhãn, giá nến giữ nguyên). Truyền lại loader cũ thì chart
  // gọi getBars mới và THAY dữ liệu, không cộng dồn (đã đo: 800 → 50 → 50).
  const napLai=useCallback(()=>{
    const chart=chartRef.current;
    if(chart&&loaderRef.current) chart.setDataLoader(loaderRef.current);
  },[]);

  // ── Toàn màn hình TƯƠNG TÁC ─────────────────────────────────────────────
  // Đưa cả CỤM (thanh chọn khung + công cụ vẽ + biểu đồ) lên fullscreen chứ
  // không riêng canvas — nhờ vậy trong lúc trình chiếu vẫn vẽ, đổi khung, gạt
  // VAT bình thường. Nét vẽ giữ nguyên vì vẫn là CHÍNH instance chart đó,
  // không hủy/tạo lại gì cả; chỉ cần resize() sau khi trình duyệt đổi kích
  // thước xong (2 nhịp: ngay sau sự kiện + 150ms cho layout ổn định).
  useEffect(()=>{
    const doi=()=>{
      const bat=document.fullscreenElement===manHinhRef.current;
      setToanManHinh(bat);
      requestAnimationFrame(()=>chartRef.current?.resize());
      setTimeout(()=>chartRef.current?.resize(),150);
    };
    document.addEventListener('fullscreenchange',doi);
    return()=>document.removeEventListener('fullscreenchange',doi);
  },[]);
  const gatToanManHinh=useCallback(()=>{
    const el=manHinhRef.current; if(!el) return;
    if(document.fullscreenElement){ document.exitFullscreen?.(); return; }
    const p=el.requestFullscreen?.()||el.webkitRequestFullscreen?.();
    Promise.resolve(p).catch(()=>{
      alert('Trình duyệt này không cho phép toàn màn hình — dùng phím F11 thay thế.');
    });
  },[]);

  // Đổi chế độ VAT phải nạp lại nến vì hệ số áp ngay trong getBars.
  // Bỏ qua lần chạy đầu (nến vừa nạp xong rồi).
  const vatDauRef=useRef(true);
  useEffect(()=>{
    if(vatDauRef.current){ vatDauRef.current=false; return; }
    napLai();
  },[bocVat,napLai]);

  // ── Nút Làm mới: bỏ qua nhớ tạm rồi ép chart nạp lại ──
  const lamMoi=useCallback(()=>{
    epTaiRef.current=true;   // bỏ qua nhớ tạm, gọi thẳng EastMoney
    napLai();
  },[napLai]);

  // ── Đường SMM giao ngay ───────────────────────────────────────────────
  useEffect(()=>{
    const chart=chartRef.current;
    if(!chart) return;
    // Nạp dữ liệu vào NGUON trước, vì calc của chỉ báo đọc từ đó (registerIndicator
    // là hàm toàn cục nên callback không bắt được state của React).
    NGUON.traSMM=taoTraSMM(traCuu,bocVat);
    chart.removeIndicator({name:'SMM'});
    if(!batSMM||!traCuu.length) return;
    chart.createIndicator({name:'SMM',paneId:'candle_pane'},true);

    // Thu vùng nhìn về đúng khoảng có số liệu SMM để nhìn ra basis cho rõ.
    // Chỉ ĐẶT LẠI khoảng cách nến, KHÔNG khoá — vẫn lướt/zoom tự do.
    const w=chart.getSize('candle_pane')?.width;
    if(w>0){ chart.setBarSpace(Math.max(1,w/Math.min(400,Math.max(60,traCuu.length)))); chart.scrollToRealTime(); }
  },[batSMM,bocVat,traCuu,soNen]);

  // ── Chỉ báo MA / MACD / Ichimoku ─────────────────────────────────────────
  // Chỉ báo gắn với CHART chứ không với dữ liệu: đổi mã/khung (setSymbol/
  // setPeriod) hay gạt Bóc VAT (nạp lại nến) thì klinecharts tự tính lại trên
  // nến mới — không cần tạo lại. apChiBao idempotent nên gọi lại vô hại.
  const doiChiBao=useCallback((thay)=>setChiBao(c=>({...c,...thay})),[]);
  useEffect(()=>{
    luuChiBao(chiBao);
    const chart=chartRef.current;
    if(!chart) return;                       // lần đầu: effect khởi tạo tự áp theo chiBaoRef
    apChiBao(chart,chiBao);
  },[chiBao]);

  // Khoảng trống phải cho mây Ichimoku (xem datLech): đặt lại khi bật/tắt và
  // sau mỗi lần nến về (soNen) — effect này khai báo SAU effect SMM nên chạy
  // sau nó, tức là sau khi setBarSpace đã đổi độ rộng nến.
  useEffect(()=>{ datLech(); },[chiBao.ichimoku,soNen,batSMM,traCuu,datLech]);

  // ── Công cụ vẽ ────────────────────────────────────────────────────────
  const chonCongCu=useCallback((t)=>{
    const chart=chartRef.current; if(!chart) return;
    if(!t.overlay){ setCongCu(''); return; }
    setCongCu(t.k);
    // Truyền tên overlay (không kèm points) = bật chế độ vẽ, chờ người dùng bấm
    chart.createOverlay({
      name:t.overlay,
      styles:KIEU_VE[t.overlay],
      extendData:{khung:khungRef.current},
      onDrawEnd:()=>{
        luuVe(chart,maRef.current,khungRef.current,vatRef.current);
        setDemNet(demVe(maRef.current,khungRef.current));
        setCongCu('');
        return false;
      },
      onRemoved:()=>{
        luuVe(chart,maRef.current,khungRef.current,vatRef.current);
        setDemNet(demVe(maRef.current,khungRef.current));
        chonRef.current=null; setDangChon(null);
        return false;
      },
      onSelected:(e)=>{ chonRef.current=e?.overlay?.id||null; setDangChon(chonRef.current); return false; },
      onDeselected:()=>{ chonRef.current=null; setDangChon(null); return false; },
    });
  },[]);

  const xoaNetDangChon=useCallback(()=>{
    const chart=chartRef.current; if(!chart||!chonRef.current) return;
    chart.removeOverlay({id:chonRef.current});
    chonRef.current=null; setDangChon(null);
    luuVe(chart,maRef.current,khungRef.current,vatRef.current);
    setDemNet(demVe(maRef.current,khungRef.current));
  },[]);

  const xoaTatCaNet=useCallback(()=>{
    const chart=chartRef.current; if(!chart) return;
    if(!window.confirm('Xoá toàn bộ đường xu hướng và đường ngang của mã này?')) return;
    xoaHet(chart,maRef.current);
    chonRef.current=null; setDangChon(null); setCongCu('');
    setDemNet(demVe(maRef.current,khungRef.current));
  },[]);

  // Phím Delete/Backspace xoá nét đang chọn — thói quen quen thuộc khi vẽ
  useEffect(()=>{
    const onKey=(e)=>{
      if((e.key!=='Delete'&&e.key!=='Backspace')||!chonRef.current) return;
      const el=document.activeElement;
      if(el&&/^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName)) return;  // đang gõ thì thôi
      e.preventDefault(); xoaNetDangChon();
    };
    window.addEventListener('keydown',onKey);
    return()=>window.removeEventListener('keydown',onKey);
  },[xoaNetDangChon]);

  // ── Giá hiện tại + trạng thái phiên; làm mới 30 s trong giờ giao dịch ──
  useEffect(()=>{
    let dung=false;
    const doc=async()=>{
      setPhien(trangThaiPhien());
      try{const q=await layGiaHienTai(ma); if(!dung) setGia(q);}catch{ /* im lặng, không chặn biểu đồ */ }
    };
    doc();
    const id=setInterval(()=>{ if(trangThaiPhien().mo) doc(); else setPhien(trangThaiPhien()); },30000);
    return()=>{dung=true;clearInterval(id);};
  },[ma]);

  // Ném lúc render để ranh giới chunk của KhungTab hiện nút tải lại (sau mọi hook)
  if(loiNap) throw loiNap;

  const hang=marketData[0]||null;
  const mauTD=gia?.thayDoi>0?'#16a34a':gia?.thayDoi<0?'#dc2626':'#64748b';
  const nut=(on)=>({fontSize:'.68rem',fontWeight:700,padding:'4px 9px',borderRadius:5,cursor:'pointer',
    border:`1px solid ${on?'#0891b2':border2}`,background:on?'#0891b2':'#fff',color:on?'#fff':'#475569'});

  return (
    <div className="scrollbox tab-page" style={{flex:1,padding:'18px',overflowY:'auto',background:bg1}}>
      <div style={{maxWidth:'1300px',margin:'0 auto'}}>

        <div style={{display:'flex',justifyContent:'space-between',alignItems:'flex-start',
                     marginBottom:12,flexWrap:'wrap',gap:8}}>
          <div>
            <h2 style={{fontWeight:900,fontSize:'1.05rem',color:'#0f172a'}}>📊 Biểu đồ Kỹ thuật — Nhôm SHFE</h2>
            <p style={{fontSize:'.72rem',color:'#475569',fontWeight:600,marginTop:2}}>
              Nến OHLC sàn Thượng Hải · kéo ngang &amp; lăn chuột để phóng to. Dùng để <b>đọc xu hướng</b>;
              giá tuyệt đối tính giá vốn vẫn lấy ở tab 📈 Thị trường (SMM giao ngay).
            </p>
          </div>
          <div style={{display:'flex',gap:6,alignItems:'center'}}>
            <span style={{fontSize:'.66rem',fontWeight:700,padding:'3px 9px',borderRadius:99,
                          border:`1px solid ${phien.mo?'#16a34a':border2}`,
                          background:phien.mo?'#f0fdf4':'#fff',color:phien.mo?'#16a34a':'#64748b'}}>
              {phien.mo?'● ':'○ '}{phien.chu}
            </span>
            <button onClick={lamMoi} style={nut(false)}>↻ Làm mới</button>
            <button onClick={gatToanManHinh} style={nut(toanManHinh)}
                    title="Phóng to cả biểu đồ lẫn thanh công cụ để trình chiếu — vẽ và đổi khung vẫn dùng được (Esc để thoát)">
              {toanManHinh?'🗗 Thoát toàn màn hình':'⛶ Toàn màn hình'}
            </button>
          </div>
        </div>

        {/* ── VÙNG TOÀN MÀN HÌNH: từ thanh chọn mã tới hết khung vẽ ── */}
        <div ref={manHinhRef} style={toanManHinh
          ?{background:bg1,padding:'14px',overflowY:'auto',height:'100%'}
          :undefined}>

        {/* Chọn mã + khung thời gian */}
        <div style={{display:'flex',gap:8,flexWrap:'wrap',alignItems:'center',marginBottom:10,
                     background:bg2,border:`1px solid ${border2}`,borderRadius:8,padding:'8px 10px'}}>
          <select value={ma} onChange={e=>setMa(e.target.value)}
                  style={{fontSize:'.72rem',fontWeight:700,padding:'4px 8px',borderRadius:5,border:`1px solid ${border2}`}}>
            {MA_NHOM.map(m=><option key={m.ma} value={m.ma}>{m.ten} ({m.ma})</option>)}
          </select>
          <div style={{display:'flex',gap:4,flexWrap:'wrap'}}>
            {KHUNG_TG.filter(k=>!k.an).map(k=>(
              <button key={k.k} onClick={()=>setKhungK(k.k)} style={nut(khungK===k.k)}>{k.l}</button>
            ))}
          </div>
          <div style={{flex:1}}/>
          <span style={{fontSize:'.64rem',color:'#94a3b8',fontWeight:600}}>
            {dangTai?'đang tải…':soNen?`${soNen.toLocaleString('vi-VN')} phiên · ${NHAN_NGUON[nguon]||nguon}`:''}
          </span>
        </div>

        {/* Đường SMM giao ngay */}
        <div style={{display:'flex',gap:10,flexWrap:'wrap',alignItems:'center',marginBottom:10,
                     background:bg2,border:`1px solid ${border2}`,borderRadius:8,padding:'8px 10px'}}>
          <label style={{display:'flex',alignItems:'center',gap:5,fontSize:'.7rem',fontWeight:800,cursor:'pointer'}}
                 title="Vẽ đè giá giao ngay SMM lên nến SHFE để nhìn ra basis">
            <input type="checkbox" checked={hienSMM} onChange={e=>setHienSMM(e.target.checked)}/>
            <span style={{color:'#ea580c'}}>━</span> Đường SMM giao ngay
          </label>
          <span style={{width:1,height:18,background:border2}}/>
          <label style={{display:'flex',alignItems:'center',gap:5,fontSize:'.7rem',fontWeight:800,cursor:'pointer'}}
                 title="SHFE và SMM đều là giá gồm VAT 13% Trung Quốc. Bóc ra để đọc theo mặt bằng không thuế.">
            <input type="checkbox" checked={bocVat} onChange={e=>setBocVat(e.target.checked)}/>
            Bóc VAT 13%
          </label>
          <div style={{flex:1}}/>
          <span style={{fontSize:'.64rem',color:'#94a3b8',fontWeight:600}}>
            {vung?`SMM có số liệu ${vung.tu} → ${vung.den} (${vung.soNgay} ngày)`:'Chưa có số liệu SMM'}
            {' · '}{bocVat?'trục: CNY/tấn đã bóc VAT':'trục: CNY/tấn gồm VAT'}
          </span>
        </div>

        {/* Thanh công cụ vẽ */}
        <div style={{display:'flex',gap:8,flexWrap:'wrap',alignItems:'center',marginBottom:10,
                     background:bg2,border:`1px solid ${border2}`,borderRadius:8,padding:'8px 10px'}}>
          <span style={{fontSize:'.66rem',fontWeight:900,color:'#64748b'}}>VẼ</span>
          <div style={{display:'flex',gap:4,flexWrap:'wrap'}}>
            {CONG_CU.map(t=>(
              <button key={t.k} onClick={()=>chonCongCu(t)} title={t.mota} style={nut(congCu===t.k)}>{t.l}</button>
            ))}
          </div>
          <span style={{width:1,height:18,background:border2}}/>
          <button onClick={xoaNetDangChon} disabled={!dangChon} title="Hoặc bấm phím Delete"
            style={{...nut(false),opacity:dangChon?1:.4,cursor:dangChon?'pointer':'not-allowed'}}>
            ✕ Xoá nét đang chọn
          </button>
          <button onClick={xoaTatCaNet} disabled={!demNet.tong}
            style={{...nut(false),opacity:demNet.tong?1:.4,cursor:demNet.tong?'pointer':'not-allowed'}}>
            🗑 Xoá hết
          </button>
          <div style={{flex:1}}/>
          <span style={{fontSize:'.64rem',color:'#94a3b8',fontWeight:600}}>
            {congCu
              ? (CONG_CU.find(t=>t.k===congCu)?.mota||'')
              : `${demNet.xuHuong} nét khung này · ${demNet.ngang} đường ngang`}
          </span>
        </div>

        {/* Nhóm CHỈ BÁO — ngay dưới công cụ vẽ. Hàng riêng để thanh VẼ trên desktop
            không bị đẩy xuống 2 dòng; trên điện thoại tự xuống dòng như các hàng khác. */}
        <div style={{display:'flex',gap:8,flexWrap:'wrap',alignItems:'center',marginBottom:10,
                     background:bg2,border:`1px solid ${border2}`,borderRadius:8,padding:'8px 10px'}}>
          <span style={{fontSize:'.66rem',fontWeight:900,color:'#64748b'}}>CHỈ BÁO</span>
          <div style={{display:'flex',gap:4,flexWrap:'wrap',alignItems:'center'}}>
            <button onClick={()=>doiChiBao({ma:!chiBao.ma})} style={nut(chiBao.ma)}
                    title="Đường trung bình động (MA) vẽ đè lên nến">MA</button>
            <select value={chiBao.boMA} onChange={e=>doiChiBao({boMA:e.target.value,ma:true})}
                    title="Chọn bộ chu kỳ MA (chọn là tự bật MA)"
                    style={{fontSize:'.68rem',fontWeight:700,padding:'3px 6px',borderRadius:5,
                            border:`1px solid ${border2}`,color:'#475569',opacity:chiBao.ma?1:.55}}>
              {BO_MA.map(b=><option key={b.k} value={b.k}>{b.l}</option>)}
            </select>
            <button onClick={()=>doiChiBao({macd:!chiBao.macd})} style={nut(chiBao.macd)}
                    title="MACD (12,26,9) ở ô riêng dưới khối lượng — DIF xanh dương, DEA cam, cột xanh = động lượng tăng / đỏ = giảm">MACD</button>
            <button onClick={()=>doiChiBao({ichimoku:!chiBao.ichimoku})} style={nut(chiBao.ichimoku)}
                    title="Mây Ichimoku (9,26,52) — mây vẽ vượt 26 phiên ra tương lai">☁ Ichimoku</button>
          </div>
          <div style={{flex:1}}/>
          <span style={{fontSize:'.64rem',color:'#94a3b8',fontWeight:600}}>
            {chiBao.ichimoku
              ? 'Mây xanh = xu hướng tăng · giá nằm trên mây = tích cực'
              : 'Bật/tắt và bộ MA được nhớ trên máy anh'}
          </span>
        </div>

        {/* Giá khớp mới nhất từ sàn — phải TỰ GIẢI THÍCH: người dùng từng hỏi
            "mấy con số này là gì", và giá từng hiện GỒM VAT trong khi trục nến
            bên dưới đang BÓC VAT — hai số vênh nhau ngay trên một màn hình.
            Nay: có nhãn, có chú thích từng số, và nhân cùng heSoVat với nến
            để cả trang chỉ có MỘT mặt bằng giá. KL đổi thêm ra tấn vì phòng
            mua hàng tư duy bằng tấn, không bằng lô. */}
        {gia&&(()=>{
          const f=heSoVat, qd=(v)=>v!=null?Math.round(v*f).toLocaleString('vi-VN'):'—';
          return (
          <div style={{marginBottom:10,background:bg2,border:`1px solid ${border2}`,
                       borderRadius:8,padding:'8px 12px'}}>
            <div style={{fontSize:'.62rem',fontWeight:900,color:'#64748b',letterSpacing:.3,marginBottom:3}}>
              GIÁ KHỚP MỚI NHẤT — SÀN SHFE ({mInfo.ten})
              <span style={{fontWeight:600}}> · {bocVat?'đã bóc VAT 13%':'gồm VAT'} · tự cập nhật 30 giây/lần trong giờ giao dịch</span>
            </div>
            <div style={{display:'flex',gap:14,flexWrap:'wrap',alignItems:'baseline'}}>
              <span style={{fontSize:'1.25rem',fontWeight:900,color:mauTD}} className="mono"
                    title="Giá khớp lệnh gần nhất trên sàn">{qd(gia.gia)}</span>
              <span style={{fontSize:'.7rem',color:'#64748b',fontWeight:700}}>CNY/tấn</span>
              <span style={{fontSize:'.78rem',fontWeight:800,color:mauTD}} className="mono"
                    title="Chênh lệch so với giá tham chiếu hôm trước">
                {gia.thayDoi>0?'▲ +':gia.thayDoi<0?'▼ ':''}{gia.thayDoi!=null?Math.round(gia.thayDoi*f).toLocaleString('vi-VN'):'—'}
                {gia.phanTram!=null?` (${gia.phanTram>0?'+':''}${gia.phanTram.toFixed(2)}%)`:''}
                <span style={{fontWeight:600,color:'#94a3b8'}}> so với hôm trước</span>
              </span>
              <div style={{flex:1}}/>
              <span style={{fontSize:'.7rem',fontWeight:700,color:'#475569'}} className="mono">
                Hôm nay: mở {qd(gia.mo)} · cao {qd(gia.cao)} · thấp {qd(gia.thap)}
                {gia.kl!=null&&<> · khớp {gia.kl.toLocaleString('vi-VN')} lô ≈ {(gia.kl*mInfo.lo).toLocaleString('vi-VN')} tấn</>}
              </span>
            </div>
          </div>
          );
        })()}

        {(canhBao||loi)&&(
          <div style={{display:'flex',alignItems:'center',gap:8,marginBottom:10,fontSize:'.68rem',
                       color:'#94a3b8',fontWeight:600}}>
            <span>{loi?'○':'●'}</span>
            <span>{loi||canhBao}</span>
            {loi&&<button onClick={lamMoi} style={{...nut(false),padding:'2px 8px'}}>↻ Thử lại</button>}
          </div>
        )}

        {/* Khung vẽ KLineChart */}
        <div style={{position:'relative',background:'#fff',border:`1px solid ${border2}`,borderRadius:8}}>
          {/* +120px khi bật MACD để ô nến không bị bóp; toàn màn hình trừ thêm hàng CHỈ BÁO */}
          <div ref={boxRef} style={{width:'100%',height:toanManHinh?'calc(100vh - 294px)':480+(chiBao.macd?120:0)}}/>
          {hienSMM&&!khungHoTro&&(
            <div style={{position:'absolute',left:12,bottom:10,zIndex:2,pointerEvents:'none',
                         background:'rgba(255,255,255,.86)',border:`1px solid ${border2}`,borderRadius:5,
                         padding:'4px 9px',fontSize:'.64rem',fontWeight:600,color:'#94a3b8'}}>
              Đường SMM đã ẩn trên khung thời gian nhỏ (SMM là số liệu theo ngày)
            </div>
          )}
          {dangTai&&(
            <div style={{position:'absolute',inset:0,display:'flex',alignItems:'center',
                         justifyContent:'center',background:'rgba(255,255,255,.65)',
                         fontSize:'.75rem',fontWeight:700,color:'#64748b'}}>Đang tải dữ liệu…</div>
          )}
        </div>

        </div>{/* hết vùng toàn màn hình */}

        <div style={{fontSize:'.64rem',color:'#94a3b8',fontWeight:600,marginTop:6,lineHeight:1.6}}>
          Nến 15 phút / 1 giờ: 5 ngày giao dịch gần nhất dựng từ <b>luồng 1 phút EastMoney</b> (khớp nến
          chính thức của 东方财富期货 — đối chiếu 17/11); phần cũ hơn lấy từ <b>Sina Finance</b> qua proxy
          Apps Script, có thể lệch nhẹ (EastMoney không cấp lịch sử trong ngày sâu hơn).
          {' '}Các khung còn lại: EastMoney (cùng nguồn phần mềm 东方财富期货) · trục thời gian theo <b>giờ sàn Thượng Hải</b>
          (giờ VN = trừ 1 tiếng; phiên đêm 21:00–01:00 giờ sàn = 20:00–00:00 giờ ta) ·
          quy ước màu <b style={{color:'#16a34a'}}>xanh = tăng</b> / <b style={{color:'#dc2626'}}>đỏ = giảm</b> (ngược app Trung Quốc) ·
          1 lô {mInfo.lo} tấn. Đường <b style={{color:'#ea580c'}}>SMM</b> là giá nhôm giao ngay Trung Quốc —
          khoảng hở giữa nó và nến SHFE chính là <b>basis</b>. Nét vẽ lưu trên máy anh: <b>đường ngang</b> dùng chung mọi khung
          thời gian (mức kháng cự 24.000 nhìn ở khung nào cũng là 24.000), còn <b>đường xu hướng</b>
          chỉ hiện đúng khung đã vẽ. Chọn một nét rồi bấm <b>Delete</b> để xoá.
          {' '}Chỉ báo: <b>mây Ichimoku</b> <b style={{color:'#16a34a'}}>xanh</b> = xu hướng tăng, giá nằm trên mây = tích cực
          (mây vẽ trước 26 phiên); <b>quạt Gann</b> — tia <b>1×1</b> là đường 45° chuẩn (1 đơn vị giá / 1 đơn vị thời gian).
        </div>

        {/* Tham chiếu chéo với sheet MARKET_PRICES */}
        {hang&&(
          <div style={{marginTop:12,background:bg2,border:`1px solid ${border2}`,borderRadius:8,padding:'10px 12px'}}>
            <div style={{fontSize:'.66rem',fontWeight:900,color:'#64748b',marginBottom:5}}>
              ĐỐI CHIẾU NGÀY {hang.date} <span style={{fontWeight:600}}>(nguồn: sheet MARKET_PRICES)</span>
            </div>
            <div style={{display:'flex',gap:16,flexWrap:'wrap',fontSize:'.75rem',fontWeight:800}}>
              <span>SMM A00 giao ngay: <b className="mono">{hang.smm_cny??'—'} ¥/t</b></span>
              <span>SHFE: <b className="mono">{hang.shfe_cny??'—'} ¥/t</b></span>
              <span>LME: <b className="mono">{hang.lme_usd??'—'} $/t</b></span>
              {hang.smm_cny&&hang.shfe_cny&&(
                <span style={{color:'#0891b2'}}>Basis (SMM−SHFE):{' '}
                  <b className="mono">{(parseFloat(hang.smm_cny)-parseFloat(hang.shfe_cny)).toLocaleString('vi-VN')} ¥/t</b>
                </span>
              )}
            </div>
            {(()=>{
              // Sheet lấp ô trống bằng giá cũ → ghi ngày thật của từng giá
              const bayGio=Date.now();
              const ds=[
                ['SMM','smm',ngayGiaSMM(hang,locPhienSMM([...marketData].reverse()))],
                ['SHFE','shfe',hang.shfe_date],
                ['LME','lme',hang.lme_date],
              ].map(([l,loai,ngay])=>({l,...doCuGia(loai,ngay,bayGio)})).filter(x=>!x.khongRo);
              return ds.length>0&&(
                <div style={{fontSize:'.62rem',fontWeight:700,color:'#94a3b8',marginTop:4}}>
                  Ngày của giá: {ds.map((x,i)=>(
                    <span key={x.l} style={x.cu?{color:'#d97706'}:undefined}>{i?' · ':''}{x.l} {nhanNgay(x.ngay)}{x.cu?` (cũ ${x.soPhien} phiên)`:''}</span>
                  ))}
                </div>
              );
            })()}
          </div>
        )}

      </div>

      {/* Toast góc phải dưới — báo nhẹ, tự tắt, không đẩy layout */}
      {toasts.length>0&&(
        <div className="toast-stack" style={{position:'fixed',right:16,bottom:16,zIndex:60,display:'flex',
                     flexDirection:'column',gap:8,maxWidth:'min(380px,90vw)'}}>
          {toasts.map(t=>{
            const m=t.kieu==='loi'?{vien:'#fca5a5',nen:'#fef2f2',chu:'#991b1b',bieu:'✕'}
                   :t.kieu==='nhac'?{vien:'#fcd34d',nen:'#fffbeb',chu:'#92400e',bieu:'⚠'}
                   :{vien:'#bae6fd',nen:'#f0f9ff',chu:'#075985',bieu:'ℹ'};
            return (
              <div key={t.id} onClick={()=>dongToast(t.id)} title="Bấm để đóng"
                   style={{display:'flex',gap:8,alignItems:'flex-start',cursor:'pointer',
                           background:m.nen,border:`1px solid ${m.vien}`,borderRadius:8,
                           padding:'9px 12px',fontSize:'.7rem',fontWeight:600,color:m.chu,
                           boxShadow:'0 4px 14px rgba(15,23,42,.12)'}}>
                <span style={{flexShrink:0}}>{m.bieu}</span>
                <span style={{lineHeight:1.45}}>{t.chu}</span>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
