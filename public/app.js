/* ============================================================
   md2ebook · 前端逻辑（原生 JS，无框架）
   ============================================================ */

'use strict';

const MAX_SIZE = 10 * 1024 * 1024; // 10MB 前端预检上限
const VALID_EXT = /\.(md|markdown)$/i;

// ---------- DOM ----------
const $ = (id) => document.getElementById(id);
const dropzone = $('dropzone');
const fileInput = $('file-input');
const dropHint = $('dropzone-hint');
const pickedFile = $('picked-file');
const pasteWrap = $('paste-wrap');
const pasteArea = $('paste-area');
const tabFile = $('tab-file');
const tabPaste = $('tab-paste');
const titleInput = $('book-title');
const authorInput = $('book-author');
const fmtEpub = $('fmt-epub');
const fmtMobi = $('fmt-mobi');
const mobiDesc = $('mobi-desc');
const convertBtn = $('convert-btn');
const ledger = $('ledger');
const chipPandoc = $('chip-pandoc');
const chipCalibre = $('chip-calibre');

// ---------- 状态 ----------
let sourceMode = 'file';       // 'file' | 'paste'
let pickedFileObj = null;      // 当前选中的 File 对象
let busy = false;

// ---------- 台账（状态/错误提示） ----------
function logEntry(kind, text) {
  const entry = document.createElement('div');
  entry.className = `ledger-entry is-${kind}`;
  const tag = document.createElement('span');
  tag.className = 'tag';
  tag.textContent = kind === 'ok' ? '已成书' : kind === 'err' ? '未付梓' : '排字中';
  const msg = document.createElement('span');
  msg.textContent = text;
  entry.append(tag, msg);
  ledger.prepend(entry);
  return entry;
}

function clearLedger() {
  ledger.textContent = '';
}

// ---------- 模式切换（上传 / 粘贴互斥） ----------
function setMode(mode) {
  sourceMode = mode;
  const isFile = mode === 'file';
  tabFile.classList.toggle('is-active', isFile);
  tabPaste.classList.toggle('is-active', !isFile);
  tabFile.setAttribute('aria-selected', String(isFile));
  tabPaste.setAttribute('aria-selected', String(!isFile));
  dropzone.classList.toggle('is-hidden', !isFile);
  dropzone.style.display = isFile ? '' : 'none';
  pasteWrap.classList.toggle('is-hidden', isFile);
  // 选了文件后禁用粘贴框；切回粘贴模式则恢复
  pasteArea.disabled = isFile && Boolean(pickedFileObj);
}

tabFile.addEventListener('click', () => setMode('file'));
tabPaste.addEventListener('click', () => setMode('paste'));

// ---------- 文件选择 / 拖拽 ----------
function precheckFile(file) {
  if (!VALID_EXT.test(file.name)) {
    logEntry('err', `「${file.name}」不是 Markdown 文件，仅接受 .md / .markdown`);
    return false;
  }
  if (file.size > MAX_SIZE) {
    logEntry('err', `「${file.name}」超过 10MB 上限，请拆分后再试`);
    return false;
  }
  return true;
}

function pickFile(file) {
  if (!file || !precheckFile(file)) return;
  pickedFileObj = file;
  pasteArea.disabled = true; // 选择文件后禁用粘贴框
  dropzone.classList.add('has-file');
  pickedFile.hidden = false;
  pickedFile.textContent = `已选：${file.name}（${(file.size / 1024).toFixed(1)} KB）`;
  dropHint.hidden = true;
}

dropzone.addEventListener('click', () => fileInput.click());
dropzone.addEventListener('keydown', (e) => {
  if (e.key === 'Enter' || e.key === ' ') {
    e.preventDefault();
    fileInput.click();
  }
});
fileInput.addEventListener('change', () => pickFile(fileInput.files[0]));

['dragenter', 'dragover'].forEach((ev) =>
  dropzone.addEventListener(ev, (e) => {
    e.preventDefault();
    dropzone.classList.add('is-drag');
  }),
);
['dragleave', 'drop'].forEach((ev) =>
  dropzone.addEventListener(ev, (e) => {
    e.preventDefault();
    dropzone.classList.remove('is-drag');
  }),
);
dropzone.addEventListener('drop', (e) => {
  const file = e.dataTransfer?.files?.[0];
  if (file) pickFile(file);
});

// 粘贴框有内容时，若处于 file 模式且有已选文件，切回粘贴模式优先粘贴内容
pasteArea.addEventListener('input', () => {
  if (pasteArea.value.trim()) setMode('paste');
});

