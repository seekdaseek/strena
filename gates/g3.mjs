const KEY=process.env.COINGECKO_API_KEY; const CG='https://pro-api.coingecko.com/api/v3';
const H={'x-cg-pro-api-key':KEY,accept:'application/json'};
const j=async(p)=>{const r=await fetch(CG+p,{headers:H});const t=await r.text();let d;try{d=JSON.parse(t)}catch{d=t.slice(0,200)};return {s:r.status,d}};
const sh=(o,n=1500)=>JSON.stringify(o).slice(0,n);
let r=await j('/rwas/list'); console.log('list',r.s,Array.isArray(r.d)?r.d.length:sh(r.d,200)); 
const ids=(Array.isArray(r.d)?r.d:r.d.data||[]);
console.log('sample',sh(ids.slice(0,2),300)); 
const want=ids.filter(x=>/apple|nvidia|spy|s-p-500|sp500|s&p/i.test(JSON.stringify(x))).slice(0,12); console.log('match',sh(want,1500));
for(const id of ['apple','nvidia','spy']){
 for(const p of [`/rwas/${id}`,`/rwas/${id}/tickers`,`/rwas/${id}/market_chart?days=3`,`/rwas/${id}/market_data`]){
  const x=await j(p); console.log('\n##',p,x.s); console.log(sh(x.d,p.includes('chart')?500:1800));
 }
}
