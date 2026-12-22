const month = document.querySelector('#month');
const monthTitle = document.querySelector('#month-title');
const selectedDayTitle = document.querySelector('#selected-day-title');
const selectedDayCards = document.querySelector('#selected-day-cards');
const compactCalendar = matchMedia('(width < 900px)');
const availableAdvent = typeof adventSchedule === 'undefined' ? [] : adventSchedule;
const monthFormat = new Intl.DateTimeFormat('ru-RU', { month: 'long', year: 'numeric' });
const dateFormat = new Intl.DateTimeFormat('ru-RU', { dateStyle: 'full' });
const shortDateFormat = new Intl.DateTimeFormat('ru-RU', { day: 'numeric', month: 'short' });
const moveDateFormat = new Intl.DateTimeFormat('ru-RU', { day: 'numeric', month: 'long' });
const storageKey = 'family-planner.events';
const adventDialog = document.querySelector('#advent-dialog');
const eventDialog = document.querySelector('#event-dialog');
const moveDialog = document.querySelector('#move-dialog');
const deleteDialog = document.querySelector('#delete-dialog');
const eventForm = document.querySelector('#event-form');
const moveForm = document.querySelector('#move-form');
const titleInput = eventForm.elements.namedItem('title');
const eventDateInput = eventForm.elements.namedItem('date');
const timeInput = eventForm.elements.namedItem('time');
const noteInput = eventForm.elements.namedItem('note');
const memberInput = eventForm.elements.namedItem('member');
const completeButton = document.querySelector('#complete-event');
const calendarStatus = document.querySelector('#calendar-status');
const memberFilters = Array.from(document.querySelectorAll('#family-filter input'));
const filterKey = 'family-planner.members';
const destinationInput = moveForm.elements.namedItem('destination');
const moveButton = document.querySelector('#move-event');
const deleteButton = document.querySelector('#delete-event');
const storageError = document.querySelector('#storage-error');
const eventError = document.querySelector('#event-error');
const moveError = document.querySelector('#move-error');
const deleteError = document.querySelector('#delete-error');

function firstOfMonth(date, offset = 0) {
  const first = new Date(date);
  first.setHours(12, 0, 0, 0);
  first.setDate(1);
  first.setMonth(first.getMonth() + offset);
  return first;
}

function dateKey(date) {
  const monthNumber = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  const year = String(date.getFullYear()).padStart(4, '0');
  return `${year}-${monthNumber}-${day}`;
}

const openedAt = new Date();
let selectedMonth = firstOfMonth(openedAt);
let selectedDay = dateKey(openedAt);
if (typeof adventStart !== 'undefined' && new URLSearchParams(location.search).has('advent')) {
  const [year, monthNumber] = adventStart.split('-').map(Number);
  selectedMonth = new Date(year, monthNumber - 1, 1, 12);
}
let events = [];
let editingId;
let editingDate;
function readEvents() {
  const savedEvents = JSON.parse(localStorage.getItem(storageKey) ?? '[]');
  if (!Array.isArray(savedEvents)) throw new Error('Invalid event list');
  return savedEvents;
}

try {
  events = readEvents();
} catch {
  storageError.textContent = 'Не удалось загрузить сохранённые мероприятия.';
  storageError.hidden = false;
}

try {
  const savedMembers = JSON.parse(localStorage.getItem(filterKey));
  if (Array.isArray(savedMembers)) {
    for (const filter of memberFilters) filter.checked = savedMembers.includes(filter.value);
  }
} catch {
  // The filters remain usable for the current page if preferences cannot be read.
}

function showsMember(member = 'family') {
  return memberFilters.some(filter => filter.value === member && filter.checked);
}

function timeForSorting(time) {
  const namedTimes = { Утром: '09:00', 'Днём': '13:00', Вечером: '18:00' };
  if (/^\d{2}:\d{2}$/.test(time)) return time;
  return namedTimes[time] ?? '24:00';
}

function entriesForDay(date) {
  const entries = events.filter(event => event.date === date && showsMember(event.member));
  if (showsMember()) {
    for (const [adventDate, time, title, note] of availableAdvent) {
      if (adventDate === date) entries.push({ time, title, note, advent: true });
    }
  }
  return entries.sort((a, b) => timeForSorting(a.time).localeCompare(timeForSorting(b.time)) ||
    (a.order ?? 0) - (b.order ?? 0));
}

