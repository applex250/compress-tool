/* 入口：Tab 切换 + 三个压缩工具的队列调度（压缩引擎按需加载） */
import './styles.css';
import { createFileCard, renderResultMeta, formatBytes, formatDuration, escapeHtml, zipAndDownload } from './ui.js';

/* 懒加载：首次使用对应功能时才拉取压缩引擎，加快首屏 */
const videoMod = () => import('./video.js');
const imageMod = () => import('./image.js');
const audioMod = () => import('./audio.js');

const $ = (id) => document.getElementById(id);

/* ---------- Tab 切换 ---------- */
const tabs = [...document.querySelectorAll('.tab')];
tabs.forEach((tab) => {
  tab.addEventListener('click', () => {
    tabs.forEach((t) => t.setAttribute('aria-selected', String(t === tab)));
    document.querySelectorAll('.panel').forEach((p) => p.classList.add('hidden'));
    $(`panel-${tab.dataset.panel}`).classList.remove('hidden');
  });
});

/* ---------- 文件类型判断 ---------- */
const VIDEO_EXT = /\.(mp4|mov|mkv|webm|avi|m4v|ts|mpg|mpeg|3gp)$/i;
const AUDIO_EXT = /\.(mp3|wav|flac|m4a|aac|ogg|opus|wma|aiff|amr)$/i;
const IMAGE_EXT = /\.(jpe?g|png|webp|bmp|gif|avif)$/i;
const isVideo = (f) => f.type.startsWith('video/') || VIDEO_EXT.test(f.name);
const isAudio = (f) => f.type.startsWith('audio/') || AUDIO_EXT.test(f.name);
const isImage = (f) => f.type.startsWith('image/') || IMAGE_EXT.test(f.name);

/* ---------- 视频首帧缩略图（在 video.js 内实现，随引擎一起懒加载） ---------- */

