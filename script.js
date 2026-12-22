const month = document.querySelector('#month');
const monthTitle = document.querySelector('#month-title');
const monthFormat = new Intl.DateTimeFormat('ru-RU', { month: 'long', year: 'numeric' });
const dateFormat = new Intl.DateTimeFormat('ru-RU', { dateStyle: 'full' });
const shortDateFormat = new Intl.DateTimeFormat('ru-RU', { day: 'numeric', month: 'short' });
const storageKey = 'family-planner.events';
const adventDialog = document.querySelector('#advent-dialog');
const eventDialog = document.querySelector('#event-dialog');
const moveDialog = document.querySelector('#move-dialog');
const deleteDialog = document.querySelector('#delete-dialog');
const eventForm = document.querySelector('#event-form');
const moveForm = document.querySelector('#move-form');
const titleInput = eventForm.elements.namedItem('title');
const timeInput = eventForm.elements.namedItem('time');
const noteInput = eventForm.elements.namedItem('note');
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
if (new URLSearchParams(location.search).has('advent')) {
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

function openEvent(date, dateText, event) {
  editingId = event?.id;
  editingDate = date;
  document.querySelector('#event-heading').textContent =
    (event ? 'Редактировать' : 'Добавить') + ' · ' + dateText;
  titleInput.value = event?.title ?? '';
  timeInput.value = event?.time ?? '';
  noteInput.value = event?.note ?? '';
  titleInput.setCustomValidity('');
  eventError.hidden = true;
  moveButton.hidden = !event;
  deleteButton.hidden = !event;
  eventDialog.showModal();
}

function renderEvents(day, date, dateText) {
  const addButton = document.createElement('button');
  addButton.type = 'button';
  addButton.className = 'add-event';
  addButton.textContent = '+';
  addButton.setAttribute('aria-label', 'Добавить мероприятие · ' + dateText);
  addButton.addEventListener('click', () => openEvent(date, dateText));
  day.append(addButton);

  for (const [adventDate, when, title, note] of adventSchedule) {
    if (adventDate !== date) continue;

    const card = document.createElement('button');
    card.type = 'button';
    card.className = 'advent-card';
    card.textContent = when ? when + ' · ' + title : title;
    card.addEventListener('click', () => {
      document.querySelector('#advent-heading').textContent = title;
      document.querySelector('#advent-when').textContent = when ? dateText + ' · ' + when : dateText;
      document.querySelector('#advent-note').textContent = note;
      adventDialog.showModal();
    });
    day.append(card);
  }

  const dayEvents = events.filter(event => event.date === date);
  dayEvents.sort((a, b) => (a.time || '24:00').localeCompare(b.time || '24:00') ||
    a.order - b.order);

  for (const event of dayEvents) {
    const card = document.createElement('button');
    card.type = 'button';
    card.className = 'event-card';
    card.dataset.eventId = event.id;
    card.textContent = event.time ? event.time + ' ' + event.title : event.title;
    card.addEventListener('click', () => openEvent(date, dateText, event));
    day.append(card);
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

  while (date < end) {
    const day = document.createElement('li');
    const dateLabel = document.createElement('time');
    dateLabel.dateTime = dateKey(date);
    const adjacent = date.getMonth() !== selectedMonth.getMonth();
    dateLabel.textContent = adjacent ? shortDateFormat.format(date) : date.getDate();
    const dateText = dateFormat.format(date);
    dateLabel.setAttribute('aria-label', dateText);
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
    days.append(day);
    date.setDate(date.getDate() + 1);
  }

  month.replaceChildren(days);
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
  renderMonth(new Date());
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

  const fields = { title, time: timeInput.value, note: noteInput.value };
  const savedId = editingId ?? crypto.randomUUID();
  const saved = persistEvents((storedEvents, existing) => {
    if (existing) {
      return storedEvents.map(item => item.id === savedId ? { ...item, ...fields } : item);
    }
    const order = storedEvents.reduce((max, item) => Math.max(max, item.order), 0) + 1;
    return [...storedEvents, { ...fields, id: savedId, date: editingDate, order }];
  }, eventError);

  if (saved) finishEditing(savedId);
});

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
    finishEditing(editingId, destination);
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
  renderMonth(now);
});

renderMonth(openedAt);
