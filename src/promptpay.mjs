// Thai PromptPay QR payloads (EMVCo merchant-presented format), no dependencies.
//
// A payload is a flat string of TLV fields: 2-digit tag, 2-digit length, value.
// The last field is always tag 63 (CRC-16/CCITT-FALSE over everything before its value).

export const AID_CREDIT_TRANSFER = 'A000000677010111';
export const AID_BILL_PAYMENT = 'A000000677010112';

/** Encode one TLV field. Length is a 2-digit decimal count of characters. */
export function tlv(tag, value) {
  const v = String(value);
  if (!/^\d{2}$/.test(tag)) throw new Error(`Bad tag "${tag}"`);
  if (v.length > 99) throw new Error(`Value for tag ${tag} is longer than 99 characters`);
  return tag + String(v.length).padStart(2, '0') + v;
}

/** CRC-16/CCITT-FALSE (poly 0x1021, init 0xFFFF), returned as 4 uppercase hex digits. */
export function crc16(text) {
  let crc = 0xffff;
  for (let i = 0; i < text.length; i++) {
    crc ^= text.charCodeAt(i) << 8;
    for (let bit = 0; bit < 8; bit++) {
      crc = crc & 0x8000 ? ((crc << 1) ^ 0x1021) & 0xffff : (crc << 1) & 0xffff;
    }
  }
  return crc.toString(16).toUpperCase().padStart(4, '0');
}

/** Append the CRC field. `body` is every field before tag 63. */
function seal(body) {
  const withTag = body + '6304';
  return withTag + crc16(withTag);
}

/**
 * Work out which PromptPay ID type a number is.
 *   mobile      10 digits starting 0, or 66xxxxxxxxx, or 0066xxxxxxxxx  -> tag 01
 *   national ID 13 digits (citizen ID or tax ID)                          -> tag 02
 *   e-wallet    15 digits                                                 -> tag 03
 */
export function normalizeTarget(raw) {
  const digits = String(raw ?? '').replace(/\D/g, '');
  if (/^0\d{9}$/.test(digits)) return { type: 'mobile', tag: '01', value: '0066' + digits.slice(1) };
  if (/^66\d{9}$/.test(digits)) return { type: 'mobile', tag: '01', value: '00' + digits };
  if (/^0066\d{9}$/.test(digits)) return { type: 'mobile', tag: '01', value: digits };
  if (/^\d{13}$/.test(digits)) return { type: 'national-id', tag: '02', value: digits };
  if (/^\d{15}$/.test(digits)) return { type: 'e-wallet', tag: '03', value: digits };
  throw new Error('PromptPay ID must be a Thai mobile number, a 13-digit ID or a 15-digit e-wallet ID');
}

function formatAmount(amount) {
  const n = Number(amount);
  if (!Number.isFinite(n) || n <= 0) throw new Error('Amount must be a positive number');
  if (Math.round(n * 100) / 100 !== n) throw new Error('Amount can have at most 2 decimal places');
  if (n >= 1e9) throw new Error('Amount is too large');
  return n.toFixed(2);
}

const cleanRef = (ref) => String(ref).replace(/[^A-Za-z0-9]/g, '').toUpperCase();

/**
 * Credit-transfer QR: pay a mobile number, citizen/tax ID or e-wallet.
 * Without an amount the QR is reusable ("static"); with one it is single-use ("dynamic").
 */
export function creditTransferPayload(promptPayId, { amount } = {}) {
  const target = normalizeTarget(promptPayId);
  const hasAmount = amount !== undefined && amount !== null;
  return seal(
    tlv('00', '01') +
      tlv('01', hasAmount ? '12' : '11') +
      tlv('29', tlv('00', AID_CREDIT_TRANSFER) + tlv(target.tag, target.value)) +
      tlv('53', '764') +
      (hasAmount ? tlv('54', formatAmount(amount)) : '') +
      tlv('58', 'TH'),
  );
}

/**
 * Bill-payment QR: pay a 15-digit Biller ID with Reference 1 (and optional Reference 2),
 * so the payer's slip carries the order reference and a payment can be matched automatically.
 */
export function billPaymentPayload(billerId, ref1, { amount, ref2 } = {}) {
  const biller = String(billerId ?? '').replace(/\D/g, '');
  if (!/^\d{15}$/.test(biller)) throw new Error('Biller ID must be 15 digits');
  const r1 = cleanRef(ref1 ?? '');
  if (!r1 || r1.length > 20) throw new Error('Reference 1 must be 1 to 20 letters or digits');
  const r2 = ref2 ? cleanRef(ref2) : '';
  if (r2.length > 20) throw new Error('Reference 2 must be at most 20 letters or digits');
  const hasAmount = amount !== undefined && amount !== null;
  return seal(
    tlv('00', '01') +
      tlv('01', hasAmount ? '12' : '11') +
      tlv('30', tlv('00', AID_BILL_PAYMENT) + tlv('01', biller) + tlv('02', r1) + (r2 ? tlv('03', r2) : '')) +
      tlv('53', '764') +
      (hasAmount ? tlv('54', formatAmount(amount)) : '') +
      tlv('58', 'TH'),
  );
}

/** Split a TLV string into [{tag, length, value}]. Throws on a truncated or malformed field. */
export function parseTlv(text) {
  const fields = [];
  let i = 0;
  while (i < text.length) {
    if (i + 4 > text.length) throw new Error(`Truncated field header at position ${i}`);
    const tag = text.slice(i, i + 2);
    const lenText = text.slice(i + 2, i + 4);
    if (!/^\d{2}$/.test(tag) || !/^\d{2}$/.test(lenText)) throw new Error(`Bad field header "${text.slice(i, i + 4)}" at position ${i}`);
    const length = Number(lenText);
    const value = text.slice(i + 4, i + 4 + length);
    if (value.length !== length) throw new Error(`Field ${tag} says ${length} characters but only ${value.length} remain`);
    fields.push({ tag, length, value });
    i += 4 + length;
  }
  return fields;
}

/** True when the final 4 characters are the correct CRC of everything before them. */
export function verifyCrc(payload) {
  if (typeof payload !== 'string' || payload.length < 8 || payload.slice(-8, -4) !== '6304') return false;
  return crc16(payload.slice(0, -4)) === payload.slice(-4).toUpperCase();
}

/** Decode a payload into plain fields. Throws if the TLV structure is broken; reports crcValid separately. */
export function decode(payload) {
  const fields = parseTlv(payload);
  const get = (list, tag) => list.find((f) => f.tag === tag)?.value;
  const account = fields.find((f) => f.tag === '29' || f.tag === '30');
  const inner = account ? parseTlv(account.value) : [];
  const out = {
    crcValid: verifyCrc(payload),
    reusable: get(fields, '01') === '11',
    kind: account?.tag === '29' ? 'credit-transfer' : account?.tag === '30' ? 'bill-payment' : 'unknown',
    currency: get(fields, '53'),
    country: get(fields, '58'),
    amount: get(fields, '54') !== undefined ? Number(get(fields, '54')) : null,
  };
  if (account?.tag === '29') {
    const t = inner.find((f) => ['01', '02', '03'].includes(f.tag));
    out.target = t ? { type: { '01': 'mobile', '02': 'national-id', '03': 'e-wallet' }[t.tag], value: t.value } : null;
  } else if (account?.tag === '30') {
    out.billerId = get(inner, '01');
    out.ref1 = get(inner, '02');
    out.ref2 = get(inner, '03') ?? null;
  }
  return out;
}
