// Start Pixel Office with its private Synty assets first. Uses Playwright's Edge/Chromium driver.
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const base = process.env.OFFICE_TEST_URL || 'http://localhost:7012';
const captureDir = process.env.OFFICE_SCREENSHOT_DIR;
const crewPath = '/office/assets/crew.glb';
const isCrewUrl = url => url.pathname === crewPath;
const skylinePath = '/office/assets/skyline.glb';
const stockPeople = path => path.startsWith('/synty/characters/');

async function checkCrew(page) {
  const clips = ['Idle_Loop', 'Walk_Loop', 'Walk_Formal_Loop', 'Sitting_Idle_Loop', 'Sitting_Talking_Loop',
    'Interact', 'Dance_Loop', 'PickUp_Table', 'Idle_Talking_Loop'];
  const issues = await page.evaluate(names => {
    const problems = [];
    const pelvises = new Set();
    for (const { body, look } of __office.agents) {
      const { character, model, actions } = body;
      const variants = [], meshes = [];
      model.traverse(node => {
        if (/^Crew_[a-z0-9]+$/.test(node.name)) variants.push(node);
        if (node.isMesh) meshes.push(node);
      });
      const selected = new Set();
      variants[0]?.traverseVisible(node => selected.add(node));
      if (character !== 'Crew_' + look || variants.length !== 1 || variants[0].name !== character ||
          !meshes.length || meshes.some(m => !selected.has(m) || !m.isSkinnedMesh)) problems.push(character + ' variant');
      if (meshes.some(m => !m.geometry.hasAttribute('color') || !m.material.vertexColors ||
          !m.material.isMeshStandardMaterial || m.material.color.getHex() !== 0xffffff || !m.material.toneMapped ||
          !m.castShadow || !m.receiveShadow)) problems.push(character + ' shading');
      const hip = model.getObjectByName('Pelvis');
      if (!hip || pelvises.has(hip)) problems.push(character + ' shared bones');
      pelvises.add(hip);
      if (Object.keys(actions).length !== 9 || names.some(name => !actions[name] ||
          actions[name].getClip() !== __office.MODELS.crew.clips.get(name) ||
          actions[name].getRoot() !== model)) problems.push(character + ' clips');
    }
    return problems;
  }, clips);
  assert.deepEqual(issues, []);
}

