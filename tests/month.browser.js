// The runner inserts this script before the application's deferred script runs.
const RealDate = Date;
let clock = new RealDate(2024, 11, 31, 23, 59);

window.Date = class extends RealDate {
  constructor(...args) {
    super(...(args.length ? args : [clock.getTime()]));
  }

  static now() {
    return clock.getTime();
  }
};

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

function assertMonth(monthKey, dayCount, firstDate, lastDate, markedDate) {
  const dates = [...document.querySelectorAll('#month time')];
  assert(dates.length % 7 === 0, 'The calendar must show complete weeks');
  assert(dates.at(-1)?.dateTime === lastDate, 'Unexpected last day');
  const expected = new RealDate(firstDate + 'T12:00:00Z');
  let inMonth = 0;
  for (const date of dates) {
    assert(date.dateTime === expected.toISOString().slice(0, 10), 'Unexpected date: ' + date.dateTime);
    if (date.dateTime.startsWith(monthKey + '-')) inMonth += 1;
    expected.setUTCDate(expected.getUTCDate() + 1);
  }
  assert(inMonth === dayCount, 'Unexpected number of days in ' + monthKey);

  const marked = [...document.querySelectorAll('#month [aria-current="date"]')];
  assert(marked.length === (markedDate ? 1 : 0), 'Unexpected number of current days');
  if (markedDate) {
    assert(marked[0].querySelector('time').dateTime === markedDate, 'Wrong current day');
    assert(marked[0].querySelector('.today-label')?.textContent.trim(), 'Missing current day label');
  }
}

function click(id) {
  document.getElementById(id).click();
}

document.addEventListener('DOMContentLoaded', () => {
  try {
    assertMonth('2024-12', 31, '2024-11-25', '2025-01-05', '2024-12-31');

    click('previous');
    assertMonth('2024-11', 30, '2024-10-28', '2024-12-01');
    click('next');
    assertMonth('2024-12', 31, '2024-11-25', '2025-01-05', '2024-12-31');

    clock = new RealDate(2025, 0, 1, 0, 1);
    click('next');
    assertMonth('2025-01', 31, '2024-12-30', '2025-02-02', '2025-01-01');
    click('previous');
    assertMonth('2024-12', 31, '2024-11-25', '2025-01-05', '2025-01-01');
    click('today');
    assertMonth('2025-01', 31, '2024-12-30', '2025-02-02', '2025-01-01');
    click('next');
    assertMonth('2025-02', 28, '2025-01-27', '2025-03-02');

    clock = new RealDate(2024, 1, 29, 12);
    click('today');
    assertMonth('2024-02', 29, '2024-01-29', '2024-03-03', '2024-02-29');

    clock = new RealDate(2026, 11, 21, 12);
    click('today');
    assertMonth('2026-12', 31, '2026-11-30', '2027-01-03', '2026-12-21');

    const sharedDays = [...document.querySelectorAll('#month li')]
      .filter(day => day.querySelector('.advent-card'));
    assert(sharedDays.length === 13, 'The full 13-day advent should be visible in December');
    assert(sharedDays[0].querySelector('time').dateTime === '2026-12-22' &&
      sharedDays.at(-1).querySelector('time').dateTime === '2027-01-03',
    'The shared schedule should include the dates on both sides of New Year');
    sharedDays[0].querySelector('.advent-card').click();
    const sharedDetails = document.querySelector('#advent-dialog');
    assert(sharedDetails.open && document.querySelector('#advent-note').textContent.trim(),
      'A guest should be able to open the activity details');
    assert(!document.querySelector('#event-dialog').open && !sharedDetails.querySelector('input, textarea'),
      'The shared activity should open without editing controls');
    sharedDetails.querySelector('button').click();
    assert(!sharedDetails.open, 'A guest should be able to close the activity');

    document.documentElement.dataset.result = 'passed';
  } catch (error) {
    document.documentElement.dataset.result = 'failed';
    const failure = document.createElement('pre');
    failure.textContent = error.message;
    document.body.append(failure);
  }
});
