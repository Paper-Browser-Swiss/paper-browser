function createSettingsSearch(sections, navigation, navigate) {
  const { t, translate } = window.paperLanguage;
  const keywords = (...values) => values.flatMap(value => [value, translate('de', value)]).join(' ').toLowerCase();
  const input = document.getElementById('settings-query');
  const results = document.getElementById('settings-results');
  const list = document.getElementById('settings-result-list');
  const empty = document.getElementById('settings-results-empty');
  const count = document.getElementById('settings-result-count');
  const dependencies = {
    'paper-start': 'Restore the Paper start page to use this setting.',
    'start-clock': 'Enable “Show clock” to use this setting.',
    'home-favorites': 'Enable “Show favorites” to use this setting.',
    'custom-search': 'Enable the custom search engine to use this setting.',
    'clear-on-exit': 'Turn on “Clear selected data when Paper quits” to use this setting.',
    'password-saving': 'Enable “Offer to save passwords” to use this setting.',
  };
  let state;
  let reveal;
  let lastResults;
  const entries = navigation.flatMap((link) => {
    const section = link.dataset.section;
    const pane = sections.find(({ id }) => id === section);
    const group = [...link.childNodes].filter(node => node.nodeType === Node.TEXT_NODE)
      .map(node => node.textContent).join('').trim();
    const access = (element) => [link, element].some((node) => node.closest('[data-regular]')) ? 'regular' :
      element.closest('[data-private-only]') ? 'private' : 'all';
    const items = [...pane.querySelectorAll('.setting-line:not(#graphics-restart), .pane-actions button, .theme-picker, [data-settings-search]')].map((element) => {
      const title = element.getAttribute('aria-label') || element.querySelector('span, legend')?.childNodes[0]?.textContent.trim() || element.textContent.trim();
      const help = element.querySelector('small')?.textContent || '';
      return { element, section, group, title, access: access(element), dependency: element.dataset.requires,
        words: keywords(title, group, help, element.dataset.searchTerms) };
    });
    return [{ element: pane.querySelector('h1'), section, title: group, access: access(pane), words: keywords(group) }, ...items];
  });

  for (const entry of entries.filter(({ dependency }) => dependency)) {
    entry.control = entry.element.querySelector('[data-setting]') || entry.element.querySelector('button');
    if (entry.control.matches('[data-setting]')) entry.control.setAttribute('aria-label', entry.title);
    const hint = document.createElement('small');
    hint.className = 'setting-dependency';
    hint.id = `requires-${entry.control.dataset.setting || entry.control.id}`;
    hint.hidden = true;
    entry.element.querySelector('span').append(hint);
    entry.hint = hint;
  }

  function available({ access }) {
    return access === 'all' || (state.privateMode ? access === 'private' : access === 'regular');
  }

  function prerequisite(entry) {
    if (state.customStart && ['start-clock', 'home-favorites'].includes(entry.dependency)) return dependencies['paper-start'];
    return dependencies[entry.dependency];
  }

  function render() {
    if (!state) return;
    const terms = input.value.trim().toLowerCase().split(/\s+/).filter(Boolean);
    const searching = terms.length > 0;
    for (const pane of sections) pane.hidden = searching || state.panel !== pane.id;
    for (const entry of entries) {
      const selected = entry === reveal;
      entry.element.toggleAttribute('data-search-match', selected && Boolean(entry.group));
      if (entry.dependency) {
        const locked = !state.settingAvailability[entry.dependency];
        entry.element.hidden = !available(entry) || (locked && !selected);
        entry.hint.hidden = !locked || !selected;
        if (!entry.hint.hidden) entry.hint.textContent = t(prerequisite(entry));
        if (locked && selected) entry.control.setAttribute('aria-describedby', entry.hint.id);
        else entry.control.removeAttribute('aria-describedby');
      }
    }
    results.hidden = !searching;
    if (!searching) { lastResults = undefined; return; }
    const key = JSON.stringify([terms, state.language, state.privateMode, state.settingAvailability]);
    if (key === lastResults) return;
    lastResults = key;
    const matches = entries.filter((entry) => available(entry) && terms.every((term) => entry.words.includes(term)));
    const focused = list.contains(document.activeElement) && document.activeElement.dataset.result;
    list.replaceChildren(...matches.map((entry) => {
      const row = document.createElement('li');
      const open = document.createElement('button');
      const title = document.createElement('strong');
      const detail = document.createElement('small');
      open.type = 'button';
      open.dataset.result = String(entries.indexOf(entry));
      title.textContent = t(entry.title);
      const locked = entry.dependency && !state.settingAvailability[entry.dependency];
      detail.textContent = [t(entry.group), locked && t(prerequisite(entry))].filter(Boolean).join(' · ');
      detail.hidden = !detail.textContent;
      open.append(title, detail);
      open.addEventListener('click', () => {
        input.value = '';
        reveal = entry;
        if (entry.section !== state.panel) navigate(entry.section);
        else { render(); focusReveal(); }
      });
      row.append(open);
      return row;
    }));
    if (focused) list.querySelector(`[data-result="${focused}"]`)?.focus();
    count.textContent = `${matches.length} ${t(matches.length === 1 ? 'result' : 'results')}`;
    empty.hidden = Boolean(matches.length);
  }

  function focusReveal() {
    if (!reveal || reveal.section !== state.panel) return;
    reveal.element.scrollIntoView({ block: 'nearest' });
    const control = reveal.element.querySelector('input, select, button') || reveal.element;
    control.focus({ preventScroll: true });
  }

  function clear() {
    input.value = '';
    reveal = undefined;
    render();
  }

  input.addEventListener('input', () => { reveal = undefined; render(); });
  input.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') clear();
    const first = !results.hidden && list.querySelector('button');
    if (!first) return;
    if (event.key === 'Enter') { event.preventDefault(); first.click(); }
    if (event.key === 'ArrowDown') { event.preventDefault(); first.focus(); }
  });

  return {
    clear,
    update(next) {
      const changing = state && state.panel !== next.panel;
      if (changing && reveal?.section !== next.panel) reveal = undefined;
      state = next;
      render();
      if (changing) focusReveal();
    },
  };
}
