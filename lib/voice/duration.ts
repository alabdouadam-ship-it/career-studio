// Duration of a recording, read from the audio data on the server, so the
// daily voice limit does not depend on the length the browser reports.
//
// Where possible the duration is counted from the coded frames themselves
// (Opus packets, AAC frames, MP3 frames, PCM samples): that is what a
// transcription service decodes and bills, and container timestamps (which
// can be edited) do not change it. Nothing is decoded; only headers are read.

// Typical bit rates (bytes per second) used only when a recording cannot be
// read: WebM/Ogg at the 32 kbit/s the site records at, AAC at 64 kbit/s, MP3 at
// 128 kbit/s, WAV at 16 kHz mono 16-bit.
const FALLBACK_BYTES_PER_SECOND: Record<string, number> = {
  "audio/webm": 4000, "audio/ogg": 4000, "audio/mp4": 8000, "audio/x-m4a": 8000, "audio/m4a": 8000, "audio/aac": 8000,
  "audio/mpeg": 16000, "audio/wav": 32000,
};

/**
 * Seconds counted against the daily limit: never less than what the browser
 * reported, nor than the audio actually contains. An unreadable recording is
 * estimated from its size.
 */
export function billedSeconds(audio: Uint8Array, type: string, reported: number) {
  const measured = audioSeconds(audio);
  const estimate = measured ?? audio.length / (FALLBACK_BYTES_PER_SECOND[type] ?? 4000);
  return { measured, seconds: Math.max(1, Math.ceil(reported), Math.ceil(estimate)) };
}

/** Seconds of audio in `audio`, or null when the format cannot be read. */
export function audioSeconds(audio: Uint8Array): number | null {
  try {
    const seconds = measure(audio);
    return seconds !== null && Number.isFinite(seconds) && seconds > 0 ? seconds : null;
  } catch {
    return null;
  }
}

function measure(audio: Uint8Array): number | null {
  if (text(audio, 0, 4) === "RIFF" && text(audio, 8, 4) === "WAVE") return wavSeconds(audio);
  if (text(audio, 0, 4) === "OggS") return oggSeconds(audio);
  if (audio.length >= 4 && u32be(audio, 0) === 0x1a45dfa3) return matroskaSeconds(audio);
  if (text(audio, 4, 4) === "ftyp") return mp4Seconds(audio);
  // MP3 (optionally after an ID3 tag) and raw AAC (ADTS) both start with a frame sync.
  const start = id3Size(audio);
  if (audio.length > start + 1 && audio[start] === 0xff && (audio[start + 1] & 0xf6) === 0xf0) return adtsSeconds(audio, start);
  return mpegSeconds(audio, start);
}

// ---- Byte helpers --------------------------------------------------------------
const text = (b: Uint8Array, at: number, length: number) =>
  at + length <= b.length ? String.fromCharCode(...b.subarray(at, at + length)) : "";
const u16le = (b: Uint8Array, at: number) => b[at] | (b[at + 1] << 8);
const u16be = (b: Uint8Array, at: number) => (b[at] << 8) | b[at + 1];
const u32le = (b: Uint8Array, at: number) => (b[at] | (b[at + 1] << 8) | (b[at + 2] << 16) | (b[at + 3] << 24)) >>> 0;
const u32be = (b: Uint8Array, at: number) => ((b[at] << 24) | (b[at + 1] << 16) | (b[at + 2] << 8) | b[at + 3]) >>> 0;
const u64be = (b: Uint8Array, at: number) => u32be(b, at) * 2 ** 32 + u32be(b, at + 4);

// ---- WAV: PCM samples (or the byte rate for compressed WAV) --------------------
function wavSeconds(b: Uint8Array): number | null {
  let at = 12;
  let rate = 0;
  while (at + 8 <= b.length) {
    const id = text(b, at, 4);
    const size = u32le(b, at + 4);
    const body = at + 8;
    if (id === "fmt " && body + 16 <= b.length) {
      const format = u16le(b, body);
      const sampleRate = u32le(b, body + 4);
      const blockAlign = u16le(b, body + 12);
      // PCM and float are decoded as sample rate × block size; other codecs by the stated byte rate.
      rate = format === 1 || format === 3 || format === 0xfffe ? sampleRate * blockAlign : u32le(b, body + 8);
    } else if (id === "data") {
      if (!rate) return null;
      return Math.min(size, b.length - body) / rate;
    }
    at = body + size + (size % 2);
  }
  return null;
}

