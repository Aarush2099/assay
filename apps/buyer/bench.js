import * as v from "./verifier-bundle.js"
import {buildCase,verifySignatureSchemaOnlyBaseline} from "./cases.js"
import {fetchIssuerKeys,fetchEvidence,fetchLiveVendorQuote} from "./site-actions.js"
const $=id=>document.getElementById(id)
const esc=s=>String(s).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;')
const encode=s=>new TextEncoder().encode(s)
const hex=b=>Array.from(b,n=>n.toString(16).padStart(2,'0')).join('')
const hash=async b=>v.base64UrlEncode(await v.sha256(b))
const rows=r=>r.checks.map(c=>`<details><summary><b class="${c.status}">${c.status}</b> ${esc(c.id)}</summary>${esc(c.reason)}</details>`).join('')
let events=[]
function waterfall(){
 const duration=Math.max(1,...events.map(e=>e.end))
 const lane=(name,x)=>`<path d="M${x} 0v151" stroke="#d6d0c4"/><text x="${x+14}" y="20">${name}</text>`
 $('waterfall').innerHTML=`<svg viewBox="0 0 1240 151" role="img" aria-label="Browser request timeline">
 ${lane('01   BUYER BROWSER',0)}${lane('02   VENDOR A',200)}${lane('03   VENDOR B',600)}${lane('04   MODEL ROUTER',1000)}
 <path d="M1000 0v151" stroke="#B42318" stroke-dasharray="4 4"/>
 <text x="14" y="56" class="large">${events.length?duration.toFixed(1)+' ms':'Awaiting run'}</text>
 <text x="14" y="83">${events.length} CORS responses</text><text x="14" y="106">Browser elapsed / GET</text>
 <text x="1015" y="59" fill="#B42318">NOT CONTACTED</text><text x="1015" y="83">Verifier path only</text><text x="1015" y="106">Credentials omitted</text>
 ${[200,600].map(x=>events.filter(e=>e.x===x).sort((a,b)=>a.start-b.start).map((e,i)=>`<g transform="translate(${x+14},${45+i*26})"><title>${esc(e.url)}</title><text>${esc(e.name)}</text><path d="M126 -4h143" stroke="#d6d0c4"/><rect x="${126+143*e.start/duration}" y="-9" height="9" width="${Math.max(1,143*(e.end-e.start)/duration)}" fill="${e.status===200?'#146C43':'#B42318'}"/><text x="375" text-anchor="end">${e.status||'ERR'} · ${(e.end-e.start).toFixed(1)} ms</text></g>`).join('')).join('')}
 </svg>`
}
export function trace(origin){
 const start=performance.now()
 events=[]
 waterfall()
 const request=async(url,options)=>{
  const u=new URL(url),item={url,x:u.origin===origin?200:600,start:performance.now()-start,name:u.pathname.includes('well-known')?'Issuer keys':u.pathname.split('/').pop().replace('.json','').slice(0,17)}
  try{
   const res=await fetch(url,options)
   item.status=res.status
   const bytes=new Uint8Array(await res.clone().arrayBuffer())
   item.end=performance.now()-start
   item.text=new TextDecoder().decode(bytes)
   item.digest=await hash(bytes)
   return res
  }finally{
   item.end??=performance.now()-start
   events.push(item)
   waterfall()
  }
 }
 request.events=events
 return request
}
export function fingerprint(r){
 const bytes=v.base64UrlDecode(r.receiptDigestSha256)
 return '<svg width="34" height="34" viewBox="0 0 8 8" aria-label="Receipt fingerprint">'+Array.from({length:64},(_,i)=>bytes[i>>3]&(1<<(i%8))?`<rect x="${i%8}" y="${i>>3}" width="1" height="1"/>`:'').join('')+'</svg>'
}
export function inspect(record,c){
 const claims=[record.quote?.offer?.dietary,record.quote?.offer?.accessibility].filter(Array.isArray).flat()
 return (record.trace??[]).filter(e=>e.url.startsWith(record.expectedOrigin+'/')&&e.url.includes('/evidence/')).map(e=>{
  const expected=claims.find(a=>a?.evidenceUrl?.split?.('#')[0]===e.url.split('#')[0])
  return `<small><a target="_blank" rel="noreferrer" href="${esc(e.url).replaceAll('"','&quot;')}">${esc(e.name)}</a> / HTTP ${e.status||'error'}</small><div class="pair"><div>Expected<br>${esc(expected?.evidenceDigestSha256??'—')}</div><div>Received<br>${esc(e.digest??'—')}</div></div><pre>${esc(e.text??'Unavailable')}</pre>`
 }).join('')||'<p>No evidence response for this run.</p>'
}
function difference(a,b){
 let i=0,j=0
 while(i<a.length&&a[i]===b[i])i++
 while(j<Math.min(a.length,b.length)-i&&a.at(-1-j)===b.at(-1-j))j++
 return esc(b.slice(0,i))+'<mark>'+esc(b.slice(i,b.length-j))+'</mark>'+esc(b.slice(b.length-j))
}
function canonical(q){
 const copy=structuredClone(q)
 delete copy.integrity.signatureBase64Url
 delete copy.integrity.payloadDigestSha256
 return v.canonicalize(copy)
}
async function lab(origin,constraints){
 const {quote}=await fetchLiveVendorQuote(origin)
 const keys=await fetchIssuerKeys(origin)
 const claims=[quote.offer.dietary[0],quote.offer.accessibility[0]]
 const urls=claims.map(c=>c.evidenceUrl.split('#')[0])
 const sources=await Promise.all(urls.map(u=>fetchEvidence(u)))
 if(!keys.keys.length||sources.some(s=>!s.ok))throw Error('Cannot load the public pins or evidence.')
 const names=['Mutate price −$1','Forge dietary claim','Past expiry','Spoof key','Wrong origin','Corrupt one byte','Reset authentic']
 $('experiment').innerHTML=`<div class="tools">${names.map((n,i)=>`<button id="attack${i}">${n}</button>`).join('')}</div>
 <div class="split"><section><label>Signed quote / JSON<textarea spellcheck="false" id="quote"></textarea></label>
 ${sources.map((s,i)=>`<label>Raw evidence / ${i?'Venue':'Menu'}<textarea spellcheck="false" id="source${i}"></textarea></label>`).join('')}</section><section id="reading" aria-live="polite"></section></div>`
 let expired=false,seq=0,timer
 async function verify(){
  const id=++seq
  try{
   const q=JSON.parse($('quote').value)
   const raw=sources.map((_,i)=>$('source'+i).value)
   const start=performance.now()
   const clock=expired?new Date(Date.parse(quote.expiresAt)+1000).toISOString():new Date().toISOString()
   const r=await v.verifyQuote(q,constraints(),{expectedOrigin:origin,nowIso:clock,allowLoopback:true,
    fetchIssuerKeys:async o=>o===origin?keys:{status:404,keys:[]},
    fetchEvidence:async u=>{const text=raw[urls.indexOf(u.split('#')[0])];return text===undefined?{status:404,ok:false}:{status:200,ok:true,text,bytes:encode(text)}}})
   const elapsed=performance.now()-start
   const signed=canonical(quote),current=canonical(q)
   const sig=await v.verifyCanonicalSignature(q,q.integrity.signatureBase64Url,q.issuer.publicKeyJwk)
   const changed=raw.findIndex((t,i)=>t!==sources[i].text)
   const before=changed<0?signed:sources[changed].text,after=changed<0?current:raw[changed]
   const h=hex(v.base64UrlDecode(changed<0?quote.integrity.payloadDigestSha256:claims[changed].evidenceDigestSha256))
   const next=hex(await v.sha256(encode(after)))
   const evidence=await Promise.all(raw.map(async (text,i)=>({name:i?"Venue":"Menu",digest:await hash(encode(text))})))
   if(id!==seq)return
   $('reading').innerHTML=`<div class="line"><span class="stamp" data-verdict="${r.verdict}">${r.verdict}</span>Ed25519 · ${sig.signatureValid?'valid':'invalid'} / Gate locked · sandbox / ${elapsed.toFixed(2)} ms<button class="printLab">Print / Save PDF Certificate</button></div>
   <h3>${changed<0?'Payload':'Evidence'} avalanche</h3><small>Original signed SHA-256 / recomputed</small>
   <pre>${h}\n${[...next].map((x,i)=>x===h[i]?x:'<mark>'+x+'</mark>').join('')}</pre>
   <small>JCS-RFC8785 · ${encode(current).length} bytes ${expired?' / clock +1 s past expiry':''}</small><pre class="stream">${difference(signed,current)}</pre>
   ${changed<0?'':'Raw evidence<pre>'+difference(before,after)+'</pre>'}
   <details><summary>UTF-8 hex / removed and inserted</summary><pre>${difference(hex(encode(after)),hex(encode(before)))}\n${difference(hex(encode(before)),hex(encode(after)))}</pre></details>
   <h3>Checks / ${r.checks.length}</h3>${rows(r)}`
   $("reading").querySelector(".printLab").onclick=()=>certificate(r,origin,clock,evidence,true)
  }catch(e){if(id===seq)$('reading').textContent='Invalid input · Gate locked. '+e.message}
 }
 function reset(i){
  $("reading").textContent="Checking edits…"
  const q=structuredClone(quote)
  expired=i===2
  if(i===0)q.offer.totalPrice.amount--
  if(i===1)q.offer.dietary[0].tag='halal'
  if(i===3)q.issuer.publicKeyJwk.x=(q.issuer.publicKeyJwk.x[0]==='A'?'B':'A')+q.issuer.publicKeyJwk.x.slice(1)
  if(i===4)q.offer.dietary[0].evidenceUrl='https://wrong.invalid/menu'
  $('quote').value=JSON.stringify(q,null,2)
  sources.forEach((s,n)=>$('source'+n).value=i===5&&!n?'['+s.text.slice(1):s.text)
  verify()
 }
 names.forEach((_,i)=>$('attack'+i).onclick=()=>reset(i))
 $('experiment').oninput=()=>{seq++;$("reading").textContent="Checking edits…";clearTimeout(timer);timer=setTimeout(verify,50)}
 reset(6)
}
async function benchmark(){
 const data=await (await fetch('./holdout-30.json')).json()
 const keys=await Promise.all(Array.from({length:4},()=>v.generateEd25519KeyPair()))
 const cases=[]
 const start=performance.now()
 for(const s of data.scenarios){
  const {quote,constraints,context}=await buildCase(s,data.nowIso,...keys,v)
  const t=performance.now()
  const receipt=await v.verifyQuote(quote,constraints,context)
  const ms=performance.now()-t
  const baseline=await verifySignatureSchemaOnlyBaseline(quote,constraints,v)
  cases.push({...s,receipt,assay:receipt.verdict,baseline,ms})
 }
 function score(key){
  const negatives=cases.filter(c=>c.label!=='VERIFIED')
  return cases.filter(c=>c[key]===c.label).length+'/'+cases.length+' correct · '+negatives.filter(c=>c[key]==='VERIFIED').length+'/'+negatives.length+' false accepts'
 }
 const times=cases.map(c=>c.ms).sort((a,b)=>a-b)
 $('results').innerHTML=`<div class="tools"><strong>Assay / ${score('assay')}</strong><strong class="FAIL">Signature + schema + budget / ${score('baseline')}</strong>
 <span>Replay ${(performance.now()-start).toFixed(1)} ms · Assay p50 / p95 ${times[14].toFixed(2)} / ${times[28].toFixed(2)} ms</span></div>
 <div class="split"><section><div id="filters"></div><div class="audit"><b>Case</b><b>Expected</b><b>Assay</b><b>Baseline</b></div><div id="list"></div></section><section id="report"></section></div>`
 function select(c){
  for(const b of $('list').children)b.setAttribute('aria-pressed',b.id===c.id)
  $('report').innerHTML=`<small>${esc(c.id)} / ${c.ms.toFixed(2)} ms</small><h2>${esc(c.description)}</h2><p>Baseline · ${c.baseline} / Assay · ${c.assay}</p><h3>Ledger / ${c.receipt.checks.length}</h3>${rows(c.receipt)}`
 }
 for(const [id,title] of Object.entries({all:'All',valid:'Genuine',tampered:'Tampered',expiry:'Expiry',issuer:'Key spoof',consent:'Consent',evidence_security:'Hijack',abstain_evidence:'Abstain',constraints:'Constraints'})){
  const f=document.createElement('button')
  f.textContent=title
  $('filters').append(f)
  f.onclick=()=>{
   for(const b of $('filters').children)b.setAttribute('aria-pressed',b===f)
   $('list').replaceChildren()
   for(const c of cases.filter(c=>id==='all'||c.category===id)){
    const b=document.createElement('button')
    b.id=c.id
    b.className='audit'
    b.innerHTML=`<span>${esc(c.id)}</span><span>${c.label}</span><span class="PASS">${c.assay}</span><span class="${c.baseline===c.label?'':'FAIL'}">${c.baseline}</span>`
    b.onclick=()=>select(c)
    $('list').append(b)
   }
   $('list').firstChild.click()
  }
 }
 $('filters').firstChild.click()
}
export function setup(origin,constraints){
 waterfall()
 $('protocol').textContent=location.protocol==='https:'?'HTTPS / Buyer':'Local / Buyer'
 const tabs=document.querySelectorAll('[data-view]')
 for(const t of tabs)t.onclick=()=>{
  for(const b of tabs){$(b.dataset.view).hidden=b!==t;b.setAttribute('aria-pressed',b===t)}
  if(t.dataset.view==='lab'&&!$('quote'))lab(origin,constraints).catch(e=>$('experiment').textContent=e.message)
 }
 $('drawer').onclick=()=>$('drawer').setAttribute('aria-expanded',$('assistant').classList.toggle('open'))

 document.addEventListener('keydown',e=>{if(e.key==='Escape'&&$('assistant').classList.contains('open'))$('drawer').click()})
 $('execute').onclick=async()=>{
  $('execute').disabled=true
  try{await benchmark()}catch(e){$('results').textContent=e.message}
  finally{$('execute').disabled=false}
 }
}

export function certificate(r,origin,time,evidence,sandbox=false){
 const target=$('certificate')
 target.innerHTML=`<div class="identity">${document.querySelector('nav svg').outerHTML}<h1>Assay Verification Certificate</h1>${fingerprint(r)}</div>
 <div class="identity"><div>${esc(origin)}<br>${esc(time)} · ${sandbox?'Local sandbox / evaluation clock':'Live receipt'}</div><strong class="stamp" data-verdict="${esc(r.verdict)}">${esc(r.verdict)}</strong></div>
 <h3>Check ledger / ${r.checks.length} recorded</h3>
 ${r.checks.map(c=>`<div class="entry"><span>${esc(c.id)}</span><strong>${esc(c.status)}</strong></div>`).join('')}
 <h3>Raw evidence / SHA-256</h3>
 ${evidence.map(item=>`<p>${esc(item.name)} · ${esc(item.digest||'No body')}</p>`).join('')||'<p>No evidence response was recorded before verification stopped.</p>'}
 <h3>Receipt / SHA-256</h3><p>${esc(r.receiptDigestSha256)}</p>
 <small>${sandbox?'Simulated inputs only. ':''}This record does not authorize acceptance or payment.</small>`
 window.print()
}
