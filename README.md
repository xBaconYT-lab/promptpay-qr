# promptpay-qr

Generate, decode and verify **Thai PromptPay QR payloads**: the text inside the QR code that a banking app scans. No dependencies, plain JavaScript (Node 18+), 12 unit tests.

It supports both QR types used in Thailand:

| Type | Pays | Tag | Use it for |
|---|---|---|---|
| **Credit transfer** | a mobile number, 13-digit citizen/tax ID or 15-digit e-wallet ID | 29 | personal accounts and simple shops; amount optional |
| **Bill payment** | a 15-digit Biller ID with Reference 1 (and optional Reference 2) | 30 | orders and invoices: the reference travels with the money, so payments can be matched automatically |

This library was extracted and generalised from the payment code in TinTax, a service business I run, where each order gets its own dynamic QR and the slip is matched back to the order.

## Use

```js
import { creditTransferPayload, billPaymentPayload, decode } from './src/promptpay.mjs';

creditTransferPayload('081-234-5678', { amount: 100 });        // one-time QR for 100.00 THB
creditTransferPayload('1234567890123');                        // reusable QR, payer types the amount
billPaymentPayload('010753600031507', 'INV42', { amount: 990, ref2: 'SHOP' });

decode(payload);
// { crcValid: true, reusable: false, kind: 'credit-transfer', currency: '764',
//   country: 'TH', amount: 100, target: { type: 'mobile', value: '0066812345678' } }
```

To draw the QR image, give the payload string to any QR library, for example [`qrcode`](https://www.npmjs.com/package/qrcode): `QRCode.toFile('pay.png', payload)`.

Command line:

```bash
node src/cli.mjs encode 0812345678 --amount 100.50
node src/cli.mjs bill 010753600031507 INV42 --amount 990 --ref2 SHOP
node src/cli.mjs decode "<payload>"
```

## How the payload is built

A payload is a flat string of **TLV** fields: a 2-digit tag, a 2-digit length (in characters), then the value.

```
00 02 01                         payload format version
01 02 12                         11 = reusable QR, 12 = one-time QR (has an amount)
29 37                            merchant account (credit transfer)
   00 16 A000000677010111          PromptPay application ID
   01 13 0066812345678             mobile number, 0066 + number without its leading 0
53 03 764                        currency: Thai baht
54 06 100.00                     amount (only when present)
58 02 TH                         country
63 04 F142                       CRC-16 of everything before these 4 digits
```

The CRC is **CRC-16/CCITT-FALSE** (polynomial `0x1021`, initial value `0xFFFF`) over the whole string including the `6304` that introduces it. The tests check it against the standard check value (`"123456789"` gives `29B1`) and confirm that changing any single character of a payload makes `verifyCrc` fail.

Mobile numbers are converted to the 13-digit form `0066` + the 9 digits after the leading zero. A 13-digit ID uses sub-tag 02, a 15-digit e-wallet ID uses sub-tag 03.

## Behaviour worth knowing

- Amounts must be positive, have at most two decimals and are always written with two (`10` becomes `10.00`).
- Bill-payment references are upper-cased and stripped to letters and digits, because that is what banks accept; `decode` shows the cleaned value.
- Invalid IDs, billers, references and amounts throw an `Error` with a plain message instead of producing a QR that would fail at the bank.
- `decode` throws on a malformed or truncated payload and reports a bad checksum as `crcValid: false` so the caller decides what to do.

## Tests

```bash
npm test
```

## Status and limits

A credit-transfer payload from this code (a K PLUS e-wallet, 1.00 THB) was scanned with a Thai banking app in December 2026: it showed the right name and amount. The structure and checksum are covered by tests, but a real payment depends on the bank's own validation. Scan a generated QR with a banking app and send a small test payment before relying on it. Optional fields such as tag 62 (additional data) and merchant name are not generated.

## Files

| File | |
|---|---|
| `src/promptpay.mjs` | encoder, decoder, CRC |
| `src/cli.mjs` | command-line wrapper |
| `test/promptpay.test.mjs` | unit tests |

MIT licence.
