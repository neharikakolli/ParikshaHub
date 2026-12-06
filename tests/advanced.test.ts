import test from 'node:test';
import assert from 'node:assert/strict';
import {allocateShifts,reallocateCancelled} from '../src/shift-allocation.js';
import {decodeScoreEvent} from '../src/event-routes.js';
test('shift allocation respects capacity and scribe constraints',()=>{
 const centres=[{id:'A',district:'D',capacity:2,accessible:true,scribes:1},{id:'B',district:'D',capacity:2,accessible:false,scribes:0}];
 const candidates=Array.from({length:8},(_,i)=>({id:String(i),time:i,prefs:['D'],accessible:i<3,scribe:i<3}));
 const rows=allocateShifts(candidates,centres); assert.deepEqual(rows,allocateShifts([...candidates].reverse(),centres));
 assert.ok(rows.every(r=>r.centre));
 for(const c of centres) for(const shift of ['1','2','3']) {const group=rows.filter(r=>r.centre===c.id&&r.shift===shift);assert.ok(group.length<=c.capacity);assert.ok(group.filter(r=>r.scribe).length<=c.scribes);assert.ok(group.every(r=>!r.accessible||c.accessible));}
});
test('cancellation preserves unaffected assignments',()=>{
 const candidates=[{id:'a',time:1,prefs:['D']},{id:'b',time:2,prefs:['D']}];
 const centres=[{id:'A',district:'D',capacity:2},{id:'B',district:'D',capacity:2}];
 const unaffected={id:'b',centre:'B',shift:'1'};
 const result=reallocateCancelled(candidates,centres,[{id:'a',centre:'A',shift:'1'},unaffected],'A');
 assert.deepEqual(result.unaffected,[unaffected]);assert.equal(result.replacements[0].centre,'B');assert.deepEqual(result.unassigned,[]);
});
test('legacy and v2 score events decode identically',()=>{assert.deepEqual(decodeScoreEvent({id:'a',version:'v'}),decodeScoreEvent({schemaVersion:2,payload:{candidateId:'a',keyVersion:'v'}}));assert.throws(()=>decodeScoreEvent({schemaVersion:3}));});
