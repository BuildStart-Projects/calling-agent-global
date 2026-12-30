// Converts in the background, so the page stays smooth while a long call is being prepared.
import { wavToMp3 } from "./mp3";

self.onmessage = async (e: MessageEvent<ArrayBuffer>) => {
  try {
    self.postMessage({ mp3: await wavToMp3(e.data) });
  } catch (err) {
    self.postMessage({ error: String(err) });
  }
};
