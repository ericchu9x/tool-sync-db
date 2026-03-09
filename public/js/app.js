document.addEventListener('DOMContentLoaded', () => {
  const dropZone = document.getElementById('dropZone');
  const fileInput = document.getElementById('fileInput');
  const uploadProgress = document.getElementById('uploadProgress');
  const progressFill = document.getElementById('progressFill');
  const progressText = document.getElementById('progressText');
  const fileInfo = document.getElementById('fileInfo');
  const fileName = document.getElementById('fileName');
  const fileSheets = document.getElementById('fileSheets');
  const clearFile = document.getElementById('clearFile');
  const previewSection = document.getElementById('previewSection');
  const sheetTabs = document.getElementById('sheetTabs');
  const tableContainer = document.getElementById('tableContainer');
  const migrateBtn = document.getElementById('migrateBtn');
  const uploadSection = document.getElementById('uploadSection');
  const providerInfo = document.getElementById('providerInfo');
  const dropContent = document.getElementById('dropContent');

  if (!dropZone) return;

  let uploadedData = null;
  let selectedProvider = null;
  let providerConfig = null;

  // ---- Test Connection ----
  const testConnBtn = document.getElementById('testConnBtn');
  const connStatus = document.getElementById('connStatus');
  const entityStatus = document.getElementById('entityStatus');
  const mktStatus = document.getElementById('mktStatus');

  if (testConnBtn) {
    testConnBtn.addEventListener('click', async () => {
      testConnBtn.classList.add('loading');
      testConnBtn.innerHTML = '<i class="fas fa-spinner fa-spin"></i> Testing...';
      connStatus.style.display = 'flex';
      entityStatus.className = 'conn-dot pending';
      entityStatus.innerHTML = '<i class="fas fa-circle"></i> Entity: checking...';
      mktStatus.className = 'conn-dot pending';
      mktStatus.innerHTML = '<i class="fas fa-circle"></i> Mkt: checking...';

      try {
        const res = await fetch('/migrate/test-connection');
        const data = await res.json();

        entityStatus.className = `conn-dot ${data.entity.ok ? 'ok' : 'fail'}`;
        entityStatus.innerHTML = `<i class="fas fa-circle"></i> Entity: ${data.entity.ok ? 'OK' : data.entity.msg}`;
        entityStatus.title = data.entity.msg;

        mktStatus.className = `conn-dot ${data.mkt.ok ? 'ok' : 'fail'}`;
        mktStatus.innerHTML = `<i class="fas fa-circle"></i> Mkt: ${data.mkt.ok ? 'OK' : data.mkt.msg}`;
        mktStatus.title = data.mkt.msg;
      } catch (err) {
        entityStatus.className = 'conn-dot fail';
        entityStatus.innerHTML = '<i class="fas fa-circle"></i> Entity: error';
        mktStatus.className = 'conn-dot fail';
        mktStatus.innerHTML = '<i class="fas fa-circle"></i> Mkt: error';
      } finally {
        testConnBtn.classList.remove('loading');
        testConnBtn.innerHTML = '<i class="fas fa-plug"></i> Test Connection';
      }
    });
  }

  // ---- Provider Pills ----
  const pills = document.querySelectorAll('.pill');
  pills.forEach((pill) => {
    pill.addEventListener('click', async () => {
      const key = pill.dataset.provider;
      pills.forEach((p) => p.classList.remove('selected'));
      pill.classList.add('selected');
      selectedProvider = key;

      try {
        const res = await fetch(`/upload/provider/${key}`);
        const data = await res.json();
        if (data.success) {
          providerConfig = data.provider;
          document.getElementById('providerUrl').textContent = providerConfig.urlPattern;
          document.getElementById('providerOps').textContent = providerConfig.operatorCodes.join(', ');
          document.getElementById('providerCurrencies').textContent = providerConfig.betSettings.map((b) => b.currency).join(', ');
          document.getElementById('providerCheats').textContent = providerConfig.defaultCheats.length + ' modes';
          document.getElementById('downloadTemplate').href = `/upload/template/${key}`;
          providerInfo.style.display = 'grid';
          uploadSection.style.opacity = '1';
          uploadSection.style.pointerEvents = 'auto';
          showToast(`${providerConfig.displayName || key.toUpperCase()} selected`, 'success');
        }
      } catch (err) {
        showToast('Failed to load provider', 'error');
      }
    });
  });

  // ---- Drag & Drop ----
  dropZone.addEventListener('click', () => fileInput.click());
  dropZone.addEventListener('dragover', (e) => { e.preventDefault(); dropZone.classList.add('drag-over'); });
  dropZone.addEventListener('dragleave', () => dropZone.classList.remove('drag-over'));
  dropZone.addEventListener('drop', (e) => {
    e.preventDefault();
    dropZone.classList.remove('drag-over');
    if (e.dataTransfer.files.length) handleFile(e.dataTransfer.files[0]);
  });
  fileInput.addEventListener('change', () => {
    if (fileInput.files.length) handleFile(fileInput.files[0]);
  });

  if (clearFile) {
    clearFile.addEventListener('click', () => {
      uploadedData = null;
      fileInfo.style.display = 'none';
      previewSection.style.display = 'none';
      dropZone.style.display = 'block';
      fileInput.value = '';
      if (migrateBtn) migrateBtn.disabled = true;
    });
  }

  // ---- Upload ----
  function handleFile(file) {
    if (!selectedProvider) { showToast('Select a provider first', 'error'); return; }
    const ext = file.name.split('.').pop().toLowerCase();
    if (!['xlsx', 'xls'].includes(ext)) { showToast('Only .xlsx/.xls files', 'error'); return; }

    dropContent.style.display = 'none';
    uploadProgress.style.display = 'flex';
    progressFill.style.width = '0%';

    const formData = new FormData();
    formData.append('file', file);

    let progress = 0;
    const iv = setInterval(() => {
      progress += Math.random() * 30;
      if (progress > 90) progress = 90;
      progressFill.style.width = progress + '%';
      progressText.textContent = `${Math.round(progress)}%`;
    }, 150);

    fetch('/upload', { method: 'POST', body: formData })
      .then((r) => r.json())
      .then((data) => {
        clearInterval(iv);
        progressFill.style.width = '100%';
        progressText.textContent = 'Done';

        if (data.success) {
          uploadedData = data.sheets;
          setTimeout(() => {
            dropZone.style.display = 'none';
            uploadProgress.style.display = 'none';
            dropContent.style.display = 'flex';

            fileName.textContent = data.filename;
            const names = Object.keys(data.sheets);
            const rows = names.reduce((s, n) => s + data.sheets[n].length, 0);
            fileSheets.textContent = `${names.length} sheet · ${rows} rows`;
            fileInfo.style.display = 'flex';

            renderPreview(data.sheets);
            previewSection.style.display = 'block';
            if (migrateBtn) migrateBtn.disabled = false;
            showToast(`Parsed ${data.filename}`, 'success');
          }, 300);
        } else {
          resetUpload();
          showToast(data.message || 'Upload failed', 'error');
        }
      })
      .catch((err) => {
        clearInterval(iv);
        resetUpload();
        showToast('Error: ' + err.message, 'error');
      });
  }

  function resetUpload() {
    dropContent.style.display = 'flex';
    uploadProgress.style.display = 'none';
    progressFill.style.width = '0%';
  }

  // ---- Preview ----
  function renderPreview(sheets) {
    const names = Object.keys(sheets);
    sheetTabs.innerHTML = '';
    tableContainer.innerHTML = '';

    names.forEach((name, i) => {
      const tab = document.createElement('div');
      tab.className = 'tab' + (i === 0 ? ' active' : '');
      tab.textContent = name;
      tab.dataset.sheet = name;
      tab.addEventListener('click', () => switchTab(name, sheets));
      sheetTabs.appendChild(tab);
    });

    if (names.length) renderTable(sheets[names[0]]);
  }

  function switchTab(name, sheets) {
    document.querySelectorAll('.tab').forEach((t) => t.classList.remove('active'));
    document.querySelector(`.tab[data-sheet="${name}"]`).classList.add('active');
    renderTable(sheets[name]);
  }

  function renderTable(rows) {
    if (!rows || !rows.length) {
      tableContainer.innerHTML = '<div style="padding:20px;color:var(--t3);text-align:center;font-size:12px">Empty sheet</div>';
      return;
    }
    const cols = Object.keys(rows[0]);
    let h = '<table class="data-table"><thead><tr><th>#</th>';
    cols.forEach((c) => { h += `<th>${esc(c)}</th>`; });
    h += '</tr></thead><tbody>';
    rows.forEach((row, i) => {
      h += `<tr><td style="color:var(--t3)">${i + 1}</td>`;
      cols.forEach((c) => {
        const v = row[c] != null ? String(row[c]) : '';
        h += `<td title="${esc(v)}">${esc(v)}</td>`;
      });
      h += '</tr>';
    });
    h += '</tbody></table>';
    tableContainer.innerHTML = h;
  }

  // ---- Migrate ----
  if (migrateBtn) {
    migrateBtn.addEventListener('click', async () => {
      if (!selectedProvider || !uploadedData) return;

      const targetEntity = document.getElementById('targetEntity');
      const targetMkt = document.getElementById('targetMkt');
      const dryRunCheck = document.getElementById('dryRun');
      const logSection = document.getElementById('logSection');
      const logContainer = document.getElementById('logContainer');
      const logBadge = document.getElementById('logBadge');

      const allRows = [];
      for (const sheetName of Object.keys(uploadedData)) {
        allRows.push(...uploadedData[sheetName]);
      }

      if (!allRows.length) {
        showToast('No data rows to migrate', 'error');
        return;
      }

      migrateBtn.disabled = true;
      migrateBtn.innerHTML = '<i class="fas fa-spinner fa-spin"></i> Migrating...';
      logSection.style.display = 'block';
      logContainer.innerHTML = '<span class="log-empty">Running...</span>';
      logBadge.textContent = 'running';
      logBadge.style.background = 'rgba(251,146,60,.1)';
      logBadge.style.color = 'var(--orange)';

      try {
        const res = await fetch('/migrate', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            provider: selectedProvider,
            rows: allRows,
            targets: {
              entity: targetEntity ? targetEntity.checked : true,
              mkt: targetMkt ? targetMkt.checked : true,
            },
            dryRun: dryRunCheck ? dryRunCheck.checked : false,
          }),
        });

        const data = await res.json();
        renderLogs(logContainer, data.logs || []);

        if (data.success) {
          logBadge.textContent = 'done';
          logBadge.style.background = 'var(--green-bg)';
          logBadge.style.color = 'var(--green)';
          showToast('Migration complete', 'success');
        } else {
          logBadge.textContent = 'error';
          logBadge.style.background = 'rgba(248,113,113,.08)';
          logBadge.style.color = 'var(--red)';
          showToast('Migration had errors', 'error');
        }
      } catch (err) {
        logContainer.innerHTML = `<div class="log-line"><span class="log-msg error">${esc(err.message)}</span></div>`;
        logBadge.textContent = 'failed';
        logBadge.style.background = 'rgba(248,113,113,.08)';
        logBadge.style.color = 'var(--red)';
        showToast('Migration failed: ' + err.message, 'error');
      } finally {
        migrateBtn.disabled = false;
        migrateBtn.innerHTML = '<i class="fas fa-bolt"></i> Migrate';
      }
    });
  }

  function renderLogs(container, logs) {
    if (!logs.length) {
      container.innerHTML = '<span class="log-empty">No logs</span>';
      return;
    }
    container.innerHTML = logs.map((l) =>
      `<div class="log-line"><span class="log-time">${esc(l.time)}</span><span class="log-msg ${l.type}">${esc(l.msg)}</span></div>`
    ).join('');
    container.scrollTop = container.scrollHeight;
  }

  // ---- Utils ----
  function esc(s) { const d = document.createElement('div'); d.textContent = s; return d.innerHTML; }

  function showToast(msg, type = 'success') {
    let c = document.querySelector('.toast-container');
    if (!c) { c = document.createElement('div'); c.className = 'toast-container'; document.body.appendChild(c); }
    const t = document.createElement('div');
    t.className = `toast ${type}`;
    t.innerHTML = `<i class="fas fa-${type === 'success' ? 'check-circle' : 'exclamation-circle'}"></i><span>${msg}</span>`;
    c.appendChild(t);
    setTimeout(() => { t.style.opacity = '0'; t.style.transition = '.2s'; setTimeout(() => t.remove(), 200); }, 2500);
  }
});
