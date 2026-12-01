'use strict';
/* Unit tests for the phone pure functions in public/js/apply.js.
 * Display contract: the editable input shows ONLY the grouped national
 * number (formatNational); the review step shows "+<dial> <grouped>"
 * (formatPhone); submission is clean E.164 (phoneE164).
 * Run: node tests/phone.test.js */
const assert = require('node:assert');
const { parsePhone, formatPhone, formatNational, validatePhone, phoneE164 } =
  require('../public/js/apply.js');

let count = 0;
function eq(actual, expected, msg) {
  count += 1;
  assert.strictEqual(actual, expected, msg);
}
function ok(value, msg) {
  count += 1;
  assert.ok(value, msg);
}

/* The four India paste formats all normalise to the same number. */
const indiaForms = ['+91 98123 45678', '919812345678', '09812345678', '98123 45678'];
for (const raw of indiaForms) {
  eq(phoneE164(raw), '+919812345678', 'E.164 for ' + raw);
  eq(formatNational(raw), '98123 45678', 'national display for ' + raw);
  eq(formatPhone(raw), '+91 98123 45678', 'review display for ' + raw);
  eq(parsePhone(raw).country.iso, 'IN', 'country for ' + raw);
  ok(validatePhone(raw).ok, 'valid: ' + raw);
}

/* The Pakistan paste format detects PK from the dial code. */
eq(phoneE164('+92 316 0606651'), '+923160606651', 'PK E.164');
eq(formatNational('+92 316 0606651'), '316 0606651', 'PK national display');
eq(formatPhone('+92 316 0606651'), '+92 316 0606651', 'PK review display');
eq(parsePhone('+92 316 0606651').country.iso, 'PK', 'PK country');
ok(validatePhone('+92 316 0606651').ok, 'PK valid');

/* The dial code never appears twice (the old double-code bug). */
eq(phoneE164('+91 98123 45678').indexOf('9191'), -1, 'no doubled dial code in E.164');
eq(formatPhone('+91 98123 45678').split('91').length - 1, 1, 'dial code appears once in review display');

/* Start-digit rule: an India number must start with 6, 7, 8 or 9. */
ok(!validatePhone('2365648806').ok, 'IN number starting with 2 is rejected');
ok(!validatePhone('+91 23656 48806').ok, 'IN international form starting with 2 is rejected');
eq(validatePhone('2365648806').country.iso, 'IN', 'rejected number still resolves to India for the error message');

/* Length rules and capping while typing. */
ok(!validatePhone('98123').ok, 'too short is rejected');
eq(formatNational('98123456789999'), '98123 45678', 'national part is capped at 10 digits');
eq(parsePhone('919812345678').national, '9812345678', 'dial code stripped from national part');
eq(parsePhone('09812345678').national, '9812345678', 'trunk 0 stripped');

/* Empty and junk input stays safe. */
eq(formatNational(''), '', 'empty input displays empty');
eq(phoneE164(''), '', 'empty input has no E.164');
ok(!validatePhone('').ok, 'empty input is invalid');

console.log('phone.test.js: all ' + count + ' assertions passed');
