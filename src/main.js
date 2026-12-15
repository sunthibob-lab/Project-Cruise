import { Game } from './core/Game.js';

const ui = document.getElementById('ui');
const errorEl = document.getElementById('error');

function showError(err) {
  console.error(err);
  errorEl.textContent = `Something went wrong:\n\n${err?.stack || err}`;
  errorEl.classList.add('show');
}
window.addEventListener('error', (e) => showError(e.error || e.message));
window.addEventListener('unhandledrejection', (e) => showError(e.reason));

const game = new Game(document.getElementById('game'), ui);
window.__cruise = game; // handy for debugging from the console

game
  .init()
  .then(() => {
    const btn = document.getElementById('btn-start');
    document.getElementById('loading').textContent = '';
    btn.disabled = false;
    btn.focus();
    const go = () => {
      document.getElementById('start').classList.remove('show');
      game.start();
    };
    btn.addEventListener('click', go);
    window.addEventListener('keydown', function onKey(e) {
      if (e.code === 'Enter' && !game.started) {
        window.removeEventListener('keydown', onKey);
        go();
      }
    });
  })
  .catch(showError);
