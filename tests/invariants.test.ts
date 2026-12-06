import test from 'node:test';
import assert from 'node:assert/strict';
import { allocate, score } from '../src/core.js';
let seed = 42;
function random() {
    seed = (Math.imul(seed,1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
}
test('Randomized allocation invariants - 100 rounds', () => {
    for (let round = 0; round < 100; round++) {
        const centres = Array.from({length:5}, (_,i) => ({
            id: `C${i}`,
            district: 'A',
            capacity: 30,
            accessible: true
        }));
        const candidates = Array.from({length:100}, (_,i) => ({
            id: `P${i}`,
            time: Math.floor(random()*10000),
            prefs: ['A'],
            accessible: random() < 0.3
        }));
        const result = allocate(candidates,centres);
        assert.equal(result.length,100);
        assert.equal(new Set(result.map(x=>x.id)).size,100);
        assert.ok(result.every(x=>x.centre));
        for (const centre of centres) {
            assert.ok(
                result.filter(x=>x.centre===centre.id).length
                <= centre.capacity
            );
        }
        assert.deepEqual(
            result,
            allocate([...candidates].reverse(),centres)
        );
    }
});
test('Randomized scoring bounds - 100 rounds', () => {
    const options = ['A','B','C','D',null];
    for (let round=0; round<100; round++) {
        const answers = Array.from(
            {length:150},
            ()=>options[Math.floor(random()*5)]
        );
        const key = Array.from({length:150},()=>['A']);
        const result = score(answers,key);
        assert.ok(Number.isFinite(result.raw));
        assert.ok(result.raw >= -37.5);
        assert.ok(result.raw <= 150);
        assert.ok(result.wrong >= 0);
        assert.ok(result.wrong <= 150);
    }
});
