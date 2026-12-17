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
    const garageBtn = document.getElementById('btn-start-garage');
    document.getElementById('loading').textContent = '';
    btn.disabled = garageBtn.disabled = false;
    btn.focus();
    game.updateTitleInfo();
    // Play: start the drive, or continue it after "Quit to title".
    const go = () => {
      game.menu.close();
      if (!game.started) game.start();
    };
    game.onStartRequested = go;
    btn.addEventListener('click', () => { game.audio.uiSound('ok'); go(); });
    garageBtn.addEventListener('click', () => { game.audio.uiSound('ok'); game.menu.hideAll(); game.garage.open('start'); });
  })
  .catch(showError);
