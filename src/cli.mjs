#!/usr/bin/env node
import { creditTransferPayload, billPaymentPayload, decode } from './promptpay.mjs';

const usage = `Usage:
  node src/cli.mjs encode <mobile|13-digit-id|15-digit-ewallet> [--amount 100.50]
  node src/cli.mjs bill <15-digit-biller-id> <ref1> [--ref2 X] [--amount 100.50]
  node src/cli.mjs decode <payload>`;

function flag(args, name) {
  const i = args.indexOf(name);
  if (i === -1) return undefined;
  const v = args[i + 1];
  args.splice(i, 2);
  return v;
}

try {
  const [cmd, ...args] = process.argv.slice(2);
  if (cmd === 'encode') {
    const amount = flag(args, '--amount');
    console.log(creditTransferPayload(args[0], amount === undefined ? {} : { amount: Number(amount) }));
  } else if (cmd === 'bill') {
    const amount = flag(args, '--amount');
    const ref2 = flag(args, '--ref2');
    console.log(billPaymentPayload(args[0], args[1], { ...(amount === undefined ? {} : { amount: Number(amount) }), ref2 }));
  } else if (cmd === 'decode') {
    console.log(JSON.stringify(decode(args[0] ?? ''), null, 2));
  } else {
    console.log(usage);
    process.exitCode = cmd ? 1 : 0;
  }
} catch (e) {
  console.error('Error: ' + e.message);
  process.exitCode = 1;
}
