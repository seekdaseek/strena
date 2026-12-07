const KEY=process.env.COINGECKO_API_KEY; const CG='https://pro-api.coingecko.com/api/v3';
const H={'x-cg-pro-api-key':KEY,accept:'application/json'};
const j=async(p)=>{const r=await fetch(CG+p,{headers:H});const t=await r.text();let d;try{d=JSON.parse(t)}catch{d=t.slice(0,200)};return {s:r.status,d}};
const x=await j('/rwas/apple/market_chart?days=3'); console.log('chart keys',Object.keys(x.d), Object.keys(x.d).map(k=>[k,x.d[k].length]));
for(const k of Object.keys(x.d)){const a=x.d[k]; if(Array.isArray(a)) console.log(k,'last',JSON.stringify(a.slice(-2)), new Date(a.at(-1)[0]).toISOString());}
const x2=await j('/rwas/apple/market_chart?days=7&interval=daily'); console.log('daily',x2.s,JSON.stringify(x2.d).slice(0,300));
for(const p of ['/rwas/markets','/rwas/markets?per_page=3','/rwas/issuers','/rwas/apple/ohlc?days=3','/rwas/apple/historical_chart?days=3','/rwas/apple/history','/simple/price?ids=apple-xstock&vs_currencies=usd&include_last_updated_at=true','/coins/apple-xstock']){const y=await j(p);console.log('\n##',p,y.s,JSON.stringify(y.d).slice(0,700));}
for(const id of ['spy','sp500','spdr-s-p-500-etf-trust','nvidia']){const y=await j('/rwas/'+id);console.log('\n##',id,y.s,JSON.stringify(y.d).slice(0,160));}
const l=await j('/rwas/list'); console.log(JSON.stringify(l.d.filter(r=>/^(spy|spy.*|voo|ivv)$/.test(r.symbol)||/spdr s&p 500|s&p 500 etf trust/i.test(r.name))));
