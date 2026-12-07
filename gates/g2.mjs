const KEY=process.env.COINGECKO_API_KEY; const CG='https://pro-api.coingecko.com/api/v3';
const H={'x-cg-pro-api-key':KEY,accept:'application/json'};
const SOL='So11111111111111111111111111111111111111112',USDC='EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v';
const M={AAPLx:'XsbEhLAtcf6HdfpFZ5xEMdqW8nfAvcsP5bdudRLJzJp',NVDAx:'Xsc9qvGR1efVDFGLrVsmkzv3qi45LTBjeUKSPmx9qEh',SPYx:'XsoCS1TfEyfFhfvj8EtZ528L3CaKBDBRqRapnBbDF2W'};
const j=async(u,h)=>{const r=await fetch(u,{headers:h});if(!r.ok)throw new Error(r.status+' '+u.slice(0,80));return r.json()};
const px=await j(`${CG}/onchain/simple/networks/solana/token_price/${Object.values(M).join(',')}`,H);
const cg=px.data.attributes.token_prices; console.log('CG onchain prices',cg);
const solp=(await j(`${CG}/simple/price?ids=solana&vs_currencies=usd`,H)).solana.usd; console.log('SOL usd',solp);
console.log('now',new Date().toISOString());
const mult={AAPLx:1.0038023030588032,NVDAx:1.0028200945446666,SPYx:1.007474126658766};
console.log('size,in,stock,outUi,valRaw,lossRaw%,lossScaled%,impact%,hops');
for(const usd of [1,5,20,50])for(const inp of ['SOL','USDC'])for(const [s,m] of Object.entries(M)){
 const amt=inp==='SOL'?Math.round(usd/solp*1e9):usd*1e6;
 try{const q=await j(`https://lite-api.jup.ag/swap/v1/quote?inputMint=${inp==='SOL'?SOL:USDC}&outputMint=${m}&amount=${amt}&slippageBps=100`);
  const out=q.outAmount/1e8; const inUsd=inp==='SOL'?amt/1e9*solp:usd; const p=+cg[m];
  const vRaw=out*p, vSc=out*mult[s]*p;
  console.log([usd,inp,s,out.toFixed(6),vRaw.toFixed(3),((1-vRaw/inUsd)*100).toFixed(2),((1-vSc/inUsd)*100).toFixed(2),(+q.priceImpactPct*100).toFixed(3),q.routePlan.length,q.routePlan.map(r=>r.swapInfo.label).join('>')].join(','));
 }catch(e){console.log(usd,inp,s,'ERR',e.message)}
 await new Promise(r=>setTimeout(r,400));
}
