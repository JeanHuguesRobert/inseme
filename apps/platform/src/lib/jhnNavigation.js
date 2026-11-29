// Shared navigation for the personal Twin surfaces. No effect-bearing routes
// (standing activation or exact work commission) are menu destinations.
export const JHN_NAVIGATION = Object.freeze([
  {to:'/',label:'Accueil',end:true},
  {to:'/john',label:'Conversation',end:true},
  {to:'/nasa',label:'La Nasa',end:true},
  {to:'/presse',label:'Presse',end:true},
  {to:'/interactions',label:'Interactions',end:true},
  {to:'/cop/consent/continuation',label:'Mandats et consentements',end:true},
]);
export function isPersonalTwin({deploymentKind='',appProfile='',subdomain='',host=''}={}){
  return String(deploymentKind).toLowerCase()==='personal'||
    String(appProfile).toLowerCase()==='personal-twin'||
    String(subdomain).toLowerCase()==='jhn'||
    String(host).toLowerCase().startsWith('jhn.')||
    String(host).toLowerCase().includes('jhn-baronsmariani');
}
export function isJhnWorkspacePath(path){
  return ['/','/john','/bob','/nasa','/interactions','/presse'].includes(path)||
    /^\/cop\/consent\/[^/]+\/?$/.test(path);
}
export function isJhnNavigationActive(to,path){
  return to==='/cop/consent/continuation'?path.startsWith('/cop/consent/'):
    to==='/john'?path==='/john'||path==='/bob':path===to;
}
export const isNasaPacketRef=ref=>typeof ref==='string'&&/^packet:pkt-mcp-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(ref);
export function nasaWorkLocation(ref){
  const packet=typeof ref==='string'&&ref.startsWith('pkt-mcp-')?'packet:'+ref:ref;
  return isNasaPacketRef(packet)?'/nasa?work='+encodeURIComponent(packet)+'#commissioned-work':null;
}