/* ---------- 通用工具面板 ---------- */
function createToolTab(cfg) {
  const {
    prefix, icon, concurrency, supportCheck,
    filter, describe, process, zipName,
  } = cfg;

  const dropEl = $(`${prefix}-drop`);
  const inputEl = $(`${prefix}-input`);
  const listEl = $(`${prefix}-list`);
  const startBtn = $(`${prefix}-start`);
  const zipBtn = $(`${prefix}-zip`);
  const clearBtn = $(`${prefix}-clear`);
  const summaryEl = $(`${prefix}-summary`);

  const items = [];
  let running = false;
  let uid = 0;
  let supported = true;

  /* --- 选择文件 --- */
  function addFiles(files) {
    for (const file of files) {
      if (!filter(file)) continue;
      const item = {
        id: uid++, file, name: file.name, size: file.size, icon,
        status: 'pending', progress: 0, outBlob: null, outName: '', outSize: 0,
        note: '', error: '', thumb: null, meta: null,
        cancelRequested: false, cancelFn: null, abortCtrl: null, card: null,
      };
      item.card = createFileCard(item);
      item.card.setMeta(`${formatBytes(item.size)}　<span style="opacity:.6">待压缩</span>`);
      listEl.appendChild(item.card.el);
      items.push(item);

      // 异步补充描述信息（分辨率/时长/缩略图）
      if (describe) {
        describe(item).catch((err) => {
          console.error('[describe]', item.name, err);
          if (item.status === 'pending') {
            item.status = 'error';
            item.error = '无法读取该文件，可能格式不受支持';
            item.card.setError(item.error);
            item.card.setMeta(`${formatBytes(item.size)}　<span class="err">${escapeHtml(item.error)}</span>`);
          }
        });
      }
    }
    refreshToolbar();
  }

  /* --- 拖放 --- */
  dropEl.addEventListener('click', () => inputEl.click());
  dropEl.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') inputEl.click(); });
  inputEl.addEventListener('change', () => { addFiles(inputEl.files); inputEl.value = ''; });
  ['dragenter', 'dragover'].forEach((ev) =>
    dropEl.addEventListener(ev, (e) => { e.preventDefault(); dropEl.classList.add('over'); }));
  ['dragleave', 'drop'].forEach((ev) =>
    dropEl.addEventListener(ev, (e) => { e.preventDefault(); dropEl.classList.remove('over'); }));
  dropEl.addEventListener('drop', (e) => addFiles(e.dataTransfer.files));

  /* --- 汇总与按钮状态 --- */
  function refreshToolbar() {
    const pending = items.filter((i) => i.status !== 'done').length;
    startBtn.disabled = running || !supported || pending === 0;
    zipBtn.disabled = !items.some((i) => i.status === 'done');
    clearBtn.disabled = running || items.length === 0;

    const done = items.filter((i) => i.status === 'done');
    if (done.length) {
      const before = done.reduce((s, i) => s + i.size, 0);
      const after = done.reduce((s, i) => s + i.outSize, 0);
      const pct = before ? ((1 - after / before) * 100).toFixed(0) : 0;
      summaryEl.textContent = `已压缩 ${done.length}/${items.length} 个 · ${formatBytes(before)} → ${formatBytes(after)}（省 ${pct}%）`;
    } else {
      summaryEl.textContent = items.length ? `共 ${items.length} 个文件` : '';
    }
  }

  function markCanceled(item) {
    item.status = 'canceled';
    item.card.setCanceled();
    item.card.clearActions();
    item.card.setMeta(`${formatBytes(item.size)}　<span style="opacity:.6">已取消，可重新压缩</span>`);
  }

  /* --- 执行队列 --- */
  async function runItem(item, settings) {
    item.cancelRequested = false;
    item.status = 'running';
    item.card.clearActions();
    item.card.setRunning();
    item.card.setMeta(`${formatBytes(item.size)}　压缩中…`);
    const stopBtn = item.card.showStop(() => {
      item.cancelRequested = true;
      item.cancelFn?.();
      item.abortCtrl?.abort();
      stopBtn.disabled = true;
    });

    try {
      const res = await process(item.file, settings, {
        onProgress: (p) => {
          if (!item.cancelRequested) {
            item.progress = p;
            item.card.setProgress(p);
          }
        },
        registerCancel: (fn) => { item.cancelFn = fn; },
        meta: item.meta,
        makeAbort: () => (item.abortCtrl = new AbortController()),
      });

      if (item.cancelRequested) return markCanceled(item);
      item.outBlob = res.blob;
      item.outName = res.outName || item.name;
      item.outSize = res.blob.size;
      item.note = res.note || '';
      item.status = 'done';
      item.card.setDone();
      item.card.clearActions();
      item.card.showDownload();
      renderResultMeta(item.card, item);
    } catch (err) {
      if (item.cancelRequested) return markCanceled(item);
      item.status = 'error';
      item.error = err?.message || String(err);
      item.card.setError(item.error);
      item.card.clearActions();
      item.card.setMeta(
        `${formatBytes(item.size)}　<span class="err">失败：${escapeHtml(item.error)}</span>`);
    }
  }

  startBtn.addEventListener('click', async () => {
    if (running) return;
    running = true;
    refreshToolbar();
    const settings = cfg.readSettings();
    const queue = items.filter((i) => i.status === 'pending' || i.status === 'error' || i.status === 'canceled');

    let idx = 0;
    const workers = Array.from({ length: concurrency }, async () => {
      while (idx < queue.length) {
        const item = queue[idx++];
        await runItem(item, settings);
      }
    });
    await Promise.all(workers);

    running = false;
    refreshToolbar();
  });

  zipBtn.addEventListener('click', async () => {
    const done = items.filter((i) => i.status === 'done');
    if (!done.length) return;
    zipBtn.disabled = true;
    zipBtn.textContent = '打包中…';
    try {
      await zipAndDownload(done, zipName);
    } finally {
      zipBtn.textContent = '打包下载 ZIP';
      refreshToolbar();
    }
  });

  clearBtn.addEventListener('click', () => {
    for (const item of items) {
      if (item.thumb?.startsWith('blob:')) URL.revokeObjectURL(item.thumb);
      item.card.el.remove();
    }
    items.length = 0;
    refreshToolbar();
  });

  /* --- 环境检查 --- */
  if (supportCheck) {
    supportCheck().then((msg) => {
      if (msg) {
        supported = false;
        const hint = $(`${prefix}-hint`) || dropEl.parentElement;
        hint.insertAdjacentHTML('afterbegin', `<b style="color:#c0392b">${escapeHtml(msg)}</b><br>`);
        startBtn.disabled = true;
      }
    });
  }

  return { addFiles, refreshToolbar };
}

/* ---------- 三个面板的配置 ---------- */

