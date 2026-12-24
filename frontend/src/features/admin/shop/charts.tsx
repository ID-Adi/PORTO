import { useEffect, useRef, useState } from "react";
import { box, currency, heading, muted, table } from "./common";

/** Slot kategorikal sudah divalidasi untuk buta warna. Kontras slot 2 dan 3 dibantu legenda serta tabel. */
const colors = ["#257de0","#f47230","#00b894"];
const short = (n: number) => { const size = Math.abs(n); return (size>=1e9 ? (n/1e9).toLocaleString("id-ID",{maximumFractionDigits:1})+" M" : size>=1e6 ? (n/1e6).toLocaleString("id-ID",{maximumFractionDigits:1})+" jt"
  : size>=1e3 ? (n/1e3).toLocaleString("id-ID",{maximumFractionDigits:1})+" rb" : n.toLocaleString("id-ID",{maximumFractionDigits:2})); };
function scale(low: number, high: number) {
  const span = high-low || 1, power = 10**Math.floor(Math.log10(span/4));
  const step = [1,2,5,10].map(m=>m*power).find(s=>span/s<=5)!;
  const from = Math.floor(low/step)*step, to = Math.ceil(high/step)*step || step;
  return Array.from({length:Math.round((to-from)/step)+1},(_,i)=>from+i*step);
}
type Point = { label:string; values:(string|null)[] };

