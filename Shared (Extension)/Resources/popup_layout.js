// popup_layout.js
//
// The popup's own look, the same on every site:
//   - its size, dragged from the bottom left corner and kept on this computer
//   - its style, Comfortable or Compact (html.compact-ui, popup_layout.css)
//   - Settings sections that open and close (.settings-collapse-btn)
// Runs in <head>, so a saved size is there before the popup is first drawn.
// On phones and tablets the system sizes the popup, so the size and style stay off.

(function () {
    const root = document.documentElement;
    const isMobile = /iPhone|iPad|iPod|Android/i.test(navigator.userAgent) ||
        (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

    // --- Size ---
    // Browsers draw popups up to 800 by 600 pixels.
    const SIZE_KEY = 'popupSize';
    const LIMITS = { width: [280, 800], height: [300, 600] };
    const clamp = (value, [min, max]) => Math.round(Math.min(max, Math.max(min, value)));

    /** { width, height } in pixels; a side that isn't there has its normal size. */
    function savedSize() {
        const size = {};
        try {
            const saved = JSON.parse(localStorage.getItem(SIZE_KEY)) || {};
            for (const side of ['width', 'height']) {
                if (Number.isFinite(saved[side])) size[side] = clamp(saved[side], LIMITS[side]);
            }
        } catch (e) { /* nothing usable saved */ }
        return size;
    }

    function applySize(size) {
        for (const side of ['width', 'height']) {
            root.classList.toggle(`popup-has-${side}`, !!size[side]);
            if (size[side]) root.style.setProperty(`--popup-${side}`, size[side] + 'px');
            else root.style.removeProperty(`--popup-${side}`);
        }
        const reset = document.getElementById('popupSizeReset');
        if (reset) reset.disabled = !size.width && !size.height;
    }

    function saveSize(size) {
        if (size.width || size.height) localStorage.setItem(SIZE_KEY, JSON.stringify(size));
        else localStorage.removeItem(SIZE_KEY);
        applySize(size);
    }

    /**
     * The corner to drag. The browser holds the popup by its top right, near
     * the toolbar button, so it grows to the left and down. The new size
     * applies on letting go: resizing during the drag would move the popup,
     * and the pointer's place in it, under the pointer.
     */
    function setupResize() {
        const handle = document.createElement('button');
        handle.type = 'button';
        handle.id = 'popup-resize-handle';
        handle.title = 'Drag to resize. Double-click for the normal size.';
        handle.setAttribute('aria-label', 'Resize this panel with the arrow keys');
        const badge = document.createElement('div');
        badge.id = 'popup-resize-size';
        badge.setAttribute('role', 'status');
        badge.hidden = true;
        document.body.append(handle, badge);

        let drag = null;

        /** The size after moving the corner by (left, down) from where it was. */
        function resized(from, left, down) {
            const size = savedSize();
            if (Math.abs(left) >= 4) size.width = clamp(from.width + left, LIMITS.width);
            if (Math.abs(down) >= 4) size.height = clamp(from.height + down, LIMITS.height);
            return size;
        }

        function endDrag() {
            drag = null;
            badge.hidden = true;
            root.classList.remove('popup-resizing');
        }

        handle.addEventListener('pointerdown', function (e) {
            if (e.button !== 0) return;
            e.preventDefault();
            const box = document.body.getBoundingClientRect();
            drag = { x: e.clientX, y: e.clientY, from: { width: box.width, height: box.height } };
            // Keeps the drag going outside the popup.
            try { handle.setPointerCapture(e.pointerId); } catch (err) { /* the pointer is gone */ }
            root.classList.add('popup-resizing');
        });
        handle.addEventListener('pointermove', function (e) {
            if (!drag) return;
            const size = Object.assign({}, drag.from, resized(drag.from, drag.x - e.clientX, e.clientY - drag.y));
            badge.textContent = `${Math.round(size.width)} × ${Math.round(size.height)}`;
            badge.hidden = false;
        });
        handle.addEventListener('pointerup', function (e) {
            if (!drag) return;
            saveSize(resized(drag.from, drag.x - e.clientX, e.clientY - drag.y));
            endDrag();
        });
        handle.addEventListener('pointercancel', endDrag);
        handle.addEventListener('dblclick', () => saveSize({}));
        // A click elsewhere than on Settings closes it; one on the corner shouldn't.
        handle.addEventListener('click', e => e.stopPropagation());
        handle.addEventListener('keydown', function (e) {
            const step = { ArrowLeft: [20, 0], ArrowRight: [-20, 0], ArrowDown: [0, 20], ArrowUp: [0, -20] }[e.key];
            if (!step) return;
            e.preventDefault();
            saveSize(resized(document.body.getBoundingClientRect(), step[0], step[1]));
        });

        // Settings and dialogs take every control outside them out of the tab order.
        // popup.js puts its own back afterwards; this does it for the corner.
        new MutationObserver(function () {
            handle.tabIndex = document.body.classList.contains('modal-open') ? -1 : 0;
        }).observe(document.body, { attributes: true, attributeFilter: ['class'] });

        const reset = document.getElementById('popupSizeReset');
        if (reset) reset.addEventListener('click', () => saveSize({}));
        applySize(savedSize());
    }

    // --- Style ---
    function applyStyle(style) {
        root.classList.toggle('compact-ui', style === 'compact');
        const select = document.getElementById('uiStyle');
        if (select) select.value = style === 'compact' ? 'compact' : 'comfortable';
    }

    function setupStyle() {
        const select = document.getElementById('uiStyle');
        if (!select) return;
        select.addEventListener('change', function () {
            applyStyle(select.value);
            if (select.value === 'compact') chrome.storage.sync.set({ uiStyle: 'compact' });
            else chrome.storage.sync.remove('uiStyle');
        });
    }

    // --- Settings sections ---
    // Closed each time the popup opens (the panels are hidden in popup.html).
    function setSectionOpen(button, open) {
        const panel = document.getElementById(button.getAttribute('aria-controls'));
        if (!panel) return;
        button.setAttribute('aria-expanded', open ? 'true' : 'false');
        panel.hidden = !open;
        if (!open) return;
        // popup.js numbered the tab order while these were hidden. Controls with
        // the heading's number come right after it.
        panel.querySelectorAll('button, input, select, textarea').forEach(function (el) {
            el.tabIndex = button.tabIndex;
        });
    }

    function setupSections() {
        document.querySelectorAll('.settings-collapse-btn').forEach(function (button) {
            button.addEventListener('click', function () {
                setSectionOpen(button, button.getAttribute('aria-expanded') !== 'true');
            });
        });
    }

    /** For popup.js, before it scrolls to or focuses something in Settings. */
    window.openSettingsSectionOf = function (id) {
        const target = id && document.getElementById(id);
        const section = target && target.closest('.settings-section');
        const button = section && section.querySelector('.settings-collapse-btn');
        if (button) setSectionOpen(button, true);
    };

    let style = null;
    if (!isMobile) {
        applySize(savedSize());
        chrome.storage.sync.get('uiStyle', function (result) {
            style = result.uiStyle;
            applyStyle(style);
        });
    }
    document.addEventListener('DOMContentLoaded', function () {
        setupSections();
        if (isMobile) {
            // Rows for what isn't used there.
            document.querySelectorAll('.settings-row-desktop').forEach(row => row.remove());
            return;
        }
        setupResize();
        setupStyle();
        if (style !== null) applyStyle(style);
    });
})();
