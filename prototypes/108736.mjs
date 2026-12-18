// Expensify/App #108736 — isolated prototype. Run with node --test 108736.mjs
// Inject a full Onyx policy subscription and a request that resolves on hydration.
// Keep the existing offline path. Never submit a stale workspace choice.
import test from 'node:test';
import assert from 'node:assert/strict';

export function createMoveHandler({read, hydrate, commit, offline}) {
    const pending = new Map();
    return async function confirm(reportID, targetID) {
        const initial = read(reportID);
        if (initial.target !== targetID || !initial.allowed) return 'cancelled';
        if (initial.distance && initial.policy?.isFromFullPolicy !== true) {
            if (!initial.online) return offline(initial);
            if (!pending.has(targetID)) {
                pending.set(targetID, Promise.resolve().then(() => hydrate(targetID)).finally(() => pending.delete(targetID)));
            }
            await pending.get(targetID);
        }
        const current = read(reportID);
        if (!current.allowed || current.source !== initial.source || current.target !== targetID ||
            current.policy?.id !== targetID || current.revision !== initial.revision) return 'cancelled';
        if (current.distance && !current.policy.isFromFullPolicy) return 'retry';
        return commit(current);
    };
}

// Original MoneyRequestView expression from main
function warning(rate, isSelectedRateEnabled=true, transactionViolations=[]) {
    const CONST={VIOLATIONS:{CUSTOM_UNIT_OUT_OF_POLICY:'invalid'}};
    const isDistanceRequest=true, isTrackExpense=false, isExpenseUnreported=false;
    const isCustomUnitOutOfPolicy =
        transactionViolations.some((violation) => violation.name === CONST.VIOLATIONS.CUSTOM_UNIT_OUT_OF_POLICY) ||
        (isDistanceRequest && rate === undefined && !isTrackExpense) ||
        (isDistanceRequest && isSelectedRateEnabled === false && !isExpenseUnreported);
    return isCustomUnitOutOfPolicy;
}
function fixture() {
    const state={source:'A',target:'B',policy:{id:'B',isFromFullPolicy:false},distance:true,online:true,allowed:true,revision:1};
    const calls=[];
    const deps={read:()=>({...state}),hydrate:async id=>{calls.push(id);state.policy={id,isFromFullPolicy:true,rate:80}},
        commit:({policy})=>warning(policy.rate),offline:()=> 'queued'};
    return {state,calls,deps};
}
test('10 mi cold move and subsequent warm move',async()=>{
    const {state,calls,deps}=fixture();
    assert.equal(warning(state.policy.rate),true);
    const move=createMoveHandler(deps);
    assert.equal(await move(1,'B'),false);
    assert.equal(10*state.policy.rate,800);
    assert.equal(await move(2,'B'),false);
    assert.deepEqual(calls,['B']);
});
test('two reports share one read',async()=>{
    const {calls,deps}=fixture(); const move=createMoveHandler(deps);
    assert.deepEqual(await Promise.all([move(1,'B'),move(2,'B')]),[false,false]);
    assert.equal(calls.length,1);
});
for (const change of [{allowed:false},{source:'C'},{target:'C'},{revision:2}]) test(JSON.stringify(change),async()=>{
    const {state,deps}=fixture(); deps.hydrate=async()=>Object.assign(state,change);
    assert.equal(await createMoveHandler(deps)(1,'B'),'cancelled');
});
test('incomplete read permits retry',async()=>{
    const {deps}=fixture(); deps.hydrate=async()=>{};
    assert.equal(await createMoveHandler(deps)(1,'B'),'retry');
});
test('offline delegates without read',async()=>{
    const {state,deps,calls}=fixture(); state.online=false;
    assert.equal(await createMoveHandler(deps)(1,'B'),'queued'); assert.equal(calls.length,0);
});
test('deleted, disabled and explicit violations remain visible',()=>{
    assert.ok(warning(undefined));assert.ok(warning(80,false));assert.ok(warning(80,true,[{name:'invalid'}]));
});

