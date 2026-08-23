/* 图片压缩：browser-image-compression */
import imageCompression from 'browser-image-compression';
import { baseName } from './ui.js';

/** 浏览器能否用 canvas 输出 WebP（Safari 至今不支持，会静默回退 PNG） */
let webpSupported;
export function supportsWebp() {
  if (webpSupported === undefined) {
    const c = document.createElement('canvas');
    c.width = c.height = 1;
    webpSupported = c.toDataURL('image/webp').startsWith('data:image/webp');
  }
  return webpSupported;
}

const EXT = { 'image/webp': 'webp', 'image/jpeg': 'jpg', 'image/png': 'png' };

/**
 * settings: { formatMode: 'auto'|'image/jpeg'|'keep', quality: 0..1,
 *             maxSizeMB?: number, maxDim?: number }
 * 返回 { blob, outName, note }
 */
export async function compressImage(file, settings, { onProgress }) {
  // 决定输出 MIME
  let mime;
  if (settings.formatMode === 'keep') {
    mime = ['image/jpeg', 'image/png', 'image/webp'].includes(file.type) ? file.type : 'image/webp';
  } else if (settings.formatMode === 'image/jpeg') {
    mime = 'image/jpeg';
  } else {
    mime = 'image/webp';
  }
  if (mime === 'image/webp' && !supportsWebp()) mime = 'image/jpeg'; // Safari 回退

  const options = {
    useWebWorker: false, // 打包环境下主线程最稳
    fileType: mime,
    initialQuality: settings.quality,
    onProgress: (p) => onProgress(Math.min(0.99, p / 100)),
  };
  if (settings.maxSizeMB > 0) options.maxSizeMB = settings.maxSizeMB;
  if (settings.maxDim > 0) options.maxWidthOrHeight = settings.maxDim;
  if (settings.signal) options.signal = settings.signal;

  let out = await imageCompression(file, options);

  // 保险：请求 webp 但浏览器实际给了 png（canvas 回退），改走 jpeg 重试
  if (options.fileType === 'image/webp' && out.type === 'image/png') {
    options.fileType = 'image/jpeg';
    if (settings.maxSizeMB > 0) options.maxSizeMB = settings.maxSizeMB;
    out = await imageCompression(file, options);
  }

  // 比原图还大就没有意义：直接返回原图
  if (out.size >= file.size) {
    return { blob: file, outName: file.name, note: '已接近最优，保留原图' };
  }

  const ext = EXT[out.type] || 'img';
  const outName = `${baseName(file.name)}.${ext}`;
  return { blob: out, outName, note: '' };
}

/** 生成缩略图 dataURL（用于列表展示） */
export async function makeThumb(file, max = 104) {
  try {
    const img = await createImageBitmap(file);
    const scale = Math.min(1, max / Math.max(img.width, img.height));
    const w = Math.max(1, Math.round(img.width * scale));
    const h = Math.max(1, Math.round(img.height * scale));
    const c = new OffscreenCanvas(w, h);
    c.getContext('2d').drawImage(img, 0, 0, w, h);
    const blob = await c.convertToBlob({ type: 'image/jpeg', quality: 0.75 });
    img.close();
    return URL.createObjectURL(blob);
  } catch {
    return null;
  }
}
