const state = {
  files: [], // { id, file, originalUrl, originalType, originalSize, imageBitmap, width, height, compressedBlob, compressedUrl, outType }
};

const $ = (sel) => document.querySelector(sel);
const $$ = (sel) => Array.from(document.querySelectorAll(sel));

const fileInput = $('#file-input');
const dropzone = $('#dropzone');
const listEl = $('#list');
const qualityInput = $('#quality');
const qualityValue = $('#quality-value');
const maxWInput = $('#max-width');
const maxHInput = $('#max-height');
const keepExactSize = $('#keep-exact-size');
const formatSelect = $('#format');
const compressAllBtn = $('#compress-all');
const zipBtn = $('#download-zip');
const progressEl = $('#progress');

const picaInstance = window.pica ? window.pica() : null;

function formatBytes(bytes) {
  if (!bytes && bytes !== 0) return '';
  const sizes = ['B', 'KB', 'MB', 'GB'];
  const i = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), sizes.length - 1);
  const num = bytes / Math.pow(1024, i);
  return `${num.toFixed(num >= 100 ? 0 : num >= 10 ? 1 : 2)} ${sizes[i]}`;
}

function computeTargetSize(srcW, srcH, maxW, maxH) {
  if (keepExactSize.checked) return { w: srcW, h: srcH };
  const ratio = Math.min(maxW / srcW, maxH / srcH, 1);
  return { w: Math.round(srcW * ratio), h: Math.round(srcH * ratio) };
}

function getOutType(originalType) {
  const v = formatSelect.value;
  if (v === 'original') return originalType || 'image/jpeg';
  return v;
}

function setProgress(text) {
  if (!text) {
    progressEl.hidden = true;
  } else {
    progressEl.hidden = false;
    progressEl.textContent = text;
  }
}

function enableActions(enabled) {
  compressAllBtn.disabled = !enabled;
  zipBtn.disabled = !enabled;
}

qualityInput.addEventListener('input', () => {
  qualityValue.textContent = Number(qualityInput.value).toFixed(2);
});

dropzone.addEventListener('dragover', (e) => {
  e.preventDefault();
  dropzone.classList.add('dragover');
});
dropzone.addEventListener('dragleave', () => dropzone.classList.remove('dragover'));
dropzone.addEventListener('drop', (e) => {
  e.preventDefault();
  dropzone.classList.remove('dragover');
  const files = Array.from(e.dataTransfer.files || []).filter((f) => f.type.startsWith('image/'));
  if (files.length) handleFiles(files);
});

fileInput.addEventListener('change', () => {
  const files = Array.from(fileInput.files || []);
  if (files.length) handleFiles(files);
  // reset to allow re-selecting same files
  fileInput.value = '';
});

function handleFiles(files) {
  const next = files.map((file) => ({ id: crypto.randomUUID(), file }));
  state.files.push(...next);
  renderList();
  loadImages(next);
}

async function loadImages(items) {
  enableActions(state.files.length > 0);
  for (const item of items) {
    try {
      const url = URL.createObjectURL(item.file);
      item.originalUrl = url;
      item.originalSize = item.file.size;
      item.originalType = item.file.type;
      const imgBitmap = await createImageBitmap(await blobFromUrl(url));
      item.imageBitmap = imgBitmap;
      item.width = imgBitmap.width;
      item.height = imgBitmap.height;
      renderCard(item);
    } catch (err) {
      console.error('加载图片失败', err);
    }
  }
}

async function blobFromUrl(url) {
  const res = await fetch(url);
  return await res.blob();
}

function renderList() {
  listEl.innerHTML = state.files.map((f) => cardHtml(f)).join('');
}

function renderCard(item) {
  const el = document.getElementById(`card-${item.id}`);
  if (el) {
    el.outerHTML = cardHtml(item);
  }
}

