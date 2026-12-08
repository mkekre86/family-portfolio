// PIN screen, shown only when LAN mode is on (NFR-9).
import { api, brand, h, proofLine } from '../lib.js';

export function renderLogin(root, done) {
  const pin = h('input', { type: 'password', inputmode: 'numeric', autocomplete: 'off', id: 'pin' });
  const error = h('div', { class: 'notice bad hidden', role: 'alert' });
  const submit = async (ev) => {
    ev.preventDefault();
    try {
      await api('/auth/login', { method: 'POST', body: { pin: pin.value } });
      await done();
    } catch (err) {
      pin.value = '';
      error.textContent = err.message;
      error.classList.remove('hidden');
    }
  };
  root.replaceChildren(h('div', { class: 'setup-brand' }, brand(), proofLine()), h('form', { class: 'setup card', onsubmit: submit }, h('h1', {}, 'Enter household PIN'), error,
    h('label', { class: 'field' }, h('span', { class: 'label' }, 'PIN'), pin),
    h('div', { class: 'actions' }, h('button', { class: 'primary', type: 'submit' }, 'Unlock'))));
  pin.focus();
}
