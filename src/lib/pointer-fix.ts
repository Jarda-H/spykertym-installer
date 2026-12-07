export function restoreMissingPointerEvents() {
    let pointerDown = false;
    let synthesizedDown = false;

    const pointerInit = (e: MouseEvent, pressure: number): PointerEventInit => ({
        bubbles: true,
        cancelable: true,
        composed: true,
        clientX: e.clientX,
        clientY: e.clientY,
        screenX: e.screenX,
        screenY: e.screenY,
        button: e.button,
        buttons: e.buttons,
        detail: e.detail,
        ctrlKey: e.ctrlKey,
        shiftKey: e.shiftKey,
        altKey: e.altKey,
        metaKey: e.metaKey,
        // WebKit's mouse pointer id
        pointerId: 1,
        pointerType: 'mouse',
        isPrimary: true,
        width: 1,
        height: 1,
        pressure,
    });

    window.addEventListener('pointerdown', () => (pointerDown = true), true);
    // Also reset here: a prevented pointerdown suppresses mousedown.
    window.addEventListener(
        'pointerup',
        () => {
            pointerDown = false;
            synthesizedDown = false;
        },
        true,
    );

    window.addEventListener(
        'mousedown',
        (e) => {
            if (!pointerDown && e.isTrusted && e.target instanceof Element) {
                synthesizedDown = true;
                e.target.dispatchEvent(new PointerEvent('pointerdown', pointerInit(e, 0.5)));
            }

            pointerDown = false;
        },
        true,
    );

    window.addEventListener(
        'mouseup',
        (e) => {
            // WebKit may skip the matching pointerup too.
            if (synthesizedDown && e.target instanceof Element) {
                e.target.dispatchEvent(new PointerEvent('pointerup', pointerInit(e, 0)));
            }

            synthesizedDown = false;
        },
        true,
    );
}
