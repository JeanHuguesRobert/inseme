// Preserve independent evidence; do not infer physical power or ONA health
// from the Tailscale control plane (or vice versa).
const validTime = value => typeof value === 'string' && Date.parse(value) > 0 ? value : null;
export function describeFleetNode(node = {}) {
  const mesh = node.mesh_control_online === true ? {label:'Online',tone:'positive'} :
    node.mesh_control_online === false ? {label:'Offline (Tailscale reports)',tone:'negative'} :
      {label:'Not observed',tone:'neutral'};
  const ona = node.online === true ? {label:'Responding',tone:'positive'} :
    node.online === false ? {label:'Not responding successfully',tone:'negative'} :
      {label:'Unconfirmed',tone:'neutral'};
  const reason = node.observation_error === 'probe_deadline' ? 'ONA observation deadline exceeded.' :
    node.observation_error === 'probe_failed' ? 'ONA probe failed.' :
    node.online !== true && Number.isInteger(node.http_status) && node.http_status > 0 ? 'ONA HTTP '+node.http_status : null;
  return {mesh,ona,reason,lastSeen:validTime(node.mesh_control_last_seen),meshObservedAt:validTime(node.mesh_control_observed_at)};
}
