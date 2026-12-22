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

  async function evaluate(expression, contextId) {
    const { result, exceptionDetails } = await command('Runtime.evaluate', {
      expression, contextId, returnByValue: true,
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

  assert.equal(await evaluate(`(() => {
    const today = document.querySelector('#month [aria-current="date"] .day-select');
    return today.getAttribute('aria-pressed') === 'true' &&
      getComputedStyle(document.querySelector('#month')).gridTemplateColumns.split(' ').length === 7 &&
      getComputedStyle(document.querySelector('#month .add-event')).display === 'none';
  })()`), true, 'Compact calendar should select today and keep seven columns without cards');
  await tabTo('#month .day-select');
  const chosenDate = await evaluate('document.activeElement.dataset.date');
  await key('Enter', 13);
  assert.equal(await evaluate('document.activeElement.getAttribute("aria-pressed")'), 'true');
  await tabTo('#selected-day .add-event');
  await key('Enter', 13);
  assert.equal(await evaluate('document.activeElement.name'), 'title');
  assert.equal(await evaluate('document.querySelector("#event-form [name=date]").value'), chosenDate);
  await command('Input.insertText', { text: 'FamilyOuting'.repeat(12) });
  await assertFits(320);
  await tabTo('#event-form button[type=submit]');
  await key('Enter', 13);
  assert.equal(await evaluate('document.activeElement.matches(".event-card")'), true);
  assert.equal(await evaluate('getComputedStyle(document.activeElement).fontSize'), '16px');
  assert.equal(await evaluate('document.querySelector(".day-select[aria-pressed=true] .day-count").textContent'), '1');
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
  await evaluate(`[...document.querySelectorAll('.day-select')].find(button => button.dataset.date === ${JSON.stringify(chosenDate)}).click()`);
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

  await evaluate(`localStorage.setItem('family-planner.events', JSON.stringify([
    { id: 'later', date: '2027-01-01', title: 'Later', time: '19:00', order: 1 },
    { id: 'morning', date: '2027-01-01', title: 'Morning', time: '10:00', order: 2 },
    { id: 'no-time', date: '2027-01-01', title: 'No time', time: '', order: 3 },
    { id: 'late', date: '2026-12-31', title: 'Late', time: '19:00', order: 4 },
    { id: 'early', date: '2026-12-31', title: 'Early', time: '17:00', order: 5 },
  ]))`);
  await navigate('Page.navigate', { url: pageUrl + '?advent' });
  for (const [date, expected] of [
    ['2027-01-01', ['Утром', '10:00', 'Днём', '19:00', 'Потом', 'No time']],
    ['2026-12-31', ['17:00', 'Вечером', '19:00']],
  ]) {
    const actual = await evaluate(`(() => {
      document.querySelector('.day-select[data-date="${date}"]').click();
      return [...document.querySelectorAll('#selected-day-cards .event-card, #selected-day-cards .advent-card')]
        .map(card => card.textContent === 'No time' ? card.textContent : card.textContent.split(' ')[0]);
    })()`);
    assert.deepEqual(actual, expected, 'Advent and personal events should share chronological order');
  }
  await navigate('Page.navigate', { url: pageUrl });

  await evaluate(`(() => {
    const date = document.querySelector('[aria-current="date"] time').dateTime;
    localStorage.setItem('family-planner.events', JSON.stringify([
      { id: 'preview', date, title: 'Family preview check', time: '10:00', order: 0,
        member: 'miana', note: 'Preview check details' },
    ]));
  })()`);
  await navigate('Page.reload', { ignoreCache: true });
  assert.equal(await evaluate(`(() => {
    const filter = document.querySelector('#family-filter [value="miana"]');
    filter.click();
    const hidden = !document.querySelector('[data-event-id="preview"]');
    filter.click();
    const card = document.querySelector('[data-event-id="preview"]');
    card.click();
    document.querySelector('#complete-event').click();
    return hidden && !document.querySelector('#event-dialog').open &&
      JSON.parse(localStorage.getItem('family-planner.events'))[0].completed === true;
  })()`), true, 'Family filter and completion should work from the calendar');
  await navigate('Page.reload', { ignoreCache: true });
  assert.equal(await evaluate('document.querySelector(\'[data-event-id="preview"]\').textContent.includes("Выполнено")'), true);
  const landingUrl = new URL('landing.html', pageUrl).href;
  await navigate('Page.navigate', { url: landingUrl });
  await evaluate(`document.querySelectorAll('main img').forEach(image => { image.loading = 'eager'; })`);
  await until(() => evaluate(`[...document.querySelectorAll('main img')].filter(image => image.naturalWidth > 0).length === 5`),
    'All five family images must load from the local landing page');
  for (const [width, height] of [[1280, 800], [820, 1180], [768, 1024], [430, 932],
    [414, 896], [390, 844], [375, 812], [360, 800], [320, 740]]) {
    await resize(width, height, width < 1280);
    await assertFits(width);
    const problems = await evaluate(`(() => {
      const bounds = node => node.getBoundingClientRect();
      const find = (selector, root = document) => bounds(root.querySelector(selector));
      const problems = [];
      const [schedule, ideas] = document.querySelectorAll('.illustrated-row');
      if (find('.hero').bottom > bounds(schedule).top || bounds(schedule).bottom > bounds(ideas).top) {
        problems.push('Hero, schedule, and ideas are out of order');
      }
      if (find('.intro').right > find('.hero img').left) problems.push('Hero image and heading are not side by side');
      for (const row of [schedule, ideas]) {
        const left = find('.companion-first', row);
        const right = find('.companion-second', row);
        const panel = find('section', row);
        if (left.right > panel.left || panel.right > right.left ||
            Math.abs(left.top - right.top) > 1 || left.top >= panel.bottom || right.bottom <= panel.top) {
          problems.push('Illustrations no longer flank their panel');
        }
      }
      for (const image of document.querySelectorAll('main img')) {
        const rect = bounds(image);
        if (!rect.width || rect.left < 0 || rect.right > innerWidth ||
            Math.abs(rect.height - rect.width * image.naturalHeight / image.naturalWidth) > 1) {
          problems.push('An illustration is hidden, clipped, or distorted');
        }
      }
      for (const control of document.querySelectorAll('.hero .button, .ideas label, .ideas .button, .upcoming iframe')) {
        const frame = bounds(control.closest('section'));
        const rect = bounds(control);
        if (rect.left < frame.left || rect.right > frame.right || control.scrollWidth > control.clientWidth + 1) {
          problems.push('A control overflows its panel');
        }
      }
      return problems;
    })()`);
    assert.deepEqual(problems, [], 'Landing viewport ' + width + '×' + height);
  }
  const { frameTree } = await command('Page.getFrameTree');
  const preview = frameTree.childFrames.find(({ frame }) => frame.url.endsWith('index.html?upcoming'));
  const { executionContextId } = await command('Page.createIsolatedWorld', { frameId: preview.frame.id });
  assert.equal(await evaluate('document.querySelector("#upcoming").textContent.includes("Family preview check")',
    executionContextId), true);
  assert.equal(await evaluate(`(() => {
    const summary = Array.from(document.querySelectorAll('#upcoming details summary'))
      .find(item => item.nextElementSibling.textContent === 'Preview check details');
    summary.click();
    return summary.parentElement.open;
  })()`, executionContextId), true, 'Event notes should expand in the landing page preview');
  assert.equal(await evaluate('document.documentElement.scrollWidth <= window.innerWidth',
    executionContextId), true, 'Expanded notes should fit the preview on the narrowest viewport');
  assert.deepEqual(externalRequests, []);
  console.log('PASS: landing composition at 320, 360, 375, 390, 414, 430, 768, 820, and 1280px');
  console.log('PASS: offline pages, keyboard actions, persistence, and real calendar preview');
  await command('Browser.close');
} finally {
  connection?.close();
  if (await Promise.race([exited.then(() => false), delay(1000, true)])) {
    chrome.kill();
    await exited;
  }
  await rm(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
}
