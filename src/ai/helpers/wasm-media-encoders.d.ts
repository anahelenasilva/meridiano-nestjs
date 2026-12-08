// wasm-media-encoders ships no types for its CommonJS entry. This covers the
// mp3 calls encode-pcm16-to-mp3.ts makes, per the package README.
declare module 'wasm-media-encoders' {
  type Mp3Options = {
    channels: 1 | 2;
    sampleRate: number;
    bitrate?: number;
    vbrQuality?: number;
  };

  interface WasmMediaEncoder {
    configure(options: Mp3Options): void;
    encode(samples: Float32Array[]): Uint8Array;
    finalize(): Uint8Array;
  }

  export function createMp3Encoder(): Promise<WasmMediaEncoder>;
}
