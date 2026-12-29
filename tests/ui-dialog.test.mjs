import assert from 'node:assert/strict';
import test from 'node:test';
import { build } from 'esbuild';

const bundle = await build({
  entryPoints: ['src/components/uikit-v3/dialog.ts'],
  bundle: true, write: false, format: 'esm', platform: 'browser',
});
const { swipeToDismiss, showDialog } = await import(
  'data:text/javascript;base64,' + Buffer.from(bundle.outputFiles[0].text).toString('base64')
);

function dialogFixture() {
  const dialog = Object.assign(new EventTarget(), {
    open: false,
    showModal() { this.open = true; },
    close() { this.open = false; },
    getBoundingClientRect: () => ({ top: 120, left: 10, bottom: 320, right: 300 }),
  });
  const pointer = (kind, clientX, clientY, pointerId = 1) => {
    const event = Object.assign(new Event(kind), { clientX, clientY, pointerId, isPrimary: true, button: 0 });
    dialog.dispatchEvent(event);
  };
  const stop = showDialog(dialog);
  return { dialog, pointer, stop };
}

test('fallback light-dismiss requires both ends of a tap on the backdrop', () => {
  const { dialog, pointer, stop } = dialogFixture();
  assert.ok(dialog.open);
  pointer('pointerdown', 80, 140);
  pointer('pointerup', 80, 80);
  assert.ok(dialog.open, 'selection dragged outside');
  pointer('pointerdown', 80, 80);
  pointer('pointerup', 100, 200);
  assert.ok(dialog.open, 'dragged inside');
  pointer('pointerdown', 8, 150);
  pointer('pointercancel', 8, 150);
  pointer('pointerup', 8, 150);
  assert.ok(dialog.open, 'cancelled gesture');
  pointer('pointerdown', 8, 150);
  pointer('pointerup', 8, 150, 2);
  assert.ok(dialog.open, 'different pointer');
  pointer('pointerdown', 8, 150);
  pointer('pointerup', 8, 150);
  assert.equal(dialog.open, false);
  stop();
});

test('dismount closes the modal and removes backdrop listeners', () => {
  const { dialog, pointer, stop } = dialogFixture();
  stop();
  assert.equal(dialog.open, false);
  dialog.showModal();
  pointer('pointerdown', 3, 5);
  pointer('pointerup', 3, 5);
  assert.ok(dialog.open);
});

test('only an intentional swipe towards the open edge dismisses a sheet or drawer', () => {
  assert.equal(swipeToDismiss('down', 12, 72), true);
  assert.equal(swipeToDismiss('down', 0, 9), false);
  assert.equal(swipeToDismiss('down', 0, -90), false);
  assert.equal(swipeToDismiss('down', 120, 72), false);
  assert.equal(swipeToDismiss('left', -72, 18), true);
  assert.equal(swipeToDismiss('right', -72, 18), false);
  assert.equal(swipeToDismiss('right', 72, 12), true);
  assert.equal(swipeToDismiss('right', 72, 130), false);
  assert.equal(swipeToDismiss('', 0, 120), false, 'a desktop modal is not swipeable');
});
