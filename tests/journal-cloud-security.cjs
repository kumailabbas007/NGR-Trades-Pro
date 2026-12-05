const fs = require('node:fs');
const assert = require('node:assert/strict');
const html = fs.readFileSync('index.html', 'utf8');
const rules = fs.readFileSync('firestore.rules', 'utf8');

assert.match(html, /id="journalSyncStatus"/, 'journal must show its cloud-sync state');
assert.match(html, /function journalCloudRef\(/, 'journal must use a per-user Firestore collection');
assert.match(html, /collection\('userJournals'\)\.doc\(uid\)\.collection\('trades'\)/, 'journal records must be partitioned by authenticated user');
assert.match(html, /async function syncJournalCloud\(/, 'journal must merge local records with cloud records');
assert.match(html, /await saveJournalEntryCloud\(a\[0\]\)/, 'new journal entries must attempt cloud sync');
assert.match(html, /await journalCloudRef\(\)\.doc\(x\.id\)\.delete\(\)/, 'deleting an entry must delete its cloud copy');
assert.match(html, /maxlength="2000" placeholder="Why did you enter\? What did you learn\?"/, 'journal notes must fit the server-side limit');
assert.match(rules, /match \/userJournals\/\{uid\}\/trades\/\{tradeId\}/, 'Firestore must define private per-user journal documents');
assert.match(rules, /request\.auth\.uid == uid/, 'only the owner may access their journal');
assert.match(rules, /request\.auth\.token\.email_verified == true/, 'journal cloud access requires verified sign-in');
assert.match(rules, /data\.screenshot\.size\(\) <= 400000/, 'screenshots must stay below the Firestore document size guardrail');
assert.match(rules, /allow get, list: if ownsJournal\(\)/, 'journal reads must be owner-only');
console.log('NGR Cloud Journal security checks passed.');
