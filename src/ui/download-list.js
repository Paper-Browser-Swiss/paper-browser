// Stable rows keep pointer and keyboard focus while Chromium reports new byte counts.
function createDownloadList(list, dispatch, compact = false) {
  const { t } = window.paperLanguage;
  const rows = new Map();
  const make = (tag, name) => {
    const element = document.createElement(tag);
    element.className = name;
    return element;
  };
  const icons = {
    warning: 'M10.35 4.1a1.9 1.9 0 0 1 3.3 0l8.1 14.1A1.9 1.9 0 0 1 20.1 21H3.9a1.9 1.9 0 0 1-1.65-2.8Z M12 9v5 M12 17.4v.1',
    file: 'M6 2.5h8l5 5v13a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1v-17a1 1 0 0 1 1-1Z M14 3v5h5 M9 13h6 M9 16.5h4',
    folder: 'M3 18.5V5.8A1.8 1.8 0 0 1 4.8 4H10l2 2.5h7.2A1.8 1.8 0 0 1 21 8.3v10.2a1.5 1.5 0 0 1-1.5 1.5h-15A1.5 1.5 0 0 1 3 18.5Z M3 10h18',
    trash: 'M4 6h16 M9 6V3.5h6V6 M6 6l1 14h10l1-14 M10 10v6 M14 10v6',
    remove: 'M6 6l12 12 M6 18L18 6',
  };
  function icon(name) {
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    const path = document.createElementNS(svg.namespaceURI, 'path');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('aria-hidden', 'true');
    path.setAttribute('d', icons[name]);
    svg.append(path);
    return svg;
  }
  let locale, sizeFormat, dateFormat;
  function size(bytes) {
    const unit = Math.min(4, Math.floor(Math.log(Math.max(1, bytes || 0)) / Math.log(1024)));
    return sizeFormat.format((bytes || 0) / 1024 ** unit) + ' ' + ['B', 'KB', 'MB', 'GB', 'TB'][unit];
  }
  function build(entry) {
    const row = make('li', 'transfer');
    const badge = make('span', 'transfer-icon');
    badge.append(icon(entry.review ? 'warning' : 'file'));
    const body = make(entry.saved ? 'button' : 'div', 'transfer-body');
    const title = make('strong', 'transfer-name');
    const meta = make('small', 'transfer-meta');
    title.dir = 'auto';
    title.textContent = entry.filename;
    body.title = entry.filename;
    body.append(title, meta);
    row.append(badge, body);
    if (entry.saved) {
      body.type = 'button';
      body.dataset.command = 'open';
      body.setAttribute('aria-label', t('Open') + ' · ' + entry.filename);
    }
    if (entry.review) {
      row.classList.add('transfer-review');
      const warning = make('strong', 'transfer-warning');
      warning.textContent = t('Potentially dangerous download');
      body.prepend(warning);
    } else if (entry.active && entry.state !== 'saving') {
      const progress = make('progress', 'transfer-progress');
      progress.setAttribute('aria-label', entry.filename);
      body.append(progress);
    }
    const controls = make('div', 'transfer-controls');
    function action(command, label, symbol) {
      const button = make('button', symbol ? 'transfer-symbol' : 'transfer-action');
      button.type = 'button';
      button.dataset.command = command;
      button.title = t(label);
      button.setAttribute('aria-label', t(label) + ' · ' + entry.filename);
      if (symbol) button.append(icon(command));
      else button.textContent = t(label);
      controls.append(button);
    }
    if (entry.review) {
      action('cancel', 'Cancel download');
      action('keep', 'Keep download');
    } else if (!compact && entry.state !== 'saving') {
      if (entry.active) {
        if (!entry.paused && entry.state === 'progressing') action('pause', 'Pause');
        else if (entry.canResume) action('resume', 'Resume');
        action('cancel', 'Cancel');
      } else {
        if (entry.saved) {
          action('folder', 'Show in folder');
          action('trash', 'Delete file', true);
        }
        action('remove', 'Remove from history', true);
      }
    } else if (entry.saved) action('folder', 'Show in folder', true);
    if (controls.childElementCount) row.append(controls);
    const id = entry.id;
    row.addEventListener('click', event => {
      const command = event.target.closest('[data-command]')?.dataset.command;
      if (command) dispatch(id, command);
      else if (compact && entry.saved) dispatch(id, 'open');
    });
    return row;
  }
  return entries => {
    const lang = document.documentElement.lang;
    if (lang !== locale) {
      locale = lang;
      sizeFormat = new Intl.NumberFormat(lang, { maximumFractionDigits: 1 });
      dateFormat = new Intl.DateTimeFormat(lang, { dateStyle: 'medium', timeStyle: 'short' });
    }
    const ids = new Set(entries.map(entry => entry.id));
    for (const [id, row] of rows) {
      if (!ids.has(id)) { row.remove(); rows.delete(id); }
    }
    entries.forEach((entry, index) => {
      const key = JSON.stringify([lang, entry.filename, entry.active, entry.saved, entry.state, entry.paused, entry.canResume, entry.review, entry.failed]);
      let row = rows.get(entry.id);
      if (row?.renderKey !== key) {
        const focused = row?.contains(document.activeElement) && document.activeElement.dataset.command;
        row?.remove();
        row = build(entry);
        row.renderKey = key;
        rows.set(entry.id, row);
        list.insertBefore(row, list.children[index] || null);
        if (focused) (row.querySelector('[data-command="' + focused + '"]') || row.querySelector('button'))?.focus({ preventScroll: true });
      } else if (list.children[index] !== row) list.insertBefore(row, list.children[index]);
      if (entry.state === 'saving') {
        row.querySelector('small').textContent = t('Saving file');
        return;
      }
      if (entry.review) {
        row.querySelector('small').textContent = (entry.failed ? t('Could not save. Choose a new file name or location.') + ' ' : '') +
          t('This file can run code on your computer. Keep it only if you trust its source.');
        return;
      }
      const labels = { progressing: 'Downloading', completed: 'Completed', interrupted: 'Interrupted', cancelled: 'Cancelled' };
      const detail = [t(entry.paused ? 'Paused' : labels[entry.state])];
      if (entry.active) {
        const progress = row.querySelector('progress');
        if (entry.total > 0) {
          progress.max = entry.total;
          progress.value = entry.received;
          detail.push(Math.floor(progress.position * 100) + '%', size(entry.received) + ' / ' + size(entry.total));
        } else {
          progress.removeAttribute('value');
          detail.push(size(entry.received));
        }
      } else {
        if (entry.saved) detail.push(size(entry.received));
        if (entry.time && !compact) detail.push(dateFormat.format(entry.time));
      }
      const meta = row.querySelector('small');
      const text = detail.join(' · ');
      if (meta.textContent !== text) meta.textContent = text;
    });
  };
}
