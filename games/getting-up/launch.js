const playLink = '#play-getting-up';
let session;

async function closeGame() {
  if (!session) return;
  const { dialog, screen, frame, link } = session;
  session = undefined;
  if (document.fullscreenElement === screen) await document.exitFullscreen().catch(() => {});
  frame.remove();
  dialog.close();
  link.focus({ preventScroll: true });
}

document.addEventListener('click', event => {
  if (event.target.closest('[data-getting-up-close]')) {
    closeGame();
    return;
  }
  const link = event.target.closest(playLink);
  if (!link || event.defaultPrevented || event.button !== 0 ||
      event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;

  const dialog = document.getElementById('getting-up-dialog');
  if (typeof dialog?.showModal !== 'function') return;
  event.preventDefault();
  if (session) return;

  const screen = document.getElementById('getting-up-screen');
  const loading = document.getElementById('getting-up-loading');
  const frame = document.createElement('iframe');
  frame.title = 'Getting Up game';
  frame.id = 'getting-up-frame';
  frame.allowFullscreen = true;
  frame.src = link.href;
  loading.hidden = false;
  session = { dialog, screen, loading, frame, link };

  dialog.showModal();
  screen.requestFullscreen?.().then(() => {
    if (!session && document.fullscreenElement === screen) return document.exitFullscreen();
  }).catch(() => {});
  screen.prepend(frame);
}, { capture: true });

document.addEventListener('cancel', event => {
  if (event.target !== session?.dialog) return;
  event.preventDefault();
  closeGame();
}, { capture: true });

window.addEventListener('popstate', closeGame);

window.addEventListener('message', event => {
  if (!session || event.origin !== location.origin ||
      event.source !== session.frame.contentWindow) return;
  if (event.data === 'getting-up:ready') {
    session.loading.hidden = true;
    session.frame.focus();
  } else if (event.data === 'getting-up:exit') {
    closeGame();
  }
});
