import { CLIENT } from '../config.js';
import { prefs } from '../prefs.js';
import { h, segmented } from '../ui/dom.js';

export function signinScreen(app, { message = '' } = {}) {
  let mode = 'login';
  const username = h('input', { class: 'input big', placeholder: 'Username', autocomplete: 'username', spellcheck: 'false', maxlength: '20', name: 'username' });
  const password = h('input', { class: 'input big', placeholder: 'Password', type: 'password', autocomplete: 'current-password', name: 'password' });
  const submit = h('button', { class: 'btn primary big wide', type: 'submit' }, 'Sign in');
  const error = h('p', { class: 'error' }, message);
  const hint = h('p', { class: 'hint faint' }, '');

  const tabs = segmented([['login', 'Sign in'], ['register', 'Create account']], mode, (m) => {
    mode = m;
    submit.textContent = m === 'login' ? 'Sign in' : 'Create account';
    password.autocomplete = m === 'login' ? 'current-password' : 'new-password';
    hint.textContent = m === 'register' ? 'Usernames are 2–20 letters, digits, _ or -. Passwords are at least 8 characters.' : '';
    error.textContent = '';
  });

  // The server address, editable in place.
  const server = h('div', { class: 'server-line faint' });
  const showServer = () =>
    server.replaceChildren('Server ', h('button', { type: 'button', class: 'link', onclick: editServer }, prefs.server));
  const editServer = () => {
    const input = h('input', { class: 'input small', value: prefs.server, spellcheck: 'false' });
    const save = () => {
      prefs.server = input.value.trim().replace(/\/+$/, '') || prefs.server;
      prefs.save();
      showServer();
    };
    input.addEventListener('keydown', (e) => e.key === 'Enter' && (e.preventDefault(), save()));
    input.addEventListener('blur', save);
    server.replaceChildren(input);
    input.focus();
    input.select();
  };
  showServer();

  const form = h('form', {
    class: 'signin',
    onsubmit: async (e) => {
      e.preventDefault();
      error.textContent = '';
      submit.disabled = true;
      try {
        await app.authenticate(mode, username.value.trim(), password.value);
      } catch (err) {
        error.textContent = err.message;
      } finally {
        submit.disabled = false;
      }
    },
  },
    h('div', { class: 'signin-mark' }, CLIENT.mark),
    h('h1', {}, CLIENT.name),
    h('p', { class: 'muted center' }, 'A chess client for the Fork network.', h('br'), 'Free, and yours to change.'),
    tabs,
    username,
    password,
    submit,
    error,
    hint,
    server,
  );
  if (prefs.username) username.value = prefs.username;
  setTimeout(() => (prefs.username ? password : username).focus());
  return { el: h('div', { class: 'center-screen' }, form) };
}
