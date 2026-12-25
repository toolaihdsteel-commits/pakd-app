import React from 'react';
const {useMemo}=React;
import {fv} from '../lib/core';
import {gopTheoNgay,locPhienSMM,ngayGiaSMM,doCuGia,nhanNgay,tyGiaHien} from '../lib/giathitruong';

// ═══ KHỐI "GIÁ HÔM NAY" CỦA BẢNG GIÁM ĐỐC (R19) — tách khỏi App.jsx để kiểm được ═══
// marketData: mới nhất trước, như App giữ. bayGio: truyền vào khi kiểm.
export const GiaHomNayCEO=({marketData,mo,onDoi,bayGio=Date.now()})=>{
  // Gộp dòng trùng ngày (mới nhất trước) + đánh dấu phiên SMM thật
  const ceoGia=useMemo(()=>{
    const ds=gopTheoNgay([...marketData].reverse());
    const phienDS=locPhienSMM(ds);
    return {rows:ds.reverse(),phien:new Set(phienDS),ngaySMM:r=>ngayGiaSMM(r,phienDS)};
  },[marketData]);
  if(!ceoGia.rows[0]) return null;
  return (
  <div style={{background:'#fff',borderRadius:12,padding:'13px 15px',marginBottom:10}}>
    <div onClick={onDoi} style={{fontSize:'.66rem',fontWeight:900,color:'#64748b',marginBottom:5,cursor:'pointer',display:'flex',justifyContent:'space-between'}}><span>📈 GIÁ NHÔM {ceoGia.rows[0].date}</span><span style={{color:'#2563eb'}}>{mo?'▲ thu gọn':'▼ 7 ngày'}</span></div>
    <div style={{display:'flex',gap:14,flexWrap:'wrap',fontSize:'.78rem',fontWeight:800}}>
      <span>SMM A00: <b className="mono">{fv(ceoGia.rows[0].smm_cny)} ¥/t</b>{(()=>{const g=doCuGia('smm',ceoGia.ngaySMM(ceoGia.rows[0]),bayGio);return g.cu?<span style={{color:'#d97706',fontSize:'.64rem'}}> (ngày {nhanNgay(g.ngay)})</span>:null;})()}{(()=>{const m=ceoGia.phien.has(ceoGia.rows[0])&&parseFloat(ceoGia.rows[0].smm_move);return m?<b style={{color:m>0?'#dc2626':'#16a34a',fontSize:'.68rem'}}> {m>0?'▲+':'▼'}{fv(m)}</b>:null;})()}</span>
      <span>LME{ceoGia.rows[0].lme_date?` (${nhanNgay(ceoGia.rows[0].lme_date)})`:''}: <b className="mono">{fv(ceoGia.rows[0].lme_usd)} $/t</b></span>
      {(()=>{const h=tyGiaHien(ceoGia.rows[0],'usd');return <span title={h.nguon==='vcb'?'Vietcombank chuyển khoản':h.nguon==='tt'?'tỷ giá giữa thị trường':undefined}>USD: <b className="mono">{fv(h.v??'')}</b></span>;})()}
    </div>
    {mo&&(
      <table style={{width:'100%',marginTop:7,borderTop:'1px dashed #e2e8f0',paddingTop:6,fontSize:'.66rem',fontWeight:700,borderCollapse:'collapse'}}>
        <thead><tr style={{color:'#94a3b8',textAlign:'right'}}><td style={{textAlign:'left'}}>Ngày</td><td>SMM ¥/t</td><td>±</td><td>LME $/t</td></tr></thead>
        <tbody>{ceoGia.rows.slice(0,7).map((r,i)=>{const coPhien=ceoGia.phien.has(r);const m=coPhien?(parseFloat(r.smm_move)||0):0;const nSMM=coPhien?'':nhanNgay(ceoGia.ngaySMM(r));return (
          <tr key={i} style={{borderTop:'1px solid #f1f5f9',textAlign:'right'}}>
            <td style={{textAlign:'left',padding:'2px 0'}}>{String(r.date).slice(5)}</td>
            <td className="mono" style={coPhien?undefined:{color:'#94a3b8'}} title={nSMM?`giá SMM ngày ${nSMM}`:undefined}>{fv(r.smm_cny)}</td>
            <td className="mono" style={{color:m>0?'#dc2626':m<0?'#16a34a':'#94a3b8'}}>{m>0?'+':''}{m?fv(m):'—'}</td>
            <td className="mono">{fv(r.lme_usd)}</td>
          </tr>);})}</tbody>
      </table>
    )}
  </div>
  );
};