const videoTab = createToolTab({
  prefix: 'v',
  icon: '🎬',
  concurrency: 1, // 视频串行，避免内存/CPU 争抢
  zipName: 'videos-compressed.zip',
  filter: isVideo,
  describe: async (item) => {
    const { probeVideo, makeVideoThumb } = await videoMod();
    const meta = await probeVideo(item.file);
    item.meta = meta;
    const parts = [formatBytes(item.size)];
    if (meta.width) parts.push(`${meta.width}×${meta.height}`);
    if (meta.duration) parts.push(formatDuration(meta.duration));
    parts.push(meta.hasAudio ? '有声' : '🔇 无音轨');
    item.card.setMeta(escapeHtml(parts.join(' · ')));
    item.thumb = await makeVideoThumb(item.file);
    if (item.thumb) {
      const el = item.card.el.querySelector('.f-thumb');
      el.innerHTML = `<img src="${item.thumb}" alt="">`;
    }
  },
  process: (file, s, ctx) => videoMod().then((m) => m.compressVideo(file, s, ctx)),
  supportCheck: () => videoMod().then((m) => m.checkVideoSupport()),
  readSettings: () => ({
    quality: $('v-quality').value,
    resCap: +$('v-res').value,
    format: $('v-format').value,
    removeAudio: $('v-noaudio').checked,
  }),
});

const imageTab = createToolTab({
  prefix: 'i',
  icon: '🖼️',
  concurrency: 2,
  zipName: 'images-compressed.zip',
  supportCheck: null,
  filter: isImage,
  describe: async (item) => {
    const { makeThumb } = await imageMod();
    item.thumb = await makeThumb(item.file);
    if (item.thumb) {
      const el = item.card.el.querySelector('.f-thumb');
      el.innerHTML = `<img src="${item.thumb}" alt="">`;
    }
    item.card.setMeta(`${formatBytes(item.size)}　待压缩`);
  },
  process: (file, s, ctx) => {
    const ctrl = ctx.makeAbort();
    return imageMod().then((m) => m.compressImage(file, { ...s, signal: ctrl?.signal }, ctx));
  },
  readSettings: () => ({
    formatMode: $('i-format').value,
    quality: +$('i-quality').value / 100,
    maxSizeMB: $('i-target-mode').value === '1' ? +$('i-target-mb').value || 0 : 0,
    maxDim: +$('i-maxdim').value,
  }),
});

const audioTab = createToolTab({
  prefix: 'a',
  icon: '🎵',
  concurrency: 1,
  zipName: 'audio-compressed.zip',
  filter: isAudio,
  describe: async (item) => {
    const { probeAudio } = await audioMod();
    const meta = await probeAudio(item.file);
    item.meta = meta;
    const parts = [formatBytes(item.size)];
    if (meta.duration) parts.push(formatDuration(meta.duration));
    if (meta.sampleRate) parts.push(`${(meta.sampleRate / 1000).toFixed(1)} kHz`);
    item.card.setMeta(escapeHtml(parts.join(' · ')));
  },
  process: (file, s, ctx) => audioMod().then((m) => m.compressAudio(file, s, ctx)),
  supportCheck: () => audioMod().then((m) => m.checkAudioSupport()),
  readSettings: () => ({ bitrate: +$('a-bitrate').value }),
});

/* ---------- 图片面板的小交互 ---------- */
$('i-quality').addEventListener('input', (e) => {
  $('i-quality-val').textContent = e.target.value;
});
$('i-target-mode').addEventListener('change', (e) => {
  $('i-target-mb').disabled = e.target.value !== '1';
});

/* ---------- 开发模式测试钩子：点击载入本地测试素材，走与真实上传完全相同的 addFiles 路径 ---------- */
if (import.meta.env.DEV) {
  const assets = {
    video: ['/test-assets/test-video.mp4'],
    image: ['/test-assets/test-image.png', '/test-assets/test-photo.jpg'],
    audio: ['/test-assets/test-audio.wav'],
  };
  const tabsByName = { video: videoTab, image: imageTab, audio: audioTab };
  for (const [name, controller] of Object.entries(tabsByName)) {
    const btn = document.createElement('button');
    btn.className = 'btn ghost';
    btn.textContent = '🧪 载入测试文件';
    btn.onclick = async () => {
      btn.disabled = true;
      const files = await Promise.all(assets[name].map(async (url) => {
        const res = await fetch(url);
        const blob = await res.blob();
        return new File([blob], url.split('/').pop(), { type: blob.type });
      }));
      controller.addFiles(files);
      btn.disabled = false;
    };
    $(`${name === 'video' ? 'v' : name === 'image' ? 'i' : 'a'}-drop`)
      .parentElement.querySelector('.toolbar').prepend(btn);
  }
}