/** Grafik waktu dengan satu sumbu. Angka tooltip dan tabel memakai string asli, bukan hasil pembulatan gambar. */
export function TimeChart({title,note,series,points,kind="line",format=currency,empty="Belum ada data pada periode ini."}:{
  title:string;note?:string;series:string[];points:Point[];kind?:"line"|"bar";format?:(n:string|null)=>string;empty?:string;
}) {
  const frame = useRef<HTMLDivElement>(null);
  const [width,resize] = useState(0);
  const [active,select] = useState<number|null>(null);
  useEffect(()=>{
    const watch = new ResizeObserver(([e])=>resize(e.contentRect.width));
    watch.observe(frame.current!);
    return ()=>watch.disconnect();
  },[]);
  const height = 200, left = 48, top = 10, bottom = 24;
  const numbers = points.flatMap(p=>p.values.flatMap(v=>v==null?[]:[Number(v)]));
  const has = numbers.some(n=>n!==0);
  const ticks = scale(Math.min(0,...numbers),Math.max(0,...numbers));
  const min = ticks[0], max = ticks[ticks.length-1];
  const y = (n: number) => top+(max-n)/(max-min)*(height-top-bottom);
  const inner = Math.max(1,width-left-8), slot = inner/Math.max(1,points.length);
  const x = (i: number) => left+slot*(i+.5);
  const shown = active!==null && active<points.length ? active : null;
  const at = shown===null ? null : points[shown];
  const every = Math.max(1,Math.ceil(points.length/Math.max(2,Math.floor(inner/88))));
  const move = (clientX: number) => { const r = frame.current!.getBoundingClientRect(); select(Math.max(0,Math.min(points.length-1,Math.floor((clientX-r.left-left)/slot)))); };
  return <section className={box}>
    <header className="flex flex-wrap items-start justify-between gap-2"><div><h3 className={heading}>{title}</h3>{note && <p className={muted}>{note}</p>}</div>
      {series.length>1 && <ul className="flex flex-wrap gap-3">{series.map((s,i)=><li key={s} className={muted+" flex items-center gap-1.5"}><span className="h-0.5 w-4" style={{background:colors[i]}}/>{s}</li>)}</ul>}</header>
    <div ref={frame} className="relative mt-3 focus-visible:outline-2 focus-visible:outline-(--primary)" style={{height}} role="group" tabIndex={has?0:-1} aria-label={title+". Gunakan panah kiri dan kanan untuk membaca nilai."}
      onPointerMove={e=>has && move(e.clientX)} onPointerDown={e=>has && move(e.clientX)} onPointerLeave={()=>select(null)} onBlur={()=>select(null)}
      onKeyDown={e=>{ const by = {ArrowRight:1,ArrowLeft:-1}[e.key]; if (!by || !has) return; e.preventDefault(); select(Math.max(0,Math.min(points.length-1,shown===null?(by>0?0:points.length-1):shown+by))); }}>
      {width>0 && has && <svg className="absolute inset-0 max-w-full" width={width} height={height} aria-hidden>
        {ticks.map(t=><g key={t}><line x1={left} x2={width-8} y1={y(t)} y2={y(t)} stroke="var(--border)" strokeWidth={1}/>
          <text x={left-8} y={y(t)+4} textAnchor="end" fontSize={11} fill="var(--muted-foreground)">{short(t)}</text></g>)}
        {points.map((p,i)=>i%every===0 && <text key={i} x={x(i)} y={height-6} textAnchor="middle" fontSize={11} fill="var(--muted-foreground)">{p.label}</text>)}
        {shown!==null && kind==="line" && <line x1={x(shown)} x2={x(shown)} y1={top} y2={height-bottom} stroke="var(--muted-foreground)" strokeWidth={1}/>}
        {kind==="bar" ? points.map((p,i)=>{
          const n = Number(p.values[0] ?? 0); if (!n) return null;
          const w = Math.max(1,Math.min(24,slot-2)), a = y(0), b = y(n), r = Math.min(4,w/2,Math.abs(a-b)), s = n>0?1:-1, l = x(i)-w/2;
          return <path key={i} fill={colors[0]} opacity={shown===null||shown===i?1:.45} d={`M${l},${a}V${b+s*r}Q${l},${b} ${l+r},${b}H${l+w-r}Q${l+w},${b} ${l+w},${b+s*r}V${a}Z`}/>;
        }) : series.map((s,k)=>{
          let open = false;
          const d = points.map((p,i)=>{ const v = p.values[k]; if (v==null) return ""; const c = (open?"L":"M")+x(i)+","+y(Number(v)); open = true; return c; }).join("");
          return <g key={s}><path d={d} fill="none" stroke={colors[k]} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round"/>
            {points.map((p,i)=>p.values[k]!=null && (i===shown || points.length===1) && <circle key={i} cx={x(i)} cy={y(Number(p.values[k]))} r={4} fill={colors[k]} stroke="var(--card)" strokeWidth={2}/>)}</g>;
        })}
      </svg>}
      {!has && <p className={muted+" absolute inset-0 grid place-items-center text-center"}>{empty}</p>}
      {at && <div className="pointer-events-none absolute top-0 z-10 min-w-36 rounded-lg border border-(--border) bg-(--card) px-3 py-2 text-xs shadow-md" role="status"
        style={x(shown!)>width/2?{right:width-x(shown!)+10}:{left:x(shown!)+10}}><p className={muted}>{at.label}</p>
        {series.map((s,k)=><p key={s} className="mt-1 flex items-center gap-2"><span className="h-0.5 w-3 shrink-0" style={{background:colors[k]}}/><b className="tabular-nums">{format(at.values[k])}</b><span className={muted}>{s}</span></p>)}</div>}
    </div>
    {has && <details className="mt-2"><summary className={muted+" cursor-pointer"}>Lihat tabel</summary><div className="mt-2 max-h-60 overflow-auto"><table className={table}>
      <thead><tr><th>Periode</th>{series.map(s=><th key={s}>{s}</th>)}</tr></thead><tbody>{points.map((p,i)=><tr key={i}><td>{p.label}</td>{p.values.map((v,k)=><td key={k}>{format(v)}</td>)}</tr>)}</tbody></table></div></details>}
  </section>;
}

/** Peringkat magnitudo. Setiap nilai tertulis, sehingga tidak perlu tabel terpisah. */
export function RankChart({title,note,rows,limit=8}:{title:string;note?:string;rows:{label:string;value:string;detail?:string}[];limit?:number}) {
  const max = Math.max(1,...rows.map(r=>Math.abs(Number(r.value))));
  return <section className={box}><h3 className={heading}>{title}</h3>{note && <p className={muted}>{note}</p>}
    {!rows.length ? <p className={muted+" grid h-28 place-items-center"}>Belum ada data pada periode ini.</p> : <ul className="mt-4 grid gap-3">{rows.slice(0,limit).map(r=><li key={r.label} title={r.detail}>
      <div className="mb-1 flex justify-between gap-3"><span className="min-w-0 truncate">{r.label}{r.detail && <span className={muted}> · {r.detail}</span>}</span><span className="shrink-0 font-medium tabular-nums">{currency(r.value)}</span></div>
      <div className="h-2"><div className="h-full rounded-r-sm" style={{width:Math.max(.5,Math.abs(Number(r.value))/max*100)+"%",background:colors[0]}}/></div></li>)}</ul>}
    {rows.length>limit && <p className={muted+" mt-3"}>{limit} teratas dari {rows.length}. Daftar lengkap ada di ekspor.</p>}
  </section>;
}
