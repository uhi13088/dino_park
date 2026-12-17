// An unpacked playbook must remain fully offline, even when a local server exists.
(() => {
  'use strict';
  if (!/^https?:$/.test(location.protocol)) return;

  const previous = history.state?.playbookRefresh;
  const field = (id) => document.getElementById(id);
  function restoreInput(id, value) {
    const input = field(id);
    if (!input || value == null) return;
    input.value = value;
    input.dispatchEvent(new Event('input', { bubbles: true }));
  }

  // The saved position belongs to this tab and this navigation entry only.
  if (previous) {
    const state = { ...history.state };
    delete state.playbookRefresh;
    history.replaceState(state, '');
    if (previous.hash === location.hash) {
      const chip = Array.from(document.querySelectorAll('[data-filter]')).find(
        (el) => el.dataset.filter === previous.chip,
      );
      chip?.click();
      restoreInput('filter', previous.filter);
      restoreInput('index-search', previous.indexSearch);
      if (previous.query != null) {
        document.querySelector('[data-do="find"]')?.click();
        restoreInput('query', previous.query);
      }
      if (previous.focus) {
        const input = field(previous.focus);
        input?.focus({ preventScroll: true });
        input?.setSelectionRange(previous.start, previous.end);
      }
      window.addEventListener('load', () => {
        if (previous.hash !== location.hash) return;
        window.scrollTo(previous.x, previous.y);
        if (previous.query != null) field('finder').scrollTop = previous.resultsY;
      });
    }
  }

  function reload(revision) {
    const input = document.activeElement;
    const refresh = {
      revision,
      hash: location.hash,
      x: window.scrollX,
      y: window.scrollY,
      chip: document.querySelector('[data-filter][aria-pressed="true"]')?.dataset.filter,
      filter: field('filter')?.value,
      indexSearch: field('index-search')?.value,
      query: field('finder')?.open ? field('query').value : null,
      resultsY: field('finder')?.scrollTop,
    };
    if (['query', 'filter', 'index-search'].includes(input?.id)) {
      refresh.focus = input.id;
      refresh.start = input.selectionStart;
      refresh.end = input.selectionEnd;
    }
    history.replaceState({ ...history.state, playbookRefresh: refresh }, '');
    location.reload();
  }

  let busy = false;
  let composing = false;
  let warned = false;
  async function check() {
    if (busy || document.hidden || composing) return;
    busy = true;
    try {
      const response = await fetch('/__playbook/status', { cache: 'no-store' });
      if (!response.ok) return;
      const { state, revision } = await response.json();
      if (state === 'error') {
        if (!warned) window.notify('플레이북 갱신에 실패해 이전 내용을 보여드려요.');
        warned = true;
      } else if (state === 'ready' && revision) {
        warned = false;
        // Do not loop if the browser returned an old bundle after reloading.
        if (
          revision !== window.BOOK.revision &&
          revision !== previous?.revision &&
          !composing &&
          !document.hidden
        )
          reload(revision);
      }
    } catch {
      // The server may be restarting. The loaded book is still readable.
    } finally {
      busy = false;
    }
  }

  document.addEventListener('compositionstart', () => (composing = true));
  document.addEventListener('compositionend', () => (composing = false));
  document.addEventListener('visibilitychange', check);
  setInterval(check, 2500);
  check();
})();
