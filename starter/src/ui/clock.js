import { formatClock } from '../net/fork-client.js';
import { h } from './dom.js';

/** A clock face. The game screen calls render() ten times a second. */
export class ClockView {
  constructor() {
    this.el = h('div', { class: 'clock' });
    this.text = '';
  }

  render(ms, { running = false, low = false } = {}) {
    const text = formatClock(ms);
    if (text !== this.text) {
      this.el.textContent = text;
      this.text = text;
    }
    this.el.classList.toggle('running', running);
    this.el.classList.toggle('low', low);
  }
}
