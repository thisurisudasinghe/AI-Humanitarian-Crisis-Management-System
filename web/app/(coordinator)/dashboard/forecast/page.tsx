"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { api, errorMessage } from "../../../../lib/api";

type Item = {category:string; historicalRequests:number; averageDailyRequests:number; predictedRequests:number};
type Forecast = {generatedAtUtc:string; method:string; categories:Item[]};
export default function ForecastPage() {
 const [data,setData]=useState<Forecast|null>(null);
 const [error,setError]=useState("");
 const [loading,setLoading]=useState(true);
 const [history,setHistory]=useState(30);
 const [days,setDays]=useState(7);
 useEffect(()=>{let active=true;setLoading(true);setError("");
 api<Forecast>(`/reports/demand-forecast?historyDays=${history}&forecastDays=${days}`)
 .then(x=>{if(active)setData(x)}).catch(e=>{if(active){setData(null);setError(errorMessage(e))}})
 .finally(()=>{if(active)setLoading(false)});
 return ()=>{active=false};},[history,days]);
 return <main><p><Link href="/dashboard">← Dashboard</Link></p><h1>Demand forecasting</h1>
 <p>Historical-average estimate for planning only; no allocations are automated.</p>
 <label>History days <select value={history} onChange={e=>setHistory(Number(e.target.value))}><option value={7}>7</option><option value={30}>30</option><option value={90}>90</option></select></label>{" "}
 <label>Forecast days <select value={days} onChange={e=>setDays(Number(e.target.value))}><option value={7}>7</option><option value={14}>14</option><option value={30}>30</option></select></label>
 {loading&&<p role="status">Loading…</p>}{error&&<p role="alert">{error}</p>}
 {data&&!loading&&<section className="panel"><p>Method: {data.method} · Generated {new Date(data.generatedAtUtc).toLocaleString()}</p>
 <table><thead><tr><th>Category</th><th>Historical</th><th>Daily average</th><th>Predicted</th></tr></thead>
 <tbody>{data.categories.map(x=><tr key={x.category}><td>{x.category}</td><td>{x.historicalRequests}</td><td>{x.averageDailyRequests.toFixed(2)}</td><td>{x.predictedRequests}</td></tr>)}</tbody></table></section>}
 </main>;
}
