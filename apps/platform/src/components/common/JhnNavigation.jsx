import {Link,useLocation} from 'react-router-dom';
import {getConfig} from '../../common/config/instanceConfig.client.js';
import {JHN_NAVIGATION,isPersonalTwin,isJhnWorkspacePath,isJhnNavigationActive} from '../../lib/jhnNavigation.js';

export default function JhnNavigation(){
  const {pathname}=useLocation();
  if(!isJhnWorkspacePath(pathname)||!isPersonalTwin({
    deploymentKind:getConfig('deployment_kind'),
    appProfile:getConfig('application_profile'),
    subdomain:getConfig('subdomain'),
    host:typeof window==='undefined'?'':window.location.hostname
  }))return null;
  return <nav aria-label="Navigation John" className="sticky top-0 z-30 border-b border-slate-700 bg-slate-950 text-slate-100">
    <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-1 px-3 py-2">
      <span className="mr-2 font-semibold text-emerald-400">John</span>
      {JHN_NAVIGATION.map(({to,label})=>{
        const active=isJhnNavigationActive(to,pathname);
        return <Link key={to} to={to} aria-current={active?'page':undefined}
          className={'rounded-md px-3 py-2 text-sm focus-visible:outline focus-visible:outline-2 focus-visible:outline-emerald-400 '+(active?'bg-slate-700 text-white font-medium':'text-slate-300 hover:bg-slate-800 hover:text-white')}>{label}</Link>;
      })}
    </div>
  </nav>;
}
