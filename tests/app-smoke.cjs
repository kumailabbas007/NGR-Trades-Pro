const { chromium } = require('playwright');

(async () => {
  const browser = await chromium.launch({ headless: true, args: ['--no-sandbox'] });
  const page = await browser.newPage({ viewport: { width: 390, height: 844 }, isMobile: true, deviceScaleFactor: 1 });
  const pageErrors = [];
  let alerts = [];
  const dialogs = [];
  const workerCalls = [];
  page.on('pageerror', error => pageErrors.push(error.message));
  page.on('dialog', dialog => { dialogs.push(dialog.message()); dialog.accept(); });
  await page.context().grantPermissions(['notifications'], { origin: 'http://127.0.0.1:8000' });
  // The smoke test does not need a real browser push subscription. Provide a
  // deterministic registration so external widgets cannot delay the load event.
  await page.addInitScript(() => {
    // Chromium headless may report notifications as denied despite context grants.
    // The app only reads this permission state in the smoke test; FCM is mocked.
    try {
      Object.defineProperty(window.Notification, 'permission', {
        configurable: true,
        get: () => 'granted'
      });
    } catch {}
    const registration = { scope: location.origin + '/', showNotification: async () => {} };
    Object.defineProperty(navigator, 'serviceWorker', {
      configurable: true,
      value: { ready: Promise.resolve(registration), register: async () => registration }
    });
  });

  // Keep CI deterministic: simulate a verified Firebase session and the alert API.
  const firebaseStub = `
    (() => {
      const user = { email: 'smoke@example.com', emailVerified: true, getIdToken: async () => 'mock-firebase-id-token', reload: async () => {} };
      const auth = {
        currentUser: user,
        setPersistence: async () => {},
        onAuthStateChanged: callback => { setTimeout(() => callback(user), 0); },
        getRedirectResult: async () => null,
        signOut: async () => {},
        signInWithPopup: async () => ({ user }),
        signInWithRedirect: async () => {},
        signInWithEmailAndPassword: async () => ({ user }),
        createUserWithEmailAndPassword: async () => ({ user }),
        sendPasswordResetEmail: async () => {},
      };
      function authFactory() { return auth; }
      authFactory.Auth = { Persistence: { LOCAL: 'local' } };
      authFactory.GoogleAuthProvider = function GoogleAuthProvider() {};
      const firestore = {
        collection(name) {
          return { doc(id) {
            return {
              id, collection: name,
              onSnapshot(options, next) {
                if (typeof options === 'function') next = options;
                if (typeof next === 'function') setTimeout(() => next({ exists: true, data: () => ({ count: 1400 }) }), 0);
                return () => {};
              }
            };
          }};
        },
        async runTransaction(callback) {
          const writes = [];
          const tx = {
            async get(ref) { return { exists: false, data: () => ({ count: 1400 }) }; },
            set(ref, value) { writes.push({ ref, value }); }
          };
          await callback(tx);
          return writes;
        }
      };
      firestore.FieldValue = { serverTimestamp: () => 'mock-server-timestamp' };
      const messaging = {
        onMessage() {},
        async getToken() { return 'mock-fcm-registration-token-' + 'x'.repeat(180); }
      };
      window.firebase = {
        initializeApp() {},
        auth: authFactory,
        firestore: () => firestore,
        messaging: () => messaging
      };
      const firestoreFactory = () => firestore;
      firestoreFactory.FieldValue = firestore.FieldValue;
      window.firebase.firestore = firestoreFactory;
    })();
  `;
  await page.route('https://www.gstatic.com/firebasejs/**', route => route.fulfill({ status: 200, contentType: 'application/javascript', body: firebaseStub }));
  await page.route('https://ngr-gold-alerts.kumail551255.workers.dev/**', async route => {
    const request = route.request();
    const url = new URL(request.url());
    workerCalls.push(request.method() + ' ' + url.pathname);
    if (url.pathname === '/health') return route.fulfill({ json: { status: 'online', monitorIntervalSeconds: 60 } });
    if (url.pathname === '/claim-device') return route.fulfill({ json: { success: true, migrated: 0, activeAlerts: alerts.length } });
    if (url.pathname === '/push-token' && request.method() === 'POST') return route.fulfill({ json: { success: true, devices: 1 } });
    if (url.pathname === '/push-status') return route.fulfill({ json: { enabled: true, devices: 1 } });
    if (url.pathname === '/price') return route.fulfill({ json: { price: 2650, updatedAt: new Date().toISOString() } });
    if (url.pathname === '/alerts' && request.method() === 'GET') return route.fulfill({ json: { alerts } });
    if (url.pathname === '/alerts' && request.method() === 'POST') {
      const body = request.postDataJSON();
      const alert = { id: '00000000-0000-4000-8000-000000000001', condition: body.condition, level: body.level, expiry: body.expiry, createdAt: Date.now() };
      alerts.push(alert);
      return route.fulfill({ status: 201, json: { success: true, alert } });
    }
    if (url.pathname === '/alerts' && request.method() === 'DELETE') {
      alerts = alerts.filter(item => item.id !== url.searchParams.get('id'));
      return route.fulfill({ json: { success: true } });
    }
    if (url.pathname === '/test-notification') return route.fulfill({ json: { success: true, acceptedByFcm: true, devices: 1 } });
    return route.fulfill({ status: 404, json: { error: 'Not found' } });
  });

  try {
    await page.goto('http://127.0.0.1:8000/', { waitUntil: 'domcontentloaded' });
    // The exit dialog must be invisible on initial load and after a refresh.
    const exitInitiallyHidden = await page.locator('#ngrExitModal').evaluate(el => getComputedStyle(el).display === 'none' && !el.classList.contains('open'));
    if (!exitInitiallyHidden) throw new Error('Exit confirmation appeared during initial app load.');
    await page.reload({ waitUntil: 'domcontentloaded' });
    const exitAfterRefreshHidden = await page.locator('#ngrExitModal').evaluate(el => getComputedStyle(el).display === 'none' && !el.classList.contains('open'));
    if (!exitAfterRefreshHidden) throw new Error('Exit confirmation appeared after app refresh.');
    await page.waitForFunction(() => document.body.classList.contains('authenticated'));
    if (!(await page.locator('#authGate').evaluate(el => el.classList.contains('hide')))) {
      throw new Error('Verified Firebase session did not unlock the app.');
    }

    // First-run risk acknowledgement and home navigation.
    await page.locator('#riskAgree').check();
    await page.locator('#welcomeModal button').filter({ hasText: 'Get started' }).click();
    if (await page.locator('#welcomeModal').evaluate(el => el.classList.contains('open'))) {
      throw new Error('Welcome modal did not close after acknowledgement.');
    }

    // All main navigation destinations must become active.
    for (const screen of ['charts', 'learn', 'tools', 'alerts']) {
      await page.locator('nav.bottom button[data-screen="' + screen + '"]').click();
      if (!(await page.locator('#' + screen).evaluate(el => el.classList.contains('active')))) {
        throw new Error('Navigation failed for ' + screen);
      }
    }

    // Chart timeframe control must update the embedded chart URL.
    await page.locator('nav.bottom button[data-screen="charts"]').click();
    await page.locator('#timeframes [data-tf="5"]').click();
    const chartUrl = await page.locator('#mainChart').getAttribute('src');
    if (!chartUrl.includes('interval=5')) throw new Error('Chart timeframe did not update.');

    // Calculators: cent-lot defaults and direction-aware risk/reward.
    await page.locator('nav.bottom button[data-screen="tools"]').click();
    await page.locator('#toolTabs button').filter({ hasText: 'Pip value' }).click();
    await page.locator('#toolPip button').filter({ hasText: 'Calculate' }).click();
    if ((await page.locator('#pipResult').textContent()).trim() !== '$0.01') {
      throw new Error('Pip/move calculator did not return the expected cent-lot estimate.');
    }
    await page.locator('#toolTabs button').filter({ hasText: 'Risk / reward' }).click();
    await page.locator('#toolRr button').filter({ hasText: 'Calculate' }).click();
    if (!(await page.locator('#rrResult').textContent()).includes('2.00:1')) throw new Error('Default BUY risk/reward calculation failed.');
    await page.locator('#rrSide').selectOption('SELL');
    await page.locator('#toolRr button').filter({ hasText: 'Calculate' }).click();
    if (!(await page.locator('#rrResult').textContent()).includes('Check SELL')) throw new Error('Risk/reward accepted invalid SELL stop/target sides.');

    // Saved maximum risk must flow into and constrain position sizing.
    await page.locator('.top button[aria-label="Profile and settings"]').click();
    await page.locator('#maxRisk').fill('0.5');
    await page.locator('#settings button').filter({ hasText: 'Save preferences' }).click();
    await page.locator('nav.bottom button[data-screen="tools"]').click();
    await page.locator('#toolTabs button').filter({ hasText: 'Position size' }).click();
    if (await page.locator('#pRisk').inputValue() !== '0.5') throw new Error('Saved maximum risk was not applied to position sizing.');
    await page.locator('#pRisk').fill('1');
    await page.locator('#toolPosition button').filter({ hasText: 'Calculate' }).click();
    if (!(await page.locator('#pResult').textContent()).includes('Above saved max risk')) throw new Error('Position sizing did not enforce the saved maximum risk.');

    // Authenticated Firebase push registration and cloud alert creation/deletion.
    await page.locator('nav.bottom button[data-screen="alerts"]').click();
    await page.locator('#alerts button').filter({ hasText: 'Add alert' }).click();
    if (!(await page.locator('#alertOverlay').evaluate(el => el.classList.contains('open')))) {
      throw new Error('Add alert did not open the alert popup.');
    }
    await page.locator('#alertLevel').fill('2700');
    await page.locator('#alertForm button').filter({ hasText: 'Set price alert' }).click();
    await page.waitForTimeout(1200);
    const alertListText = await page.locator('#alertList').textContent();
    if (!alertListText.includes('2700')) {
      const status = await page.locator('#alertStatus').textContent();
      const notificationStatus = await page.locator('#notificationSetupStatus').textContent();
      throw new Error('Cloud alert did not appear. Alert list: ' + alertListText + ' | Alert status: ' + status + ' | Notification status: ' + notificationStatus + ' | Dialogs: ' + dialogs.join(' || ') + ' | Worker calls: ' + workerCalls.join(', '));
    }
    await page.locator('#alertList button').filter({ hasText: 'Delete' }).click();
    await page.waitForFunction(() => document.querySelector('#alertList')?.textContent.includes('No active alerts'));
    if (!(await page.locator('#alertList').textContent()).includes('No active alerts')) throw new Error('Cloud alert deletion failed.');

    // Returning to Home must make the next Android/browser Back press show Exit,
    // never replay the previous Alerts tab from the navigation history.
    await page.locator('nav.bottom button[data-screen="home"]').click();
    await page.evaluate(() => history.back());
    await page.waitForFunction(() => document.querySelector('#ngrExitModal')?.classList.contains('open'), { timeout: 5000 });
    if (!(await page.locator('#home').evaluate(el => el.classList.contains('active')))) {
      throw new Error('Back from Home navigated away instead of keeping Home active.');
    }
    if (await page.locator('#alerts').evaluate(el => el.classList.contains('active'))) {
      throw new Error('Back from Home replayed the previous Alerts screen.');
    }
    await page.locator('#ngrExitModal button').filter({ hasText: 'Wait' }).click();
    if (await page.locator('#ngrExitModal').evaluate(el => el.classList.contains('open'))) {
      throw new Error('Wait did not dismiss the exit confirmation.');
    }
    // Reopen the confirmation before testing Exit; Wait intentionally closes it.
    await page.evaluate(() => showExitConfirm());
    await page.waitForFunction(() => document.querySelector('#ngrExitModal')?.classList.contains('open'));
    // Exit must request two Back traversals: first consumes the guard entry,
    // second leaves the standalone app/browser history instead of calling blocked window.close().
    await page.evaluate(() => {
      window.__exitBackCalls = 0;
      history.back = () => { window.__exitBackCalls += 1; };
    });
    await page.locator('#ngrExitModal button').filter({ hasText: 'Exit' }).click();
    if (await page.evaluate(() => window.__exitBackCalls) !== 1) throw new Error('Exit did not start Android Back navigation.');
    await page.evaluate(() => window.dispatchEvent(new PopStateEvent('popstate', { state: { ngrApp: true, screen: 'home', base: true } })));
    if (await page.evaluate(() => window.__exitBackCalls) !== 2) throw new Error('Exit did not leave the app after consuming its navigation guard.');
    if (await page.evaluate(() => window.ngrExitRequested)) throw new Error('Exit navigation flag was not cleared.');

    // Full-screen chart route must open as a separate page.
    await page.locator('nav.bottom button[data-screen="charts"]').click();
    const popupPromise = page.waitForEvent('popup', { timeout: 5000 }).catch(() => null);
    await page.locator('#charts button').filter({ hasText: 'Open full-screen landscape chart' }).click();
    const popup = await popupPromise;
    const chartPage = popup || page; // Browsers may block popups and use the app's same-tab fallback.
    await chartPage.waitForLoadState('domcontentloaded');
    if (!chartPage.url().includes('gold-chart.html')) throw new Error('Full-screen chart did not open the expected page.');
    await chartPage.locator('.top button.primary').filter({ hasText: 'Full screen' }).click();
    if (!(await chartPage.locator('#chart').isVisible())) throw new Error('TradingView chart container is not visible.');
    if (!(await chartPage.evaluate(() => typeof window.goFull === 'function'))) throw new Error('Full-screen chart control is not wired.');

    if (pageErrors.length) throw new Error('Browser JavaScript errors: ' + pageErrors.join(' | '));
    console.log('PASS: Firebase session gate and Firestore counter mock, navigation, chart timeframe, calculators, max-risk enforcement, FCM registration, cloud alerts, Home exit confirmation, and full-screen chart route.');
  } finally {
    await browser.close();
  }
})().catch(error => {
  console.error(error);
  process.exit(1);
});
