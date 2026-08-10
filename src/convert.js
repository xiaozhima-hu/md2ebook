import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { detectTools, runCommand } from './tools.js';

const projectRoot = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
export const tmpDir = path.join(projectRoot, 'tmp');

const PANDOC_TIMEOUT_MS = 60000;
const CALIBRE_TIMEOUT_MS = 120000;

/** 确保 tmp 目录存在 */
export async function ensureTmpDir() {
  await fs.mkdir(tmpDir, { recursive: true });
}

/**
 * 由书名生成安全的下载文件名。
 * @param {string} title 书名（可空）
 * @param {string} ext 扩展名（不含点）
 */
export function sanitizeName(title, ext) {
  const base = String(title || '').replace(/[^\w\u4e00-\u9fa5-]+/g, '_');
  return `${base || 'book'}.${ext}`;
}

/** 递归强制删除目录（失败静默） */
export async function cleanup(dir) {
  try {
    await fs.rm(dir, { recursive: true, force: true });
  } catch {}
}

/**
 * 将 Markdown 转换为 epub / mobi。
 *
 * @param {string} markdown Markdown 原文
 * @param {{title?: string, author?: string, format: 'epub'|'mobi'}} options
 * @returns {Promise<{filePath: string, dir: string, downloadName: string}>}
 * @throws 带 { stage: 'pandoc'|'calibre', timedOut, stderrTail } 的错误对象
 */
export async function convert(markdown, { title = '', author = '', format }) {
  await ensureTmpDir();
  const dir = await fs.mkdtemp(path.join(tmpDir, 'conv-'));

  const makeError = (stage, result) => {
    const err = new Error(`${stage} 转换失败 (exit ${result.exitCode})`);
    err.stage = stage;
    err.timedOut = Boolean(result.timedOut);
    err.stderrTail = String(result.stderrTail || '');
    return err;
  };

  try {
    // 1. 写入 input.md
    const inputFile = path.join(dir, 'input.md');
    await fs.writeFile(inputFile, markdown, 'utf8');

    const epubFile = path.join(dir, 'book.epub');

    // 2. pandoc input.md -o book.epub
    const tools = await detectTools();
    const pandocArgs = [inputFile, '-o', epubFile];
    if (String(title).trim()) {
      pandocArgs.push('--metadata', `title=${String(title).trim()}`);
    }
    if (String(author).trim()) {
      pandocArgs.push('--metadata', `author=${String(author).trim()}`);
    }

    const pandocResult = await runCommand(tools.pandoc.path || 'pandoc', pandocArgs, {
      timeoutMs: PANDOC_TIMEOUT_MS,
    });
    if (pandocResult.exitCode !== 0) throw makeError('pandoc', pandocResult);

    // 3. epub 直接返回
    let outExt = 'epub';
    let filePath = epubFile;

    if (format === 'mobi') {
      const mobiFile = path.join(dir, 'book.mobi');
      // calibre 配置/缓存目录指向本次临时目录：
      // 避免写入用户 Preferences 失败，且随 cleanup 一并删除
      const calibreCfg = path.join(dir, 'calibre-cfg');
      await fs.mkdir(calibreCfg, { recursive: true });
      const calibreResult = await runCommand(
        tools.calibre.path,
        [epubFile, mobiFile],
        {
          timeoutMs: CALIBRE_TIMEOUT_MS,
          env: { CALIBRE_CONFIG_DIRECTORY: calibreCfg },
        },
      );
      if (calibreResult.exitCode !== 0) throw makeError('calibre', calibreResult);
      outExt = 'mobi';
      filePath = mobiFile;
    }

    return {
      filePath,
      dir,
      downloadName: sanitizeName(title, outExt),
    };
  } catch (err) {
    // 转换失败时立即清理临时目录
    await cleanup(dir);
    throw err;
  }
}