function cardHtml(item) {
  const name = item.file ? item.file.name : '';
  const originalInfo = item.originalSize ? `${formatBytes(item.originalSize)} · ${item.width || '?'}x${item.height || '?'}` : '';
  const compressedInfo = item.compressedBlob ? `${formatBytes(item.compressedBlob.size)} · ${item.outType?.split('/')[1] || ''}` : '—';
  const canDownload = !!item.compressedUrl;
  return `
  <div class="card" id="card-${item.id}">
    <img class="thumb" src="${item.compressedUrl || item.originalUrl || ''}" alt="${name}" />
    <div class="meta">
      <div><strong>${name}</strong></div>
      <div>原图：${originalInfo}</div>
      <div>压缩：${compressedInfo}</div>
    </div>
    <div class="row">
      <button class="btn" data-action="compress" data-id="${item.id}">压缩</button>
      <button class="btn" data-action="download" data-id="${item.id}" ${canDownload ? '' : 'disabled'}>下载</button>
    </div>
  </div>`;
}

listEl.addEventListener('click', async (e) => {
  const btn = e.target.closest('button');
  if (!btn) return;
  const id = btn.getAttribute('data-id');
  const action = btn.getAttribute('data-action');
  const item = state.files.find((x) => x.id === id);
  if (!item) return;
  if (action === 'compress') {
    btn.disabled = true;
    await compressOne(item);
    btn.disabled = false;
  } else if (action === 'download') {
    if (item.compressedBlob) downloadBlob(item.compressedBlob, getDownloadName(item));
  }
});

compressAllBtn.addEventListener('click', async () => {
  if (!state.files.length) return;
  setProgress('正在压缩…');
  let success = 0;
  for (let i = 0; i < state.files.length; i++) {
    const item = state.files[i];
    try {
      await compressOne(item);
      success++;
      setProgress(`已完成 ${success}/${state.files.length}`);
    } catch (e) {
      console.error('压缩失败', e);
    }
  }
  setProgress('');
});

zipBtn.addEventListener('click', async () => {
  const done = state.files.filter((x) => x.compressedBlob);
  if (!done.length) return;
  const zip = new JSZip();
  for (const item of done) {
    zip.file(getDownloadName(item), item.compressedBlob);
  }
  setProgress('正在打包 ZIP…');
  const blob = await zip.generateAsync({ type: 'blob' });
  setProgress('');
  downloadBlob(blob, `compressed_${Date.now()}.zip`);
});

async function compressOne(item) {
  if (!item.imageBitmap) return;
  const maxW = parseInt(maxWInput.value || '1920', 10);
  const maxH = parseInt(maxHInput.value || '1080', 10);
  const { w, h } = computeTargetSize(item.width, item.height, maxW, maxH);
  const outType = getOutType(item.originalType);
  const quality = Number(qualityInput.value || 0.8);

  const srcCanvas = document.createElement('canvas');
  srcCanvas.width = item.width;
  srcCanvas.height = item.height;
  const sctx = srcCanvas.getContext('2d');
  sctx.drawImage(item.imageBitmap, 0, 0);

  let dstCanvas = srcCanvas;
  if (w !== item.width || h !== item.height) {
    dstCanvas = document.createElement('canvas');
    dstCanvas.width = w;
    dstCanvas.height = h;
    if (picaInstance) {
      await picaInstance.resize(srcCanvas, dstCanvas, { quality: 3 });
    } else {
      const dctx = dstCanvas.getContext('2d');
      dctx.imageSmoothingEnabled = true;
      dctx.imageSmoothingQuality = 'high';
      dctx.drawImage(srcCanvas, 0, 0, w, h);
    }
  }

  const blob = await new Promise((resolve, reject) => {
    dstCanvas.toBlob((b) => (b ? resolve(b) : reject(new Error('toBlob 失败'))), outType, outType.includes('jpeg') || outType.includes('webp') ? quality : undefined);
  });

  item.outType = outType;
  item.compressedBlob = blob;
  if (item.compressedUrl) URL.revokeObjectURL(item.compressedUrl);
  item.compressedUrl = URL.createObjectURL(blob);
  renderCard(item);
}

function getDownloadName(item) {
  const base = (item.file?.name || 'image').replace(/\.[^.]+$/, '');
  const ext = (item.outType || 'image/jpeg').split('/')[1].replace('jpeg', 'jpg');
  return `${base}_compressed.${ext}`;
}

function downloadBlob(blob, filename) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  setTimeout(() => {
    URL.revokeObjectURL(a.href);
    a.remove();
  }, 0);
}

window.addEventListener('beforeunload', () => {
  for (const item of state.files) {
    if (item.originalUrl) URL.revokeObjectURL(item.originalUrl);
    if (item.compressedUrl) URL.revokeObjectURL(item.compressedUrl);
  }
});


