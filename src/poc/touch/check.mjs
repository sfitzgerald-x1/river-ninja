// Run with `node src/poc/touch/check.mjs`. Use Chromium's touch pipeline, not mouse emulation.
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { createServer } from 'vite';

const server = await createServer({ server: { host: '127.0.0.1', port: 5183, strictPort: true, watch: null, hmr: false } });
const browser = await chromium.launch({ headless: true, args: process.platform === 'darwin' ? ['--use-angle=metal', '--enable-gpu'] : [] });
try {
  await server.listen();
  const url = 'http://127.0.0.1:5183/pages/touch.html';
  const errors = [];
  const onError = err => errors.push(err.message);
  const page = await browser.newPage({ isMobile: true, hasTouch: true, viewport: { width: 390, height: 844 } });
  // Software WebGL can take longer than Playwright's default 30 s to load a new scene.
  page.setDefaultNavigationTimeout(180_000);
  page.setDefaultTimeout(120_000);
  page.on('pageerror', onError);
  const cdp = await page.context().newCDPSession(page);
  const send = (type, ...touchPoints) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints });
  // Chromium won't let Playwright resize a window in automatic fullscreen.
  const resize = async (width, height) => {
    await page.evaluate(() => document.fullscreenElement && document.exitFullscreen());
    await page.setViewportSize({ width, height });
  };
  const read = selector => page.locator(selector).textContent();
  const expectText = (selector, text) => page.waitForFunction(([s, t]) => document.querySelector(s).textContent.includes(t), [selector, text]);
  const button = name => page.locator(`[data-action="${name}"]`);
  const hint = page.locator('.touch-hint');
  const shot = name => page.screenshot({ path: `shots/touch-${name}.png` });
  await page.goto(url, { waitUntil: 'networkidle' });
  await button('jump').waitFor();
  assert.equal(await button('interact').count(), 0);
  assert.equal(await hint.isVisible(), false);
  const sizes = await page.locator('.rn-touch button:visible').evaluateAll(bs => bs.map(b => Math.min(b.offsetWidth, b.offsetHeight)));
  assert.equal(sizes.length, 9);
  assert.equal(await page.locator('.ability.locked:visible').count(), 3);
  assert.ok(sizes.every(size => size >= 48));
  await shot('portrait');
  const face = button('heavy').locator('text');
  const center = async name => {
    const b = await button(name).boundingBox();
    return { id: 2, x: b.x + b.width / 2, y: b.y + b.height / 2 };
  };
  await button('heavy').tap();
  await expectText('#last', 'attack');
  await shot('attack');

  const left = { id: 1, x: 86, y: 685 }, right = { id: 2, x: 240, y: 395 };
  await send('touchStart', left);
  await page.locator('.stick.live').waitFor();
  left.y -= 60;
  await send('touchMove', left);
  await expectText('#held', 'sprint');
  assert.equal(await read('#move'), '0.00, 1.00');
  await shot('stick');
  const box = await button('jump').boundingBox();
  const moved = { ...right, x: right.x + 40 };
  // Queue the drag without a round trip that could exceed the hold threshold on SwiftShader.
  await Promise.all([
    send('touchStart', left, right),
    send('touchMove', left, moved),
    send('touchStart', left, moved, { id: 3, x: box.x + box.width / 2, y: box.y + box.height / 2 }),
  ]);
  await expectText('#look', '80, 0');
  await expectText('#held', 'jump + sprint');
  assert.equal(await read('#held'), 'jump + sprint');
  await shot('multi');
  await send('touchEnd');
  await expectText('#held', '—');
  assert.equal(await read('#last'), 'jump');
  await send('touchStart', right);
  await page.waitForTimeout(300);
  assert.equal(await read('#held'), '—');
  await send('touchEnd');
  await expectText('#held', '—');

  // Simulate the browser losing an end before it reaches the controls.
  const dropEnd = async () => {
    await page.evaluate(() => window.addEventListener('touchend', e => e.stopImmediatePropagation(),
      { capture: true, once: true }));
    await send('touchEnd');
  };
  await send('touchStart', { ...left, y: left.y + 60 });
  await send('touchMove', left);
  await expectText('#held', 'sprint');
  await dropEnd();
  await send('touchStart', right);
  await send('touchEnd');
  await expectText('#last', 'sprint');
  await expectText('#held', '—');
  assert.equal(await read('#move'), '0.00, 0.00');
  assert.equal(await page.locator('.stick.live').count(), 0);

  // Recycle the lost charge's ID for a new stick before any other event arrives.
  const charge = await center('heavy');
  await send('touchStart', charge);
  await expectText('#held', 'chargeAttack');
  // Through the actual actor → shared HUD → mobile seal. The timer alone cannot fill this ring.
  await expectText('[data-action="heavy"] text', 'Heavy');
  await expectText('[data-action="heavy"] text', 'Spin');
  assert.equal(await button('heavy').locator('.progress').getAttribute('stroke-dashoffset'), '0');
  await dropEnd();
  const reused = { ...left, id: right.id };
  await send('touchStart', reused);
  await expectText('#held', '—');
  await expectText('[data-action="heavy"] text', 'Attack');
  await send('touchMove', { ...reused, x: reused.x + 60 });
  await expectText('#move', '1.00, 0.00');
  assert.equal(await read('#held'), 'sprint');
  await send('touchEnd');
  await expectText('#held', '—');

  // Pinch out from near the centre; check the scale during and after, not just on reload.
  await page.evaluate(() => {
    window.touchLog = [];
    for (const type of ['touchstart', 'touchmove', 'touchend']) {
      window.addEventListener(type, e => window.touchLog.push([e.type, e.defaultPrevented, visualViewport.scale]));
    }
  });
  await send('touchStart', { id: 1, x: 165, y: 400 }, { id: 2, x: 225, y: 400 });
  for (let d = 20; d <= 120; d += 20) {
    await send('touchMove', { id: 1, x: 165 - d, y: 400 }, { id: 2, x: 225 + d, y: 400 });
  }
  await send('touchEnd');
  await page.touchscreen.tap(280, 410);
  await page.touchscreen.tap(280, 410);
  const zoom = await page.evaluate(() => {
    const canvas = document.querySelector('#game');
    const gestures = ['gesturestart', 'gesturechange', 'gestureend'].map(type =>
      !canvas.dispatchEvent(new Event(type, { cancelable: true, bubbles: true })));
    return { gestures, log: window.touchLog, scale: visualViewport.scale, scroll: [scrollX, scrollY] };
  });
  console.log('Pinch / double tap:', zoom);
  assert.ok(zoom.log.some(([type]) => type === 'touchmove'));
  assert.ok(zoom.log.every(([, prevented, scale]) => prevented && scale === 1));
  assert.ok(zoom.gestures.every(Boolean));
  assert.equal(zoom.scale, 1);
  assert.deepEqual(zoom.scroll, [0, 0]);

  // Rotate mid-sprint and mid-charge. Do not lift either finger before checking the reset.
  await send('touchStart', { ...left, y: left.y + 60 }, charge);
  await send('touchMove', left, charge);
  await expectText('#held', 'chargeAttack');
  await expectText('#held', 'sprint');
  assert.equal(await read('#move'), '0.00, 1.00');
  await resize(844, 390);
  await expectText('#held', '—');
  assert.equal(await read('#move'), '0.00, 0.00');
  assert.equal(await page.locator('.stick.live').count(), 0);
  const fresh = { id: 3, x: 90, y: 300 };
  await send('touchStart', left, right, fresh);
  await page.locator('.stick.live').waitFor();
  await send('touchMove', left, right, { ...fresh, x: fresh.x + 60 });
  await expectText('#move', '1.00, 0.00');
  assert.equal(await read('#held'), 'sprint');
  await shot('rotated');
  await send('touchEnd');
  await page.goto(url + '?target&abilities', { waitUntil: 'networkidle' });
  // The lesson can expire during a slow WebGL load. Only the HUD harness tests its lifetime.
  if (await hint.isVisible()) await shot('first-lesson');
  await button('sneak').tap();
  await expectText('#held', 'sneak');
  await expectText('[data-action="heavy"] text', 'Silent kill');
  assert.equal(await button('interact').count(), 0);
  await shot('landscape');
  await button('heavy').tap();
  await expectText('#last', 'attack');
  await expectText('[data-action="heavy"] text', 'Attack');

  for (const [name, width, height] of [['landscape', 844, 390], ['portrait', 390, 844]]) {
    await resize(width, height);
    await page.goto(url + '?heavy&abilities', { waitUntil: 'networkidle' });
    await button('heavy').waitFor();
    await shot('heavy-' + name);
    await button('heavy').tap();
    await expectText('#last', 'attack');
  }
  await page.goto(url + '?abilities', { waitUntil: 'networkidle' });
  const ammo = Number(await read('.ammo'));
  assert.ok(ammo > 0);
  await button('throw').tap();
  await expectText('#last', 'throw');
  await expectText('.ammo', String(ammo - 1));
  const pips = button('ability2').locator('.pip.filled');
  assert.equal(await pips.count(), 3);
  await button('ability2').tap();
  await expectText('#last', 'ability2');
  assert.equal(await pips.count(), 2);
  await button('ability1').tap();
  await expectText('#last', 'ability1');
  await button('ability3').tap();
  await expectText('#last', 'ability3');
  assert.equal(await page.locator('.ability.active').count(), 2);
  await shot('abilities');
  await button('throw').tap();
  await expectText('#last', 'throw');
  assert.equal(await page.locator('[data-action="ability3"].active').count(), 0);
  const arc = name => button(name).locator('.progress').getAttribute('stroke-dashoffset');
  assert.equal(await arc('ability3'), '100'); // vanish spent, jump still free
  const phase = await button('ability3').boundingBox();
  const phaseTap = { id: 2, x: phase.x + 24, y: phase.y + 24 };
  const stickStart = { id: 1, x: 75, y: 700 };
  const pushed = { ...stickStart, x: 120 };
  await send('touchStart', stickStart);
  await send('touchMove', pushed);
  await send('touchStart', pushed, phaseTap);
  await expectText('#last', 'ability3');
  assert.equal(await arc('ability3'), '100');
  await shot('free-phase');
  await send('touchEnd');

  // Drive the real touch layer and Input one fixed step at a time.
  await page.route('**/touch-harness', r => r.fulfill({ contentType: 'text/html', body:
    '<meta name="viewport" content="width=device-width,initial-scale=1"><canvas style="position:fixed;inset:0;width:100%;height:100%"></canvas>' }));
  await page.goto(new URL('/touch-harness', url).href);
  await page.evaluate(async () => {
    const { createTouchControls } = await import('/src/ui/touch/index.ts');
    const { Input } = await import('/src/core/input.ts');
    const { ABILITY_ORDER } = await import('/src/core/contract.ts');
    const canvas = document.querySelector('canvas');
    const input = new Input(canvas);
    let touch = createTouchControls(input, canvas);
    window.resetLessons = () => {
      touch.dispose();
      touch = createTouchControls(input, canvas);
    };
    window.sample = () => input.sample();
    window.look = () => input.takeLook(0);
    window.hud = (state, count, cooldown, shuriken = 5, nearby = false, fire = 3, phase = 1, active = 0, windup) => {
      const slots = [{ active }, { charges: fire, chargesMax: 3 }, { charges: phase, chargesMax: 1, active }];
      const player = { kind: 'player', pos: { x: 0, y: 0, z: 0 }, hp: 5 };
      const guard = { kind: 'ninja', ninjaClass: 'heavy', pos: { x: 0, y: 0, z: 6 }, hp: 5 };
      touch.update({
        player, run: { state }, paused: false, dead: state === 'dead', prompt: null, lockOn: null,
        charge: windup?.charge ?? 0, chargeStage: windup?.stage,
        shuriken, affordances: typeof nearby === 'string' && nearby !== 'heavy' ? [nearby] : nearby ? ['throw'] : [],
        abilities: ABILITY_ORDER.map((id, i) => ({ id, ...slots[i], unlocked: i < count, cooldown, cooldownMax: 8 })),
      }, nearby === 'heavy' ? [player, guard] : [player]);
    };
  });
  // Let the real motor decide which dodge breaks crouch. Check the button before any further touch can repaint it.
  await page.evaluate(async () => {
    const { rig } = await import('/src/mechanics/player/testkit.ts');
    const { flatLevel } = await import('/src/mechanics/player/kickkit.ts');
    const { TrainingDummy } = await import('/src/mechanics/shared/testing/stubs.ts');
    const r = rig({ x: 0, y: 0, z: 0 }, { level: flatLevel([]) });
    window.alertGuard = () => { r.sim.add(new TrainingDummy({ id: 801, pos: { x: 0, y: 0, z: 10 }, awareness: 'alert' })); };
    window.stepPlayer = n => {
      for (let i = 0; i < n; ++i) r.step(window.sample());
      return { crouched: r.p.body.crouched, mode: r.p.motor.mode, quiet: !!r.p.body.stealthRoll };
    };
  });
  const step = (n = 1) => page.evaluate(n => window.stepPlayer(n), n);
  const sneak = button('sneak');
  const expectSneak = async on => {
    assert.equal(await sneak.getAttribute('aria-pressed'), String(on));
    assert.equal(await sneak.evaluate(b => b.classList.contains('held')), on);
  };
  for (const alert of [false, true]) {
    if (alert) await page.evaluate(() => window.alertGuard());
    await sneak.tap();
    assert.equal((await step(5)).crouched, true);
    await expectSneak(true);
    await button('dodge').tap();
    const roll = await step();
    assert.equal(roll.mode, 'dodge');
    assert.equal(roll.quiet, !alert);
    await expectSneak(!alert);
    assert.deepEqual(await step(80), { crouched: !alert, mode: 'ground', quiet: false });
    await expectSneak(!alert);
    if (!alert) {
      await sneak.tap();
      assert.equal((await step()).crouched, false);
      await expectSneak(false);
    }
  }
  await sneak.tap();
  assert.equal((await step(5)).crouched, true);
  await button('jump').tap();
  assert.equal((await step()).mode, 'air');
  await expectSneak(false);
  await step();
  console.log('PASS: quiet roll stays lit and crouched, one tap stands; alerted dodge and jump clear Sneak.');

  // No render loop here: only explicit HUD updates can advance or expire the lesson.
  await page.evaluate(() => window.hud('running', 0, 0, 1, false));
  assert.equal(await hint.isVisible(), false);
  await page.evaluate(() => window.hud('running', 0, 0, 1, true));
  assert.equal(await hint.isVisible(), true);
  const swordLesson = 'Attack: tap for quick, hold for heavy. Full ring: spin.';
  assert.equal(await hint.textContent(), swordLesson);
  assert.equal(await button('heavy').getAttribute('aria-label'), swordLesson);
  for (let i = 0; i < 10; i++) {
    assert.equal(await face.textContent(), 'Attack');
    await button('heavy').tap();
    const quick = await page.evaluate(() => window.sample());
    assert.ok(quick.pressed.attack && !quick.pressed.heavy);
    assert.equal(await page.evaluate(() => window.sample().released.attack), true);
  }
  assert.equal(await face.textContent(), 'Attack');
  await page.evaluate(() => window.hud('running', 0, 0, 1, true));
  assert.equal(await hint.textContent(), 'Tap Star to throw');
  await button('throw').tap();
  const thrown = await page.evaluate(() => window.sample());
  assert.ok(thrown.pressed.throw && !thrown.pressed.attack);
  assert.equal(await hint.isVisible(), false);
  await page.evaluate(() => window.hud('running', 0, 0, 0));
  assert.equal(await read('.ammo'), '0');
  const star = await button('throw').boundingBox();
  await page.touchscreen.tap(star.x + 24, star.y + 24);
  const empty = await page.evaluate(() => window.sample());
  assert.ok(!empty.pressed.throw && !empty.pressed.attack);
  await page.evaluate(() => window.hud('running', 0, 0, 2, true));
  assert.equal(await read('.ammo'), '2');
  assert.equal(await hint.isVisible(), false);
  const heavyTap = await center('heavy');
  await page.touchscreen.tap(240, 390);
  const light = await page.evaluate(() => window.sample());
  assert.ok(!light.pressed.attack && !light.pressed.chargeAttack && !light.pressed.throw);
  await send('touchStart', heavyTap);
  await send('touchMove', { ...heavyTap, x: heavyTap.x - 15 });
  await send('touchEnd');
  assert.ok(await page.evaluate(() => window.sample().pressed.attack));
  await page.evaluate(() => window.sample());
  await page.evaluate(() => window.hud('running', 3, 0, 0, 'heavy'));
  assert.equal(await hint.isVisible(), false);
  await send('touchStart', heavyTap);
  await page.waitForTimeout(250);
  const stroke = await page.evaluate(() => window.sample());
  assert.ok(stroke.pressed.chargeAttack && !stroke.pressed.heavy && !stroke.pressed.attack);
  assert.equal(await hint.isVisible(), false);
  for (const [stage, charge, offset] of [['heavy', .55, '45'], ['heavy', .999, '1'], ['spin', 1, '0']]) {
    await page.evaluate(w => window.hud('running', 3, 0, 5, false, 3, 1, 0, w), { stage, charge });
    assert.equal(await face.textContent(), stage === 'spin' ? 'Spin' : 'Heavy');
    assert.equal(await arc('heavy'), offset);
  }
  await send('touchMove', { ...heavyTap, x: heavyTap.x - 100 });
  assert.equal(await page.evaluate(() => window.sample().down.chargeAttack), true);
  assert.deepEqual(await page.evaluate(() => window.look()), { x: 0, y: 0 });
  await send('touchEnd');
  assert.equal(await page.evaluate(() => window.sample().released.chargeAttack), true);
  await page.evaluate(() => { window.hud('running', 3, 0); window.hud('running', 3, 0, 5, 'heavy'); });
  assert.equal(await hint.isVisible(), false);
  assert.equal(await face.textContent(), 'Attack');
  assert.equal(await arc('heavy'), '100');
  for (let n = 0; n <= 3; n++) {
    await page.evaluate(n => window.hud('running', n, 4), n);
    assert.equal(await page.locator('.ability:visible:not(.locked)').count(), n);
  }
  assert.equal(await arc('ability1'), '50');
  const berserk = await button('ability1').boundingBox();
  await page.touchscreen.tap(berserk.x + 24, berserk.y + 24);
  // An earned power on cooldown still reaches Combat for denial feedback, never as a sword tap.
  const cooling = await page.evaluate(() => window.sample());
  assert.ok(cooling.pressed.ability1 && !cooling.pressed.attack && !cooling.pressed.heavy);
  await page.evaluate(() => window.hud('running', 3, 7, 5, false, 0, 0, 2));
  assert.equal(await arc('ability1'), '60');
  assert.equal(await arc('ability3'), '60');
  assert.equal(await pips.count(), 0);
  assert.equal(await page.locator('.ability[aria-disabled="true"]').count(), 2);
  await page.evaluate(() => window.hud('running', 3, 7, 5, false, 1, 0));
  assert.equal(await pips.count(), 1);
  assert.equal(await arc('ability3'), '100');
  assert.notEqual(await button('ability3').getAttribute('aria-disabled'), 'true');
  await button('ability2').tap();
  const blast = await page.evaluate(() => window.sample());
  assert.ok(blast.pressed.ability2 && !blast.pressed.throw && !blast.pressed.attack);
  await send('touchStart', stickStart);
  await send('touchMove', pushed);
  await send('touchStart', pushed, phaseTap);
  const teleport = await page.evaluate(() => window.sample());
  assert.ok(teleport.pressed.ability3 && teleport.move.x > 0.8 && !teleport.pressed.attack);
  await send('touchEnd');
  await page.evaluate(() => { window.sample(); window.hud('running', 3, 0); });
  await button('ability3').tap();
  const invisible = await page.evaluate(() => window.sample());
  assert.ok(invisible.pressed.ability3 && !invisible.move.x && !invisible.move.y);
  for (const [width, height] of [[320, 568], [568, 320], [780, 330], [780, 360], [390, 844], [844, 390], [768, 1024], [1024, 768]]) {
    await resize(width, height);
    const boxes = await page.locator('.rn-touch button:visible').evaluateAll(bs => bs.map(b => b.getBoundingClientRect().toJSON()));
    assert.equal(boxes.length, 9);
    const blade = await center('heavy'), star = await center('throw');
    assert.ok(blade.x > star.x && blade.y > star.y && blade.y < (await center('dodge')).y);
    assert.ok((await center('ability3')).y < star.y);
    assert.equal(await page.evaluate(() => document.elementFromPoint(innerWidth - 2, innerHeight / 2).tagName), 'CANVAS');
    for (const b of boxes) {
      assert.ok(b.width >= 48 && b.height >= 48 && b.left >= 0 && b.right <= width && b.top >= 0 && b.bottom <= height);
      // Circular hit targets in the fan: compare center distances, not empty bounding-box corners.
      for (const a of boxes) if (a !== b) {
        const gap = Math.hypot(a.x + a.width / 2 - b.x - b.width / 2, a.y + a.height / 2 - b.y - b.height / 2);
        assert.ok(gap >= (a.width + b.width) / 2 + 3, `${width}×${height} target clearance`);
      }
    }
  }
  // Model the Android back gesture: start at the bezel, cross Attack, then lose the pointer.
  await resize(780, 330);
  const blade = await center('heavy');
  await page.evaluate(() => { window.sample(); window.look(); });
  await send('touchStart', { ...blade, x: 779 });
  await send('touchMove', blade);
  await send('touchCancel');
  assert.ok((await page.evaluate(() => window.look())).x < 0);
  const edge = await page.evaluate(() => window.sample());
  assert.ok(!edge.pressed.attack && !edge.pressed.chargeAttack);
  // Android may also cancel an already sampled hold near the edge. Do not signal release.
  await send('touchStart', { ...blade, x: blade.x + 35 });
  await page.waitForTimeout(250);
  assert.ok(await page.evaluate(() => window.sample().down.chargeAttack));
  await send('touchMove', { ...blade, x: 779 });
  await send('touchCancel');
  const lost = await page.evaluate(() => window.sample());
  assert.ok(!lost.down.chargeAttack && !lost.released.chargeAttack && !lost.pressed.attack);
  assert.deepEqual(await page.evaluate(() => window.look()), { x: 0, y: 0 });
  for (const state of ['dead', 'won']) {
    await page.evaluate(s => window.hud(s, 3, 0), state);
    assert.equal(await page.locator('.rn-touch').isHidden(), true);
    await page.touchscreen.tap(state === 'dead' ? 100 : 700, 220);
    assert.equal(await page.evaluate(() => window.sample().pressed.attack), true);
    await page.evaluate(() => window.hud('running', 0, 0));
    assert.equal(await page.locator('.ability:visible:not(.locked)').count(), 0);
    assert.equal(await page.evaluate(() => window.sample().released.attack), true);
  }
  // Fresh player, same guard throughout. Sword lesson stays up until tapped, then yields to throw.
  await page.evaluate(() => {
    window.resetLessons();
    window.hud('running', 3, 0, 5, 'heavy');
    window.hud('running', 3, 0, 5, 'heavy');
  });
  assert.equal(await hint.isVisible(), true);
  assert.equal(await hint.textContent(), swordLesson);
  await button('heavy').tap();
  await page.evaluate(() => window.hud('running', 3, 0, 5, 'heavy'));
  assert.equal(await hint.isVisible(), true);
  assert.equal(await hint.textContent(), 'Tap Star to throw');
  await button('throw').tap();
  await page.evaluate(() => window.hud('running', 3, 0, 5, 'heavy'));
  assert.equal(await hint.isVisible(), false);
  for (const action of ['finish', 'assassinate', 'plunge']) {
    await page.evaluate(cue => {
      window.sample();
      window.hud('running', 3, 0, 5, cue);
    }, action);
    assert.equal(await face.textContent(), action === 'assassinate' ? 'Silent kill' : action[0].toUpperCase() + action.slice(1));
    assert.equal(await hint.isVisible(), false);
    await send('touchStart', await center('heavy'));
    const strike = await page.evaluate(() => window.sample());
    assert.ok(strike.pressed.attack && !strike.pressed.chargeAttack);
    await send('touchEnd');
    assert.ok(!await page.evaluate(() => window.sample().pressed.attack));
  }
  await page.close();
  const desktop = await browser.newPage();
  desktop.setDefaultNavigationTimeout(180_000);
  desktop.on('pageerror', onError);
  await desktop.goto(url, { waitUntil: 'networkidle' });
  assert.equal(await desktop.locator('.rn-touch').isHidden(), true);
  // Hybrid device: a fine primary pointer does not preclude a first real touch.
  await desktop.locator('#game').evaluate(canvas => {
    const first = new Touch({ identifier: 0, target: canvas, clientX: 90, clientY: 320 });
    canvas.dispatchEvent(new TouchEvent('touchstart', { touches: [first], changedTouches: [first], bubbles: true, cancelable: true }));
  });
  await desktop.locator('.stick.live').waitFor();
  await desktop.evaluate(() => window.dispatchEvent(new Event('blur')));
  assert.equal(await desktop.locator('.stick.live').count(), 0);
  // A move alone must also repaint if the stick owner disappeared from the live list.
  await desktop.locator('#game').evaluate(canvas => {
    const contact = (identifier, clientX) => new Touch({ identifier, target: canvas, clientX, clientY: 320 });
    const start = [contact(1, 100), contact(2, 900)];
    canvas.dispatchEvent(new TouchEvent('touchstart', { touches: start, changedTouches: start }));
    if (!document.querySelector('.stick.live')) throw new Error('Stick failed to start');
    const moved = [contact(2, 940)];
    canvas.dispatchEvent(new TouchEvent('touchmove', { touches: moved, changedTouches: moved }));
  });
  assert.equal(await desktop.locator('.stick.live').count(), 0);
  assert.deepEqual(errors, []);
  console.log('PASS: 6 base + 3 lockable thumb targets, sword lesson + ten taps, sliding tap and hold, edge swipe + cancelled charge, Finish/Silent kill/Plunge, move + look + jump, tap, hold, lost ends + reused IDs, zoom guards, rotation reset + reacquisition, shuriken count + hint, tap assassination, Berserk, Dragon’s Breath pips, vanish + throw + zero-charge Phase jump, cooldowns, restart, desktop, no page errors.');
} finally {
  await browser.close();
  await server.close();
}