// ---------- 工具状态 ----------
async function loadStatus() {
  try {
    const res = await fetch('/api/status');
    const { pandoc, calibre } = await res.json();
    chipPandoc.textContent = `pandoc ${pandoc ? '就绪' : '缺失'}`;
    chipPandoc.classList.add(pandoc ? 'is-ok' : 'is-bad');
    chipCalibre.textContent = `calibre ${calibre ? '就绪' : '缺失'}`;
    chipCalibre.classList.add(calibre ? 'is-ok' : 'is-bad');
    if (!calibre) {
      fmtMobi.disabled = true;
      fmtMobi.checked = false;
      document.querySelector('label[for="fmt-mobi"]').classList.add('is-disabled');
      mobiDesc.textContent = '未检测到 calibre，无法生成 mobi';
    }
    if (!pandoc) {
      logEntry('err', '未检测到 pandoc，转换功能暂不可用，请安装：brew install pandoc');
    }
  } catch {
    chipPandoc.textContent = 'pandoc 未知';
    chipCalibre.textContent = 'calibre 未知';
    logEntry('err', '无法连接服务器 /api/status，请确认服务已启动');
  }
}

// ---------- 取 Markdown 内容 ----------
async function getMarkdown() {
  if (sourceMode === 'paste' || !pickedFileObj) {
    const text = pasteArea.value;
    if (!text.trim()) {
      throw new Error('请先上传文件或粘贴 Markdown 内容');
    }
    if (new Blob([text]).size > MAX_SIZE) {
      throw new Error('粘贴内容超过 10MB 上限');
    }
    return text;
  }
  // FileReader 读入选中文件
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error('读取文件失败，请重试'));
    reader.readAsText(pickedFileObj);
  });
}

// ---------- 提交转换 ----------
function selectedFormats() {
  const list = [];
  if (fmtEpub.checked) list.push('epub');
  if (fmtMobi.checked) list.push('mobi');
  // epub 优先
  return list.sort((a) => (a === 'epub' ? -1 : 1));
}

function triggerDownload(blob, name) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  // 延迟释放，确保下载已发起
  setTimeout(() => URL.revokeObjectURL(url), 30000);
}

function extFor(format) {
  return format; // 'epub' / 'mobi' 即扩展名
}

function fallbackName(title, format) {
  const base = String(title || '').replace(/[^\w\u4e00-\u9fa5-]+/g, '_');
  return `${base || 'book'}.${extFor(format)}`;
}

async function convertOne(format, payload) {
  const res = await fetch('/api/convert', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ ...payload, format }),
  });
  if (!res.ok) {
    let message = `服务器错误（HTTP ${res.status}）`;
    try {
      const data = await res.json();
      if (data && data.error) message = data.error;
    } catch { /* 非 JSON 响应，保留默认文案 */ }
    throw new Error(message);
  }
  const blob = await res.blob();
  triggerDownload(blob, fallbackName(payload.title, format));
}

async function handleSubmit() {
  if (busy) return;
  clearLedger();

  const formats = selectedFormats();
  if (formats.length === 0) {
    logEntry('err', '请至少勾选一种输出格式（epub / mobi）');
    return;
  }

  let markdown;
  try {
    markdown = await getMarkdown();
  } catch (err) {
    logEntry('err', err.message);
    return;
  }

  const payload = {
    markdown,
    title: titleInput.value.trim(),
    author: authorInput.value.trim(),
  };

  busy = true;
  convertBtn.disabled = true;
  convertBtn.classList.add('is-loading');
  convertBtn.querySelector('.imprint-btn__face').textContent = '压印中…';
  logEntry('info', '转换中，mobi 格式可能耗时较长…');

  let anyOk = false;
  let anyFail = false;
  for (const format of formats) {
    try {
      await convertOne(format, payload);
      anyOk = true;
      logEntry('ok', `${format.toUpperCase()} 已生成并开始下载`);
    } catch (err) {
      anyFail = true;
      logEntry('err', `${format.toUpperCase()} 失败：${err.message}`);
    }
  }

  busy = false;
  convertBtn.disabled = false;
  convertBtn.classList.remove('is-loading');
  convertBtn.querySelector('.imprint-btn__face').textContent = '开始装帧';
  if (anyOk && !anyFail) {
    logEntry('info', '装帧完成，请查收下载');
  }
}

convertBtn.addEventListener('click', handleSubmit);

// ---------- 启动 ----------
loadStatus();
