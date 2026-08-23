/* 视频压缩：mediabunny（WebCodecs 硬件加速） */
import {
  Conversion, Input, Output, BlobSource, BufferTarget,
  Mp4OutputFormat, WebMOutputFormat, Quality, canEncodeVideo, ALL_FORMATS, VideoSampleSink,
} from 'mediabunny';
import { baseName } from './ui.js';

/** 读取视频基本信息（分辨率、时长、有无音轨） */
export async function probeVideo(file) {
  const input = new Input({ formats: ALL_FORMATS, source: new BlobSource(file) });
  const [vTrack, aTrack] = await Promise.all([
    input.getPrimaryVideoTrack(),
    input.getPrimaryAudioTrack(),
  ]);
  const duration = await input.getDurationFromMetadata().catch(() => null);
  if (!vTrack && !aTrack) throw new Error('未能识别出可用的视频/音频轨道');
  return {
    width: vTrack?.displayWidth ?? null,
    height: vTrack?.displayHeight ?? null,
    duration,
    hasAudio: !!aTrack,
    hasVideo: !!vTrack,
  };
}

/** 丢弃原因 → 中文解释 */
function explainDiscarded(discarded) {
  if (!discarded?.length) return '当前浏览器无法编码该视频';
  const reasons = new Set(discarded.map(d => d.reason));
  if (reasons.has('undecodable_source_codec') || reasons.has('unknown_source_codec'))
    return '当前浏览器无法解码该视频的编码格式';
  if (reasons.has('no_encodable_target_codec'))
    return '当前浏览器缺少所需的目标编码器，请尝试另一种输出格式';
  return '部分轨道无法处理';
}

/**
 * settings: { quality: 'low'|'medium'|'high'|'very-low', resCap: 0|1080|720|480,
 *             format: 'mp4'|'webm', removeAudio: bool }
 * 返回 { blob, outName }
 */
export async function compressVideo(file, settings, { onProgress, registerCancel, meta }) {
  const input = new Input({ formats: ALL_FORMATS, source: new BlobSource(file) });
  const isWebm = settings.format === 'webm';
  const output = new Output({
    format: isWebm ? new WebMOutputFormat() : new Mp4OutputFormat(),
    target: new BufferTarget(),
  });

  const videoOpts = {
    codec: isWebm ? 'vp9' : 'avc',
    quality: new Quality(settings.quality),
  };

  // 分辨率上限：等比缩到偶数尺寸（部分编码器要求宽高为偶数）
  const cap = settings.resCap;
  if (cap > 0 && meta?.width && meta?.height && Math.max(meta.width, meta.height) > cap) {
    const scale = cap / Math.max(meta.width, meta.height);
    videoOpts.width = Math.max(2, Math.round(meta.width * scale / 2) * 2);
    videoOpts.height = Math.max(2, Math.round(meta.height * scale / 2) * 2);
    videoOpts.fit = 'contain';
  }

  const conv = await Conversion.init({
    input,
    output,
    showWarnings: false,
    video: meta?.hasVideo === false ? { discard: true } : videoOpts,
    audio: settings.removeAudio ? { discard: true } : undefined, // 不传 = 尽量直通，零音质损失
  });

  registerCancel(() => conv.cancel());
  if (!conv.isValid) throw new Error(explainDiscarded(conv.discardedTracks));
  conv.onProgress = (p) => onProgress(Math.min(0.99, p));
  await conv.execute();

  const buffer = output.target.buffer;
  if (!buffer?.byteLength) throw new Error('输出为空');

  // 压不小就保留原文件（如已高度压缩或高熵合成内容）
  const blob = new Blob([buffer], { type: isWebm ? 'video/webm' : 'video/mp4' });
  if (blob.size >= file.size) {
    return { blob: file, outName: file.name, note: '重编码无收益，保留原文件' };
  }
  return {
    blob,
    outName: `${baseName(file.name)}${isWebm ? '.webm' : '.mp4'}`,
  };
}

/** 环境能力检查：返回不可用的说明或 null */
export async function checkVideoSupport() {
  if (typeof VideoEncoder === 'undefined') {
    return '当前浏览器不支持 WebCodecs，无法压缩视频。请使用最新版 Chrome / Edge / Safari。';
  }
  const avc = await canEncodeVideo('avc').catch(() => false);
  const vp9 = await canEncodeVideo('vp9').catch(() => false);
  if (!avc && !vp9) return '当前浏览器缺少可用的视频编码器，无法压缩视频。';
  return null;
}

/** 生成视频首帧缩略图 */
export async function makeVideoThumb(file) {
  try {
    const input = new Input({ formats: ALL_FORMATS, source: new BlobSource(file) });
    const track = await input.getPrimaryVideoTrack();
    if (!track) return null;
    const sink = new VideoSampleSink(track);
    const sample = await sink.sampleAt(0.5);
    if (!sample) return null;
    const scale = Math.min(1, 104 / Math.max(sample.displayWidth, sample.displayHeight));
    const w = Math.max(1, Math.round(sample.displayWidth * scale));
    const h = Math.max(1, Math.round(sample.displayHeight * scale));
    const c = new OffscreenCanvas(w, h);
    sample.draw(c.getContext('2d'), 0, 0, w, h);
    sample.close();
    const blob = await c.convertToBlob({ type: 'image/jpeg', quality: 0.75 });
    return URL.createObjectURL(blob);
  } catch {
    return null;
  }
}