// ---- Opus packets (Ogg and WebM) -------------------------------------------------
/** Samples at 48 kHz in one Opus packet, from its table-of-contents byte (RFC 6716, 3.1). */
function opusPacketSamples(packet: Uint8Array): number {
  if (!packet.length) return 0;
  const config = packet[0] >> 3;
  const frame = config < 12 ? [480, 960, 1920, 2880][config % 4]
    : config < 16 ? (config % 2 ? 960 : 480)
    : [120, 240, 480, 960][config % 4];
  const code = packet[0] & 3;
  const frames = code === 0 ? 1 : code < 3 ? 2 : packet.length > 1 ? packet[1] & 0x3f : 0;
  return frame * frames;
}

// ---- Ogg: Opus packets, or the last granule position for Vorbis ------------------
function oggSeconds(b: Uint8Array): number | null {
  let at = 0;
  let serial: number | null = null;
  let packet: Uint8Array[] = [];
  const packets: Uint8Array[] = [];
  let lastGranule = 0;
  while (at + 27 <= b.length && text(b, at, 4) === "OggS") {
    const pageSerial = u32le(b, at + 14);
    const segments = b[at + 26];
    const table = at + 27;
    let data = table + segments;
    if (data > b.length) break;
    const own = serial === null || serial === pageSerial;
    if (serial === null) serial = pageSerial;
    if (own) {
      const low = u32le(b, at + 6), high = u32le(b, at + 10);
      if (high !== 0xffffffff) lastGranule = high * 2 ** 32 + low;
    }
    for (let i = 0; i < segments; i += 1) {
      const length = b[table + i];
      if (own) packet.push(b.subarray(data, Math.min(data + length, b.length)));
      data += length;
      if (own && length < 255) {
        packets.push(concat(packet));
        packet = [];
      }
    }
    at = data;
  }
  const head = packets[0];
  if (!head) return null;
  if (text(head, 0, 8) === "OpusHead" && head.length >= 12) {
    const preSkip = u16le(head, 10);
    let samples = 0;
    // Packet 1 is OpusTags; the audio follows.
    for (const item of packets.slice(2)) samples += opusPacketSamples(item);
    return Math.max(0, samples - preSkip) / 48000;
  }
  if (head[0] === 1 && text(head, 1, 6) === "vorbis" && head.length >= 16) {
    const rate = u32le(head, 12);
    return rate ? lastGranule / rate : null;
  }
  return null;
}

function concat(parts: Uint8Array[]) {
  if (parts.length === 1) return parts[0];
  const out = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0));
  let at = 0;
  for (const part of parts) { out.set(part, at); at += part.length; }
  return out;
}

// ---- WebM / Matroska: Opus packets, or block timecodes for other codecs ----------
const EBML = { segment: 0x18538067, cluster: 0x1f43b675, info: 0x1549a966, tracks: 0x1654ae6b, trackEntry: 0xae, blockGroup: 0xa0,
  timecodeScale: 0x2ad7b1, clusterTimecode: 0xe7, simpleBlock: 0xa3, block: 0xa1, codecId: 0x86, trackNumber: 0xd7, trackType: 0x83 };
// Elements whose content is read as more elements (so an unknown size is fine).
const CONTAINERS = new Set([EBML.segment, EBML.cluster, EBML.info, EBML.tracks, EBML.trackEntry, EBML.blockGroup]);

function vint(b: Uint8Array, at: number, keepMarker: boolean): { value: number; length: number; unknown: boolean } | null {
  const first = b[at];
  if (first === undefined || first === 0) return null;
  let length = 1;
  while (length <= 8 && !(first & (0x80 >> (length - 1)))) length += 1;
  if (length > 8 || at + length > b.length) return null;
  let value = keepMarker ? first : first & (0xff >> length);
  let allOnes = value === (0xff >> length);
  for (let i = 1; i < length; i += 1) {
    value = value * 256 + b[at + i];
    if (b[at + i] !== 0xff) allOnes = false;
  }
  return { value, length, unknown: !keepMarker && allOnes };
}

function uint(b: Uint8Array, at: number, size: number) {
  let value = 0;
  for (let i = 0; i < size; i += 1) value = value * 256 + b[at + i];
  return value;
}

