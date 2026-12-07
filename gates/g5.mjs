const rpc=async(method,params)=>(await fetch('https://api.mainnet-beta.solana.com',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({jsonrpc:'2.0',id:1,method,params})}).then(r=>r.json())).result;
const NATX='ASCQRp616JVQKMpynYfcPVdKPext719WUf7CuFcnnatX';
console.log('natX SOL lamports',(await rpc('getBalance',[NATX])).value);
for(const [n,p] of [['spl','TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA'],['t22','TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb']]){
 const r=await rpc('getTokenAccountsByOwner',[NATX,{programId:p},{encoding:'jsonParsed'}]);
 for(const a of r.value) {const i=a.account.data.parsed.info; console.log(n,i.mint,i.tokenAmount.uiAmountString,'rawlen',a.account.space)}
 if(!r.value.length) console.log(n,'no token accounts');
}
const ex=await rpc('getAccountInfo',['XsbEhLAtcf6HdfpFZ5xEMdqW8nfAvcsP5bdudRLJzJp',{encoding:'jsonParsed'}]);
const big=await rpc('getTokenLargestAccounts',['XsbEhLAtcf6HdfpFZ5xEMdqW8nfAvcsP5bdudRLJzJp']);
const acc=await rpc('getAccountInfo',[big.value[3].address,{encoding:'jsonParsed'}]);
const sp=acc.space; console.log('holder token acct space',sp,'exts',acc.data.parsed.info.extensions?.map(e=>e.extension),'state',acc.data.parsed.info.state);
const rent=await rpc('getMinimumBalanceForRentExemption',[sp]); console.log('rent lamports',rent,'USD @60.89',(rent/1e9*60.89).toFixed(3));
console.log('165-byte rent',await rpc('getMinimumBalanceForRentExemption',[165]));
