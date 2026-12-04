const form = document.querySelector('form');
const input = document.querySelector('#address');
const say = document.querySelector('.say');
const buttons = [...document.querySelectorAll('button')];

const tell = (text, kind = '') => {
  say.textContent = text;
  say.dataset.kind = kind;
};

window.marbleWelcome.drive().then((origin) => {
  if (origin && !input.value) input.value = origin.replace(/^https:\/\//, '');
  input.focus();
});

window.marbleWelcome.onError((message) => {
  buttons.forEach((b) => (b.disabled = false));
  tell(message, 'error');
});

form.addEventListener('submit', async (e) => {
  e.preventDefault();
  if (!input.value.trim()) return input.focus();
  const answer = await window.marbleWelcome.passkey(input.value);
  if (answer.error) return tell(answer.error, 'error');
  tell('Finish in your browser. Marble opens your drive when you allow it there.', 'wait');
});

document.querySelector('.here').addEventListener('click', async () => {
  if (!input.value.trim()) return input.focus();
  const answer = await window.marbleWelcome.open(input.value);
  if (answer.error) tell(answer.error, 'error');
});
