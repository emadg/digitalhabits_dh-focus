import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { Browser } from './harness.mjs';

const clean = b => assert.deepEqual(b.errors, []);

/** Open the popup, drawn at the given size (jsdom has no layout of its own). */
async function openPopup(b, width = 310, height = 500) {
    const p = await b.popup();
    p.window.document.body.getBoundingClientRect = () => ({ width, height });
    p.root = p.window.document.documentElement;
    p.fire = (type, x, y) => p.el('popup-resize-handle').dispatchEvent(
        Object.assign(new p.window.MouseEvent(type, { bubbles: true, cancelable: true, clientX: x, clientY: y }), { pointerId: 1 }));
    p.drag = (left, down) => { p.fire('pointerdown', 5, 495); p.fire('pointermove', 5 - left, 495 + down); p.fire('pointerup', 5 - left, 495 + down); };
    p.size = () => ['width', 'height'].map(side => p.root.style.getPropertyValue('--popup-' + side));
    return p;
}

/** The popup's own stylesheets, for tests that check how something looks. */
function addStyles(p, ...files) {
    for (const file of files) {
        const style = p.window.document.createElement('style');
        style.textContent = fs.readFileSync(new URL('../Shared (Extension)/Resources/' + file, import.meta.url), 'utf8');
        p.window.document.head.append(style);
    }
}

test('size: the normal one until dragged, then kept for every site', async () => {
    const b = new Browser();
    await b.open('https://www.reddit.com/');
    let p = await openPopup(b);
    assert.deepEqual(p.size(), ['', '']);
    assert.equal(p.root.classList.length, 0, 'no size class');
    assert.ok(p.el('popupSizeReset').disabled);
    p.fire('pointerdown', 5, 495);
    p.fire('pointermove', -85, 545);
    assert.equal(p.el('popup-resize-size').textContent, '400 × 550', 'shows the size while dragging');
    assert.deepEqual(p.size(), ['', ''], 'applies on letting go');
    p.fire('pointerup', -85, 545);
    assert.deepEqual(p.size(), ['400px', '550px']);
    assert.ok(p.el('popup-resize-size').hidden);
    p.close();

    await b.open('https://example.com/');
    p = await openPopup(b, 400, 550);
    assert.deepEqual(p.size(), ['400px', '550px'], 'the same on another site');
    assert.deepEqual(Object.keys(b.data.sync), [], 'nothing saved per site');
    await p.click('popupSizeReset');
    assert.deepEqual(p.size(), ['', ''], 'back to normal');
    p.close();
    p = await openPopup(b);
    assert.deepEqual(p.size(), ['', ''], 'and stays normal');
    clean(b);
});

test('size: stays within what browsers allow, and one side can change alone', async () => {
    const b = new Browser();
    await b.open('https://www.reddit.com/');
    const p = await openPopup(b);
    p.drag(90, 2);
    assert.deepEqual(p.size(), ['400px', ''], 'a height that was not dragged stays automatic');
    p.drag(5000, 5000);
    assert.deepEqual(p.size(), ['800px', '600px']);
    p.drag(-5000, -5000);
    assert.deepEqual(p.size(), ['280px', '300px']);
    p.fire('dblclick', 5, 495);
    assert.deepEqual(p.size(), ['', ''], 'double-click for normal');
    p.fire('pointerdown', 5, 495);
    p.fire('pointercancel', 5, 495);
    p.fire('pointerup', -85, 545);
    assert.deepEqual(p.size(), ['', ''], 'an interrupted drag changes nothing');
    p.close();
    for (const popupSize of ['no', '{"width":"9"}', '{"width":9999,"height":1}']) {
        b.popupStore = { popupSize };
        const q = await openPopup(b);
        assert.deepEqual(q.size(), popupSize.includes('9999') ? ['800px', '300px'] : ['', ''], popupSize);
        q.close();
    }
    clean(b);
});

test('size: arrow keys work, and the corner works with Settings open or locked', async () => {
    const b = new Browser({ allSettingsLocked: true });
    await b.open('https://www.reddit.com/');
    const p = await openPopup(b);
    p.el('popup-resize-handle').dispatchEvent(new p.window.KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true, cancelable: true }));
    assert.deepEqual(p.size(), ['330px', '']);
    await p.click('help-icon-btn');
    assert.equal(p.el('faq-dropdown').style.display, 'block');
    assert.equal(p.el('popup-resize-handle').tabIndex, -1, 'Settings keeps Tab to itself');
    p.drag(90, 60);
    assert.deepEqual(p.size(), ['400px', '560px']);
    await p.click('popup-resize-handle');
    assert.equal(p.el('faq-dropdown').style.display, 'block', 'a click on the corner leaves Settings open');
    await p.click('popupSizeReset');
    assert.deepEqual(p.size(), ['', ''], 'the reset works while locked');
    p.window.document.dispatchEvent(new p.window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
    await b.clock.advance(50);
    assert.equal(p.el('popup-resize-handle').tabIndex, 0);
    clean(b);
});