function openEvent(date, dateText, event) {
  editingId = event?.id;
  editingDate = date;
  document.querySelector('#event-heading').textContent =
    (event ? 'Редактировать' : 'Добавить') + ' · ' + dateText;
  titleInput.value = event?.title ?? '';
  eventDateInput.value = date;
  timeInput.value = event?.time ?? '';
  noteInput.value = event?.note ?? '';
  memberInput.value = event?.member ?? 'family';
  titleInput.setCustomValidity('');
  eventError.hidden = true;
  moveButton.hidden = !event;
  deleteButton.hidden = !event;
  completeButton.hidden = !event;
  completeButton.textContent = event?.completed ? 'Снять отметку' : 'Отметить выполненным';
  eventDialog.showModal();
}

function renderEvents(day, date, dateText, addLabel = '+') {
  const addButton = document.createElement('button');
  addButton.type = 'button';
  addButton.className = 'add-event';
  addButton.textContent = addLabel;
  addButton.setAttribute('aria-label', 'Добавить мероприятие · ' + dateText);
  addButton.addEventListener('click', () => openEvent(date, dateText));
  day.append(addButton);

  for (const event of entriesForDay(date)) {
    const card = document.createElement('button');
    card.type = 'button';
    if (event.advent) {
      const { time, title, note } = event;
      card.className = 'advent-card';
      card.textContent = time ? time + ' · ' + title : title;
      card.addEventListener('click', () => {
        document.querySelector('#advent-heading').textContent = title;
        document.querySelector('#advent-when').textContent = time ? dateText + ' · ' + time : dateText;
        document.querySelector('#advent-note').textContent = note;
        adventDialog.showModal();
      });
      day.append(card);
      continue;
    }
    card.className = 'event-card';
    card.dataset.eventId = event.id;
    card.textContent = event.time ? event.time + ' ' + event.title : event.title;
    const member = Array.from(memberInput.options).find(option => option.value === event.member);
    if (member && event.member !== 'family') card.textContent += ' · ' + member.textContent;
    if (event.completed) card.textContent += ' · ✓ Выполнено';
    card.addEventListener('click', () => openEvent(date, dateText, event));
    day.append(card);
  }
}

function dateFromKey(key) {
  return new Date(key + 'T12:00:00');
}

function renderSelectedDay() {
  const dateText = dateFormat.format(dateFromKey(selectedDay));
  selectedDayTitle.textContent = dateText;
  selectedDayCards.replaceChildren();
  renderEvents(selectedDayCards, selectedDay, dateText, 'Добавить');
  for (const button of month.querySelectorAll('.day-select')) {
    button.setAttribute('aria-pressed', String(button.dataset.date === selectedDay));
  }
}

function renderMonth(today) {
  monthTitle.textContent = monthFormat.format(selectedMonth);
  const currentDate = dateKey(today);
  const days = document.createDocumentFragment();
  const date = new Date(selectedMonth);
  date.setDate(1 - ((date.getDay() + 6) % 7));
  const nextMonth = firstOfMonth(selectedMonth, 1);
  const end = new Date(nextMonth);
  end.setDate(1 + ((8 - end.getDay()) % 7));
  if (selectedDay < dateKey(date) || selectedDay >= dateKey(end)) {
    selectedDay = dateKey(selectedMonth);
  }

  while (date < end) {
    const day = document.createElement('li');
    const dateLabel = document.createElement('time');
    dateLabel.dateTime = dateKey(date);
    const adjacent = date.getMonth() !== selectedMonth.getMonth();
    dateLabel.textContent = adjacent ? shortDateFormat.format(date) : date.getDate();
    const dateText = dateFormat.format(date);
    dateLabel.setAttribute('aria-label', dateText);
    dateLabel.dataset.label = dateText;
    day.append(dateLabel);

    if (adjacent) {
      day.className = 'adjacent-month';
    }

    if (dateLabel.dateTime === currentDate) {
      day.setAttribute('aria-current', 'date');
      const marker = document.createElement('span');
      marker.className = 'today-label';
      marker.textContent = 'Сегодня';
      day.append(marker);
    }

    renderEvents(day, dateLabel.dateTime, dateText);
    const key = dateLabel.dateTime;
    const count = day.querySelectorAll('.event-card, .advent-card').length;
    const selectDay = document.createElement('button');
    selectDay.type = 'button';
    selectDay.className = 'day-select';
    selectDay.dataset.date = key;
    selectDay.textContent = date.getDate();
    selectDay.setAttribute('aria-label', dateText + ' · Количество дел: ' + count);
    if (count) {
      const badge = document.createElement('span');
      badge.className = 'day-count';
      badge.textContent = count;
      selectDay.append(badge);
    }
    selectDay.addEventListener('click', () => {
      selectedDay = key;
      renderSelectedDay();
    });
    day.append(selectDay);
    days.append(day);
    date.setDate(date.getDate() + 1);
  }

  month.replaceChildren(days);
  renderSelectedDay();
}

