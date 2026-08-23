/* 音频压缩：mediabunny + LAME MP3 编码器 */
import {
  Conversion, Input, Output, BlobSource, BufferTarget,
  Mp3OutputFormat, Quality, canEncodeAudio, ALL_FORMATS,
} from 'mediabunny';
import { registerMp3Encoder } from '@mediabunny/mp3-encoder';
import { baseName } from './ui.js';

let mp3Ready = false;
/** 原生不支持 MP3 编码时注册 wasm 版 LAME */
async function ensureMp3Encoder() {
  if (mp3Ready) return;
  const native = await canEncodeAudio('mp3').catch(() => false);
  if (!native) registerMp3Encoder();
  mp3Ready = true;
}

/** 读取音频基本信息 */
export async function probeAudio(file) {
  const input = new Input({ formats: ALL_FORMATS, source: new BlobSource(file) });
  const aTrack = await input.getPrimaryAudioTrack();
  const duration = await input.getDurationFromMetadata().catch(() => null);
  if (!aTrack) throw new Error('未能识别出音频轨道');
  return {
    duration,
    sampleRate: aTrack.sampleRate ?? null,
    numberOfChannels: aTrack.numberOfChannels ?? null,
  };
}

/**
 * settings: { bitrate: 96|128|192|320 }
 * 返回 { blob, outName }
 */
export async function compressAudio(file, settings, { onProgress, registerCancel }) {
  await ensureMp3Encoder();
  const input = new Input({ formats: ALL_FORMATS, source: new BlobSource(file) });
  const output = new Output({ format: new Mp3OutputFormat(), target: new BufferTarget() });

  const conv = await Conversion.init({
    input,
    output,
    showWarnings: false,
    video: { discard: true }, // 丢弃视频轨（允许把 mp4 拖进来只取声音）
    audio: { codec: 'mp3', quality: new Quality({ bitrate: settings.bitrate * 1000 }) },
  });

  registerCancel(() => conv.cancel());
  if (!conv.isValid) {
    throw new Error(conv.discardedTracks?.length
      ? '当前浏览器无法解码该音频格式'
      : '无法处理该音频文件');
  }
  conv.onProgress = (p) => onProgress(Math.min(0.99, p));
  await conv.execute();

  const buffer = output.target.buffer;
  if (!buffer?.byteLength) throw new Error('输出为空');

  const blob = new Blob([buffer], { type: 'audio/mpeg' });
  if (blob.size >= file.size) {
    return { blob: file, outName: file.name, note: '转换后不减反增，保留原文件' };
  }
  return { blob, outName: `${baseName(file.name)}.mp3` };
}

/** 环境能力检查 */
export async function checkAudioSupport() {
  if (typeof AudioEncoder === 'undefined') {
    return '当前浏览器不支持 WebCodecs，无法压缩音频。请使用最新版 Chrome / Edge / Safari。';
  }
  return null;
}
