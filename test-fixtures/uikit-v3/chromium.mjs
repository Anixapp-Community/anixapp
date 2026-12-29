import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

/** Local, isolated Chromium over a pipe. No debugging port or user profile. */
export async function launch(profile) {
  const chrome = spawn(process.env.CHROMIUM || 'chromium', [
    '--headless', '--disable-gpu', '--disable-dev-shm-usage', '--disable-background-networking',
    '--no-first-run', '--no-default-browser-check', '--remote-debugging-pipe',
    `--user-data-dir=${profile}`, 'about:blank',
  ], { stdio: ['ignore', 'ignore', 'ignore', 'pipe', 'pipe'] });
  const pending = new Map();
  const errors = [];
  let sequence = 0;
  let sessionId;
  let buffer = '';

  function call(method, params = {}) {
    return new Promise((resolve, reject) => {
      const id = ++sequence;
      const timeout = setTimeout(() => {
        pending.delete(id);
        reject(new Error(`Chromium timeout: ${method}`));
      }, 60000);
      pending.set(id, { resolve, reject, timeout });
      chrome.stdio[3].write(JSON.stringify({ id, sessionId, method, params }) + '\0');
    });
  }

  function fail(error) {
    for (const { reject, timeout } of pending.values()) {
      clearTimeout(timeout);
      reject(error);
    }
    pending.clear();
  }
  chrome.once('error', fail);
  chrome.once('exit', code => fail(new Error(`Chromium stopped (${code})`)));
  chrome.stdio[3].on('error', fail);
  chrome.stdio[4].setEncoding('utf8').on('data', chunk => {
    buffer += chunk;
    let end;
    while ((end = buffer.indexOf('\0')) !== -1) {
      const { id, error, result, method, params } = JSON.parse(buffer.slice(0, end));
      buffer = buffer.slice(end + 1);
      const request = pending.get(id);
      if (request) {
        clearTimeout(request.timeout);
        pending.delete(id);
        if (error) request.reject(new Error(error.message));
        else request.resolve(result);
      } else if (method === 'Runtime.exceptionThrown') {
        const detail = params.exceptionDetails;
        errors.push(detail.exception?.description ?? detail.text);
      }
    }
  });

  async function evaluate(fn, ...args) {
    const expression = `(${fn})(...${JSON.stringify(args)})`;
    const { exceptionDetails, result } = await call('Runtime.evaluate', {
      expression, returnByValue: true, awaitPromise: true,
    });
    if (exceptionDetails) throw new Error(exceptionDetails.exception?.description ?? exceptionDetails.text);
    return result.value;
  }

  async function key(key, code = key, modifiers = 0) {
    const windowsVirtualKeyCode = { Escape: 27, Enter: 13, End: 35, Home: 36, ArrowRight: 39, ArrowLeft: 37, Semicolon: 186 }[code];
    const event = { key, code, modifiers, windowsVirtualKeyCode };
    // Enter needs the character event too: a raw keydown alone never activates a native button.
    await call('Input.dispatchKeyEvent', key === 'Enter'
      ? { ...event, type: 'keyDown', text: '\r' }
      : { ...event, type: 'rawKeyDown' });
    await call('Input.dispatchKeyEvent', { ...event, type: 'keyUp' });
  }

  async function screenshot(name) {
    const output = process.env.UKV3_SCREENSHOTS;
    if (!output) return;
    await evaluate(async () => {
      await document.fonts.ready;
      await Promise.allSettled(document.getAnimations().filter(anim => anim.playState === 'running'
        && anim.playbackRate > 0 && anim.effect?.getTiming().iterations === 1
        && anim.effect.getComputedTiming().endTime <= 500).map(anim => anim.finished));
      await new Promise(requestAnimationFrame);
    });
    await mkdir(output, { recursive: true });
    const { data } = await call('Page.captureScreenshot', { format: 'png' });
    await writeFile(join(output, `${name}.png`), Buffer.from(data, 'base64'));
  }

  try {
    const { targetId } = await call('Target.createTarget', { url: 'about:blank' });
    ({ sessionId } = await call('Target.attachToTarget', { targetId, flatten: true }));
    await call('Page.enable');
    await call('Runtime.enable');
  } catch (error) {
    chrome.kill();
    throw error;
  }
  return {
    call, evaluate, key, screenshot, errors,
    async close() {
      if (chrome.exitCode !== null || chrome.signalCode !== null) return;
      const stopped = once(chrome, 'exit');
      await call('Browser.close').catch(() => chrome.kill());
      await stopped;
    },
  };
}
