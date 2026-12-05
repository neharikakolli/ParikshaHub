import test from 'node:test';
import assert from 'node:assert/strict';
import {
    calculateFee,
    reconcilePayment,
    validatePaymentAmount
} from '../src/payment.js';
test('Standard examination fee', () => {
    assert.equal(calculateFee(false), 500);
});
test('Full fee waiver', () => {
    assert.equal(calculateFee(true), 0);
});
test('Duplicate callback', () => {
    assert.equal(reconcilePayment('success', 'success'), 'success');
});
test('Late failure', () => {
    assert.equal(reconcilePayment('success', 'failed'), 'success');
});
test('Delayed success', () => {
    assert.equal(reconcilePayment('pending', 'success'), 'success');
});
test('Invalid payment amount', () => {
    assert.equal(validatePaymentAmount(100, false), false);
});
