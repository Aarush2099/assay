import {describe,it,expect} from 'vitest'
import {publicOrigin,pins} from '../apps/buyer/peer.js'
describe('public peer inspection',()=>{
 for(const input of ['javascript:alert(1)','file:///etc/hosts','http://example.com','https://user@example.com','https://127.1','https://[::1]','https://localhost','https://192.168.0.1','https://example.com?q=1']){
  it('blocks '+input.split(':')[0]+' invalid input',()=>expect(()=>publicOrigin(input)).toThrow())
 }
 it('normalizes the public origin',()=>expect(publicOrigin('https://EXAMPLE.com/')).toBe('https://example.com'))
 it('rejects mismatched, malformed and expired pins',async()=>{
  const origin='https://example.com'
  const key={origin,kid:'a',publicKeyJwk:{crv:'Ed25519',kty:'OKP',x:'mJR4EpL3ZpnN5wFpCQJwr7DWY9n0L2yjXbM5dcI9BAc'}}
  expect(await pins({keys:[key]},origin)).toHaveLength(1)
  expect(await pins({keys:[{...key,origin:'https://other.com'},{...key,expiresAt:'2000-01-01'},{}]},origin)).toEqual([])
 })
})