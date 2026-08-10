---
title: 装帧工坊样张
author: md2ebook 编辑部
---

# 装帧工坊样张

这是一份用于测试 **md2ebook** 转换链路的示例文档，涵盖了 pandoc 常见的排版元素。

## 第一章 · 缘起

铅字被一枚枚排入字盘，油墨浸透纸背——电子书的诞生，同样需要一道"装订"工序。

> 书不是纸张的堆叠，而是思想的容器。

段落之间可以引用名言、嵌入行内代码如 `pandoc --metadata title=...`，也可以加粗、*斜体*、甚至~~删除线~~。

## 第二章 · 体例

### 无序列表

- 手稿交付（Markdown）
- 排印成版（pandoc）
- 装订成册（epub / mobi）
  - 平装本
  - 精装本

### 有序列表

1. 上传或粘贴 Markdown 全文
2. 填写扉页书名与作者
3. 勾选目标格式，开始装帧

### 代码块

```javascript
// server.js 片段：启动服务
app.listen(PORT, () => {
  console.log(`md2ebook 已启动：http://localhost:${PORT}`);
});
```

### 表格

| 格式 | 工具 | 特点 |
|------|------|------|
| epub | pandoc | 开放标准，排版自适应 |
| mobi | calibre | Kindle 经典格式 |

## 尾声

愿每一篇 Markdown，都能体面地成书。
