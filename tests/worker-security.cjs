const fs = require('node:fs');
const assert = require('node:assert/strict');

const source = fs.readFileSync('worker/index.js', 'utf8');
const routeStart = source.indexOf('if(url.pathname==="/test-notification"&&request.method==="POST")');
assert.notEqual(routeStart, -1, 'test-notification route must exist');
const routeEnd = source.indexOf('\n  }', routeStart);
assert.notEqual(routeEnd, -1, 'test-notification route must be closed');
const route = source.slice(routeStart, routeEnd);

assert.match(source, /const user=await verifyUser\(request\);/, 'authenticated user must be verified before protected routes');
assert.match(source, /if\(!user\)return json\(\{error:"Authentication required\./, 'unauthenticated protected requests must be rejected');
assert.match(route, /await request\.text\(\)/, 'test push request body must be read with a size check');
assert.match(route, /raw\.length>1024/, 'test push request body must be capped at 1 KiB');
assert.match(route, /test-push-cooldown:"\+user\.uid/, 'test push cooldown must be scoped to the authenticated UID');
assert.match(route, /expirationTtl:60/, 'test push cooldown key must expire');
assert.match(route, /60000/, 'test push cooldown must enforce a 60-second window');
assert.match(source, /Access-Control-Allow-Origin":ALLOWED_ORIGIN/, 'CORS must remain restricted to the app origin');
assert.doesNotMatch(source, /Access-Control-Allow-Origin":"\*"/, 'wildcard CORS must not be introduced');

console.log('Worker security guardrails passed.');