test('size: left to the system on phones and tablets', async () => {
    const b = new Browser();
    b.userAgent = 'iPhone';
    b.popupStore = { popupSize: '{"width":500,"height":500}' };
    await b.open('https://www.reddit.com/');
    const p = await openPopup(b);
    assert.deepEqual(p.size(), ['', '']);
    assert.equal(p.el('popup-resize-handle'), null);
    assert.equal(p.el('popupSizeReset'), null, 'and no row for it');
    clean(b);
});

test('style: comfortable until compact is picked, on every site, also while locked', async () => {
    const b = new Browser({ allSettingsLocked: true });
    await b.open('https://www.reddit.com/');
    let p = await openPopup(b);
    assert.equal(p.el('uiStyle').value, 'comfortable');
    assert.ok(!p.root.classList.contains('compact-ui'));
    assert.ok(!p.el('uiStyle').disabled);
    await p.type('uiStyle', 'compact');
    assert.ok(p.root.classList.contains('compact-ui'), 'applies at once');
    p.close();

    await b.open('https://example.com/');
    p = await openPopup(b);
    assert.equal(p.el('uiStyle').value, 'compact');
    assert.ok(p.root.classList.contains('compact-ui'));
    await p.type('uiStyle', 'comfortable');
    assert.ok(!p.root.classList.contains('compact-ui'));
    assert.ok(!('uiStyle' in b.data.sync));
    clean(b);
});

test('style: number boxes and menus in compact match the text beside them, and each other', async () => {
    const b = new Browser({ redditAccessDelayStatus: true });
    await b.open('https://www.reddit.com/');
    const p = await openPopup(b);
    addStyles(p, 'popup.css', 'popup_layout.css');
    const look = el => { const { fontSize, padding } = p.window.getComputedStyle(el); return `${fontSize}, ${padding}`; };
    const boxes = [...p.window.document.querySelectorAll('input[type="number"]')];
    assert.deepEqual(boxes.map(el => el.id).sort(), ['accessDelayRepeatSeconds', 'accessDelaySeconds', 'defaultDelaySeconds', 'defaultRepeatSeconds', 'waitTime']);
    for (const el of boxes) assert.equal(look(el), '16px, 6px', el.id + ' in comfortable');
    await p.type('uiStyle', 'compact');
    const label = p.window.document.querySelector('label[for="waitTime"]');
    assert.equal(p.window.getComputedStyle(label).fontSize, '13px');
    for (const el of boxes) assert.equal(look(el), '13px, 4px 6px', el.id + ' in compact');
    for (const el of boxes) assert.equal(p.window.getComputedStyle(el).width, '56px', el.id);
    for (const el of p.window.document.querySelectorAll('.settings-select-trigger')) {
        const { fontSize, width } = p.window.getComputedStyle(el);
        assert.deepEqual([fontSize, width], ['13px', '104px'], el.id);
    }
    clean(b);
});

for (const [name, panel, hintText] of [
    ['FAQ', 'faq-panel', 'Click to see FAQs'],
    ['Defaults', 'defaults-panel', 'Click to see defaults'],
]) test(`sections: ${name} is closed each time the popup opens`, async () => {
    const b = new Browser();
    await b.open('https://www.reddit.com/');
    let p = await openPopup(b);
    p.window.HTMLElement.prototype.getClientRects = () => [1];
    addStyles(p, 'popup_layout.css');
    await p.click('help-icon-btn');
    const button = p.window.document.querySelector(`[aria-controls="${panel}"]`);
    const state = () => [button.getAttribute('aria-expanded'), p.el(panel).hidden];
    const hint = button.querySelector('.settings-collapse-hint');
    const hintShows = () => p.window.getComputedStyle(hint).display !== 'none';
    assert.equal(button.firstChild.textContent, name);
    assert.equal(hint.textContent, hintText);
    assert.ok(hintShows());
    assert.deepEqual(state(), ['false', true]);
    const inside = p.el(panel).querySelector('button, input:not([hidden])');
    assert.equal(inside.tabIndex, -1, 'closed: skipped by Tab');
    await p.click(button);
    assert.deepEqual(state(), ['true', false]);
    assert.ok(!hintShows(), 'no hint once it is open');
    assert.ok(button.tabIndex > 0);
    assert.equal(inside.tabIndex, button.tabIndex, 'open: Tab goes from the heading into it');
    await p.click(button);
    assert.deepEqual(state(), ['false', true]);
    await p.click(button);
    p.close();
    p = await openPopup(b);
    assert.ok(p.el(panel).hidden, 'closed again next time');
    p.window.openSettingsSectionOf(p.el(panel).querySelector('[id]')?.id ?? panel);
    assert.ok(!p.el(panel).hidden, 'opens when something in it is jumped to');
    clean(b);
});
