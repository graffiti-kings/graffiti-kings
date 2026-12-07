(() => {
  const frame = window.frameElement;
  const embedded = frame?.id === 'getting-up-frame';
  const screen = embedded ? frame.parentElement : document.documentElement;
  const screenDocument = screen.ownerDocument;
  const fullscreen = document.getElementById('overlay-btn-fs');
  const sound = document.getElementById('overlay-btn-mute');
  const reset = document.getElementById('overlay-btn-reset');
  const status = document.getElementById('game-status');
  const canvas = document.getElementById('game');
  status.hidden = false;

  function tellHomepage(action) {
    window.parent.postMessage('getting-up:' + action, location.origin);
  }

  if (embedded) {
    document.body.classList.add('game-embedded');
    document.getElementById('overlay-btn-exit').addEventListener('click', event => {
      if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
      event.preventDefault();
      tellHomepage('exit');
    });
  }

  function syncFullscreen() {
    fullscreen.textContent = screenDocument.fullscreenElement === screen ? 'Exit fullscreen' : 'Fullscreen';
  }

  fullscreen.hidden = !screenDocument.fullscreenEnabled || !screen.requestFullscreen;
  screenDocument.addEventListener('fullscreenchange', syncFullscreen);
  window.addEventListener('pagehide', () => {
    screenDocument.removeEventListener('fullscreenchange', syncFullscreen);
  });
  syncFullscreen();

  fullscreen.addEventListener('click', () => {
    if (screenDocument.fullscreenElement === screen) {
      screenDocument.exitFullscreen().catch(() => {});
    } else {
      screen.requestFullscreen().catch(() => {});
    }
    canvas.focus({ preventScroll: true });
  });

  sound.addEventListener('click', () => {
    const audio = window.ArcadeAudio;
    const audible = audio.isMuted();
    audio.setMuted(!audible);
    sound.setAttribute('aria-pressed', String(audible));
    canvas.focus({ preventScroll: true });
  });

  reset.addEventListener('click', () => {
    window.dispatchEvent(new CustomEvent('moonboys:game-reset'));
    canvas.focus({ preventScroll: true });
  });

  // Keep browser activation of the player controls ahead of the copied runner's
  // global game keys. Once the canvas has focus, Space remains a jump input.
  for (const type of ['keydown', 'keypress', 'keyup']) {
    window.addEventListener(type, event => {
      if ((event.key === 'Enter' || event.key === ' ') &&
          event.target.closest?.('a[href], button, summary, input')) {
        event.stopImmediatePropagation();
      }
    }, true);
  }

  window.addEventListener('keydown', event => {
    if (event.key === 'Escape' && embedded && !screenDocument.fullscreenElement) {
      event.preventDefault();
      tellHomepage('exit');
    }
  });

  document.getElementById('fighter-select').addEventListener('click', event => {
    if (event.target.closest('[data-fighter]')) canvas.focus({ preventScroll: true });
  });

  window.addEventListener('nbg-level-assets-ready', () => {
    reset.disabled = false;
    status.hidden = true;
  });

  window.addEventListener('nbg-level-start-failed', () => {
    status.textContent = 'Getting Up could not load. Reload the game to retry.';
    status.hidden = false;
  });

  if (embedded) tellHomepage('ready');
})();
