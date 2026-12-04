import {test} from 'node:test';
import assert from 'node:assert/strict';
import {formatDeliveryDate} from './format.mjs';
test('pickup checkout has no delivery date',()=>assert.match(formatDeliveryDate(null),/Pickup/));
test('delivery checkout extracts the calendar date',()=>assert.equal(formatDeliveryDate('2026-12-10T09:30:00Z'),'2026-12-10'));
