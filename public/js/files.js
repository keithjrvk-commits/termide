/* File browser with search, create, rename and delete. */
window.TermIDE = window.TermIDE || {};
(function () {
  const T = window.TermIDE;

  let cwd = '';
  let entries = [];
  let searchTimer = null;

  const SVG_FOLDER =
    '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2Z"/></svg>';
  const SVG_FILE =
    '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M6 2h8l4 4v16H6z"/><path d="M14 2v5h5"/></svg>';

  const IMAGE_RE = /\.(png|jpe?g|gif|webp|svg|bmp|ico|avif)$/i;
  const isImage = (filePath) => IMAGE_RE.test(filePath);

  function init() {
    document.getElementById('files-up').addEventListener('click', () => navigate(parentOf(cwd)));
    document.getElementById('files-refresh').addEventListener('click', refresh);
    document.getElementById('files-new-file').addEventListener('click', newFile);
    document.getElementById('files-new-folder').addEventListener('click', newFolder);
    const uploadInput = document.getElementById('files-upload-input');
    document.getElementById('files-upload').addEventListener('click', () => uploadInput.click());
    uploadInput.addEventListener('change', () => {
      if (uploadInput.files.length) uploadFiles(uploadInput.files);
      uploadInput.value = '';
    });
    document.getElementById('files-search-btn').addEventListener('click', toggleSearch);
    document.getElementById('files-search-close').addEventListener('click', toggleSearch);
    document.getElementById('files-search-input').addEventListener('input', (event) => {
      clearTimeout(searchTimer);
      const q = event.target.value.trim();
      if (!q) {
        document.getElementById('files-results').hidden = true;
        document.getElementById('files-list').hidden = false;
        return;
      }
      searchTimer = setTimeout(() => runSearch(q), 280);
    });
    refresh();
  }

  function parentOf(path) {
    if (!path) return '';
    const parts = path.split('/');
    parts.pop();
    return parts.join('/');
  }

  async function navigate(path) {
    cwd = path;
    document.getElementById('files-results').hidden = true;
    document.getElementById('files-list').hidden = false;
    document.getElementById('files-search-input').value = '';
    await refresh();
  }

  async function refresh() {
    try {
      const data = await T.api.get(`/files/list?path=${encodeURIComponent(cwd)}`);
      entries = data.entries;
      renderBreadcrumb();
      renderList();
    } catch (err) {
      T.toast(`Cannot list files: ${err.message}`, 'error', 4000);
    }
  }

  function renderBreadcrumb() {
    const node = document.getElementById('files-breadcrumb');
    node.textContent = '';
    const rootName = '~';
    node.append(T.el('button', { type: 'button', onclick: () => navigate('') }, rootName));
    let acc = '';
    for (const part of cwd.split('/').filter(Boolean)) {
      acc = acc ? `${acc}/${part}` : part;
      const target = acc;
      node.append(T.el('span', { class: 'sep' }, '/'));
      node.append(T.el('button', { type: 'button', onclick: () => navigate(target) }, part));
    }
  }

  function extOf(name) {
    const idx = name.lastIndexOf('.');
    return idx > 0 ? name.slice(idx + 1).toLowerCase().slice(0, 4) : '';
  }

  function renderList() {
    const list = document.getElementById('files-list');
    list.textContent = '';
    if (!entries.length) {
      list.append(T.el('div', { class: 'empty-state' }, T.el('p', {}, 'This folder is empty.')));
      return;
    }
    for (const entry of entries) {
      const icon = T.el('span', { class: `row-icon ${entry.type}` });
      if (entry.type === 'dir') icon.innerHTML = SVG_FOLDER;
      else if (extOf(entry.name)) icon.append(T.el('span', { class: 'ext' }, extOf(entry.name)));
      else icon.innerHTML = SVG_FILE;

      const meta = entry.type === 'file' ? T.fmtSize(entry.size) : '';
      const row = T.el(
        'div',
        { class: `row ${entry.type === 'dir' ? 'dir' : ''} ${entry.hidden ? 'hidden-file' : ''}`, role: 'button', tabindex: '0' },
        icon,
        T.el('div', { class: 'row-main' }, T.el('div', { class: 'row-name' }, entry.name), meta ? T.el('div', { class: 'row-sub' }, meta) : null),
        T.el('button', {
          class: 'row-action',
          type: 'button',
          ariaLabel: 'Actions',
          onclick: (event) => {
            event.stopPropagation();
            showActions(entry);
          },
        }, '\u22EE')
      );
      row.addEventListener('click', () => openEntry(entry));
      list.append(row);
    }
  }

  function openEntry(entry) {
    if (entry.type === 'dir') {
      navigate(entry.path);
    } else if (isImage(entry.path)) {
      preview(entry.path);
    } else {
      T.editor.open(entry.path);
      T.showTab('editor');
    }
  }

  function rawUrl(filePath, download) {
    const params = new URLSearchParams({ path: filePath });
    if (download) params.set('download', '1');
    return `/api/files/raw?${params}`;
  }

  function preview(filePath) {
    const img = T.el('img', {
      src: rawUrl(filePath),
      alt: filePath,
      style: 'max-width:100%;max-height:50dvh;border-radius:10px;display:block;margin:0 auto',
    });
    T.modal({
      title: filePath.split('/').pop(),
      body: T.el('div', {}, img, T.el('div', { class: 'hint', style: 'margin-top:8px;word-break:break-all' }, filePath)),
      actions: [{ label: 'Download', onClick: () => downloadFile(filePath) }],
    });
  }

  function downloadFile(filePath) {
    const link = T.el('a', { href: rawUrl(filePath, true), download: filePath.split('/').pop() });
    document.body.append(link);
    link.click();
    link.remove();
  }

  async function uploadFiles(fileList) {
    for (const file of [...fileList]) {
      try {
        const body = await file.arrayBuffer();
        const headers = { 'content-type': 'application/octet-stream', 'x-filename': file.name };
        if (T.api.getToken()) headers['x-termide-token'] = T.api.getToken();
        const res = await fetch(`/api/files/upload?path=${encodeURIComponent(cwd)}`, { method: 'POST', headers, body });
        if (!res.ok) {
          const data = await res.json().catch(() => ({}));
          throw new Error(data.error || res.statusText);
        }
        T.toast(`Uploaded ${file.name}`, 'success', 1800);
      } catch (err) {
        T.toast(`Upload failed: ${err.message}`, 'error', 4000);
      }
    }
    await refresh();
  }

  async function showActions(entry) {
    const actions = [
      { id: 'open', label: entry.type === 'dir' ? 'Open folder' : isImage(entry.path) ? 'Preview image' : 'Open in editor' },
    ];
    if (entry.type === 'dir') actions.push({ id: 'terminal', label: 'Terminal here' });
    else actions.push({ id: 'download', label: 'Download' });
    actions.push(
      { id: 'rename', label: 'Rename' },
      { id: 'delete', label: 'Delete', class: 'danger' },
      { id: 'copy', label: 'Copy path' }
    );
    const choice = await T.actionSheet(entry.name, actions);
    if (!choice) return;
    if (choice === 'open') openEntry(entry);
    if (choice === 'download') downloadFile(entry.path);
    if (choice === 'terminal') {
      T.terminal.newSession({ kind: 'shell', cwd: entry.path });
      T.showTab('terminal');
    }
    if (choice === 'rename') {
      const next = await T.prompt({ title: 'Rename', label: entry.path, value: entry.path, confirmText: 'Rename' });
      if (next && next !== entry.path) {
        try {
          await T.api.post('/files/rename', { from: entry.path, to: next });
          await refresh();
        } catch (err) {
          T.toast(err.message, 'error', 4000);
        }
      }
    }
    if (choice === 'delete') {
      const ok = await T.confirm({
        title: `Delete ${entry.name}?`,
        message: entry.type === 'dir' ? 'The folder and everything inside it will be removed.' : 'This cannot be undone.',
        danger: true,
        confirmText: 'Delete',
      });
      if (ok) {
        try {
          await T.api.post('/files/delete', { path: entry.path });
          await refresh();
        } catch (err) {
          T.toast(err.message, 'error', 4000);
        }
      }
    }
    if (choice === 'copy') {
      try {
        await navigator.clipboard.writeText(entry.path);
        T.toast('Path copied', 'success', 1500);
      } catch {
        T.toast(entry.path, '', 5000);
      }
    }
  }

  async function newFile() {
    const name = await T.prompt({ title: 'New file', label: cwd || 'workspace root', placeholder: 'src/app.js', confirmText: 'Create' });
    if (!name) return;
    const target = name.includes('/') ? name : cwd ? `${cwd}/${name}` : name;
    try {
      await T.api.post('/files/write', { path: target, content: '' });
      await refresh();
      T.editor.open(target);
      T.showTab('editor');
    } catch (err) {
      T.toast(err.message, 'error', 4000);
    }
  }

  async function newFolder() {
    const name = await T.prompt({ title: 'New folder', label: cwd || 'workspace root', placeholder: 'src/components', confirmText: 'Create' });
    if (!name) return;
    const target = name.includes('/') ? name : cwd ? `${cwd}/${name}` : name;
    try {
      await T.api.post('/files/mkdir', { path: target });
      await refresh();
    } catch (err) {
      T.toast(err.message, 'error', 4000);
    }
  }

  function toggleSearch() {
    const bar = document.getElementById('files-search-bar');
    bar.hidden = !bar.hidden;
    if (!bar.hidden) document.getElementById('files-search-input').focus();
    else {
      document.getElementById('files-search-input').value = '';
      document.getElementById('files-results').hidden = true;
      document.getElementById('files-list').hidden = false;
    }
  }

  async function runSearch(q) {
    const results = document.getElementById('files-results');
    const list = document.getElementById('files-list');
    try {
      const data = await T.api.get(`/files/search?q=${encodeURIComponent(q)}`);
      results.textContent = '';
      list.hidden = true;
      results.hidden = false;
      if (!data.files.length && !data.matches.length) {
        results.append(T.el('div', { class: 'empty-state' }, T.el('p', {}, `No results for "${q}".`)));
        return;
      }
      if (data.files.length) {
        results.append(T.el('div', { class: 'section-title' }, 'Files', T.el('span', { class: 'count' }, String(data.files.length))));
        for (const file of data.files) {
          results.append(
            T.el('div', { class: 'row', role: 'button', onclick: () => { T.editor.open(file); T.showTab('editor'); } },
              T.el('span', { class: 'row-icon file', html: SVG_FILE }),
              T.el('div', { class: 'row-main' }, T.el('div', { class: 'row-name' }, file))
            )
          );
        }
      }
      if (data.matches.length) {
        results.append(T.el('div', { class: 'section-title' }, 'In files', T.el('span', { class: 'count' }, String(data.matches.length))));
        for (const match of data.matches) {
          const row = T.el(
            'div',
            { class: 'match-row', role: 'button', onclick: () => { T.editor.open(match.file, { line: match.line }); T.showTab('editor'); } },
            T.el('div', { class: 'match-file' }, match.file),
            T.el('div', { class: 'match-text' }, T.el('span', { class: 'match-line' }, String(match.line)), match.text)
          );
          results.append(row);
        }
      }
    } catch (err) {
      T.toast(`Search failed: ${err.message}`, 'error', 4000);
    }
  }

  T.files = { init, refresh, navigate, preview, isImage, rawUrl, onShow: refresh };
})();
