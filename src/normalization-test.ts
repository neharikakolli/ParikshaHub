import assert from 'node:assert/strict';
import {normalize} from './core.js';
import {rankResults} from './merit.js';
const original = [
    {id:'A',shift:'1',raw:80,wrong:10},
    {id:'B',shift:'1',raw:60,wrong:20},
    {id:'C',shift:'1',raw:40,wrong:30},
    {id:'D',shift:'2',raw:90,wrong:5},
    {id:'E',shift:'2',raw:70,wrong:15},
    {id:'F',shift:'2',raw:50,wrong:25}
];
const corrected = original.map(row =>
    row.id==='B'
        ? {...row,raw:100,wrong:0}
        : {...row}
);
const before = rankResults(normalize(original));
const snapshot = JSON.stringify(before);
const after = rankResults(normalize(corrected));
const comparison = before.map(old=>{
    const revised = after.find(x=>x.id===old.id)!;
    return {
        candidate:old.id,
        shift:old.shift,
        oldRaw:old.raw,
        newRaw:revised.raw,
        oldNormalized:old.normalized,
        newNormalized:revised.normalized,
        oldRank:old.rank,
        newRank:revised.rank
    };
});
console.table(comparison);
assert.equal(before.length,6);
assert.equal(after.length,6);
assert(comparison.some(
    x=>x.oldRank!==x.newRank
));
assert(comparison.some(
    x=>x.shift==='2' &&
    x.oldNormalized!==x.newNormalized
));
assert.equal(JSON.stringify(before),snapshot);
assert.equal(new Set(after.map(x=>x.rank)).size,6);
console.log('PASS: Multi-shift normalization');
console.log('PASS: Correction changes merit ranks');
console.log('PASS: Other shift normalization recalculated');
console.log('PASS: Original results preserved');
console.log('PASS: Unique merit ranks');
