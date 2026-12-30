// @vitest-environment node
import { describe, expect, it, vi } from "vitest";
import { wavToMp3 } from "./mp3";
import { recordingFileName } from "./recording";

vi.mock("@/lib/supabase", () => ({ supabase: {} }));

/** The same layout as the calling server writes: 16-bit PCM, caller left, agent right. */
function wav(seconds: number, channels = 2, extra = false): ArrayBuffer {
  const rate = 16000, frames = Math.round(seconds * rate), data = frames * channels * 2, head = extra ? 54 : 44;
  const buf = new ArrayBuffer(head + data), v = new DataView(buf);
  const text = (at: number, s: string) => [...s].forEach((ch, i) => v.setUint8(at + i, ch.charCodeAt(0)));
  text(0, "RIFF"); v.setUint32(4, head - 8 + data, true); text(8, "WAVE");
  text(12, "fmt "); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, channels, true);
  v.setUint32(24, rate, true); v.setUint32(28, rate * channels * 2, true); v.setUint16(32, channels * 2, true); v.setUint16(34, 16, true);
  if (extra) { text(36, "LIST"); v.setUint32(40, 2, true); }
  text(head - 8, "data"); v.setUint32(head - 4, data, true);
  for (let i = 0; i < frames; i++) for (let c = 0; c < channels; c++) v.setInt16(head + (i * channels + c) * 2, Math.sin(i * (c + 1) / 20) * 8000, true);
  return buf;
}
/** Length of an MP3 at a constant 64 kbps. */
const seconds = (mp3: Blob) => mp3.size * 8 / 64000;

describe("wavToMp3", () => {
  it.each([[2.5, 2, false], [2.5, 1, false], [2.5, 2, true], [61, 2, false]])("keeps the whole call (%s s, %s channels, extra block %s)", async (len, ch, extra) => {
    const mp3 = await wavToMp3(wav(len, ch, extra));
    const head = new Uint8Array(await mp3.arrayBuffer());
    expect(mp3.type).toBe("audio/mpeg");
    expect([head[0], head[1] & 0xe0]).toEqual([0xff, 0xe0]); // starts with an MP3 frame
    expect(seconds(mp3)).toBeGreaterThanOrEqual(len);
    expect(seconds(mp3)).toBeLessThan(len + 0.25);
  });
  it("refuses a file that is not a recording", async () => {
    await expect(wavToMp3(new TextEncoder().encode("<html>not found</html>").buffer as ArrayBuffer)).rejects.toThrow("Not a WAV");
  });
});

describe("recordingFileName", () => {
  const at = new Date(2026, 11, 30, 14, 12).toISOString();
  it("uses the name or number and the time", () => {
    expect(recordingFileName("Nimal Perera", at)).toBe("call-Nimal-Perera-2026-12-30-1412.mp3");
    expect(recordingFileName("+94 77 123/4567", at)).toBe("call-94-77-123-4567-2026-12-30-1412.mp3");
    expect(recordingFileName("නිමල් පෙරේරා", at)).toBe("call-නිමල්-පෙරේරා-2026-12-30-1412.mp3");
    expect(recordingFileName(null, null)).toBe("call.mp3");
  });
});
