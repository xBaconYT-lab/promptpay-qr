import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  tlv, crc16, normalizeTarget, creditTransferPayload, billPaymentPayload,
  parseTlv, verifyCrc, decode,
} from '../src/promptpay.mjs';

test('tlv: 2-digit tag, 2-digit length, value', () => {
  assert.equal(tlv('00', '01'), '000201');
  assert.equal(tlv('58', 'TH'), '5802TH');
  assert.equal(tlv('54', '100.00'), '5406100.00');
  assert.throws(() => tlv('5', 'x'));
  assert.throws(() => tlv('00', 'x'.repeat(100)));
});

test('crc16: CRC-16/CCITT-FALSE standard check value', () => {
  assert.equal(crc16('123456789'), '29B1');
  assert.equal(crc16(''), 'FFFF');
});

test('normalizeTarget: mobile, national ID, e-wallet', () => {
  assert.deepEqual(normalizeTarget('081-234-5678'), { type: 'mobile', tag: '01', value: '0066812345678' });
  assert.deepEqual(normalizeTarget('+66 81 234 5678'), { type: 'mobile', tag: '01', value: '0066812345678' });
  assert.deepEqual(normalizeTarget('0066812345678'), { type: 'mobile', tag: '01', value: '0066812345678' });
  assert.deepEqual(normalizeTarget('1-2345-67890-12-3'), { type: 'national-id', tag: '02', value: '1234567890123' });
  assert.equal(normalizeTarget('123456789012345').tag, '03');
});

test('normalizeTarget: rejects anything else', () => {
  for (const bad of ['', '12345', '08123456', '0812345678901234567', null, undefined, 'abc']) {
    assert.throws(() => normalizeTarget(bad), /PromptPay ID/, String(bad));
  }
});

test('creditTransferPayload: structure of a one-time QR', () => {
  const p = creditTransferPayload('0812345678', { amount: 4.22 });
  assert.match(p, /^000201010212/);          // format 01, dynamic (12)
  assert.ok(p.includes(tlv('29', tlv('00', 'A000000677010111') + tlv('01', '0066812345678'))));
  assert.ok(p.includes('54044.22'));
  assert.ok(p.includes('5303764') && p.includes('5802TH'));
  assert.match(p, /6304[0-9A-F]{4}$/);
  assert.ok(verifyCrc(p));
});

test('creditTransferPayload: no amount means a reusable QR', () => {
  const p = creditTransferPayload('0812345678');
  assert.match(p, /^000201010211/);
  assert.ok(!parseTlv(p).some((f) => f.tag === '54'));   // no amount field at all
  assert.equal(decode(p).amount, null);
  assert.equal(decode(p).reusable, true);
});

test('creditTransferPayload: round trip through decode', () => {
  const d = decode(creditTransferPayload('1234567890123', { amount: 1250.5 }));
  assert.deepEqual(
    { kind: d.kind, crc: d.crcValid, amount: d.amount, reusable: d.reusable, cur: d.currency, cc: d.country, target: d.target },
    { kind: 'credit-transfer', crc: true, amount: 1250.5, reusable: false, cur: '764', cc: 'TH', target: { type: 'national-id', value: '1234567890123' } },
  );
});

test('amount validation', () => {
  for (const bad of [0, -1, NaN, Infinity, 1.005, 1e9, 'abc']) {
    assert.throws(() => creditTransferPayload('0812345678', { amount: bad }), /Amount/, String(bad));
  }
  assert.ok(creditTransferPayload('0812345678', { amount: '10' }).includes('540510.00'));
  assert.ok(creditTransferPayload('0812345678', { amount: 0.01 }).includes('54040.01'));
});

test('billPaymentPayload: biller, references and amount survive a round trip', () => {
  const p = billPaymentPayload('010753600031507', 'inv-2026 0042', { amount: 990, ref2: 'a b' });
  const d = decode(p);
  assert.equal(d.kind, 'bill-payment');
  assert.equal(d.billerId, '010753600031507');
  assert.equal(d.ref1, 'INV20260042');      // cleaned and upper-cased
  assert.equal(d.ref2, 'AB');
  assert.equal(d.amount, 990);
  assert.equal(d.crcValid, true);
});

test('billPaymentPayload: validation', () => {
  assert.throws(() => billPaymentPayload('123', 'X'), /Biller ID/);
  assert.throws(() => billPaymentPayload('010753600031507', ''), /Reference 1/);
  assert.throws(() => billPaymentPayload('010753600031507', '!!!'), /Reference 1/);
  assert.throws(() => billPaymentPayload('010753600031507', 'A'.repeat(21)), /Reference 1/);
});

test('verifyCrc: detects any single changed character', () => {
  const p = creditTransferPayload('0812345678', { amount: 100 });
  assert.ok(verifyCrc(p));
  for (let i = 0; i < p.length; i++) {
    const swapped = p.slice(0, i) + (p[i] === '0' ? '1' : '0') + p.slice(i + 1);
    assert.equal(verifyCrc(swapped), false, `change at ${i}`);
  }
  assert.equal(verifyCrc(''), false);
  assert.equal(verifyCrc('hello'), false);
});

test('parseTlv: rejects truncated or malformed input', () => {
  assert.throws(() => parseTlv('0002'), /Truncated|remain/);
  assert.throws(() => parseTlv('000501'), /remain/);
  assert.throws(() => parseTlv('ab02xx'), /Bad field header/);
  assert.deepEqual(parseTlv('000201'), [{ tag: '00', length: 2, value: '01' }]);
});
