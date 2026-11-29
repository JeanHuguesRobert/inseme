import test from 'node:test';
import assert from 'node:assert/strict';
import {JHN_NAVIGATION,isPersonalTwin,isJhnWorkspacePath,isJhnNavigationActive,isNasaPacketRef,nasaWorkLocation} from './jhnNavigation.js';
test('personal Twin detection retains existing instance conditions',()=>{
 assert.equal(isPersonalTwin({host:'jhn.baronsmariani.org'}),true);
 assert.equal(isPersonalTwin({appProfile:'personal-twin'}),true);
 assert.equal(isPersonalTwin({deploymentKind:'personal'}),true);
 assert.equal(isPersonalTwin({host:'oleole.acorsica.org'}),false);
});
test('only workspace routes, no generic navigation to automatic consent acts',()=>{
 assert.equal(isJhnWorkspacePath('/cop/consent/work-commission'),true);
 assert.equal(isJhnWorkspacePath('/oleole'),false);
 assert.equal(isJhnWorkspacePath('/presse'),true);
 assert.equal(isJhnNavigationActive('/presse','/presse'),true);
 assert.ok(JHN_NAVIGATION.some(x=>x.to==='/presse'&&x.label==='Presse'));
 assert.equal(isJhnWorkspacePath('/admin'),false);
 assert.equal(isJhnNavigationActive('/cop/consent/continuation','/cop/consent/work-commission'),true);
 assert.equal(isJhnNavigationActive('/john','/bob'),true);
 assert.ok(!JHN_NAVIGATION.some(x=>/standing|work-commission/.test(x.to)));
});
test('direct work links are stable and strictly scoped to packet references',()=>{
 const raw='pkt-mcp-00000000-0000-5000-8000-000000000001';
 assert.equal(isNasaPacketRef('packet:'+raw),true);
 assert.equal(nasaWorkLocation(raw),nasaWorkLocation('packet:'+raw));
 assert.equal(nasaWorkLocation(raw),'/nasa?work=packet%3A'+raw+'#commissioned-work');
 assert.equal(nasaWorkLocation('https://example.org'),null);
});
