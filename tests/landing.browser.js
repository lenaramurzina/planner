// Simulate completed recognition without using a microphone or a network service.
window.SpeechRecognition = class {
  start() {
    queueMicrotask(() => {
      this.onresult({ results: [[{ transcript: 'пойти в зоопарк' }]] });
      this.onend();
    });
  }
};

document.addEventListener('DOMContentLoaded', async () => {
  const form = document.querySelector('#idea-form');
  const idea = form.elements.namedItem('idea');
  try {
    const author = form.elements.namedItem('author');
    if (![...author.options].some(option => option.value === 'Миана') ||
        ![...author.options].some(option => option.value === 'Павел')) {
      throw new Error('Family members are missing');
    }
    author.value = 'Миана';
    idea.value = '   ';
    form.requestSubmit();
    if (idea.validity.valid) throw new Error('Whitespace idea was accepted');

    idea.value = 'Хочу';
    document.querySelector('#dictate').click();
    await Promise.resolve();
    if (idea.value !== 'Хочу пойти в зоопарк' || !idea.validity.valid) {
      throw new Error('Dictation did not append editable text');
    }
    document.documentElement.dataset.result = 'passed';
  } catch (error) {
    const report = document.createElement('pre');
    report.textContent = error.message;
    document.body.append(report);
  }
});
