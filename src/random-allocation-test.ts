import assert from 'node:assert/strict';
import {allocateShifts} from './shift-allocation.js';
let seed=42;
function random(){
    seed=(Math.imul(seed,1664525)+1013904223)>>>0;
    return seed/4294967296;
}
let total=0;
for(let round=0;round<200;round++){
    const centres=Array.from({length:6},(_,i)=>({
        id:'C'+i,
        district:'D'+(i%3),
        capacity:40,
        accessible:i<3,
        scribes:15
    }));
    const candidates=Array.from({length:100},(_,i)=>{
        const first=Math.floor(random()*3);
        return {
            id:'R'+round+'-'+i,
            time:i,
            prefs:[
                'D'+first,
                'D'+((first+1)%3),
                'D'+((first+2)%3)
            ],
            accessible:random()<0.3,
            scribe:random()<0.2
        };
    });
    const result=allocateShifts(
        candidates,centres,['1','2','3']
    );
    assert.equal(result.length,candidates.length);
    const seen=new Set<string>();
    const seats=new Map<string,number>();
    const scribes=new Map<string,number>();
    for(const row of result){
        assert(row.centre,'Candidate not allocated');
        assert(row.shift,'Missing shift');
        assert(!seen.has(row.id),'Duplicate seat');
        seen.add(row.id);
        const centre=centres.find(c=>c.id===row.centre)!;
        const candidate=candidates.find(c=>c.id===row.id)!;
        assert(centre);
        assert(candidate);
        assert(candidate.prefs.includes(centre.district));
        if(candidate.accessible){
            assert(centre.accessible);
        }
        const key=row.centre+':'+row.shift;
        seats.set(key,(seats.get(key)||0)+1);
        assert(seats.get(key)!<=centre.capacity);
        if(candidate.scribe){
            scribes.set(key,(scribes.get(key)||0)+1);
            assert(scribes.get(key)!<=centre.scribes);
        }
    }
    const repeated=allocateShifts(
        [...candidates].reverse(),
        [...centres].reverse(),
        ['1','2','3']
    );
    assert.deepEqual(result,repeated);
    total+=candidates.length;
}
console.log('PASS: '+total+' allocations');
console.log('PASS: 200 seeded rounds');
console.log('PASS: No duplicate seats');
console.log('PASS: Capacity and accessibility');
console.log('PASS: Scribe capacity');
console.log('PASS: Deterministic allocation');
console.log('SCENARIO 2 PASSED');