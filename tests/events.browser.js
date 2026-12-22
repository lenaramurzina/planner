document.addEventListener('DOMContentLoaded', () => {
  const date = document.querySelector('#month [aria-current="date"] time').dateTime;
  const day = () => document.querySelector(`#month time[datetime="${date}"]`).parentElement;
  const otherDate = [...document.querySelectorAll('#month time')].find(label =>
    label.dateTime !== date && label.dateTime.slice(0, 7) === date.slice(0, 7)).dateTime;
  const otherDay = () => document.querySelector(`#month time[datetime="${otherDate}"]`).parentElement;
  const cards = () => [...day().querySelectorAll('.event-card')];
  const editor = document.querySelector('#event-dialog');
  const form = document.querySelector('#event-form');
  const title = form.elements.namedItem('title');
  const time = form.elements.namedItem('time');
  const note = form.elements.namedItem('note');
  const save = form.querySelector('[type="submit"]');

  function assert(condition, message) {
    if (!condition) throw new Error(message);
  }

  function assertCards(expected) {
    const actual = cards().map(card => card.textContent);
    assert(JSON.stringify(actual) === JSON.stringify(expected), 'Unexpected cards: ' + actual.join(', '));
  }

  function create(name, start = '', text = '', target = day()) {
    target.querySelector('.add-event').click();
    title.value = name;
    time.value = start;
    note.value = text;
    save.click();
    assert(!editor.open, 'The saved form should close');
  }

  function edit(name) {
    const card = cards().find(item => item.textContent === name);
    assert(card, 'Missing card: ' + name);
    card.click();
    assert(editor.open, 'The card should open the edit form');
  }

  const literalTitle = '<b>Family</b>';
  const expected = ['10:30 Earlier', '11:15 Updated', '12:00 Same time', literalTitle, 'Any time'];

  try {
    if (document.documentElement.dataset.phase === 'reload') {
      assertCards(expected);
      assert(otherDay().querySelector('.event-card')?.textContent === 'Another day',
        'The event must reopen on the selected day');
      edit('11:15 Updated');
      assert(time.value === '11:15' && note.value === 'Updated note', 'Saved edit did not survive reopening');
      document.querySelector('#cancel-event').click();
    } else {
      assertCards([]);
      day().querySelector('.add-event').click();
      save.click();
      assert(editor.open && !title.validity.valid, 'An empty title must be rejected');
      title.value = '   ';
      save.click();
      assert(editor.open && !title.validity.valid, 'A whitespace-only title must be rejected');
      document.querySelector('#cancel-event').click();
      assertCards([]);

      create('  ' + literalTitle + '  ');
      create('Later', '12:00', 'Original note');
      create('Same time', '12:00');
      create('Earlier', '10:30');
      create('Any time');
      create('Another day', '', '', otherDay());
      assertCards(['10:30 Earlier', '12:00 Later', '12:00 Same time', literalTitle, 'Any time']);
      assert(!day().querySelector('.event-card b'), 'User input must render as text');
      edit(literalTitle);
      assert(time.value === '' && note.value === '', 'Optional fields should be saved empty');
      document.querySelector('#cancel-event').click();

      edit('12:00 Later');
      assert(note.value === 'Original note', 'The edit form should show the saved note');
      title.value = 'Updated';
      time.value = '11:15';
      note.value = 'Updated note';
      save.click();
      assertCards(expected);

      edit('11:15 Updated');
      title.value = 'Discarded edit';
      time.value = '09:00';
      note.value = 'Discarded note';
      document.querySelector('#cancel-event').click();
      assertCards(expected);
      edit('11:15 Updated');
      assert(time.value === '11:15' && note.value === 'Updated note', 'Cancel should preserve saved fields');
      document.querySelector('#cancel-event').click();

      create('Delete me');
      edit('Delete me');
      document.querySelector('#delete-event').click();
      assert(document.querySelector('#delete-dialog').open, 'Deletion must ask for confirmation');
      document.querySelector('#cancel-delete').click();
      assertCards([...expected, 'Delete me']);
      document.querySelector('#delete-event').click();
      document.querySelector('#confirm-delete').click();
      assertCards(expected);
    }

    document.documentElement.dataset.result = 'passed';
  } catch (error) {
    document.documentElement.dataset.result = 'failed';
    const failure = document.createElement('pre');
    failure.textContent = error.message;
    document.body.append(failure);
  }
});
