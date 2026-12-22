// Checks the office in a real browser. Start Pixel Office first. Each scenario has its own page and
// they run a few at a time; `node tests/office3d-browser.cjs live` runs just the named ones.
const { chromium, webkit, devices } = require('playwright');
const assert = require('node:assert/strict');
const base = process.env.OFFICE_TEST_URL || 'http://localhost:7012';
const captureDir = process.env.OFFICE_SCREENSHOT_DIR;
const HOUSE = '/office/assets/house/', PEOPLE = '/office/assets/people/';
const under = folder => url => url.pathname.startsWith(folder);

async function open(page, query) {
  await page.goto(`${base}/?${query}`);
  await page.waitForFunction(() => !!window.__office, null, { timeout: 120000 });
}
const shot = (page, name) => captureDir && page.screenshot({ path: `${captureDir}/${name}.png` });
const pressed = (page, id) => page.locator(id).getAttribute('aria-pressed');
const checkPeople = page => page.evaluate(() => {
  const problems = [], hips = new Set();
  for (const { id, body } of __office.agents) {
    const hip = body.model.getObjectByName('Pelvis'); let meshes = 0;
    body.model.traverse(o => { if (o.isMesh) { meshes++; if (!o.isSkinnedMesh || !o.castShadow || !o.receiveShadow) problems.push(`${id} mesh`); } });
    if (!meshes || !hip || hips.has(hip)) problems.push(`${id} rig`);
    hips.add(hip);
    if (Object.keys(body.actions).length !== 9) problems.push(`${id} clips`);
  }
  return problems;
}).then(problems => assert.deepEqual(problems, []));

