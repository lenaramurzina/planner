import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { pathToFileURL } from 'node:url';

const [chromePath, pagePath] = process.argv.slice(2);
const pageUrl = pathToFileURL(pagePath).href;
const profile = await mkdtemp(join(tmpdir(), 'planner-acceptance-'));
const chrome = spawn(chromePath, [
  '--headless', '--disable-background-networking', '--remote-debugging-port=0',
  '--user-data-dir=' + profile, 'about:blank',
], { windowsHide: true, stdio: 'ignore' });
const exited = new Promise(resolve => {
  chrome.once('exit', resolve);
  chrome.once('error', resolve);
});
let connection;

async function until(check, message) {
  for (let attempt = 0; attempt < 100; attempt += 1) {
    const result = await check();
    if (result) return result;
    await delay(50);
  }
  throw new Error(message);
}

async function connect() {
  const port = await until(async () => {
    try {
      return (await readFile(join(profile, 'DevToolsActivePort'), 'utf8')).split(/\r?\n/)[0];
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
    }
  }, 'Chrome did not start its debugging endpoint');
  const targets = await fetch('http://127.0.0.1:' + port + '/json/list', {
    signal: AbortSignal.timeout(5000),
  }).then(response => response.json());
  const socket = new WebSocket(targets.find(target => target.type === 'page').webSocketDebuggerUrl);
  await until(() => socket.readyState === WebSocket.OPEN, 'Could not connect to Chrome');
  return socket;
}

try {
  connection = await connect();
  let commandId = 0;
  const pending = new Map();
  const externalRequests = [];
  connection.addEventListener('message', ({ data }) => {
    const message = JSON.parse(data);
    if (message.method === 'Network.requestWillBeSent' && /^https?:/.test(message.params.request.url)) {
      externalRequests.push(message.params.request.url);
    }
    pending.get(message.id)?.(message);
  });

  function command(method, params = {}) {
    const id = ++commandId;
    return new Promise((resolve, reject) => {
      const timeout = setTimeout(() => {
        pending.delete(id);
        reject(new Error('Chrome command timed out: ' + method));
      }, 5000);
      pending.set(id, message => {
        clearTimeout(timeout);
        pending.delete(id);
        if (message.error) reject(new Error(method + ': ' + message.error.message));
        else resolve(message.result);
      });
      connection.send(JSON.stringify({ id, method, params }));
    });
  }

  async function evaluate(expression) {
    const { result, exceptionDetails } = await command('Runtime.evaluate', {
      expression, returnByValue: true,
    });
    if (exceptionDetails) throw new Error(exceptionDetails.exception?.description ?? expression);
    return result.value;
  }

  async function key(name, virtualKey) {
    const params = { key: name, code: name, windowsVirtualKeyCode: virtualKey };
    const text = name === 'Enter' ? '\r' : undefined;
    await command('Input.dispatchKeyEvent', { ...params, type: 'keyDown', text });
    await command('Input.dispatchKeyEvent', { ...params, type: 'keyUp' });
  }

  async function tabTo(selector) {
    const focused = () => evaluate('document.activeElement.matches(' + JSON.stringify(selector) + ')');
    for (let index = 0; index < 60; index += 1) {
      if (await focused()) return;
      await key('Tab', 9);
    }
    throw new Error('Tab did not reach ' + selector);
  }

  async function assertFits(width) {
    assert.equal(await evaluate('window.innerWidth'), width);
    assert.equal(await evaluate('document.documentElement.scrollWidth <= window.innerWidth'), true,
      'The calendar should fit the viewport with no horizontal scrolling');
  }

  async function navigate(method, params) {
    const token = commandId;
    const { identifier } = await command('Page.addScriptToEvaluateOnNewDocument', {
      source: 'window.acceptanceNavigation = ' + token,
    });
    const result = await command(method, params);
    assert(!result.errorText, result.errorText);
    await until(() => evaluate(`window.acceptanceNavigation === ${token} &&
      location.protocol === "file:" && document.readyState === "complete"`), 'Local page did not load');
    await command('Page.removeScriptToEvaluateOnNewDocument', { identifier });
  }

  async function resize(width, height, mobile) {
    await command('Emulation.setDeviceMetricsOverride', {
      width, height, mobile, deviceScaleFactor: 1,
    });
  }

  await command('Page.enable');
  await command('Network.enable');
  await command('Network.emulateNetworkConditions', {
    offline: true, latency: 0, downloadThroughput: 0, uploadThroughput: 0,
  });
  await resize(1280, 800, false);
  await navigate('Page.navigate', { url: pageUrl });
  assert.equal(await evaluate('navigator.onLine'), false);
  await assertFits(1280);

  await resize(320, 740, true);
  await assertFits(320);
  await tabTo('#previous');
  assert.equal(await evaluate('document.activeElement.matches(":focus-visible")'), true);
  const originalMonth = await evaluate('document.querySelector("#month-title").textContent');
  await key('Enter', 13);
  assert.notEqual(await evaluate('document.querySelector("#month-title").textContent'), originalMonth);
  await tabTo('#today');
  await key('Enter', 13);
  assert.equal(await evaluate('document.querySelector("#month-title").textContent'), originalMonth);

  await tabTo('#month .add-event');
  await key('Enter', 13);
  assert.equal(await evaluate('document.activeElement.name'), 'title');
  await command('Input.insertText', { text: 'FamilyOuting'.repeat(12) });
  await assertFits(320);
  await tabTo('#event-form button[type=submit]');
  await key('Enter', 13);
  assert.equal(await evaluate('document.activeElement.matches(".event-card")'), true);
  await assertFits(320);

  await key('Enter', 13);
  await tabTo('#move-event');
  await key('Enter', 13);
  assert.equal(await evaluate('document.activeElement.name'), 'destination');
  await key('Escape', 27);
  assert.equal(await evaluate('document.activeElement.id'), 'move-event');
  await key('Escape', 27);
  assert.equal(await evaluate('document.activeElement.matches(".event-card")'), true);

  await key('Enter', 13);
  assert.equal(await evaluate('document.activeElement.name'), 'title');
  await key('End', 35);
  await command('Input.insertText', { text: ' Updated' });
  await tabTo('#event-form button[type=submit]');
  await key('Enter', 13);
  assert.equal(await evaluate('document.activeElement.textContent.endsWith(" Updated")'), true);
  await key('Enter', 13);
  await tabTo('#move-event');
  await key('Enter', 13);
  await tabTo('#move-form button[type=submit]');
  await key('Enter', 13);
  assert.equal(await evaluate('document.querySelectorAll("dialog[open]").length'), 0);

  await navigate('Page.reload', { ignoreCache: true });
  assert.equal(await evaluate('document.querySelector(".event-card").textContent.endsWith(" Updated")'), true);
  await tabTo('.event-card');
  await key('Enter', 13);
  await tabTo('#delete-event');
  await key('Enter', 13);
  assert.equal(await evaluate('document.activeElement.id'), 'cancel-delete');
  await tabTo('#confirm-delete');
  await key('Enter', 13);
  assert.equal(await evaluate('document.querySelectorAll(".event-card").length'), 0);
  await navigate('Page.reload', { ignoreCache: true });
  assert.equal(await evaluate('document.querySelectorAll(".event-card").length'), 0);
  assert.deepEqual(externalRequests, []);
  console.log('PASS: offline direct file, 320px layout, keyboard actions, and offline persistence');
  await command('Browser.close');
} finally {
  connection?.close();
  if (await Promise.race([exited.then(() => false), delay(1000, true)])) {
    chrome.kill();
    await exited;
  }
  await rm(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
}