function persistEvents(change, errorMessage) {
  try {
    const storedEvents = readEvents();
    const existing = storedEvents.find(item => item.id === editingId);
    if (editingId && !existing) {
      errorMessage.textContent = 'Мероприятие уже удалено. Обновите страницу.';
      errorMessage.hidden = false;
      return false;
    }

    const nextEvents = change(storedEvents, existing);
    localStorage.setItem(storageKey, JSON.stringify(nextEvents));
    events = nextEvents;
    storageError.hidden = true;
    return true;
  } catch {
    errorMessage.textContent = 'Не удалось сохранить изменения. Повторите действие.';
    errorMessage.hidden = false;
    return false;
  }
}

function finishEditing(focusId, dateToFocus = editingDate) {
  eventDialog.close();
  const isVisible = [...month.querySelectorAll('time')].some(label => label.dateTime === dateToFocus);
  if (compactCalendar.matches && isVisible) selectedDay = dateToFocus;
  renderMonth(new Date());
  if (compactCalendar.matches) {
    const card = [...selectedDayCards.querySelectorAll('.event-card')].find(button => button.dataset.eventId === focusId);
    (card ?? selectedDayCards.querySelector('.add-event'))?.focus();
    return;
  }
  const card = [...month.querySelectorAll('.event-card')].find(button => button.dataset.eventId === focusId);
  const date = [...month.querySelectorAll('time')].find(label => label.dateTime === dateToFocus) ??
    [...month.querySelectorAll('time')].find(label => label.dateTime === editingDate);
  (card ?? date?.parentElement.querySelector('.add-event'))?.focus();
}

titleInput.addEventListener('input', () => titleInput.setCustomValidity(''));

eventForm.addEventListener('submit', event => {
  event.preventDefault();
  const title = titleInput.value.trim();
  if (!title) {
    titleInput.setCustomValidity('Введите название мероприятия.');
    titleInput.reportValidity();
    return;
  }

  const date = eventDateInput.value;
  const fields = { title, date, time: timeInput.value, note: noteInput.value, member: memberInput.value };
  const savedId = editingId ?? crypto.randomUUID();
  const saved = persistEvents((storedEvents, existing) => {
    if (existing) {
      return storedEvents.map(item => item.id === savedId ? { ...item, ...fields } : item);
    }
    const order = storedEvents.reduce((max, item) => Math.max(max, item.order), 0) + 1;
    return [...storedEvents, { ...fields, id: savedId, order }];
  }, eventError);

  if (saved) {
    finishEditing(savedId, date);
    calendarStatus.textContent = 'Событие сохранено.';
  }
});

completeButton.addEventListener('click', () => {
  if (persistEvents(storedEvents => storedEvents.map(item =>
    item.id === editingId ? { ...item, completed: !item.completed } : item), eventError)) {
    finishEditing(editingId);
    calendarStatus.textContent = 'Отметка обновлена.';
  }
});

for (const filter of memberFilters) {
  filter.addEventListener('change', () => {
    const active = memberFilters.filter(item => item.checked).map(item => item.value);
    try {
      localStorage.setItem(filterKey, JSON.stringify(active));
    } catch {
      // Changing visibility should still work even when preferences cannot be saved.
    }
    renderMonth(new Date());
    calendarStatus.textContent = active.length ? '' : 'Выберите, чьи планы показать.';
  });
}

for (const dialog of [moveDialog, deleteDialog]) {
  dialog.addEventListener('click', event => {
    if (event.target !== dialog) return;
    const { left, right, top, bottom } = dialog.getBoundingClientRect();
    if (event.clientX < left || event.clientX > right || event.clientY < top || event.clientY > bottom) {
      dialog.close();
    }
  });
}

