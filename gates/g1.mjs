const M={AAPLx:'XsbEhLAtcf6HdfpFZ5xEMdqW8nfAvcsP5bdudRLJzJp',NVDAx:'Xsc9qvGR1efVDFGLrVsmkzv3qi45LTBjeUKSPmx9qEh',SPYx:'XsoCS1TfEyfFhfvj8EtZ528L3CaKBDBRqRapnBbDF2W'};
for(const [s,m] of Object.entries(M)){
 const r=await fetch('https://api.mainnet-beta.solana.com',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({jsonrpc:'2.0',id:1,method:'getAccountInfo',params:[m,{encoding:'jsonParsed'}]})}).then(r=>r.json());
 const v=r.result?.value; console.log('==',s,m,'owner',v?.owner,'space',v?.space);
 console.log(JSON.stringify(v?.data?.parsed,null,1));
}
