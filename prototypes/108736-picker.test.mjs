import {readFileSync} from 'node:fs';
import {stripTypeScriptTypes} from 'node:module';
import test from 'node:test';
import assert from 'node:assert/strict';
const src=readFileSync('src/pages/DynamicReportChangeWorkspacePage.tsx','utf8');
const block=src.slice(src.indexOf('    const destination ='),src.indexOf('    // Freeze'));
const run=new Function('env', 'const {currentSelection,policies,ONYXKEYS,report,hasDistanceRequest,isOffline,isPolicyAdmin,session,useState,useEffect,openDraftWorkspaceRequest,setTimeout,clearTimeout}=env;'+stripTypeScriptTypes(block)+'return waitingForRates;');
function scenario(overrides={}){
    let expired, timer, cleanup, deps;
    const reads=[];
    const env={currentSelection:'B',policies:{pB:{},pC:{}},ONYXKEYS:{COLLECTION:{POLICY:'p'}},report:{policyID:'A'},hasDistanceRequest:true,isOffline:false,isPolicyAdmin:()=>false,session:{},
        useState:()=>[expired,v=>{expired=v}],useEffect:(f,d)=>{if(JSON.stringify(d)!==deps){cleanup?.();deps=JSON.stringify(d);cleanup=f()}},
        openDraftWorkspaceRequest:id=>reads.push(id),setTimeout:f=>{timer=f;return 1},clearTimeout:()=>{timer=undefined},...overrides};
    return {env,reads,render:()=>run(env),expire:()=>timer?.()};
}
for(const [name,opts] of Object.entries({offline:{isOffline:true},admin:{isPolicyAdmin:()=>true},same:{currentSelection:'A'},ordinary:{hasDistanceRequest:false},loaded:{policies:{pB:{isFromFullPolicy:true}}},rates:{policies:{pB:{customUnits:{distance:{}}}}}})){
    test(name,()=>{const x=scenario(opts);assert.equal(x.render(),false);assert.deepEqual(x.reads,[])});
}
test('wait for fresh destination and avoid duplicate reads',()=>{
    const x=scenario();assert.ok(x.render());assert.ok(x.render());x.env.policies.pB.isFromFullPolicy=true;
    assert.equal(x.render(),false);assert.deepEqual(x.reads,['B']);
});
test('late B cannot release C',()=>{
    const x=scenario();x.render();x.env.currentSelection='C';assert.ok(x.render());x.env.policies.pB.isFromFullPolicy=true;assert.ok(x.render());assert.deepEqual(x.reads,['B','C']);
});
test('failed read releases Save',()=>{const x=scenario();assert.ok(x.render());x.expire();assert.equal(x.render(),false)});