document.querySelector('#cancel-event').addEventListener('click', () => eventDialog.close());
moveButton.addEventListener('click', () => {
  destinationInput.value = editingDate;
  moveError.hidden = true;
  moveDialog.showModal();
});
document.querySelector('#cancel-move').addEventListener('click', () => moveDialog.close());
moveForm.addEventListener('submit', event => {
  event.preventDefault();
  const destination = destinationInput.value;
  const saved = persistEvents(storedEvents => storedEvents.map(item =>
    item.id === editingId ? { ...item, date: destination } : item), moveError);
  if (saved) {
    moveDialog.close();
    const visible = month.querySelector('time[datetime="' + destination + '"]');
    finishEditing(editingId, destination);
    if (visible) {
      calendarStatus.textContent = 'Событие перенесено.';
      return;
    }

    const movedId = editingId;
    const date = dateFromKey(destination);
    const show = document.createElement('button');
    show.type = 'button';
    show.textContent = 'Показать';
    show.addEventListener('click', () => {
      selectedMonth = firstOfMonth(date);
      selectedDay = destination;
      finishEditing(movedId, destination);
      calendarStatus.textContent = '';
    });
    calendarStatus.replaceChildren('Перенесено на ' + moveDateFormat.format(date) + ' ', show);
    show.focus();
  }
});

deleteButton.addEventListener('click', () => {
  deleteError.hidden = true;
  deleteDialog.showModal();
});
document.querySelector('#cancel-delete').addEventListener('click', () => deleteDialog.close());
document.querySelector('#confirm-delete').addEventListener('click', () => {
  if (persistEvents(storedEvents => storedEvents.filter(item => item.id !== editingId), deleteError)) {
    deleteDialog.close();
    finishEditing();
    calendarStatus.textContent = 'Событие удалено.';
  }
});

document.querySelector('#previous').addEventListener('click', () => {
  selectedMonth = firstOfMonth(selectedMonth, -1);
  renderMonth(new Date());
});

document.querySelector('#next').addEventListener('click', () => {
  selectedMonth = firstOfMonth(selectedMonth, 1);
  renderMonth(new Date());
});

document.querySelector('#today').addEventListener('click', () => {
  const now = new Date();
  selectedMonth = firstOfMonth(now);
  selectedDay = dateKey(now);
  renderMonth(now);
});

document.querySelector('#add-today').addEventListener('click', () => {
  const today = new Date();
  openEvent(dateKey(today), dateFormat.format(today));
});

if (document.documentElement.classList.contains('upcoming-view')) {
  const upcoming = document.querySelector('#upcoming');
  upcoming.hidden = false;
  if (!storageError.hidden) {
    upcoming.textContent = storageError.textContent;
  } else {
    for (const [offset, label] of ['Сегодня', 'Завтра'].entries()) {
      const date = new Date(openedAt);
      date.setDate(date.getDate() + offset);
      const key = dateKey(date);
      const heading = document.createElement('h2');
      heading.textContent = label + ' · ' + shortDateFormat.format(date);
      upcoming.append(heading);
      const entries = entriesForDay(key);
      if (!entries.length) {
        const empty = document.createElement('p');
        empty.textContent = 'Пока нет планов';
        upcoming.append(empty);
        continue;
      }
      const list = document.createElement('ul');
      for (const { time, title, note, advent, completed } of entries) {
        const item = document.createElement('li');
        item.textContent = time ? time + ' · ' + title : title;
        if (completed) item.textContent += ' · ✓ Выполнено';
        if (note?.trim()) {
          const details = document.createElement('details');
          const summary = document.createElement('summary');
          const description = document.createElement('p');
          summary.textContent = advent ? 'Что за задание?' : 'Что будем делать?';
          description.textContent = note;
          details.append(summary, description);
          item.append(details);
        }
        list.append(item);
      }
      upcoming.append(list);
    }
  }
  if (window.parent !== window) {
    window.addEventListener('storage', event => {
      if (event.key === storageKey || event.key === filterKey || event.key === null) location.reload();
    });
    new ResizeObserver(() => {
      window.parent.postMessage({
        type: 'upcoming-height',
        height: upcoming.getBoundingClientRect().height,
      }, '*');
    }).observe(upcoming);
  }
} else {
  renderMonth(openedAt);
}
