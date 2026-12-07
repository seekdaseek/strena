const R=async(method,params)=>(await fetch('https://api.mainnet-beta.solana.com',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({jsonrpc:'2.0',id:1,method,params})}).then(r=>r.json()));
const big=await R('getTokenLargestAccounts',['XsbEhLAtcf6HdfpFZ5xEMdqW8nfAvcsP5bdudRLJzJp']);
if(!big.result){console.log('largest err',JSON.stringify(big).slice(0,200));}
const list=big.result?.value||[];
for(const v of list.slice(2,5)){const a=(await R('getAccountInfo',[v.address,{encoding:'jsonParsed'}])).result.value; console.log(v.address.slice(0,6),'space',a.space,a.data.parsed.info.extensions?.map(e=>e.extension).join('+'),a.data.parsed.info.state)}
for(const s of [165,170,171,175,178,179,182,183,200]) console.log(s,(await R('getMinimumBalanceForRentExemption',[s])).result);
