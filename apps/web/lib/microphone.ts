// Capture, resample, and segment live microphone PCM. No browser speech recognition:
// every recognized answer is transcribed by the configured Cohere model.
export function pcmWav(samples: Float32Array, rate = 16000): Blob {
  const buffer = new ArrayBuffer(44 + samples.length * 2);
  const view = new DataView(buffer);
  const write = (at: number, value: string) =>
    [...value].forEach((char, i) => view.setUint8(at + i, char.charCodeAt(0)));
  write(0, "RIFF");
  view.setUint32(4, buffer.byteLength - 8, true);
  write(8, "WAVEfmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, rate, true);
  view.setUint32(28, rate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  write(36, "data");
  view.setUint32(40, samples.length * 2, true);
  samples.forEach((sample, i) =>
    view.setInt16(
      44 + i * 2,
      Math.max(-1, Math.min(1, sample)) * (sample < 0 ? 32768 : 32767),
      true,
    ),
  );
  return new Blob([buffer], { type: "audio/wav" });
}

function combine(frames: Float32Array[]): Float32Array {
  const output = new Float32Array(
    frames.reduce((sum, frame) => sum + frame.length, 0),
  );
  let offset = 0;
  for (const frame of frames) {
    output.set(frame, offset);
    offset += frame.length;
  }
  return output;
}

export type Microphone = {
  close: () => void;
  flush: () => void;
  reset: () => void;
};
export async function openMicrophone(callbacks: {
  enabled: () => boolean;
  onLevel: (level: number) => void;
  onVoice: () => void;
  onSegment: (audio: Blob | null, final: boolean) => void;
}): Promise<Microphone> {
  if (!navigator.mediaDevices?.getUserMedia)
    throw new Error(
      "Microphone access requires HTTPS or localhost in a supported browser.",
    );
  const stream = await navigator.mediaDevices.getUserMedia({
    audio: {
      echoCancellation: true,
      noiseSuppression: true,
      autoGainControl: true,
    },
    video: false,
  });
  let context: AudioContext;
  try {
    context = new AudioContext({ sampleRate: 16000 });
  } catch {
    context = new AudioContext();
  }
  try {
    await context.resume();
    await context.audioWorklet.addModule("/audio/microphone-processor.js");
  } catch (error) {
    stream.getTracks().forEach((track) => track.stop());
    await context.close();
    throw error;
  }
  const source = context.createMediaStreamSource(stream);
  const processor = new AudioWorkletNode(context, "vouch-microphone");
  const silent = context.createGain();
  silent.gain.value = 0;
  source.connect(processor);
  processor.connect(silent);
  silent.connect(context.destination);
  let frames: Float32Array[] = [],
    preRoll: Float32Array[] = [];
  let speaking = false,
    voiceTime = 0,
    silentTime = 0,
    length = 0,
    closed = false;
  let noise = 0.003;
  const reset = () => {
    frames = [];
    preRoll = [];
    speaking = false;
    voiceTime = 0;
    silentTime = 0;
    length = 0;
  };
  const flush = () => {
    if (!speaking) return;
    const audio = combine(frames);
    callbacks.onSegment(audio.length > 1600 ? pcmWav(audio) : null, true);
    reset();
  };
  processor.port.onmessage = (event: MessageEvent<ArrayBuffer>) => {
    if (closed) return;
    const raw = new Float32Array(event.data);
    const count = Math.round((raw.length * 16000) / context.sampleRate);
    const frame =
      context.sampleRate === 16000
        ? raw
        : Float32Array.from({ length: count }, (_, i) => {
            const at = (i * context.sampleRate) / 16000;
            const lower = Math.floor(at),
              fraction = at - lower;
            return (
              raw[lower] * (1 - fraction) +
              (raw[Math.min(lower + 1, raw.length - 1)] ?? 0) * fraction
            );
          });
    const duration = frame.length / 16000;
    const rms = Math.sqrt(
      frame.reduce((sum, sample) => sum + sample * sample, 0) / frame.length,
    );
    callbacks.onLevel(Math.min(1, rms * 12));
    if (!callbacks.enabled()) {
      reset();
      return;
    }
    const voiced = rms > Math.max(0.012, noise * 3.5);
    if (!speaking) {
      if (!voiced) noise = noise * 0.98 + Math.min(rms, 0.012) * 0.02;
      preRoll.push(frame);
      if (preRoll.length > 3) preRoll.shift();
      voiceTime = voiced ? voiceTime + duration : 0;
      if (voiceTime < 0.22) return;
      speaking = true;
      frames = [...preRoll];
      length = frames.reduce((n, part) => n + part.length, 0);
      callbacks.onVoice();
      return;
    }
    frames.push(frame);
    length += frame.length;
    silentTime = voiced ? 0 : silentTime + duration;
    if (silentTime >= 1.8) {
      flush();
      return;
    }
    // Keep listening during long answers. Prefix chunks are transcribed without
    // generating another question until the candidate actually finishes speaking.
    if (length >= 16000 * 50) {
      callbacks.onSegment(pcmWav(combine(frames)), false);
      frames = [];
      length = 0;
    }
  };
  return {
    flush,
    reset,
    close: () => {
      closed = true;
      processor.port.onmessage = null;
      processor.disconnect();
      source.disconnect();
      silent.disconnect();
      stream.getTracks().forEach((track) => track.stop());
      void context.close();
    },
  };
}
