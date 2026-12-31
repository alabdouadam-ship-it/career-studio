import test from 'node:test';
import assert from 'node:assert/strict';
import {requestDeadline} from '../lib/request-deadline.ts';
test('GDPR indicative deadline uses a calendar month and clamps month end',()=>{
 assert.equal(requestDeadline('2026-01-31T10:00:00.000Z','access'),'2026-02-28T10:00:00.000Z');
 assert.equal(requestDeadline('2028-01-31T10:00:00.000Z','erasure'),'2028-02-29T10:00:00.000Z');
 assert.equal(requestDeadline('2026-12-20T10:00:00.000Z','objection'),'2027-01-20T10:00:00.000Z');
});
test('support target is seven days, not a GDPR deadline',()=>{
 assert.equal(requestDeadline('2026-01-31T10:00:00.000Z','support'),'2026-02-07T10:00:00.000Z');
});
