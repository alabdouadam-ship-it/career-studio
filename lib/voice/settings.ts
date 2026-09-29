// What the browser may know about voice entry: whether it is available, who
// receives the audio, and the limits. No keys, models, or endpoints.
export type VoiceSettings = {
  enabled: boolean;
  /** Company or service that receives the audio for transcription, shown before recording. */
  provider: string;
  /** Longest recording accepted, in seconds. */
  maxSeconds: number;
  /** Largest audio file accepted, in bytes. */
  maxBytes: number;
};

export const VOICE_DISABLED: VoiceSettings = { enabled: false, provider: "", maxSeconds: 0, maxBytes: 0 };

/** Longest transcript sent to the AI that structures it. */
export const MAX_TRANSCRIPT_LENGTH = 20000;

// Audio types accepted by /api/transcribe, with the extension used for downloads and
// for files chosen without a type. Browsers record WebM/Ogg (Chrome, Edge, Firefox)
// or MP4 (Safari).
export const AUDIO_EXTENSIONS: Record<string, string> = {
  "audio/webm": "webm",
  "audio/ogg": "ogg",
  "audio/mp4": "m4a",
  "audio/x-m4a": "m4a",
  "audio/m4a": "m4a",
  "audio/aac": "aac",
  "audio/mpeg": "mp3",
  "audio/wav": "wav",
};

/** The accepted base type of a file, from its type or, failing that, its extension. */
export function acceptedAudioType(type: string, fileName = ""): string | null {
  const base = type.split(";")[0].trim().toLowerCase();
  if (base === "audio/x-wav" || base === "audio/wave") return "audio/wav";
  if (base === "audio/mp3") return "audio/mpeg";
  if (base === "video/webm") return "audio/webm";
  if (base in AUDIO_EXTENSIONS) return base;
  const extension = fileName.toLowerCase().match(/\.([a-z0-9]+)$/)?.[1];
  const byExtension: Record<string, string> = { webm: "audio/webm", ogg: "audio/ogg", oga: "audio/ogg", m4a: "audio/mp4", mp4: "audio/mp4", aac: "audio/aac", mp3: "audio/mpeg", wav: "audio/wav" };
  return extension ? byExtension[extension] ?? null : null;
}
