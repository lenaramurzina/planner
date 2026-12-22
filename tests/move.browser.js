{
  const phase = document.documentElement.dataset.phase;
  const RealDate = Date;
  window.Date = class extends RealDate {
    constructor(...args) {
      super(...(args.length ? args : [2026, 11, 15, 12]));
    }
  };

  const storage = window.localStorage;
  let blocked = phase === 'edit';
  let refuseWrite = false;
  Object.defineProperty(window, 'localStorage', {
    get() {
      if (blocked) throw new DOMException('Storage unavailable', 'SecurityError');
      return storage;
    },
  });
  const setItem = Storage.prototype.setItem;
  Storage.prototype.setItem = function (...args) {
    if (refuseWrite) throw new DOMException('Write unavailable', 'QuotaExceededError');
    return setItem.apply(this, args);
  };

  document.addEventListener('DOMContentLoaded', () => {
    const source = '2026-12-15';
    const sameMonth = '2026-12-18';
    const adjacent = '2027-01-02';
    const nextMonth = '2027-01-15';
    const originalCard = '14:30 Park';
    const get = id => document.getElementById(id);
    const click = id => get(id).click();
    const day = date => document.querySelector(`#month time[datetime="${date}"]`)?.parentElement;
    const card = date => day(date)?.querySelector('.event-card');
    const editor = get('event-dialog');
    const form = get('event-form');
    const title = form.elements.namedItem('title');
    const time = form.elements.namedItem('time');
    const note = form.elements.namedItem('note');
    const move = get('move-dialog');
    const moveForm = get('move-form');
    const destination = moveForm.elements.namedItem('destination');
    const confirmMove = moveForm.querySelector('[type="submit"]');
    const save = form.querySelector('[type="submit"]');

    function assert(condition, message) {
      if (!condition) throw new Error(message);
    }

    function assertError(dialog, id) {
      const error = get(id);
      assert(dialog.open && !error.hidden && error.textContent.trim(),
        'The dialog and storage error should remain visible: ' + id);
    }

    function assertAt(date) {
      assert(card(date)?.textContent === originalCard, 'Expected original card at ' + date);
    }

    function assertDraft() {
      assert(title.value === 'Draft' && time.value === '16:00' && note.value === 'Draft note',
        'The edit form lost or modified its draft');
    }

    try {
      if (phase === 'reload') {
        assert(!card(source) && !card(sameMonth), 'The move must remove the old copies after reopening');
        click('next');
        assertAt(nextMonth);
        card(nextMonth).click();
        assert(title.value === 'Park' && time.value === '14:30' && note.value === 'Original note',
          'Moving must preserve the saved fields after reopening');
      } else {
        assert(!get('storage-error').hidden, 'Blocked storage should be reported at startup');
        day(source).querySelector('.add-event').click();
        title.value = 'Park';
        time.value = '14:30';
        note.value = 'Original note';
        save.click();
        assertError(editor, 'event-error');
        assert(!card(source), 'A failed add must not create a card');
        assert(title.value === 'Park' && time.value === '14:30' && note.value === 'Original note',
          'A failed add must preserve the entered fields');

        blocked = false;
        refuseWrite = true;
        save.click();
        assertError(editor, 'event-error');
        assert(!card(source) && title.value === 'Park' && time.value === '14:30' &&
          note.value === 'Original note', 'A write failure must preserve the add form');
        refuseWrite = false;
        save.click();
        assertAt(source);
        assert(get('storage-error').hidden, 'Successful retry should clear the startup error');

        card(source).click();
        title.value = 'Draft';
        time.value = '16:00';
        note.value = 'Draft note';
        refuseWrite = true;
        save.click();
        assertError(editor, 'event-error');
        assertAt(source);
        assertDraft();

        click('delete-event');
        click('confirm-delete');
        assertError(get('delete-dialog'), 'delete-error');
        assertAt(source);
        click('cancel-delete');
        assertDraft();

        click('move-event');
        assert(destination.value === source && document.activeElement === destination,
          'Moving must start with the original date focused');
        destination.value = '';
        confirmMove.click();
        assert(move.open && !destination.validity.valid, 'Moving requires a date');
        destination.value = sameMonth;
        confirmMove.click();
        assertError(move, 'move-error');
        assert(destination.value === sameMonth && !card(sameMonth),
          'A failed move must preserve the selected date and leave the destination unchanged');
        assertAt(source);
        click('cancel-move');
        assert(!move.open && editor.open && !card(sameMonth), 'Cancel should return to the editor');
        assertAt(source);
        assertDraft();

        click('move-event');
        destination.value = sameMonth;
        refuseWrite = false;
        confirmMove.click();
        assert(!move.open && !editor.open && !card(source), 'Successful move should close both dialogs');
        assertAt(sameMonth);
        card(sameMonth).click();
        assert(note.value === 'Original note', 'Moving must keep the saved note');

        click('move-event');
        destination.value = adjacent;
        confirmMove.click();
        assert(!card(sameMonth), 'The old card must disappear when moving to a visible adjacent date');
        assertAt(adjacent);
        card(adjacent).click();

        click('move-event');
        destination.value = nextMonth;
        refuseWrite = true;
        confirmMove.click();
        assertError(move, 'move-error');
        assert(destination.value === nextMonth, 'A failed cross-month move should retain the selected date');
        assertAt(adjacent);
        refuseWrite = false;
        confirmMove.click();
        assert(!move.open && !card(adjacent) && !day(nextMonth), 'Retry should move the card outside the current grid');
        click('next');
        assertAt(nextMonth);
      }

      document.documentElement.dataset.result = 'passed';
    } catch (error) {
      document.documentElement.dataset.result = 'failed';
      const failure = document.createElement('pre');
      failure.textContent = error.message;
      document.body.append(failure);
    }
  });
}
