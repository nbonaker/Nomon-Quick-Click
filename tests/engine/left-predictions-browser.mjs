import assert from 'node:assert/strict';
import {CLOCK_IDS} from '../../js/oneclick/engine/index.mjs';

export async function checkLeftPredictions(browser, origin, mockTextSlinger, aimAt) {
    const page = await browser.newPage({viewport:{width:1280, height:820}});
    page.setDefaultTimeout(10000);
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.route('https://**/*', route => route.abort());
    const words = ['the','a','i','is','you','that','to','which','in','would','and','how','there','for',
        'this','throughout','with','today','we','should','very','about'];
    await mockTextSlinger(page, 'subword', [], req => req.lane === 'eow-complete' ? ['a','i'] : words);
    const ready = () => page.waitForFunction(() => testKeyboard.engine_snapshot.word_response_complete);
    const open = async (layout, options = '', position = 'left') => {
        await page.goto(origin + '/html/oneclick.html?experiment=1&reference=the&layout=' + layout
            + '&predictionPosition=' + position + options);
        await page.evaluate(async () => {
            const mod = await import(document.getElementById('quickclick-module').src);
            clearInterval(mod.animationTimer);
            window.testKeyboard = mod.keyboard;
            testKeyboard.audio_checkbox.checked = false;
        });
        await page.waitForFunction(() => testKeyboard.full_init);
        await ready();
        await page.keyboard.press('Space');
    };
    const screenshot = async name => {
        if (!process.env.QUICKCLICK_LEFT_SCREENSHOTS) return;
        await page.evaluate(() => document.getAnimations().forEach(animation => animation.finish()));
        await page.screenshot({path:process.env.QUICKCLICK_LEFT_SCREENSHOTS + '/' + name + '.png'});
    };
    const check = async () => {
        const view = await page.evaluate(() => {
            const {keygrid, clockgrid, clockface_canvas: face, engine_snapshot: state} = testKeyboard;
            const menu = state.eow?.view === 'menu';
            const split = menu ? face.screen_width / 2 : keygrid.predictionWidth;
            const headings = [];
            const fill = face.ctx.fillText;
            face.ctx.fillText = function(text, x, y, ...args) {
                if (x < split && ['MENU','COMPLETE WORDS','WHOLE WORDS','AS TYPED'].includes(text)) {
                    headings.push({text, y, halfHeight:this.measureText(text).actualBoundingBoxAscent});
                }
                fill.call(this, text, x, y, ...args);
            };
            try { testKeyboard.render_word_clocks(); } finally { face.ctx.fillText = fill; }
            const letters = state.letters.clocks.filter(c => c.active).map(({id}) => clockgrid.clocks[id]);
            const cards = [...clockgrid.wordClocks].filter(([, c]) => c.face_canvas === face);
            return {
                overlaps: headings.filter(h => cards.some(([, c]) =>
                    Math.abs(c.y_pos - h.y) < c.radius * 1.45 + h.halfHeight)),
                position: quickClickExperiment.report().prediction_position,
                split, menu,
                active: state.valid_word_indices,
                displayed: [...clockgrid.wordClocks.keys()],
                labels: cards.map(([, c]) => c.text),
                columns: new Set(cards.map(([, c]) => c.x_pos)).size,
                left: cards.every(([id, c]) => c.x_pos - c.radius > 0 && c.x_pos + c.radius < split &&
                    c.y_pos - c.radius > 0 && c.y_pos + c.radius < face.screen_height &&
                    c.angle === state.words.clocks[id].angle),
                right: letters.every(c => c.x_pos - c.radius > split && c.x_pos + c.radius < face.screen_width),
                positions: letters.map(c => [c.x_pos, c.y_pos]),
            };
        });
        assert.equal(view.position, 'left');
        assert.deepEqual(view.overlaps, []);
        assert.ok(view.split > 0 && view.left && view.right);
        assert.deepEqual(new Set(view.displayed), new Set(view.active));
        if (!view.menu) assert.equal(view.positions.length, 27);
        return view;
    };
    const word = async id => {
        await aimAt(page, id);
        await page.keyboard.press('Enter');
        await ready();
    };
    for (const layout of ['spin','spinx','eow','top','top5','top6','likely']) {
        await open(layout);
        const start = await check();
        assert.equal(start.labels[0], 'the');
        await screenshot(layout + '-start');
        if (layout === 'eow') {
            await word(CLOCK_IDS.command);
            assert.deepEqual((await check()).labels, words.slice(3,7));
            await screenshot('more');
            await aimAt(page, 1, 'letters');
            await page.keyboard.press('Space'); // Go back
        }
        await aimAt(page, 19, 'letters');
        await page.keyboard.press('Space');
        await ready();
        assert.deepEqual((await check()).positions, start.positions);
        await screenshot(layout + '-typing');
        if (layout === 'spinx') {
            assert.deepEqual((await check()).labels.slice(-2), ['Respell','Undo spelling']);
            await word(CLOCK_IDS.command);
            assert.equal((await check()).labels.at(-1), 'Undo spelling');
        }
        if (layout === 'eow') {
            await word(CLOCK_IDS.command);
            await page.waitForFunction(() => testKeyboard.engine_snapshot.eow.view === 'menu');
            assert.match((await check()).labels.at(-1), /^“.*”$/);
            await screenshot('end-of-word');
            await aimAt(page, 1, 'letters');
            await page.keyboard.press('Space');
        }
        const id = await page.evaluate(() => testKeyboard.engine_snapshot.words.clocks.find(c => c.active && c.label === 'the').id);
        await word(id);
        assert.equal(await page.evaluate(() => testKeyboard.typed), 'the ');
        await check();
    }
    await open('likely', '&words=18');
    assert.deepEqual((await check()).labels, words.slice(0,18));
    await page.keyboard.press('Space');
    await ready();
    const dense = await check();
    assert.equal(dense.columns, 2);
    assert.equal(dense.labels.length, 19);
    await screenshot('dense');
    await page.setViewportSize({width:820, height:720});
    await page.waitForFunction(() => testKeyboard.keygrid_canvas.window_width === 820);
    await check();
    await screenshot('dense-narrow');
    await word(17);
    assert.equal(await page.evaluate(() => testKeyboard.typed), 'today ');

    await open('spin', '&switches=1&mode=hold&theme=bloom-dark');
    await page.keyboard.press('Space');
    await ready();
    await check();
    await screenshot('spin-hold');
    await open('likely', '&switches=1&rotations=.1');
    await page.evaluate(() => {
        const frames = Math.ceil(testKeyboard.engine_snapshot.letters.num_divs_time * 0.1);
        for (let i = 0; i < frames; i++) testKeyboard.animate();
    });
    await check();
    assert.equal(await page.evaluate(() => testKeyboard.focus.group), 'words');
    await screenshot('focus');

    for (const [layout, position, expected] of [['inline','left','inline'], ['spin','unknown','top']]) {
        await open(layout, '', position);
        assert.equal(await page.evaluate(() => quickClickExperiment.report().prediction_position), expected);
        assert.equal(await page.evaluate(() => testKeyboard.keygrid.predictionWidth), 0);
    }
    assert.deepEqual(errors, []);
    await page.close();
    console.log('Left predictions, EOW menus, dense lists, resize, switch modes and placement fallbacks passed');
}