const scenarios = {
  // The building, the people in it and what a click does.
  async scene(page, requests) {
    await open(page, 'demo=1&night=0&q=high');
    assert(await page.evaluate(() => !!__office.house && !!__office.house.root.parent && !!__office.rocket.group.parent && !__office.BAKED.on));
    assert.equal(await page.evaluate(() => __office.ROOMS.length), 9);
    assert.deepEqual(requests.filter(path => path.startsWith('/synty/')), [], 'The new office needs no licensed files');
    assert.equal(requests.filter(path => path.startsWith(PEOPLE)).length, 18);
    await checkPeople(page);
    assert(await page.evaluate(() => {
      const { camera, composer, house } = __office, ao = composer.passes.find(pass => pass.gtaoMaterial); let glass = 0, wrong = 0;
      house.root.traverse(o => { if (o.material?.name === 'Glass') { glass++; if (!camera.layers.test(o.layers) || ao.camera.layers.test(o.layers)) wrong++; } });
      return composer.passes.at(-1).isOutputPass && ao.enabled && glass && !wrong;
    }), 'Glass is visible but stays out of the contact shadow pass');
    await page.waitForFunction(() => __office.CAST.build.body.mixer.time > .4);
    const poses = await page.evaluate(async () => {
      const { Box3, Vector3 } = await import('/vendor/three/build/three.module.js');
      return [__office.CAST.jarvis, __office.CAST.build].map(a => {
        a.group.updateMatrixWorld(true);
        const box = new Box3().setFromObject(a.body.model, true), hip = a.body.model.getObjectByName('Pelvis').getWorldPosition(new Vector3()), seat = __office.SEATS[a.seatId];
        return { low: box.min.y, high: box.max.y, away: Math.hypot(hip.x - seat.x, hip.z - seat.z), hip: hip.y };
      });
    });
    for (const pose of poses) assert(Math.abs(pose.low) < .05, `Shoes on the floor, lowest point ${pose.low}`);
    assert(poses[0].high > 1.6 && poses[0].high < 2);
    assert(poses[1].away < .1 && poses[1].hip > .4 && poses[1].hip < .75, 'Seated over the chair');
    await shot(page, 'office-day');
    // The view stays clear until somebody matters.
    assert.equal(await page.locator('.name:visible').count(), 0);
    await page.locator('#immersive').click();
    assert.equal(await page.locator('aside').isVisible(), false);
    await page.keyboard.press('Escape');
    assert(await page.locator('#insp').isVisible());
    await page.keyboard.press('b');
    await page.locator('#bossPrompt').waitFor();
    await page.keyboard.press('e');
    assert(await page.locator('#insp .n').isVisible());
    await page.keyboard.press('b');
    await page.getByRole('button', { name: 'Everyone', exact: true }).click();
    await page.locator('.person', { hasText: 'Hermes' }).click();
    assert.equal(await page.locator('#insp .n').innerText(), 'Hermes');
    assert.equal(await page.locator('.name:visible').innerText(), 'Hermes');
    const portrait = await page.locator('.card .face img').evaluate(async img => {
      await img.decode();
      const canvas = Object.assign(document.createElement('canvas'), { width: img.naturalWidth, height: img.naturalHeight }), g = canvas.getContext('2d');
      g.drawImage(img, 0, 0);
      const { data } = g.getImageData(0, 0, canvas.width, canvas.height); let top = canvas.height, colored = 0;
      for (let i = 0; i < data.length; i += 4) {
        if (data[i + 3] < 128) continue;
        top = Math.min(top, Math.floor(i / 4 / canvas.width));
        if (Math.max(...data.subarray(i, i + 3)) - Math.min(...data.subarray(i, i + 3)) > 15) colored++;
      }
      return { top: top / canvas.height, color: colored / (canvas.width * canvas.height) };
    });
    assert(portrait.top > 0 && portrait.top < .25, 'Hermes has headroom in the portrait');
    assert(portrait.color > .05, 'The portrait contains visible color');
    await page.waitForTimeout(1500);
    await shot(page, 'office-hermes');
  },

  async controls(page) {
    await open(page, 'demo=1&night=0&q=high');
    await page.locator('[data-f="Agents"]').focus(); await page.keyboard.press('Enter');
    assert.equal(await pressed(page, '[data-f="Agents"]'), 'true');
    assert.equal(await pressed(page, '[data-f="all"]'), 'false');
    assert(await page.evaluate(() => __office.agents.every(a => a.group.visible === (a.org === 'Agents'))));
    assert.equal(await page.locator('.person').count(), await page.evaluate(() => __office.agents.filter(a => a.org === 'Agents').length));
    await page.locator('[data-f="all"]').click();
    // Whoever needs you is one press away and wears a visible bib.
    assert(await page.locator('#waiting').isDisabled());
    await page.evaluate(() => { __office.CAST.cortex.status = 'waiting'; document.querySelector('[data-f="all"]').click(); });
    await page.waitForFunction(() => [...document.querySelectorAll('.lbl[data-s=waiting] .name')].some(n => n.style.display !== 'none'));
    const night = page.getByRole('switch', { name: 'Night mode' });
    await page.locator('#lounge').click();
    await page.locator('#night').click();
    assert.equal(await night.getAttribute('aria-checked'), 'true');
    assert.equal(await page.locator('html').getAttribute('data-appearance'), 'dark');
    await page.waitForTimeout(1500); await shot(page, 'office-night');
    await page.locator('#night').focus(); await page.keyboard.press('Space');
    assert.equal(await night.getAttribute('aria-checked'), 'false', 'Keyboard switches back to day');
    assert.equal(await pressed(page, '#autoSky'), 'false');
    await page.locator('#autoSky').click();
    assert.equal(await pressed(page, '#autoSky'), 'true');
    await page.locator('#night').click();
    assert.equal(await pressed(page, '#autoSky'), 'false');
    if (await night.getAttribute('aria-checked') === 'true') await page.locator('#night').click();
    await page.locator('#quality').focus(); await page.keyboard.press('Space');
    assert.equal(await pressed(page, '#quality'), 'false');
    assert(await page.evaluate(() => __office.composer.passes.filter(p => p.enabled).length === 2 && !__office.house.pool.mirror.visible), 'Low detail keeps only the scene and output passes');
    await page.locator('#zoomIn').click(); await page.locator('#rotate').click();
    assert.equal(await pressed(page, '#rotate'), 'true');
    assert(await page.evaluate(() => [...document.querySelectorAll('button:not([hidden]),a[href]')].every(b => (b.getAttribute('aria-label') || b.textContent).trim())), 'Every control has a name');
  },

  async phone(page) {
    await page.setViewportSize({ width: 390, height: 844 });
    await open(page, 'demo=1&night=0');
    for (const id of ['#zoomIn', '#fit', '#night', '#mode', '#waiting']) assert(await page.locator(id).isVisible(), id);
    assert(await page.evaluate(() => {
      const box = id => document.querySelector(id).getBoundingClientRect(), all = ['.plate', '.tools', '.navigation'].map(box);
      return document.documentElement.scrollWidth <= innerWidth && all.every(b => b.left >= 0 && b.right <= innerWidth) && all[0].bottom <= all[1].top && all[1].bottom <= all[2].top;
    }), 'Controls fit without overlapping');
    await page.getByRole('button', { name: 'Activity', exact: true }).click();
    assert(await page.locator('#activityPanel').isVisible());
    assert.equal(await page.locator('#insp').isVisible(), false);
    await page.locator('#night').click(); await page.waitForTimeout(300); await shot(page, 'office-phone-activity-dark');
    await page.getByRole('button', { name: 'People', exact: true }).focus(); await page.keyboard.press('Enter');
    assert(await page.locator('#insp').isVisible());
    await shot(page, 'office-phone');
  },

  // Unfamiliar agents and bots are people too; blocked tasks follow HQ.
  async live(page) {
    const config = await (await page.request.get(`${base}/api/office-config`)).json();
    await page.route('**/api/office-config', route => route.fulfill({ json: { ...config, hqUrl: base } }));
    const blocked = [{ id: 'plan:fixture-task', kind: 'plan', appId: 'shop', appName: 'Synthetic shop', taskId: 'fixture-task', conversationId: 'fixture-task', agentName: 'Nova', title: 'Review checkout', href: '#/app/shop/build/fixture-task' }];
    const task = { conversationId: 'fixture-live', appId: 'shop', appName: 'Synthetic shop', agentName: 'Juniper', model: 'gpt-6.1', mode: 'edit' };
    await page.route('**/api/office', route => route.fulfill({ json: {
      blockedWork: blocked, apps: [], crews: [], ships: [], proofs: [], activity: [], backup: {},
      tasks: [{ ...task, id: 'newer', status: 'running', title: 'Current task' }, { ...task, id: 'older', status: 'done', title: 'Older task' }],
      jarvis: { reached: true, handoffs: [], bots: [{ id: 'new-bot', name: 'New bot', state: 'working' }], agents: [
        { id: 'hermes', name: 'Hermes', busy: true, job: { text: 'Researching' } }, { id: 'unfamiliar-agent', name: 'New coworker', waiting: true, job: { text: 'Review request' } }] },
    } }));
    await open(page, 'night=0&q=low');
    assert.equal(await page.locator('#mode').innerText(), 'Live from HQ');
    await checkPeople(page);
    assert.equal(await page.locator('#sWait').innerText(), '2');
    assert.equal(await page.evaluate(() => __office.LIVE.agents.get('task:fixture-task').status), 'waiting');
    await page.evaluate(() => __office.select(__office.LIVE.agents.get('task:fixture-task')));
    assert.equal(await page.getByRole('link', { name: 'Open in HQ' }).getAttribute('href'), `${base}/#/app/shop/canvas/build/fixture-task`);
    assert.equal(await page.evaluate(() => __office.LIVE.agents.get('task:fixture-task').name), 'Nova');
    assert.equal(await page.evaluate(() => __office.LIVE.agents.get('task:fixture-live').status), 'working');
    assert.match(await page.evaluate(() => __office.LIVE.agents.get('task:fixture-live').role), /Codex/);
    blocked[0].agentName = 'Aurora';
    await page.waitForFunction(() => document.querySelector('#insp .n')?.textContent === 'Aurora', null, { timeout: 15000 });
    assert.equal(await page.evaluate(() => [...__office.LIVE.agents.keys()].filter(k => k === 'task:fixture-live').length), 1);
    await page.getByRole('button', { name: 'Everyone', exact: true }).click();
    await page.locator('.person', { hasText: 'Aurora' }).waitFor();
    await page.locator('#waiting').click();
    assert.match(await page.locator('.card .state').innerText(), /Needs you/);
    blocked.length = 0;
    await page.waitForFunction(() => !__office.LIVE.agents.has('task:fixture-task'), null, { timeout: 15000 });
    assert.equal(await page.locator('#sWait').innerText(), '1');
    assert(await page.evaluate(() => __office.LIVE.agents.has('agent:unfamiliar-agent') && __office.LIVE.agents.has('bot:new-bot')));
    assert.equal(await page.evaluate(() => __office.CAST.guard.doing), 'No apps reported by HQ');
  },

  // An unreachable startup recovers without reload, drops the sample cast, and treats names as text.
  async recovery(page) {
    const config = await (await page.request.get(`${base}/api/office-config`)).json();
    await page.route('**/api/office-config', route => route.fulfill({ json: { ...config, hqUrl: base } }));
    let unavailable = true, reads = 0; const hostile = '<img src=x onerror="window.injected=1">';
    await page.route('**/api/office', route => {
      reads++;
      return unavailable ? route.fulfill({ status: 503, json: {} }) : route.fulfill({ json: {
        apps: [{ id: 'jarvis', name: 'Jarvis', status: 'failed', url: 'javascript:alert(1)' }, { id: 'bot', name: 'Bot', status: 'stopped' }],
        tasks: [], crews: [], ships: [], proofs: [], backup: {},
        activity: [{ id: 'unsafe', type: 'agent.test', appName: hostile, summary: '<svg onload="window.injected=2">', at: new Date().toISOString() }],
        jarvis: { reached: true, handoffs: [], bots: [], agents: [{ id: 'unsafe', name: hostile, busy: true, job: { text: '<img src=x onerror="window.injected=3">' } }] },
      } });
    });
    const mode = text => page.waitForFunction(want => document.querySelector('#mode').textContent === want, text, { timeout: 20000 });
    await open(page, 'q=low&night=0');
    assert.equal(await page.locator('#mode').innerText(), 'Sample day, trying HQ');
    unavailable = false; await mode('Live from HQ');
    assert(reads >= 2);
    assert.equal(await page.evaluate(() => !!__office.CAST.hermes), false, 'Sample characters are removed');
    assert.equal(await page.evaluate(() => __office.CAST.guard.doing), 'Jarvis is down');
    assert((await page.locator('#roster').innerText()).includes(hostile));
    await page.evaluate(() => __office.select(__office.LIVE.agents.get('agent:unsafe')));
    assert((await page.locator('#insp').innerText()).includes(hostile));
    assert.equal(await page.locator('#insp a').count(), 0, 'Unsafe application URL is omitted');
    assert.equal(await page.locator('#feed img,#feed svg,.agent-name img,#insp img:not([src^="data:"])').count(), 0);
    assert.equal(await page.evaluate(() => !!window.injected), false);
    unavailable = true; await mode('Reconnecting, last known data');
    assert.match(await page.evaluate(() => __office.CAST.guard.doing), /stale/);
    unavailable = false; await mode('Live from HQ');
    await open(page, 'demo=1&q=low');
    const before = reads; await page.waitForTimeout(6500);
    assert.equal(reads, before, 'Explicit demo never polls live HQ');
  },

  async motion(page) {
    await open(page, 'demo=1&q=low');
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.waitForFunction(() => __office.reducedMotion);
    assert.equal(await page.evaluate(() => __office.controls.enableDamping), false);
    await page.locator('#fit').click(); await page.waitForTimeout(150);
    const still = () => page.evaluate(() => ({ time: __office.agents[0].body.mixer.time, camera: __office.camera.position.toArray(), shoe: __office.house.turntable.rotation.y }));
    const a = await still(); await page.waitForTimeout(300); const b = await still();
    assert.equal(a.time, b.time, 'Idle animations stop');
    assert(a.camera.every((v, i) => Math.abs(v - b.camera[i]) < 1e-8), 'Camera settles immediately');
    assert.equal(a.shoe, b.shoe, 'The turntable stops');
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    await page.waitForFunction(() => !__office.reducedMotion);
    assert.equal(await page.evaluate(() => __office.controls.enableDamping), true);
  },

  // Safari's engine, desktop and iPhone (needs `npx playwright install webkit`).
  async safari() {
    const browser = await webkit.launch();
    try {
      await Promise.all([{ viewport: { width: 1440, height: 900 } }, devices['iPhone 15']].map(async (options, i) => {
        const page = await (await browser.newContext(options)).newPage(), errors = [];
        page.on('pageerror', e => errors.push(e.message));
        await open(page, 'demo=1&q=low');
        assert(await page.evaluate(() => !!__office.house && !document.getElementById('loading')));
        await page.waitForTimeout(1000); await shot(page, `office-safari-${i}`);
        assert.deepEqual(errors, []);
      }));
    } finally { await browser.close(); }
  },

  // A load that can't finish says so.
  async stopped(page) {
    const context = await page.context().browser().newContext(), other = await context.newPage(), text = other.locator('#loadingText');
    await other.addInitScript(() => { const get = HTMLCanvasElement.prototype.getContext; HTMLCanvasElement.prototype.getContext = function (kind, ...rest) { return /webgl/.test(kind) ? null : get.call(this, kind, ...rest); }; });
    await other.goto(`${base}/?demo=1`);
    await text.filter({ hasText: 'needs 3D graphics' }).waitFor();
    const third = await context.newPage();
    await third.route('**/track-layout.mjs', route => route.fulfill({ status: 404, body: '' }));
    await third.goto(`${base}/?demo=1`);
    await third.locator('#loadingText').filter({ hasText: "couldn't open" }).waitFor({ timeout: 60000 });
    await context.close();
  },

  // With files missing, the licensed people or the whole licensed campus stand in.
  async fallback(page, requests) {
    const config = await (await page.request.get(`${base}/api/office-config`)).json();
    if (!config.syntyReady) return console.log('SKIPPED fallback: the licensed Synty assets are not installed here.');
    await page.route(under(PEOPLE), route => route.fulfill({ status: 404, body: '' }));
    await open(page, 'demo=1&q=low');
    assert(await page.evaluate(() => !!__office.house && !__office.MODELS.crew && __office.agents.every(a => a.body.character.startsWith('SK_Chr_') && (() => { let dressed = false; a.body.model.traverse(o => { if (o.material?.map) dressed = true; }); return dressed; })() && Object.keys(a.body.actions).length === 9)));
    await page.route(under(HOUSE), route => route.fulfill({ status: 404, body: '' }));
    await open(page, 'demo=1&q=low&baked=0');
    const layout = () => page.evaluate(() => JSON.stringify([__office.SEATS, __office.blocked]));
    const campus = () => page.evaluate(() => !__office.house && !!__office.MODELS.Desk_04 && !!__office.CAST.hermes.body.character && !!__office.rocket.group.parent);
    assert(await campus()); const first = await layout();
    requests.length = 0;
    await open(page, 'demo=1&campus=1&q=low&baked=0');
    assert(!requests.some(path => path.startsWith(HOUSE)));
    assert(await campus()); assert.equal(await layout(), first);
    await page.waitForTimeout(500); await shot(page, 'office-campus');
  },
};

