import { execFile, spawn } from 'node:child_process';

const STDERR_TAIL_BYTES = 64 * 1024;
const SIGKILL_GRACE_MS = 3000;

// 候选路径：优先 PATH 中的命令，calibre 额外回退到 macOS 应用内路径
const CANDIDATES = {
  pandoc: ['pandoc'],
  calibre: [
    'ebook-convert',
    '/Applications/calibre.app/Contents/MacOS/ebook-convert',
  ],
};

function probe(cmd) {
  return new Promise((resolve) => {
    execFile(cmd, ['--version'], { timeout: 5000 }, (err) => {
      resolve(err ? null : cmd);
    });
  });
}

async function detectOne(name) {
  for (const cmd of CANDIDATES[name]) {
    const found = await probe(cmd);
    if (found) {
      return { available: true, path: found };
    }
  }
  return { available: false, path: null };
}

let cached = null;

/**
 * 探测 pandoc / calibre(ebook-convert) 是否可用，结果缓存。
 * @returns {Promise<{pandoc:{available:boolean,path:string|null}, calibre:{available:boolean,path:string|null}}>}
 */
export async function detectTools() {
  if (cached) return cached;
  const [pandoc, calibre] = await Promise.all([
    detectOne('pandoc'),
    detectOne('calibre'),
  ]);
  cached = { pandoc, calibre };
  return cached;
}

/**
 * Promise 化 spawn。shell: false + 数组传参，杜绝注入。
 * stdout 丢弃，stderr 仅保留尾部 64KB。
 * 超时先 SIGTERM，3 秒后未退出则 SIGKILL。
 *
 * @param {string} cmd 可执行文件
 * @param {string[]} args 参数数组
 * @param {{timeoutMs?: number, env?: Record<string,string>}} [options]
 * @returns {Promise<{exitCode: number, timedOut: boolean, stderrTail: string}>}
 */
export function runCommand(cmd, args, { timeoutMs, env } = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(cmd, args, {
      shell: false,
      stdio: ['ignore', 'ignore', 'pipe'],
      env: env ? { ...process.env, ...env } : process.env,
    });

    const stderrChunks = [];
    let stderrSize = 0;
    let timedOut = false;
    let settled = false;

    let killTimer = null;
    let timeoutTimer = null;

    if (timeoutMs && timeoutMs > 0) {
      timeoutTimer = setTimeout(() => {
        timedOut = true;
        try {
          child.kill('SIGTERM');
        } catch {}
        // 3 秒宽限后强制 SIGKILL
        killTimer = setTimeout(() => {
          try {
            child.kill('SIGKILL');
          } catch {}
        }, SIGKILL_GRACE_MS);
      }, timeoutMs);
    }

    child.stderr.on('data', (buf) => {
      stderrChunks.push(buf);
      stderrSize += buf.length;
      // 只保留尾部 64KB：超限时丢弃头部
      while (stderrSize > STDERR_TAIL_BYTES && stderrChunks.length > 1) {
        stderrSize -= stderrChunks.shift().length;
      }
    });

    function settle() {
      if (settled) return;
      settled = true;
      clearTimeout(timeoutTimer);
      clearTimeout(killTimer);
    }

    child.on('error', (err) => {
      settle();
      reject(Object.assign(err, { exitCode: null, timedOut, stderrTail: '' }));
    });

    child.on('close', (code) => {
      settle();
      const stderrTail = Buffer.concat(stderrChunks)
        .slice(Math.max(0, stderrSize - STDERR_TAIL_BYTES))
        .toString('utf8');
      resolve({ exitCode: code ?? -1, timedOut, stderrTail });
    });
  });
}
