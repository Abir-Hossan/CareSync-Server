import {isIP} from 'node:net'
import {BlockList} from 'node:net'

/** Exact ingress IPs only, not CIDRs or blanket hop trust. IPv4-mapped addresses normalize. */
export function trustedProxyIps(raw:string|undefined,production:boolean){
  if(!raw?.trim())return []
  if(!production)throw Error('Proxy trust requires production mode')
  const ips=[...new Set(raw.split(',').map(s=>s.trim()))]
  if(ips.length>16||ips.some(ip=>!isIP(ip)||ip==='0.0.0.0'||ip==='::'||ip.includes('%')))
    throw Error('Invalid RENDER_TRUSTED_PROXY_IPS')
  return ips
}
export function proxyTrust(ips:string[]){
  if(!ips.length)return false
  const trusted=new BlockList()
  for(const ip of ips)trusted.addAddress(ip,isIP(ip)===6?'ipv6':'ipv4')
  return (ip:string,hop:number)=>hop<3&&!!isIP(ip)&&trusted.check(ip,isIP(ip)===6?'ipv6':'ipv4')
}
