import assert from 'node:assert/strict';
import {decodePublicationEvent}
    from './publication-consumer.js';
const payload={
    version:'compatibility-test',
    releaseAt:new Date().toISOString(),
    reason:'Revised answer key',
    results:[
        {id:'candidate-test',rank:1}
    ]
};
const v1={
    schema_version:1,
    payload
};
const v2={
    schema_version:2,
    payload:{data:payload}
};
assert.deepEqual(
    decodePublicationEvent(v1),
    decodePublicationEvent(v2)
);
assert.throws(()=>decodePublicationEvent({
    schema_version:99,
    payload
}));
console.log('PASS: Publication event V1 supported');
console.log('PASS: Publication event V2 supported');
console.log('PASS: Both versions produce identical data');
console.log('PASS: Unsupported event version rejected');
console.log('PUBLICATION EVENT COMPATIBILITY PASSED');