(async () => {
  const names = process.argv.slice(2).length ? process.argv.slice(2) : Object.keys(scenarios), queue = [...names]; let failed = 0;
  const browser = await chromium.launch({ channel: process.env.OFFICE_TEST_BROWSER || 'msedge', headless: true, args: ['--enable-gpu', '--ignore-gpu-blocklist'] });
  const worker = async () => {
    for (let name; (name = queue.shift());) {
      const page = await browser.newPage({ viewport: { width: 1600, height: 960 } }), errors = [], requests = [], from = Date.now();
      page.on('request', request => requests.push(new URL(request.url()).pathname));
      page.on('pageerror', e => errors.push(e.message));
      page.on('console', m => { if (m.type() === 'error' && /WebGL|THREE|shader|GL_INVALID/i.test(m.text())) errors.push(m.text()); });
      try { await scenarios[name](page, requests); assert.deepEqual(errors, []); console.log(`PASS ${name} (${((Date.now() - from) / 1000).toFixed(0)} s)`); }
      catch (error) { failed++; console.error(`FAIL ${name}`, errors, error); }
      await page.close();
    }
  };
  try { await Promise.all([worker(), worker(), worker()]); } finally { await browser.close(); }
  console.log(failed ? `${failed} of ${names.length} scenarios failed` : `All ${names.length} scenarios passed`);
  process.exitCode = failed ? 1 : 0;
})();
