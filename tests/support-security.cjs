const fs = require('node:fs');
const assert = require('node:assert/strict');
const html = fs.readFileSync('index.html', 'utf8');
const rules = fs.readFileSync('firestore.rules', 'utf8');

assert.match(html, /NGR_SUPPORT_ADMIN_EMAIL="kumail551255@gmail\.com"/, 'app must use the explicitly authorised admin email');
assert.match(html, /collection\("supportReports"\)\.add\(/, 'feedback must be stored directly in Firestore');
assert.doesNotMatch(html, /github\.com\/kumailabbas007\/NGR-Trades-Pro\/issues\/new/, 'feedback must no longer redirect to GitHub');
assert.match(html, /function loadMySupportReports\(/, 'users must have a support request history');
assert.match(html, /function loadAdminSupportReports\(/, 'admin inbox must be available');
assert.match(html, /doc\.ref\.update\(\{status:select\.value,updatedAt:/, 'admin must be able to update report status');
assert.match(rules, /function isSupportAdmin\(\)/, 'Firestore rules must define a verified admin');
assert.match(rules, /request\.auth\.token\.email_verified == true/, 'support actions must require verified email');
assert.match(rules, /request\.resource\.data\.uid == request\.auth\.uid/, 'reports must be tied to their owner');
assert.match(rules, /resource\.data\.uid == request\.auth\.uid/, 'users may only read their own reports');
assert.match(rules, /request\.resource\.data\.diff\(resource\.data\)\.affectedKeys\(\)\.hasOnly\(\['status', 'updatedAt'\]\)/, 'admin updates must be limited to status fields');
assert.match(rules, /allow delete: if false;/, 'support reports must not be deletable from the client');
console.log('NGR Support Center guardrails passed.');
