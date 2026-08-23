# 速压 · 本地媒体压缩

视频 / 图片 / 音频在线压缩工具。**所有处理都在浏览器本地完成**——文件不上传、无服务器、无限次免费。

## 快速开始

```bash
npm install
npm run dev        # 开发：http://localhost:5173
npm run build      # 构建：产物在 dist/，纯静态文件
npm run preview    # 本地预览构建产物
```

## 部署

`dist/` 是纯静态目录，扔到任何静态托管即可，无需后端：

- **GitHub Pages / Vercel / Netlify / Cloudflare Pages**：直接指向 `dist/`（`base` 已设为相对路径，子目录也能用）
- **内网 / 本机**：任意静态文件服务器，如 `npx serve dist`

## 技术方案（全部复用成熟开源库）

| 引擎 | 用途 | 说明 |
|---|---|---|
| [mediabunny](https://mediabunny.dev/) | 视频/音频转码 | WebCodecs 硬件加速，实测 218MB 720p 视频 13 秒压到 25.8MB（↓88%） |
| [@mediabunny/mp3-encoder](https://www.npmjs.com/package/@mediabunny/mp3-encoder) | MP3 编码 | LAME 的 wasm 封装，浏览器无原生 MP3 编码器时自动启用 |
| [browser-image-compression](https://github.com/Donaldcwl/browser-image-compression) | 图片压缩 | 质量参数 + 目标体积二分搜索，支持 WebP/JPEG |
| [JSZip](https://stuk.github.io/jszip/) | 批量打包 | 多文件压缩后一键下载 |

构建工具 [Vite](https://vite.dev/)；无框架、无 UI 库，三个压缩引擎均按需加载（首屏不含转码引擎）。

## 功能

- **视频**：画质档位（高保真/均衡/小体积/极限）、分辨率上限、MP4/WebM 输出、可移除音频（默认音轨直通零损失）、逐文件进度与取消
- **图片**：批量、质量滑杆、目标体积（自动搜索参数压到 X MB 内）、最大边长、WebP 优先（Safari 自动回退 JPEG）、压不小自动保留原图
- **音频**：WAV/FLAC/M4A/MP3 等 → MP3，96–320 kbps 码率
- 通用：拖拽/多选、前后体积对比、单个下载或打包 ZIP 下载

## 浏览器要求

视频/音频压缩需要 WebCodecs（Chrome/Edge 94+、Safari 16.4+，Firefox 130+ 大部分可用）；不满足时页面会给出提示。图片压缩无特殊要求。

## 开发

- `test/e2e.mjs`：playwright-core 驱动系统 Chrome 的端到端测试（`node test/e2e.mjs`，需 dev server 运行中；`REAL_VIDEO=路径` 可附带真实大视频用例）
- 开发模式下每个面板有"🧪 载入测试文件"按钮（加载 `test-assets/`，仅 DEV 可见，不进构建产物）
