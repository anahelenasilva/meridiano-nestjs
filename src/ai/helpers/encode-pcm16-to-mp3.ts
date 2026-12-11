import { createMp3Encoder } from 'wasm-media-encoders';

const MP3_BITRATE_KBPS = 64;

export async function encodePcm16ToMp3(
  pcm: Buffer,
  sampleRate: number,
): Promise<Buffer> {
  const samples = new Float32Array(Math.floor(pcm.length / 2));
  for (let i = 0; i < samples.length; i++) {
    samples[i] = pcm.readInt16LE(i * 2) / 32768;
  }

  const encoder = await createMp3Encoder();
  encoder.configure({ channels: 1, sampleRate, bitrate: MP3_BITRATE_KBPS });
  // The encoder owns the arrays it returns, so Buffer.from copies each one
  // before the next call: https://github.com/arseneyr/wasm-media-encoders#encodesamples-uint8array
  const body = Buffer.from(encoder.encode([samples]));
  const tail = Buffer.from(encoder.finalize());
  return Buffer.concat([body, tail]);
}
