import test from 'node:test';
import assert from 'node:assert/strict';
import {describeFleetNode} from './nasaFleetPresentation.js';
test('Pi: independently reported offline, ONA deadline unconfirmed',()=>{
 const x=describeFleetNode({mesh_control_online:false,online:null,observation_error:'probe_deadline',mesh_control_last_seen:'2026-11-07T17:58:12.1Z'});
 assert.equal(x.mesh.label,'Offline (Tailscale reports)');assert.equal(x.ona.label,'Unconfirmed');assert.equal(x.reason,'ONA observation deadline exceeded.');assert.equal(x.lastSeen,'2026-11-07T17:58:12.1Z');
});
test('independent evidence, missing data and sentinel dates',()=>{
 assert.equal(describeFleetNode({online:true,mesh_control_online:false}).ona.label,'Responding');
 assert.equal(describeFleetNode({online:false,mesh_control_online:true,http_status:503}).reason,'ONA HTTP 503');
 assert.equal(describeFleetNode({}).mesh.label,'Not observed');
 assert.equal(describeFleetNode({mesh_control_last_seen:'0001-01-01T00:00:00Z'}).lastSeen,null);
 assert.equal(describeFleetNode({observation_error:'arbitrary private error'}).reason,null);
});
