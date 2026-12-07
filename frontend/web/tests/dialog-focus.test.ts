import { test } from 'node:test';
import assert from 'node:assert/strict';

test('keeps the initially focused field and resets scroll while it remains visible', async () => {
  const module = await import('../src/components/dialogFocus.ts').catch((cause) => {
    if (cause instanceof Error && 'code' in cause && cause.code === 'ERR_MODULE_NOT_FOUND') return undefined;
    throw cause;
  });
  const focusDialogAtTop = module?.focusDialogAtTop as ((dialog: HTMLDialogElement) => void) | undefined;
  assert.equal(typeof focusDialogAtTop, 'function');
  if (!focusDialogAtTop) return;

  let activeElement: unknown;
  const body = {
    scrollTop: 48,
    clientTop: 0,
    clientHeight: 240,
    contains: () => false,
    getBoundingClientRect: () => ({ top: 20, bottom: 260 } as DOMRect),
  };
  const fieldFocusOptions: FocusOptions[] = [];
  const dialogFocusOptions: FocusOptions[] = [];
  const field = {
    focus(options: FocusOptions) { fieldFocusOptions.push(options); activeElement = field; },
    getBoundingClientRect: () => ({ top: 60, bottom: 84 } as DOMRect),
  };
  const dialog = {
    scrollTop: 96,
    clientTop: 0,
    clientHeight: 400,
    ownerDocument: { get activeElement() { return activeElement; } },
    showModal() { this.scrollTop = 240; body.scrollTop = 120; },
    focus(options: FocusOptions) { dialogFocusOptions.push(options); activeElement = dialog; },
    contains(node: unknown) { return node === field || node === body; },
    getBoundingClientRect: () => ({ top: 0, bottom: 400 } as DOMRect),
    querySelector(selector: string) {
      if (selector === '.detail-surface-body') return body;
      if (selector === '[autofocus]') return null;
      return null;
    },
  } as unknown as HTMLDialogElement;
  activeElement = field;

  focusDialogAtTop(dialog);

  assert.equal(dialog.scrollTop, 0);
  assert.equal(body.scrollTop, 0);
  assert.deepEqual(fieldFocusOptions, [{ preventScroll: true }]);
  assert.deepEqual(dialogFocusOptions, []);
});

test('uses an autofocus field when the active element is outside the dialog', async () => {
  const module = await import('../src/components/dialogFocus.ts');
  const focusDialogAtTop = module.focusDialogAtTop as (dialog: HTMLDialogElement) => void;
  let activeElement: unknown = {};
  const fieldFocusOptions: FocusOptions[] = [];
  const dialogFocusOptions: FocusOptions[] = [];
  const field = { focus(options: FocusOptions) { fieldFocusOptions.push(options); activeElement = field; } };
  const dialog = {
    scrollTop: 0,
    ownerDocument: { get activeElement() { return activeElement; } },
    showModal() {},
    focus(options: FocusOptions) { dialogFocusOptions.push(options); },
    contains: () => false,
    querySelector(selector: string) { return selector === '[autofocus]' ? field : null; },
  } as unknown as HTMLDialogElement;

  focusDialogAtTop(dialog);

  assert.deepEqual(fieldFocusOptions, [{ preventScroll: true }]);
  assert.deepEqual(dialogFocusOptions, []);
});

test('falls back to the dialog and preserves scroll when the focused field would be hidden at the top', async () => {
  const module = await import('../src/components/dialogFocus.ts');
  const focusDialogAtTop = module.focusDialogAtTop as (dialog: HTMLDialogElement) => void;
  let activeElement: unknown;
  const fieldFocusOptions: FocusOptions[] = [];
  const dialogFocusOptions: FocusOptions[] = [];
  let dialog: Record<string, unknown>;
  const field = {
    focus(options: FocusOptions) { fieldFocusOptions.push(options); activeElement = field; },
    getBoundingClientRect() {
      const top = 130 - Number(dialog.scrollTop);
      return { top, bottom: top + 12 } as DOMRect;
    },
  };
  dialog = {
    scrollTop: 40,
    clientTop: 0,
    clientHeight: 100,
    ownerDocument: { get activeElement() { return activeElement; } },
    showModal() {},
    focus(options: FocusOptions) { dialogFocusOptions.push(options); activeElement = dialog; },
    contains(node: unknown) { return node === field; },
    getBoundingClientRect: () => ({ top: 0, bottom: 100 } as DOMRect),
    querySelector: () => null,
  };
  activeElement = {};
  const fallbackDialog = dialog as unknown as HTMLDialogElement;
  focusDialogAtTop(fallbackDialog);

  assert.deepEqual(dialogFocusOptions, [{ preventScroll: true }]);
  assert.equal(dialog.scrollTop, 0);
  assert.deepEqual(fieldFocusOptions, []);

  activeElement = field;
  dialog.scrollTop = 40;
  focusDialogAtTop(fallbackDialog);

  assert.deepEqual(fieldFocusOptions, [{ preventScroll: true }]);
  assert.deepEqual(dialogFocusOptions, [{ preventScroll: true }]);
  assert.equal(dialog.scrollTop, 40);
});

test('keeps a contained scroll body scrolled only when resetting it would hide the focused field', async () => {
  const module = await import('../src/components/dialogFocus.ts');
  const focusDialogAtTop = module.focusDialogAtTop as (dialog: HTMLDialogElement) => void;
  let activeElement: unknown;
  const focusOptions: FocusOptions[] = [];
  let body: Record<string, unknown>;
  const field = {
    focus(options: FocusOptions) { focusOptions.push(options); activeElement = field; },
    getBoundingClientRect() {
      const top = 90 - Number(body.scrollTop);
      return { top, bottom: top + 10 } as DOMRect;
    },
  };
  body = {
    scrollTop: 30,
    clientTop: 0,
    clientHeight: 60,
    contains(node: unknown) { return node === field; },
    getBoundingClientRect: () => ({ top: 20, bottom: 80 } as DOMRect),
  };
  const dialog = {
    scrollTop: 0,
    clientTop: 0,
    clientHeight: 120,
    ownerDocument: { get activeElement() { return activeElement; } },
    showModal() {},
    focus() {},
    contains(node: unknown) { return node === field || node === body; },
    getBoundingClientRect: () => ({ top: 0, bottom: 120 } as DOMRect),
    querySelector(selector: string) { return selector === '.detail-surface-body' ? body : null; },
  } as unknown as HTMLDialogElement;
  activeElement = field;

  focusDialogAtTop(dialog);

  assert.deepEqual(focusOptions, [{ preventScroll: true }]);
  assert.equal(dialog.scrollTop, 0);
  assert.equal(body.scrollTop, 30);
});
