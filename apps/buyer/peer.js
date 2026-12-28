import {sha256, base64UrlEncode, base64UrlDecode} from './verifier-bundle.js'

export function publicOrigin(value) {
  const url = new URL(value)
  const host = url.hostname.replace(/\.$/, '')
  if (url.protocol !== 'https:' || url.username || url.password ||
      url.search || url.hash || url.pathname !== '/' || !host.includes('.') ||
      /(?:^|\.)(localhost|local|internal|home|lan|test|invalid)$/.test(host) ||
      /^(0|10|127|169\.254|192\.168|172\.(1[6-9]|2\d|3[01])|100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7]))\./.test(host)) {
    throw Error('Enter a public HTTPS origin without a path, credentials, query or fragment.')
  }
  return url.origin
}

export async function readPeer(origin, path) {
  let status
  try {
    const response = await fetch(publicOrigin(origin) + path, {
      credentials:'omit', redirect:'error', referrerPolicy:'no-referrer',
      mode:'cors', cache:'no-store', signal:AbortSignal.timeout(10000)
    })
    status = response.status
    if (!response.ok) return {status, error:status===404?'Missing':'HTTP error'}
    const data = await response.json()
    if (!data || typeof data !== 'object' || Array.isArray(data)) throw Error('Expected JSON object')
    return {status, data}
  } catch (err) {
    return {status, error:(status?'Invalid response':'CORS, network or redirect blocked')+' · '+err.message}
  }
}

export async function pins(data, origin) {
  const found = []
  if (!Array.isArray(data?.keys)) return found
  for (const key of data.keys) {
    const jwk = key?.publicKeyJwk
    if (key?.origin!==origin || typeof key.kid!=='string' || !key.kid ||
        jwk?.kty!=='OKP' || jwk.crv!=='Ed25519' || jwk.d || key.revoked ||
        (key.status && key.status!=='active') ||
        (key.expiresAt && !(Date.parse(key.expiresAt)>Date.now())) ||
        (key.notBefore && !(Date.parse(key.notBefore)<=Date.now())) ||
        !/^[\w-]{43}$/.test(jwk.x)) continue
    if (base64UrlEncode(base64UrlDecode(jwk.x))!==jwk.x) continue
    const publicFields = JSON.stringify({crv:jwk.crv,kty:jwk.kty,x:jwk.x})
    const thumb = base64UrlEncode(await sha256(new TextEncoder().encode(publicFields)))
    found.push(key.kid+'  /  '+thumb)
  }
  return found
}

export function mountProbe(a,b) {
  const $=id=>document.getElementById(id)
  const input=$('peerOrigin')
  input.value=a
  for(const [id,value] of [['fillA',a],['fillB',b]]) $(id).onclick=()=>{
    input.value=value
    $('peerReport').replaceChildren()
    input.focus()
  }
  $('peerForm').onsubmit=async ev=>{
    ev.preventDefault()
    const report=$('peerReport')
    let origin
    try {origin=publicOrigin(input.value.trim())}
    catch(err){report.textContent=err.message;return}
    const controls=Array.from(ev.currentTarget.elements)
    controls.forEach(c=>c.disabled=true)
    report.textContent='Reading public JSON…'
    try {
      const results=await Promise.all(['/agent-manifest.json','/.well-known/trustreceipt-keys.json'].map(async path=>{
        const start=performance.now()
        const res=await readPeer(origin,path)
        return {...res,path,ms:(performance.now()-start).toFixed(1)}
      }))
      const [manifest,keys]=results
      const ids=await pins(keys.data,origin)
      report.replaceChildren()
      function row(label,value,kind=''){
        const line=document.createElement('div')
        const name=document.createElement('span')
        const detail=document.createElement('div')
        name.textContent=label
        detail.textContent=value
        detail.className=kind
        line.append(name,detail)
        report.append(line)
      }
      row('Inspected origin',origin)
      for(const r of results){
        row(r.path,(r.status?'HTTP '+r.status:'No readable status')+'  /  '+r.ms+' ms  /  '+(r.error||'Found'),r.error?'FAIL':'PASS')
        if(r===manifest&&r.data){
          const m=r.data
          const networks=Array.isArray(m.networks)?m.networks.map(n=>[n?.name,n?.front_man,n?.hocon].filter(Boolean).join('  /  ')).join('\n'):''
          row('Networks / front agent / file',networks||'No networks declared')
          row('Router policy',JSON.stringify(m.llm_router??null,null,2))
          row('Peer policy',JSON.stringify(m.peer_policy??null,null,2))
        }
      }
      row('Ed25519 kid / JWK SHA-256',ids.join('\n')||(keys.data||keys.status===404?'NO_ASSAY_KEYS_PUBLISHED → CANNOT PIN QUOTES':'Key status unknown → CANNOT PIN QUOTES'),ids.length?'':'FAIL')
      row('Probe boundary','GET only · Credentials omitted · No API key supplied · Model router not contacted')
    } catch(err){report.textContent=err.message}
    finally{controls.forEach(c=>c.disabled=false)}
  }
  $('copyEmbed').onclick=async()=>{
    try{await navigator.clipboard.writeText($('embedCode').textContent);$('copyEmbed').textContent='Copied'}
    catch{$('copyEmbed').textContent='Select the code to copy manually'}
  }
  document.addEventListener('keydown',ev=>{
    if(ev.altKey||ev.ctrlKey||ev.metaKey||ev.repeat||ev.target.closest('input,select,textarea,[contenteditable],#assistant,dialog'))return
    const tabs=document.querySelectorAll('[data-view]')
    if(/^[1-4]$/.test(ev.key))tabs[Number(ev.key)-1].click()
    if(ev.key.toLowerCase()==='r'){tabs[0].click();$('run-verification').click()}
  })
}
