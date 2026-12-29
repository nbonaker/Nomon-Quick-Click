import assert from 'node:assert/strict';

export async function checkHoldSwitch(browser, origin, mockTextSlinger, aimAt) {
    const page = await browser.newPage({viewport:{width:1280, height:820}});
    page.setDefaultTimeout(10000);
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.route('https://**/*', r => r.abort());
    const mock = await mockTextSlinger(page, 'subword', [], () =>
        ['the', 'a', 'i', 'is', 'you', 'that', 'to', 'which']);
    await page.addInitScript(() => {
        window.headings = new Set();
        const draw = CanvasRenderingContext2D.prototype.fillText;
        CanvasRenderingContext2D.prototype.fillText = function(text, ...args) {
            if (['TAP', 'HOLD', 'SPACE', 'ENTER'].includes(text)) headings.add(text);
            draw.call(this, text, ...args);
        };
    });
    const ready = () => page.waitForFunction(() => testKeyboard.engine_snapshot.word_response_complete);
    const report = () => page.evaluate(() => quickClickExperiment.report());
    const open = async (layout, live = false) => {
        await page.goto(origin + '/html/oneclick.html?switches=1&mode=hold&experiment=1&reference=the&layout='
            + layout + (live ? '&holdMs=250' : ''));
        await page.evaluate(async live => {
            const mod = await import(document.getElementById('quickclick-module').src);
            clearInterval(mod.animationTimer);
            window.testKeyboard = mod.keyboard;
            window.sounds = [];
            testKeyboard.play_audio = enter => sounds.push(enter);
            window.ms = 0;
            if (!live) testKeyboard.hold.now = () => ms;
        }, live);
        await page.waitForFunction(() => testKeyboard.full_init);
        await ready();
        await page.keyboard.press('Enter');
        assert.ok(await page.locator('#instructions-overlay').isVisible());
        assert.equal(await page.locator('#hold-threshold').textContent(), live ? '250 ms' : '400 ms');
        await page.keyboard.press('Space');
        await page.keyboard.press('Enter');
        assert.equal(await page.evaluate(() => testKeyboard.focus), null);
        assert.deepEqual(await page.evaluate(() => [...headings].sort()), ['HOLD','TAP']);
        assert.equal((await report()).actions.length, 0);
    };
    // While the switch is down, advance both groups through a wrap, as can
    // happen at high speeds. Vary the frame interval to expose any rescoring.
    const move = () => page.evaluate(() => {
        const k = testKeyboard;
        let time = k.now();
        k.now = () => time;
        const ticks = Math.max(k.engine_snapshot.words.num_divs_time, k.engine_snapshot.letters.num_divs_time);
        for (let i = 0; i < ticks; i++) { time += .042; k.animate(); }
    });
    const release = async duration => {
        await page.evaluate(duration => { window.ms += duration; }, duration);
        await page.keyboard.up('Space');
    };
    const hold = async id => {
        await aimAt(page, id);
        await page.keyboard.down('Space');
        await release(400);
    };

    // Real timer. The word must already be committed before keyup, exactly once.
    await open('spin', true);
    await aimAt(page, 0);
    const down = await page.evaluate(() => testKeyboard.now());
    await page.keyboard.down('Space');
    await page.keyboard.down('Space');
    await move();
    await page.waitForFunction(() => testKeyboard.engine_snapshot.typed === 'the ');
    assert.equal(await page.locator('.press-sign').textContent(), 'Hold');
    assert.equal((await report()).actions[0].gesture.duration_ms, null);
    await page.keyboard.down('Space');
    await page.keyboard.up('Space');
    const result = await report();
    assert.deepEqual([result.switches, result.switch_mode, result.hold_ms], [1, 'hold', 250]);
    assert.equal(result.actions.length, 1);
    const [word] = result.actions;
    assert.deepEqual([word.key, word.physical_key, word.gesture.type, word.choice], ['enter','space','hold','the']);
    assert.equal(word.engine_time_s, down);
    assert.ok(word.gesture.duration_ms >= 250 && word.at_ms >= word.key_down_ms);
    assert.ok(Math.abs(await page.evaluate(() => testKeyboard.engine_snapshot.last_selection.location)) < .001);
    assert.deepEqual(await page.evaluate(() => sounds), [true]);

    await open('likely');
    await page.keyboard.down('Space');
    await page.evaluate(() => window.dispatchEvent(new Event('blur')));
    await release(500);
    assert.equal((await report()).actions.length, 0);
    mock.holdNext = true;
    await aimAt(page, 19, 'letters');
    await page.evaluate(() => {
        const time = testKeyboard.now() + .05; // Default letter offset.
        testKeyboard.now = () => time;
    });
    await page.keyboard.down('Space');
    await move();
    assert.equal((await report()).actions.length, 0);
    await release(130);
    assert.equal(await page.locator('.press-sign').textContent(), 'Tap');
    const [tap] = (await report()).actions;
    assert.deepEqual(tap.gesture, {type:'tap', duration_ms:130});
    assert.equal(tap.letter_log_likelihoods.indexOf(Math.max(...tap.letter_log_likelihoods)), 19);
    assert.equal(await page.evaluate(() => testKeyboard.engine_snapshot.word_response_complete), false);
    // A prediction appearing after keydown was never a visible target.
    await page.keyboard.down('Space');
    mock.release();
    await ready();
    await release(600);
    assert.equal((await report()).actions.length, 1);
    assert.deepEqual(await page.evaluate(() => sounds), [false]);
    assert.match(await page.locator('.press-sign').textContent(), /again/);

    await open('spinx');
    await page.keyboard.press('Space');
    await ready();
    await hold(86);
    assert.equal((await report()).actions.at(-1).choice, 'Respell');
    assert.equal((await report()).pending_letters, 1);
    await hold(85);
    await ready();
    assert.equal((await report()).pending_letters, 0);

    await open('eow');
    await hold(86); // More
    await aimAt(page, 1, 'letters'); // Go back
    await page.keyboard.down('Space');
    await move();
    await release(100);
    assert.equal((await report()).actions.at(-1).choice, 'Go back');
    await hold(86);
    await aimAt(page, 2, 'letters');
    await page.keyboard.press('Space');
    assert.equal(await page.evaluate(() => testKeyboard.settings.open), true);
    await page.evaluate(() => { testKeyboard.settings.t0 = performance.now() / 1000 - .05; });
    await page.keyboard.press('Space'); // First setting decreases letter speed.
    assert.equal(await page.evaluate(() => testKeyboard.rotate_index), 4);
    await page.keyboard.down('Space');
    await release(400);
    assert.equal(await page.evaluate(() => testKeyboard.settings.open), false);
    assert.equal(new URL(page.url()).searchParams.get('mode'), 'hold');
    assert.equal(new URL(page.url()).searchParams.get('letterSpeed'), '4');

    for (const layout of ['inline','top','top5','top6']) {
        await open(layout);
        const id = await page.evaluate(() => testKeyboard.engine_snapshot.words.clocks.find(c => c.active && c.label === 'the').id);
        await hold(id);
        assert.equal((await report()).output, 'the', layout);
    }
    assert.deepEqual(errors, []);
    await page.close();
    console.log('Tap and hold timing, key repeats, cancellation, stale predictions, menu and layout controls passed');
}
