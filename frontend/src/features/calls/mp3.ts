import { createMp3Encoder } from "wasm-media-encoders";

const BITRATE = 64; // kbps: plenty for a 16 kHz phone call, about 8 times smaller than the WAV

/** Turns a call recording (16-bit PCM WAV, mono or stereo) into an MP3 with the same length and channels. */
export async function wavToMp3(wav: ArrayBuffer): Promise<Blob> {
  const { sampleRate, channels, start, frames, view } = readWav(wav);
  const encoder = await createMp3Encoder();
  encoder.configure({ sampleRate, channels, bitrate: BITRATE });
  const parts: BlobPart[] = [];
  // One second at a time; the encoder reuses its output memory, so every part is copied.
  for (let from = 0; from < frames; from += sampleRate) {
    const size = Math.min(sampleRate, frames - from);
    const pcm = Array.from({ length: channels }, () => new Float32Array(size));
    for (let i = 0; i < size; i++) {
      for (let c = 0; c < channels; c++) pcm[c][i] = view.getInt16(start + ((from + i) * channels + c) * 2, true) / 32768;
    }
    parts.push(new Uint8Array(encoder.encode(pcm)));
  }
  parts.push(new Uint8Array(encoder.finalize()));
  return new Blob(parts, { type: "audio/mpeg" });
}

function readWav(wav: ArrayBuffer) {
  const view = new DataView(wav);
  const tag = (at: number) => String.fromCharCode(view.getUint8(at), view.getUint8(at + 1), view.getUint8(at + 2), view.getUint8(at + 3));
  if (wav.byteLength < 12 || tag(0) !== "RIFF" || tag(8) !== "WAVE") throw new Error("Not a WAV recording");
  let format: { channels: 1 | 2; sampleRate: number } | null = null;
  for (let at = 12; at + 8 <= wav.byteLength;) {
    const name = tag(at), size = view.getUint32(at + 4, true), body = at + 8;
    if (name === "fmt ") {
      const channels = view.getUint16(body + 2, true);
      if (view.getUint16(body, true) !== 1 || view.getUint16(body + 14, true) !== 16 || (channels !== 1 && channels !== 2)) throw new Error("Unsupported WAV recording");
      format = { channels, sampleRate: view.getUint32(body + 4, true) };
    } else if (name === "data" && format) {
      const frames = Math.floor(Math.min(size, wav.byteLength - body) / (format.channels * 2));
      return { ...format, start: body, frames, view };
    }
    at = body + size + (size % 2);
  }
  throw new Error("The WAV recording has no sound");
}
