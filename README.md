# md2ebook

把 Markdown 手稿装订成电子书（epub / mobi）的本地 Web 应用。

- **排印**：[pandoc](https://pandoc.org/) 负责 Markdown → epub
- **装订**：[calibre](https://calibre-ebook.com/) 的 `ebook-convert` 负责 epub → mobi（仅 mobi 格式需要）

## 启动方式

```bash
cd md2ebook
npm install
npm start          # 默认 http://localhost:3000
PORT=8080 npm start  # 可用 PORT 环境变量覆盖端口
```

启动日志会打印访问地址以及 pandoc / calibre 的探测结果。

## 依赖安装

系统需预先安装 pandoc 与 calibre（macOS）：

```bash
brew install pandoc
brew install --cask calibre
```

- 未安装 pandoc 时服务仍可启动，但转换接口返回 503 并提示安装命令。
- 未安装 calibre 时 epub 正常可用，前端会自动禁用 mobi 选项。
- Linux 上 calibre 可直接 `brew install calibre`（Linuxbrew）或发行版包管理器安装，确保 `ebook-convert` 在 PATH 中。

## API

| 方法 | 路径 | 说明 |
|---|---|---|
| GET | `/` | 前端页面 |
| GET | `/api/status` | `{ pandoc: boolean, calibre: boolean }` |
| POST | `/api/convert` | 请求体 `{ markdown, title?, author?, format }`，成功时以附件流返回电子书文件 |

错误码：400 参数错误 / 503 工具缺失 / 504 转换超时 / 500 其他失败（附 stderr 摘要）。

## 限制说明

- **体积上限**：请求体 10MB（`express.json({ limit: '10mb' })`），前端同时做 10MB 预检。
- **超时**：pandoc 阶段 60 秒、calibre 阶段 120 秒，超时先 SIGTERM 后 SIGKILL。
- **图片等外部资源不支持**：转换基于单文件 Markdown 文本，`![](...)` 引用的本地图片不会被打包。
- **格式**：仅 epub / mobi；mobi 由 calibre 生成，大文档耗时较长。
- **临时文件**：每次转换使用独立临时目录，响应完成后立即删除；另有每小时兜底清理与进程退出清理（磁盘紧张场景下可放心使用）。
- **安全**：子进程调用均 `shell: false` + 数组传参，不拼接 shell 命令；本应用面向本地/内网使用，未做鉴权，请勿直接暴露公网。

## 目录结构

```
md2ebook/
├── server.js          # Express 入口（端口 3000）
├── src/tools.js       # 工具探测 + 子进程封装
├── src/convert.js     # 转换核心（mkdtemp → pandoc → calibre）
├── public/            # 前端（原生 HTML/CSS/JS）
└── samples/demo.md    # 含 YAML front-matter 的示例文档
```
