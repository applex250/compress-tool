/* 共享工具：格式化、文件卡片、下载 */

export function formatBytes(n) {
  if (!isFinite(n) || n < 0) return '-';
  if (n < 1024) return n + ' B';
  const units = ['KB', 'MB', 'GB'];
  let i = -1;
  do { n /= 1024; i++; } while (n >= 1024 && i < units.length - 1);
  return n.toFixed(n >= 100 ? 0 : n >= 10 ? 1 : 2) + ' ' + units[i];
}

export function formatDuration(s) {
  if (!isFinite(s) || s < 0) return '-';
  s = Math.round(s);
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), sec = s % 60;
  return (h ? h + ':' + String(m).padStart(2, '0') : m) + ':' + String(sec).padStart(2, '0');
}

export function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, c => (
    { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]
  ));
}

export function baseName(name) {
  const i = name.lastIndexOf('.');
  return i > 0 ? name.slice(0, i) : name;
}

export function downloadBlob(blob, name) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 30000);
}

const ICONS = {
  download: '<svg viewBox="0 0 24 24"><path d="M12 3v10.6l-3.8-3.8-1.4 1.4L12 16.8l5.2-5.6-1.4-1.4L12 13.6zM5 19h14v2H5z"/></svg>',
  stop: '<svg viewBox="0 0 24 24"><path d="M6 6h12v12H6z"/></svg>',
};

/**
 * 创建一个文件卡片 DOM，返回操作接口。
 * item: { name, size, status, progress, outSize, error, note, thumb }
 */
export function createFileCard(item) {
  const li = document.createElement('li');
  li.className = 'file-card glass';
  li.innerHTML = `
    <div class="f-thumb">${item.thumb ? `<img src="${item.thumb}" alt="">` : item.icon || '📄'}</div>
    <div class="f-main">
      <div class="f-name" title="${escapeHtml(item.name)}">${escapeHtml(item.name)}</div>
      <div class="f-meta"></div>
      <div class="f-bar"><i></i></div>
    </div>
    <div class="f-actions"></div>`;

  const metaEl = li.querySelector('.f-meta');
  const barEl = li.querySelector('.f-bar');
  const fillEl = barEl.querySelector('i');
  const actionsEl = li.querySelector('.f-actions');

  const api = {
    el: li,
    setMeta(html) { metaEl.innerHTML = html; },
    setProgress(p) {
      item.status = 'running';
      barEl.className = 'f-bar';
      fillEl.style.width = Math.min(100, Math.max(0, p * 100)).toFixed(1) + '%';
    },
    setRunning() { item.status = 'running'; barEl.className = 'f-bar'; fillEl.style.width = '0%'; },
    setDone() { item.status = 'done'; barEl.className = 'f-bar done'; fillEl.style.width = '100%'; },
    setError(msg) { item.status = 'error'; item.error = msg; barEl.className = 'f-bar err'; },
    setCanceled() { item.status = 'canceled'; barEl.className = 'f-bar'; fillEl.style.width = '0%'; },
    showDownload() {
      const btn = document.createElement('button');
      btn.className = 'f-btn';
      btn.title = '下载';
      btn.innerHTML = ICONS.download;
      btn.onclick = () => downloadBlob(item.outBlob, item.outName);
      actionsEl.appendChild(btn);
    },
    showStop(onStop) {
      const btn = document.createElement('button');
      btn.className = 'f-btn stop';
      btn.title = '取消';
      btn.innerHTML = ICONS.stop;
      btn.onclick = onStop;
      actionsEl.appendChild(btn);
      return btn;
    },
    clearActions() { actionsEl.innerHTML = ''; },
  };
  return api;
}

/** 用结果信息刷新卡片 meta 行 */
export function renderResultMeta(card, item) {
  const pct = ((1 - item.outSize / item.size) * 100);
  const pctTxt = pct >= 0
    ? `<span class="saved">↓ ${pct.toFixed(0)}%</span>`
    : `<span class="grew">↑ ${(-pct).toFixed(0)}%</span>`;
  card.setMeta(
    `${formatBytes(item.size)} → <b>${formatBytes(item.outSize)}</b>　${pctTxt}`
    + (item.note ? `　<span class="grew">${escapeHtml(item.note)}</span>` : '')
  );
}

/** 批量打包下载 */
export async function zipAndDownload(items, zipName = 'compressed.zip') {
  const { default: JSZip } = await import('jszip');
  const zip = new JSZip();
  const used = new Set();
  for (const it of items) {
    let name = it.outName || it.name;
    if (used.has(name)) {
      const dot = name.lastIndexOf('.');
      name = dot > 0 ? `${name.slice(0, dot)}-${used.size}${name.slice(dot)}` : `${name}-${used.size}`;
    }
    used.add(name);
    zip.file(name, it.outBlob);
  }
  const blob = await zip.generateAsync({ type: 'blob' });
  downloadBlob(blob, zipName);
}
