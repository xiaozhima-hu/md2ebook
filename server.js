import express from 'express';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { detectTools } from './src/tools.js';
import { convert, cleanup, tmpDir, ensureTmpDir } from './src/convert.js';

const PORT = Number(process.env.PORT) || 3000;
const projectRoot = path.dirname(fileURLToPath(import.meta.url));

const app = express();
app.use(express.json({ limit: '10mb' }));
app.use(express.static(path.join(projectRoot, 'public')));

const ALLOWED_FORMATS = new Set(['epub', 'mobi']);

/** 截断 stderr 摘要到 ~500 字符 */
function truncate(text, max = 500) {
  const s = String(text || '').trim();
  return s.length > max ? `${s.slice(0, max)}…` : s;
}

// GET /api/status —— 工具可用性
app.get('/api/status', async (_req, res) => {
  const tools = await detectTools();
  res.json({ pandoc: tools.pandoc.available, calibre: tools.calibre.available });
});

// POST /api/convert —— Markdown → epub/mobi
app.post('/api/convert', async (req, res) => {
  const body = req.body || {};
  const { markdown, title, author, format } = body;

  // 参数校验
  if (typeof markdown !== 'string' || !markdown.trim()) {
    return res.status(400).json({ error: 'markdown 内容不能为空' });
  }
  if (!ALLOWED_FORMATS.has(format)) {
    return res.status(400).json({ error: "format 仅支持 'epub' 或 'mobi'" });
  }

  // 工具可用性检查
  const tools = await detectTools();
  if (!tools.pandoc.available) {
    return res.status(503).json({
      error: '未检测到 pandoc，请先安装：brew install pandoc',
    });
  }
  if (format === 'mobi' && !tools.calibre.available) {
    return res.status(503).json({
      error: '未检测到 calibre（ebook-convert），无法生成 mobi，请先安装：brew install --cask calibre',
    });
  }

  try {
    const { filePath, dir, downloadName } = await convert(markdown, {
      title: typeof title === 'string' ? title : '',
      author: typeof author === 'string' ? author : '',
      format,
    });
    // 发送文件；无论成功与否，响应结束后清理临时目录
    res.download(filePath, downloadName, () => {
      cleanup(dir);
    });
  } catch (err) {
    if (err.timedOut) {
      return res.status(504).json({
        error: `转换超时（${err.stage} 阶段），请减少文档体量或稍后重试`,
      });
    }
    return res.status(500).json({
      error: `转换失败（${err.stage || 'unknown'} 阶段）：${truncate(err.stderrTail) || '未知错误'}`,
    });
  }
});

/** 兜底清理：删除 tmp/ 下 mtime 超过 1 小时的目录 */
async function sweepStaleTmp() {
  try {
    await ensureTmpDir();
    const entries = await fs.readdir(tmpDir, { withFileTypes: true });
    const now = Date.now();
    await Promise.all(
      entries
        .filter((e) => e.isDirectory())
        .map(async (e) => {
          const full = path.join(tmpDir, e.name);
          try {
            const st = await fs.stat(full);
            if (now - st.mtimeMs > 60 * 60 * 1000) {
              await cleanup(full);
            }
          } catch {}
        }),
    );
  } catch {}
}
const sweepTimer = setInterval(sweepStaleTmp, 60 * 60 * 1000);
sweepTimer.unref?.();

/** 退出钩子：清理 tmp/ 后退出 */
let shuttingDown = false;
async function shutdown(signal) {
  if (shuttingDown) return;
  shuttingDown = true;
  console.log(`\n收到 ${signal}，正在清理临时文件…`);
  clearInterval(sweepTimer);
  await cleanup(tmpDir);
  process.exit(0);
}
process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));

// 启动
ensureTmpDir()
  .then(() => detectTools())
  .then((tools) => {
    app.listen(PORT, () => {
      console.log(`md2ebook 已启动：http://localhost:${PORT}`);
      console.log(
        `  pandoc: ${tools.pandoc.available ? `可用（${tools.pandoc.path}）` : '不可用，请 brew install pandoc'}`,
      );
      console.log(
        `  calibre: ${tools.calibre.available ? `可用（${tools.calibre.path}）` : '不可用，mobi 格式需 brew install --cask calibre'}`,
      );
    });
  })
  .catch((err) => {
    console.error('启动失败：', err);
    process.exit(1);
  });
