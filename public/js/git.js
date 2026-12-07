/* Git panel: status, stage, commit, branches, push/pull, diffs. */
window.TermIDE = window.TermIDE || {};
(function () {
  const T = window.TermIDE;

  let status = null;
  let logEntries = [];
  let commitDraft = '';
  let busy = false;

  function init() {
    document.getElementById('git-refresh').addEventListener('click', refresh);
    document.getElementById('git-pull').addEventListener('click', () => doPull());
    document.getElementById('git-push').addEventListener('click', () => doPush());
    document.getElementById('git-branches-btn').addEventListener('click', showBranches);
  }

  async function refresh() {
    try {
      status = await T.api.get('/git/status');
      logEntries = status.repo ? await T.api.get('/git/log') : [];
      render();
      updateBadge();
    } catch (err) {
      T.toast(`Git: ${err.message}`, 'error', 4000);
    }
  }

  function updateBadge() {
    const badge = document.getElementById('git-badge');
    const count = status && status.repo ? status.files.length : 0;
    badge.hidden = count === 0;
    badge.textContent = count > 99 ? '99+' : String(count);
  }

  function render() {
    const body = document.getElementById('git-body');
    const branchEl = document.getElementById('git-branch');
    const aheadEl = document.getElementById('git-ahead');
    body.textContent = '';

    if (!status || !status.repo) {
      branchEl.textContent = 'Git';
      aheadEl.hidden = true;
      body.append(
        T.el('div', { class: 'git-empty' },
          T.el('div', { class: 'empty-mark' }, 'git'),
          T.el('p', {}, 'This workspace is not a Git repository yet.'),
          T.el('button', { class: 'btn primary', type: 'button', onclick: initRepo }, 'Initialize repository')
        )
      );
      return;
    }

    branchEl.textContent = '';
    branchEl.append(T.el('span', { class: 'branch-pill' }, `\u2387 ${status.branch || 'detached'}`));
    if (status.upstream) {
      aheadEl.hidden = false;
      aheadEl.textContent = `\u2191${status.ahead} \u2193${status.behind}`;
      aheadEl.title = status.upstream;
    } else {
      aheadEl.hidden = true;
    }

    const staged = status.files.filter((f) => f.staged);
    const unstaged = status.files.filter((f) => !f.staged && !f.untracked);
    const untracked = status.files.filter((f) => f.untracked);

    if (!status.files.length) {
      body.append(
        T.el('div', { class: 'git-empty' },
          T.el('div', { class: 'empty-mark' }, '\u2713'),
          T.el('p', {}, 'Working tree clean.')
        )
      );
    }

    if (staged.length) {
      body.append(sectionHeader('Staged', staged.length, 'Unstage all', () => unstageAll(staged)));
      for (const file of staged) body.append(fileRow(file, 'staged'));
    }
    if (unstaged.length) {
      body.append(sectionHeader('Changes', unstaged.length, 'Stage all', () => stageAll(unstaged)));
      for (const file of unstaged) body.append(fileRow(file, 'unstaged'));
    }
    if (untracked.length) {
      body.append(sectionHeader('Untracked', untracked.length, 'Stage all', () => stageAll(untracked)));
      for (const file of untracked) body.append(fileRow(file, 'untracked'));
    }

    // Commit box
    const commitBtn = T.el(
      'button',
      { class: 'btn primary', type: 'button', onclick: () => doCommit(false) },
      staged.length ? `Commit ${staged.length} file${staged.length > 1 ? 's' : ''}` : 'Commit'
    );
    commitBtn.disabled = !staged.length || busy;
    const input = T.el('textarea', { placeholder: 'Commit message', rows: '2', spellcheck: 'false' });
    input.value = commitDraft;
    input.addEventListener('input', () => (commitDraft = input.value));
    const commitRow = T.el('div', { class: 'commit-row' }, commitBtn);
    if (status.upstream) {
      const pushBtn = T.el('button', { class: 'btn', type: 'button', onclick: () => doCommit(true) }, 'Commit & push');
      pushBtn.disabled = !staged.length || busy;
      commitRow.append(pushBtn);
    }
    body.append(T.el('div', { class: 'commit-box' }, input, commitRow));

    if (logEntries.length) {
      body.append(T.el('div', { class: 'section-title' }, 'History'));
      const logList = T.el('div', { class: 'log-list' });
      for (const line of logEntries.slice(0, 12)) {
        const hash = line.slice(0, 7);
        logList.append(T.el('div', { class: 'log-item' }, T.el('span', { class: 'hash' }, hash), line.slice(8)));
      }
      body.append(logList);
    }
  }

  function sectionHeader(title, count, actionLabel, action) {
    return T.el(
      'div',
      { class: 'section-title' },
      `${title} (${count})`,
      T.el('span', { style: 'flex:1' }),
      T.el('button', { class: 'btn ghost small', type: 'button', onclick: action }, actionLabel)
    );
  }

  function fileRow(file, group) {
    const parts = file.path.split('/');
    const name = parts.pop();
    const dir = parts.join('/');
    const letter = file.untracked ? 'U' : file.index !== ' ' && file.index !== '?' ? file.index : file.worktree;
    const row = T.el(
      'div',
      { class: 'git-file', role: 'button', onclick: () => showDiff(file) },
      T.el('span', { class: `git-status ${file.untracked ? 'untracked' : letter}` }, file.untracked ? '?' : letter),
      T.el('span', { class: 'git-path' }, dir ? T.el('span', { class: 'dir-part' }, `${dir}/`) : null, name),
      group === 'staged'
        ? T.el('button', { class: 'row-action', type: 'button', ariaLabel: 'Unstage', title: 'Unstage', onclick: (e) => { e.stopPropagation(); unstage(file.path); } }, '\u2212')
        : T.el('button', { class: 'row-action', type: 'button', ariaLabel: 'Stage', title: 'Stage', onclick: (e) => { e.stopPropagation(); stage(file.path); } }, '+'),
      group === 'staged'
        ? null
        : T.el('button', { class: 'row-action', type: 'button', ariaLabel: 'Discard', title: 'Discard changes', onclick: (e) => { e.stopPropagation(); discard(file); } }, '\u21BA')
    );
    return row;
  }

  async function stage(paths) {
    try {
      await T.api.post('/git/stage', { paths: [].concat(paths) });
      await refresh();
    } catch (err) {
      T.toast(err.message, 'error', 4000);
    }
  }

  async function unstage(paths) {
    try {
      await T.api.post('/git/unstage', { paths: [].concat(paths) });
      await refresh();
    } catch (err) {
      T.toast(err.message, 'error', 4000);
    }
  }

  async function stageAll(files) {
    await stage(files.map((f) => f.path));
  }

  async function unstageAll(files) {
    await unstage(files.map((f) => f.path));
  }

  async function discard(file) {
    const ok = await T.confirm({
      title: `Discard ${file.path}?`,
      message: file.untracked ? 'The untracked file will be deleted.' : 'Local changes to this file will be lost.',
      danger: true,
      confirmText: 'Discard',
    });
    if (!ok) return;
    try {
      await T.api.post('/git/discard', { paths: [file.path] });
      await refresh();
    } catch (err) {
      T.toast(err.message, 'error', 4000);
    }
  }

  async function doCommit(andPush) {
    if (busy) return;
    busy = true;
    let ok = false;
    try {
      await T.api.post('/git/commit', { message: commitDraft });
      commitDraft = '';
      ok = true;
      T.toast('Committed', 'success', 2000);
      await refresh();
    } catch (err) {
      T.toast(err.message, 'error', 5000);
      render();
    } finally {
      busy = false;
    }
    if (andPush && ok) await doPush();
  }

  async function doPull() {
    if (busy) return;
    busy = true;
    T.toast('Pulling\u2026');
    try {
      const result = await T.api.post('/git/pull', {});
      T.toast(result.output ? result.output.trim().split('\n')[0] : 'Up to date', 'success', 3000);
      await refresh();
    } catch (err) {
      T.toast(`Pull failed: ${err.message}`, 'error', 5000);
    } finally {
      busy = false;
    }
  }

  async function doPush() {
    if (busy) return;
    busy = true;
    T.toast('Pushing\u2026');
    try {
      await T.api.post('/git/push', {});
      T.toast('Pushed', 'success', 2500);
      await refresh();
    } catch (err) {
      T.toast(`Push failed: ${err.message}`, 'error', 6000);
    } finally {
      busy = false;
    }
  }

  async function initRepo() {
    try {
      await T.api.post('/git/init', {});
      T.toast('Repository initialized', 'success');
      await refresh();
    } catch (err) {
      T.toast(err.message, 'error', 4000);
    }
  }

  async function showBranches() {
    let branches = [];
    try {
      branches = await T.api.get('/git/branches');
    } catch (err) {
      T.toast(err.message, 'error', 4000);
      return;
    }
    const list = T.el('div', { class: 'sheet-body' });
    for (const branch of branches) {
      list.append(
        T.el('button', {
          class: `btn ${branch.current ? 'primary' : 'ghost'}`,
          type: 'button',
          style: 'justify-content:flex-start;text-align:left',
          onclick: async () => {
            if (branch.current) {
              dialog.close();
              return;
            }
            try {
              await T.api.post('/git/checkout', { branch: branch.name });
              dialog.close();
              T.toast(`Switched to ${branch.name}`, 'success');
              await refresh();
            } catch (err) {
              T.toast(err.message, 'error', 5000);
            }
          },
        }, branch.current ? `\u2713 ${branch.name}` : branch.name)
      );
    }
    const input = T.el('input', { placeholder: 'new-branch-name', autocomplete: 'off' });
    list.append(
      T.el('div', { class: 'field' }, T.el('label', {}, 'Create a branch'), input),
      T.el('button', {
        class: 'btn',
        type: 'button',
        onclick: async () => {
          const name = input.value.trim();
          if (!name) return;
          try {
            await T.api.post('/git/checkout', { branch: name, create: true });
            dialog.close();
            T.toast(`Created ${name}`, 'success');
            await refresh();
          } catch (err) {
            T.toast(err.message, 'error', 5000);
          }
        },
      }, 'Create & switch')
    );
    const dialog = T.modal({ title: 'Branches', body: list });
  }

  async function showDiff(file) {
    const pre = T.el('div', { class: 'diff-view' });

    async function renderDiff(which) {
      try {
        const data = await T.api.get(`/git/diff?staged=${which === 'staged' ? 1 : 0}&path=${encodeURIComponent(file.path)}`);
        pre.textContent = '';
        const lines = (data.diff || '(no diff)').split('\n').slice(0, 2500);
        for (const line of lines) {
          let cls = '';
          if (line.startsWith('@@')) cls = 'hunk';
          else if (line.startsWith('+') && !line.startsWith('+++')) cls = 'add';
          else if (line.startsWith('-') && !line.startsWith('---')) cls = 'del';
          else if (/^(diff|index|---|\+\+\+|new file|deleted file|old mode|new mode)/.test(line)) cls = 'meta';
          pre.append(T.el('span', { class: cls }, line + '\n'));
        }
      } catch (err) {
        T.toast(err.message, 'error', 4000);
      }
    }

    await renderDiff(file.staged && !file.unstaged ? 'staged' : 'unstaged');

    const actions = [];
    if (file.staged && file.unstaged) {
      actions.push(
        { label: 'Unstaged', class: 'ghost', keepOpen: true, onClick: () => renderDiff('unstaged') },
        { label: 'Staged', class: 'ghost', keepOpen: true, onClick: () => renderDiff('staged') }
      );
    }
    if (file.unstaged || file.untracked) {
      actions.push({ label: 'Stage file', class: 'primary', onClick: () => stage(file.path) });
    }
    T.modal({ title: file.path, body: pre, actions });
  }

  T.git = { init, refresh, onShow: refresh };
})();