(async () => {
  const browser = await chromium.launch({ channel: process.env.OFFICE_TEST_BROWSER || 'msedge', headless: true });
  try {
    const page = await browser.newPage({ viewport: { width: 1800, height: 1120 } });
    const errors = [], requests = [];
    page.on('request', request => requests.push(new URL(request.url()).pathname));
    let servedSkyline = false, skylineVersion, crewVersion;
    page.on('response', response => {
      const url = new URL(response.url());
      if (isCrewUrl(url)) crewVersion = url.searchParams.get('v');
      if (url.pathname === skylinePath) {
        skylineVersion = url.searchParams.get('v');
        servedSkyline = response.ok() && !response.headers()['content-type']?.includes('text/html');
      }
    });
    page.on('pageerror', e => errors.push(e.message));
    page.on('console', message => {
      if (message.type()==='error' && /WebGL|THREE|shader|GL_INVALID/i.test(message.text())) errors.push(message.text());
    });
    const config = await (await page.request.get(`${base}/api/office-config`)).json();
    assert(config.syntyReady, 'Install the licensed Synty assets before running the 3D browser checks.');
    await page.goto(`${base}/?demo=1&night=0`);
    await page.waitForFunction(() => !!window.__office, null, { timeout: 120000 });
    assert.deepEqual(errors, []);
    assert.equal(await page.evaluate(() => __office.ROOMS.length), 8);
    assert(await page.evaluate(() => __office.agents.every(a => !a.body.robot && a.body.character && Object.keys(a.body.actions).length >= 8)));
    assert(requests.includes(skylinePath));
    assert(skylineVersion, 'Request the revised Skyline export with its own cache key');
    const skyline = await page.evaluate(() => !!__office.skyline);
    assert.equal(skyline, servedSkyline, 'A served GLB must validate and become the active office');
    if (skyline) {
      assert(await page.evaluate(() => {
        const { camera, composer, scene, skyline } = __office;
        const ao = composer.passes.find(pass => pass.gtaoMaterial);
        const panes = [];
        skyline.root.traverse(o => { if (skyline.glass.has(o.material)) panes.push(o); });
        return composer.passes.length === 5 && composer.passes.at(-1).isOutputPass &&
          ao.enabled && panes.length && panes.every(pane => camera.layers.test(pane.layers) &&
            !ao.camera.layers.test(pane.layers) && pane.material.envMap === scene.environment);
      }), 'Glass reflects the room and stays out of the contact shadow pass');
      assert(requests.includes(crewPath));
      assert(crewVersion, 'Request the revised crew export with its own cache key');
      assert(!requests.some(stockPeople), 'Custom cast must skip FBX people');
      await checkCrew(page);
      // Check deformed vertices after the initial blend, not bind-pose geometry bounds.
      await page.waitForFunction(() => __office.CAST.build.body.mixer.time > .4);
      const poses = await page.evaluate(async () => {
        const { Box3, Vector3 } = await import('/vendor/three/build/three.module.js');
        return [__office.CAST.jarvis, __office.CAST.build].map(a => {
          const { model } = a.body;
          a.group.updateMatrixWorld(true);
          const bounds = new Box3().setFromObject(model, true);
          const hip = model.getObjectByName('Pelvis').getWorldPosition(new Vector3());
          const seat = __office.SEATS[a.seatId];
          return { y: bounds.min.y, height: bounds.max.y, scale: model.scale.toArray(),
            seatOffset: Math.hypot(hip.x - seat.x, hip.z - seat.z), hipY: hip.y };
        });
      });
      for (const pose of poses) {
        assert(Math.abs(pose.y) < .04, 'Grounded shoes, lowest vertex at ' + pose.y);
        assert.deepEqual(pose.scale, [.91, .91, .91]);
      }
      assert(poses[0].height > 1.4 && poses[0].height < 1.85);
      assert(poses[1].seatOffset < .08 && poses[1].hipY > .35 && poses[1].hipY < .65, 'Seated over the chair');
      assert(!requests.some(path => path.startsWith('/synty/baked/')));
      assert.equal(await page.locator('#labels > *').count(), 0);
      assert(await page.evaluate(() => {
        const { scene, skyline, BAKED, rocket, controls } = __office;
        let campus = false;
        scene.traverse(o => { if (o.userData.prop || o.userData.outside || o.isSprite || o.geometry?.type === 'PlaneGeometry') campus = true; });
        return !campus && !BAKED.on && !!skyline.root.parent && !!rocket.group.parent &&
          !!skyline.orrery && skyline.beacons.size >= 2 && Math.hypot(controls.target.x - 13, controls.target.y, controls.target.z - 12) < 1e-6;
      }));
      if (captureDir) await page.screenshot({path:`${captureDir}/skyline-overview.png`});
      await page.locator('#immersive').click();
      assert.equal(await page.locator('aside').isVisible(), false);
      await page.keyboard.press('Escape');
      assert(await page.locator('#insp').isVisible());
      await page.keyboard.press('b');
      await page.locator('#bossPrompt').waitFor();
      assert(await page.evaluate(() => !!__office.scene.getObjectByName('Crew_lead')));
      await page.keyboard.press('e');
      assert(await page.locator('#insp .n').isVisible());
      assert.equal(await page.locator('#labels > *').count(), 0);
      await page.keyboard.press('b');
      await page.locator('#agentPicker').selectOption('hermes');
      assert.equal(await page.locator('#insp .n').innerText(), 'Hermes');
    } else await page.evaluate(() => __office.select(__office.CAST.hermes));
    await page.locator('.av img').waitFor();
    assert((await page.locator('.av img').getAttribute('src')).startsWith('data:image/png'));
    if (skyline) {
      const portrait = await page.locator('.av img').evaluate(async img => {
        await img.decode();
        const canvas = document.createElement('canvas');
        canvas.width = img.naturalWidth;
        canvas.height = img.naturalHeight;
        const ctx = canvas.getContext('2d');
        ctx.drawImage(img, 0, 0);
        const { data } = ctx.getImageData(0, 0, canvas.width, canvas.height);
        let top = canvas.height, colored = 0;
        for (let i = 0; i < data.length; i += 4) {
          if (data[i + 3] < 128) continue;
          top = Math.min(top, Math.floor(i / 4 / canvas.width));
          const [r, g, b] = data.subarray(i, i + 3);
          if (Math.max(r, g, b) - Math.min(r, g, b) > 15) colored++;
        }
        return { top: top / canvas.height, color: colored / (canvas.width * canvas.height) };
      });
      assert(portrait.top > 0 && portrait.top < .25, 'Hermes has headroom in the inspector');
      assert(portrait.color > .05, 'The portrait contains visible color');
      if (captureDir) {
        await page.waitForFunction(() => __office.camera.position.distanceTo(__office.controls.target) < 6.1);
        await page.screenshot({path:`${captureDir}/skyline-hermes.png`});
      }
    }
    await page.locator('#fit').click();
    await page.waitForTimeout(1500);
    await page.locator('[data-f="Agents"]').focus();
    await page.keyboard.press('Enter');
    assert.equal(await page.locator('[data-f="Agents"]').getAttribute('aria-pressed'), 'true');
    assert.equal(await page.locator('[data-f="all"]').getAttribute('aria-pressed'), 'false');
    if (skyline) {
      assert(await page.evaluate(() => __office.agents.every(a => a.group.visible === (a.org === 'Agents'))));
      await page.locator('[data-f="all"]').click();
    } else await page.waitForFunction(() => document.querySelector('.lbl.dim'));
    await page.locator('#lounge').click();
    await page.locator('#night').click();
    assert.equal(await page.getByRole('switch',{name:'Night mode'}).getAttribute('aria-checked'),'true');
    assert.equal(await page.locator('html').getAttribute('data-appearance'),'dark');
    if (skyline && captureDir) {
      await page.waitForFunction(() => __office.camera.position.distanceTo(__office.controls.target) < 13.1);
      await page.screenshot({path:`${captureDir}/skyline-lounge-night.png`});
    }
    await page.locator('#night').focus(); await page.keyboard.press('Space');
    assert.equal(await page.locator('#night').getAttribute('aria-checked'),'false','Keyboard switches back to day');
    assert.equal(await page.locator('html').getAttribute('data-appearance'),'light');
    assert.equal(await page.locator('#autoSky').getAttribute('aria-pressed'), 'false');
    await page.locator('#autoSky').click();
    assert.equal(await page.locator('#autoSky').getAttribute('aria-pressed'), 'true');
    await page.locator('#night').click();
    assert.equal(await page.locator('#autoSky').getAttribute('aria-pressed'), 'false');
    if (await page.locator('#night').getAttribute('aria-checked') === 'true') await page.locator('#night').click();
    const wasHigh = await page.locator('#quality').getAttribute('aria-pressed');
    await page.locator('#quality').focus(); await page.keyboard.press('Space');
    assert.equal(await page.locator('#quality').getAttribute('aria-pressed'), String(wasHigh !== 'true'));
    if (skyline) assert(await page.evaluate(() => {
      const { composer, scene } = __office;
      return composer.passes.filter(p => p.enabled).length === 2 &&
        !scene.children.some(o => o.isRectAreaLight && o.visible);
    }), 'Low quality keeps only the scene and output passes and hides area lights');
    await page.setViewportSize({ width: 390, height: 844 });
    await page.locator('#fit').click();
    assert(await page.locator('#zoomIn').isVisible());
    assert(await page.locator('#mobileMode').isVisible());
    await page.getByRole('button',{name:'Activity',exact:true}).click();
    assert(await page.locator('#activityPanel').isVisible());
    assert.equal(await page.locator('#insp').isVisible(),false);
    if (captureDir) await page.screenshot({path:`${captureDir}/office-phone-activity.png`});
    await page.locator('#night').click();
    assert.equal(await page.locator('html').getAttribute('data-appearance'),'dark');
    assert.equal(await page.locator('.aside-switch [data-panel="activity"]').evaluate(el=>getComputedStyle(el).color),'rgb(17, 17, 17)');
    await page.waitForTimeout(150); // Allow theme repaint before the visual capture.
    if (captureDir) await page.screenshot({path:`${captureDir}/office-phone-activity-dark.png`});
    await page.locator('#night').click();
    await page.getByRole('button',{name:'Inspector',exact:true}).focus(); await page.keyboard.press('Enter');
    assert(await page.locator('#insp').isVisible());
    assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    // Drag to move by default, right-drag or ROTATE to orbit.
    assert.equal(await page.locator('#rotate').getAttribute('aria-pressed'), 'false');
    await page.locator('#zoomIn').click(); await page.locator('#rotate').click();
    assert.equal(await page.locator('#rotate').getAttribute('aria-pressed'), 'true');
    // Exercise live routing too: unfamiliar agents/bots must never revert to robots.
    await page.route('**/api/office-config', route => route.fulfill({ json: { ...config, hqUrl: base } }));
    const blocked=[{id:'plan:fixture-task',kind:'plan',appId:'shop',appName:'Synthetic shop',taskId:'fixture-task',conversationId:'fixture-task',agentName:'Nova',title:'Review checkout',href:'#/app/shop/build/fixture-task'}];
    const namedTasks=[{id:'newer',conversationId:'fixture-live',appId:'shop',appName:'Synthetic shop',agentName:'Juniper',status:'running',model:'gpt-6.1',mode:'edit',title:'Current task'},{id:'older',conversationId:'fixture-live',appId:'shop',appName:'Synthetic shop',agentName:'Juniper',status:'done',model:'gpt-6.1',mode:'edit',title:'Older task'}];
    await page.route('**/api/office', route => route.fulfill({ json: {
      blockedWork: blocked,
      apps: [], tasks: namedTasks, crews: [], ships: [], proofs: [], activity: [], backup: {},
      jarvis: { reached: true, handoffs: [], agents: [
        { id: 'hermes', name: 'Hermes', busy: true, job: { text: 'Researching' } },
        { id: 'unfamiliar-agent', name: 'New coworker', waiting: true, job: { text: 'Review request' } },
      ], bots: [{ id: 'new-bot', name: 'New bot', state: 'working' }] },
    } }));
    await page.goto(`${base}/?night=0`);
    await page.waitForFunction(() => !!window.__office, null, { timeout: 120000 });
    assert.match(await page.locator('#mode').innerText(), /LIVE/);
    if (skyline) await checkCrew(page);
    assert(await page.evaluate(() => __office.agents.every(a => !a.body.robot && a.body.character)));
    assert.equal(await page.locator('#sWait').innerText(), '2');
    assert.equal(await page.evaluate(()=>__office.LIVE.agents.get('task:fixture-task').status),'waiting');
    await page.evaluate(()=>__office.select(__office.LIVE.agents.get('task:fixture-task')));
    assert.equal(await page.getByRole('link',{name:/OPEN IN HQ/}).getAttribute('href'),base+'/#/app/shop/canvas/build/fixture-task');
    assert.equal(await page.evaluate(()=>__office.LIVE.agents.get('task:fixture-task').name),'Nova');
    assert.equal(await page.evaluate(()=>__office.LIVE.agents.get('task:fixture-live').status),'working');
    assert.match(await page.evaluate(()=>__office.LIVE.agents.get('task:fixture-live').role),/Codex/);
    blocked[0].agentName='Aurora';
    await page.waitForFunction(()=>__office.LIVE.agents.get('task:fixture-task').name==='Aurora',{},{timeout:15000});
    await page.waitForFunction(()=>document.querySelector('#insp .n')?.textContent==='Aurora');
    assert.equal(await page.evaluate(()=>[...__office.LIVE.agents.keys()].filter(k=>k==='task:fixture-live').length),1);
    if(captureDir){
      for(const width of [1440,390]){
        await page.setViewportSize({width,height:900});
        await page.screenshot({path:`${captureDir}/office-named-${width}.png`});
      }
    }
    blocked.length=0;
    await page.waitForFunction(()=>!__office.LIVE.agents.has('task:fixture-task'),{},{timeout:15000});
    assert.equal(await page.locator('#sWait').innerText(),'1');
    assert(await page.evaluate(() => __office.LIVE.agents.has('agent:unfamiliar-agent') && __office.LIVE.agents.has('bot:new-bot')));
    assert.equal(await page.evaluate(() => __office.CAST.guard.doing), 'No apps reported by HQ');
    // An unreachable startup must recover without reload and must remove the sample cast.
    await page.unroute('**/api/office');
    let unavailable = true, feedReads = 0;
    const maliciousName = '<img src=x onerror="window.injected=1">';
    await page.route('**/api/office', route => {
      feedReads++;
      return unavailable ? route.fulfill({ status:503, json:{} }) : route.fulfill({ json:{
        apps:[{id:'jarvis',name:'Jarvis',status:'failed',url:'javascript:alert(1)'},{id:'bot',name:'Bot',status:'stopped'}],
        tasks:[],crews:[],ships:[],proofs:[],backup:{},
        activity:[{id:'unsafe',type:'agent.test',appName:maliciousName,summary:'<svg onload="window.injected=2">',at:new Date().toISOString()}],
        jarvis:{reached:true,handoffs:[],bots:[],agents:[{id:'unsafe',name:maliciousName,busy:true,job:{text:'<img src=x onerror="window.injected=3">'}}]},
      }});
    });
    await page.goto(`${base}/?q=low&night=0`);
    await page.waitForFunction(() => !!window.__office, null, { timeout:120000 });
    assert.match(await page.locator('#mode').innerText(), /DEMO.*RETRYING/);
    unavailable=false;
    await page.waitForFunction(() => document.querySelector('#mode').textContent === 'LIVE · HQ', {timeout:20000});
    assert(feedReads >= 2);
    assert.equal(await page.evaluate(() => !!__office.CAST.hermes),false,'Sample characters are removed');
    assert.equal(await page.evaluate(() => __office.CAST.guard.doing),'Jarvis is down');
    await page.evaluate(() => __office.select(__office.LIVE.agents.get('agent:unsafe')));
    assert((await page.locator('#insp').innerText()).includes(maliciousName));
    assert.equal(await page.locator('#insp a').count(),0,'Unsafe application URL is omitted');
    assert.equal(await page.locator('#feed img,#feed svg,.agent-name img,#insp img:not([src^="data:"])').count(),0);
    assert.equal(await page.evaluate(() => !!window.injected),false);
    unavailable=true;
    await page.waitForFunction(() => document.querySelector('#mode').textContent.includes('LAST KNOWN'), {timeout:20000});
    assert.match(await page.evaluate(() => __office.CAST.guard.doing), /stale/);
    unavailable=false;
    await page.waitForFunction(() => document.querySelector('#mode').textContent === 'LIVE · HQ', {timeout:20000});
    await page.goto(`${base}/?demo=1&q=low`);
    await page.waitForFunction(() => !!window.__office, null, {timeout:120000});
    const beforeDemoReads=feedReads;
    await page.waitForTimeout(6500);
    assert.equal(feedReads,beforeDemoReads,'Explicit demo never polls live HQ');
    // Reduced motion follows OS changes without hiding live information or controls.
    await page.emulateMedia({reducedMotion:'reduce'});
    await page.waitForFunction(() => __office.reducedMotion);
    assert.equal(await page.evaluate(() => __office.controls.enableDamping),false);
    await page.locator('#fit').click();
    await page.waitForTimeout(150);
    const stillA=await page.evaluate(()=>{const a=__office.agents[0];return {time:a.body.mixer.time,camera:__office.camera.position.toArray(),pivot:__office.skyline?.orrery.rotation.y};});
    await page.waitForTimeout(300);
    const stillB=await page.evaluate(()=>{const a=__office.agents[0];return {time:a.body.mixer.time,camera:__office.camera.position.toArray(),pivot:__office.skyline?.orrery.rotation.y};});
    assert.equal(stillA.time,stillB.time,'Idle rig animations stop');
    assert(stillA.camera.every((v, i) => Math.abs(v - stillB.camera[i]) < 1e-8),'Camera settles immediately');
    assert.equal(stillA.pivot,stillB.pivot,'The orrery stops with reduced motion');
    if (captureDir) {
      await page.setViewportSize({width:1300,height:900});
      await page.screenshot({path:`${captureDir}/office-reduced-motion.png`});
    }
    await page.emulateMedia({reducedMotion:'no-preference'});
    await page.waitForFunction(() => !__office.reducedMotion);
    assert.equal(await page.evaluate(() => __office.controls.enableDamping),true);
    const layout = () => page.evaluate(() => JSON.stringify([__office.SEATS, __office.blocked]));
    const initialLayout = await layout();
    if (skyline) {
      await page.route(isCrewUrl, route => route.fulfill({status:404, body:''}));
      for (const override of ['&crew=legacy', '']) {
        requests.length = 0;
        await page.goto(`${base}/?demo=1&q=low${override}`);
        await page.waitForFunction(() => !!window.__office, null, {timeout:120000});
        assert.equal(requests.includes(crewPath), !override);
        assert(requests.some(stockPeople));
        assert(await page.evaluate(() => !!__office.skyline && !__office.MODELS.crew &&
          __office.agents.every(a => a.body.character.startsWith('SK_Chr_') && Object.keys(a.body.actions).length === 9)));
        assert.equal(await layout(), initialLayout);
      }
      await page.unroute(isCrewUrl);
    }
    requests.length = 0;
    await page.goto(`${base}/?demo=1&campus=1&q=low&baked=0`);
    await page.waitForFunction(() => !!window.__office, null, {timeout:120000});
    assert(!requests.includes(skylinePath));
    assert(!requests.includes(crewPath));
    assert(await page.evaluate(() => __office.CAST.hermes.body.character.startsWith('SK_Chr_')));
    assert(await page.evaluate(() => !__office.skyline && !!__office.MODELS.Desk_04 && !!__office.rocket.group.parent));
    assert.equal(await layout(), initialLayout);
    await page.route(url => url.pathname === skylinePath, route => route.fulfill({status:404, body:''}));
    await page.goto(`${base}/?demo=1&q=low&baked=0`);
    await page.waitForFunction(() => !!window.__office, null, {timeout:120000});
    assert(requests.includes(skylinePath));
    assert(await page.evaluate(() => !__office.skyline && !!__office.MODELS.Desk_04 && !!__office.CAST.hermes.body.character));
    assert.equal(await layout(), initialLayout);
    assert.deepEqual(errors, []);
    console.log(skyline ? 'Skyline and both campus fallback paths checked.' : 'Skyline asset unavailable. Only the campus paths were checked.');
    console.log('PASS: 8 rooms, human animation rigs and portraits, filtering, camera controls, mobile layout, and live unknown-agent/bot routing.');
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
