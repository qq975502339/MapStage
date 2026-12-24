// node mapstage/runtime/verify-encode.mjs (requires FFmpeg and FFprobe)
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { encode } from './render.mjs';

const out = mkdtempSync(join(tmpdir(), 'ms-encode-'));
try {
  // A short soundtrack and extra frames left over from a longer take must not change duration.
  const ff = (...args) => execFileSync('ffmpeg', ['-loglevel', 'error', '-y', ...args]);
  const audio = join(out, 'short.wav');
  ff('-f', 'lavfi', '-i', 'sine=duration=0.2', audio);
  for (const pattern of ['m%05d.jpg', 'f%05d.png', 'h%05d.png']) {
    ff('-f', 'lavfi', '-i', 'color=red@0.5:s=96x64:r=10:d=1.5,format=rgba', '-start_number', '0', join(out, pattern));
  }
  for (const layers of [['full'], ['map'], ['map', 'hud']]) {
    const file = join(out, 'encode-' + layers.join('-') + '.mp4');
    const ext = layers[0] === 'full' ? 'png' : 'jpg';
    encode(out, { ext, fps: 10, frames: 10, layers }, file, { crf: 20, preset: 'veryfast', audio });
    const streams = JSON.parse(execFileSync('ffprobe', ['-v', 'error', '-show_streams', '-of', 'json', file])).streams;
    assert.equal(streams[0].nb_frames, '10');
    assert.equal(streams[0].color_range, 'tv');
    assert.equal(streams[0].color_space, 'bt709');
    assert.equal(streams[1].codec_type, 'audio');
    assert.ok(Math.abs(Number(streams[1].duration) - 1) < 0.03);
  }
  console.log('verify-encode ok');
} finally {
  rmSync(out, { recursive: true, force: true });
}