function matroskaSeconds(b: Uint8Array): number | null {
  let at = 0;
  let opusSamples = 0;
  let opusBlocks = 0;
  let otherBlocks = 0;
  let track = { number: 0, codec: "", audio: false };
  const opusTracks = new Set<number>();
  while (at < b.length) {
    const id = vint(b, at, true);
    if (!id) return null;
    const size = vint(b, at + id.length, false);
    if (!size) return null;
    const body = at + id.length + size.length;
    if (CONTAINERS.has(id.value)) {
      if (id.value === EBML.trackEntry) track = { number: 0, codec: "", audio: false };
      at = body;
      continue;
    }
    if (size.unknown) return null;
    const end = body + size.value;
    if (end > b.length) return null;
    if (id.value === EBML.trackNumber) track.number = uint(b, body, size.value);
    else if (id.value === EBML.trackType) track.audio = uint(b, body, size.value) === 2;
    else if (id.value === EBML.codecId) track.codec = text(b, body, size.value).replace(/\0+$/, "");
    else if (id.value === EBML.simpleBlock || id.value === EBML.block) {
      const number = vint(b, body, false);
      if (number) {
        const header = body + number.length;
        if (header + 3 >= end) return null;
        const flags = b[header + 2];
        if (opusTracks.has(number.value)) {
          const packets = blockPackets(b.subarray(header + 3, end), flags & 0x06);
          if (!packets) return null;
          for (const packet of packets) opusSamples += opusPacketSamples(packet);
          opusBlocks += 1;
        } else {
          otherBlocks += 1;
        }
      }
    }
    // A track entry is complete once its codec and number are known.
    if (track.number && track.codec === "A_OPUS") opusTracks.add(track.number);
    at = end;
  }
  if (opusBlocks && !otherBlocks) return opusSamples / 48000;
  return null; // Container timestamps are not a trustworthy quota measurement.
}

/** Split Matroska Xiph, fixed-size and EBML laces into individual packets. */
function blockPackets(b: Uint8Array, mode: number): Uint8Array[] | null {
  if (!mode) return b.length ? [b] : null;
  const count = b[0] + 1;
  if (!Number.isFinite(count) || count < 2) return null;
  let at = 1;
  const sizes: number[] = [];
  if (mode === 4) {
    if ((b.length - at) % count) return null;
    sizes.push(...Array<number>(count).fill((b.length - at) / count));
  } else {
    for (let i = 0; i < count - 1; i += 1) {
      let size = 0;
      if (mode === 2) {
        let part: number;
        do { if (at >= b.length) return null; part = b[at++]; size += part; } while (part === 255);
      } else {
        const value = vint(b, at, false);
        if (!value) return null;
        at += value.length;
        size = i === 0 ? value.value : sizes[i - 1] + value.value - (2 ** (7 * value.length - 1) - 1);
      }
      if (!Number.isSafeInteger(size) || size <= 0) return null;
      sizes.push(size);
    }
    sizes.push(b.length - at - sizes.reduce((sum, size) => sum + size, 0));
  }
  const packets: Uint8Array[] = [];
  for (const size of sizes) {
    if (size <= 0 || at + size > b.length) return null;
    packets.push(b.subarray(at, at + size)); at += size;
  }
  return at === b.length ? packets : null;
}

// ---- MP4 / M4A: number of AAC frames (sample table and fragments) ----------------
const MP4_CONTAINERS = new Set(["moov", "trak", "mdia", "minf", "stbl", "moof", "traf"]);

function mp4Seconds(b: Uint8Array): number | null {
  let samples = 0;
  let sampleRate = 0;
  let codec = "";
  let timescale = 0;
  let tableDuration = 0;
  const walk = (start: number, end: number) => {
    let at = start;
    while (at + 8 <= end) {
      let size = u32be(b, at);
      const type = text(b, at + 4, 4);
      let header = 8;
      if (size === 1) { size = u64be(b, at + 8); header = 16; }
      else if (size === 0) size = end - at;
      if (size < header || at + size > end) break;
      const body = at + header;
      if (MP4_CONTAINERS.has(type)) walk(body, at + size);
      else if (type === "mdhd") timescale = b[body] === 1 ? u32be(b, body + 20) : u32be(b, body + 12);
      else if (type === "stsd" && body + 16 <= at + size) {
        // The first sample entry: its format and, for audio, its sample rate (16.16).
        const entry = body + 8;
        codec = text(b, entry + 4, 4);
        if (entry + 36 <= at + size) sampleRate = u16be(b, entry + 32);
      } else if (type === "stsz") samples += u32be(b, body + 8);
      else if (type === "stts") {
        const count = u32be(b, body + 4);
        for (let i = 0; i < count && body + 16 + i * 8 <= at + size; i += 1) tableDuration += u32be(b, body + 8 + i * 8) * u32be(b, body + 12 + i * 8);
      } else if (type === "trun") samples += u32be(b, body + 4);
      at += size;
    }
  };
  walk(0, b.length);
  // AAC: 1024 samples per frame at the sample rate of the stream.
  if (codec === "mp4a" && samples && sampleRate) return (samples * 1024) / sampleRate;
  return timescale && tableDuration ? tableDuration / timescale : null;
}

// ---- MP3 frames and ADTS (raw AAC) frames ----------------------------------------
function id3Size(b: Uint8Array) {
  if (text(b, 0, 3) !== "ID3" || b.length < 10) return 0;
  const size = ((b[6] & 0x7f) << 21) | ((b[7] & 0x7f) << 14) | ((b[8] & 0x7f) << 7) | (b[9] & 0x7f);
  return 10 + size + (b[5] & 0x10 ? 10 : 0);
}

const MP3_BITRATES: Record<string, number[]> = {
  "1-1": [0, 32, 64, 96, 128, 160, 192, 224, 256, 288, 320, 352, 384, 416, 448],
  "1-2": [0, 32, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320, 384],
  "1-3": [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320],
  "2-1": [0, 32, 48, 56, 64, 80, 96, 112, 128, 144, 160, 176, 192, 224, 256],
  "2-2": [0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160],
};
const MP3_RATES: Record<number, number[]> = { 3: [44100, 48000, 32000], 2: [22050, 24000, 16000], 0: [11025, 12000, 8000] };

/** Walks MPEG audio frames, skipping bytes that are not a frame (as decoders do). */
function mpegSeconds(b: Uint8Array, start: number): number | null {
  let at = start;
  let seconds = 0;
  let frames = 0;
  while (at + 4 <= b.length) {
    if (b[at] !== 0xff || (b[at + 1] & 0xe0) !== 0xe0) { at += 1; continue; }
    const version = (b[at + 1] >> 3) & 3; // 3: MPEG-1, 2: MPEG-2, 0: MPEG-2.5
    const layer = 4 - ((b[at + 1] >> 1) & 3); // 1, 2 or 3
    const bitrateIndex = b[at + 2] >> 4;
    const rateIndex = (b[at + 2] >> 2) & 3;
    const padding = (b[at + 2] >> 1) & 1;
    if (version === 1 || layer === 4 || bitrateIndex === 0 || bitrateIndex === 15 || rateIndex === 3) { at += 1; continue; }
    const table = version === 3 ? `1-${layer}` : layer === 1 ? "2-1" : "2-2";
    const bitrate = MP3_BITRATES[table][bitrateIndex] * 1000;
    const rate = MP3_RATES[version][rateIndex];
    const perFrame = layer === 1 ? 384 : layer === 3 && version !== 3 ? 576 : 1152;
    const length = layer === 1 ? (Math.floor((12 * bitrate) / rate) + padding) * 4 : Math.floor(((perFrame / 8) * bitrate) / rate) + padding;
    if (length < 4) { at += 1; continue; }
    seconds += perFrame / rate;
    frames += 1;
    at += length;
  }
  return frames ? seconds : null;
}

const ADTS_RATES = [96000, 88200, 64000, 48000, 44100, 32000, 24000, 22050, 16000, 12000, 11025, 8000, 7350];

function adtsSeconds(b: Uint8Array, start: number): number | null {
  let at = start;
  let seconds = 0;
  let frames = 0;
  while (at + 7 <= b.length) {
    if (b[at] !== 0xff || (b[at + 1] & 0xf6) !== 0xf0) { at += 1; continue; }
    const rate = ADTS_RATES[(b[at + 2] >> 2) & 0x0f];
    const length = ((b[at + 3] & 0x03) << 11) | (b[at + 4] << 3) | (b[at + 5] >> 5);
    const blocks = (b[at + 6] & 0x03) + 1;
    if (!rate || length < 7) { at += 1; continue; }
    seconds += (blocks * 1024) / rate;
    frames += 1;
    at += length;
  }
  return frames ? seconds : null;
}
