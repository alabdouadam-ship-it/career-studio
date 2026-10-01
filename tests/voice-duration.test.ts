import { test } from "node:test";
import assert from "node:assert/strict";
import { audioSeconds, billedSeconds } from "../lib/voice/duration.ts";

// Minimal containers built byte by byte, with the same layout browsers and apps produce.
const bytes = (...parts: Array<number[] | Uint8Array | string>) => {
  const arrays = parts.map((part) => typeof part === "string" ? new TextEncoder().encode(part) : Uint8Array.from(part));
  const out = new Uint8Array(arrays.reduce((sum, part) => sum + part.length, 0));
  let at = 0;
  for (const part of arrays) { out.set(part, at); at += part.length; }
  return out;
};
const le = (value: number, size: number) => Array.from({ length: size }, (_, i) => Math.floor(value / 256 ** i) % 256);
const be = (value: number, size: number) => le(value, size).reverse();
const near = (actual: number | null, expected: number) => assert.ok(actual !== null && Math.abs(actual - expected) < 0.01, `${actual} ≈ ${expected}`);

function wav(seconds: number, rate = 16000) {
  const data = new Uint8Array(seconds * rate * 2);
  return bytes("RIFF", le(36 + data.length, 4), "WAVE", "fmt ", le(16, 4), le(1, 2), le(1, 2), le(rate, 4), le(rate * 2, 4), le(2, 2), le(16, 2), "data", le(data.length, 4), data);
}

// Opus packet of 20 ms (CELT, one frame): table-of-contents byte 0xf8.
const opusPacket = () => bytes([0xf8], new Uint8Array(40));

function oggPage(serial: number, sequence: number, granule: number, packets: Uint8Array[]) {
  return bytes("OggS", [0, 0], le(granule, 8), le(serial, 4), le(sequence, 4), le(0, 4), [packets.length], packets.map((packet) => packet.length), ...packets);
}
function oggOpus(packets: number, fakeGranule?: number) {
  const head = bytes("OpusHead", [1, 1], le(312, 2), le(48000, 4), [0, 0, 0]);
  const tags = bytes("OpusTags", le(0, 4), le(0, 4));
  const audio = Array.from({ length: packets }, opusPacket);
  const pages = [oggPage(7, 0, 0, [head]), oggPage(7, 1, 0, [tags])];
  for (let i = 0; i < audio.length; i += 50) pages.push(oggPage(7, pages.length, fakeGranule ?? (i + 50) * 960, audio.slice(i, i + 50)));
  return bytes(...pages);
}

const ebml = (id: number[], data: Uint8Array | number[] | string, unknownSize = false) => {
  const body = typeof data === "string" ? new TextEncoder().encode(data) : Uint8Array.from(data);
  const size = unknownSize ? [0x01, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff] : body.length < 127 ? [0x80 | body.length] : [0x01, ...be(body.length, 7)];
  return bytes(id, size, body);
};
function webmOpus(blocks: number, timecode: (index: number) => number, lace = 0) {
  const header = ebml([0x1a, 0x45, 0xdf, 0xa3], ebml([0x42, 0x82], "webm"));
  const info = ebml([0x15, 0x49, 0xa9, 0x66], ebml([0x2a, 0xd7, 0xb1], [0x0f, 0x42, 0x40]));
  const tracks = ebml([0x16, 0x54, 0xae, 0x6b], ebml([0xae], bytes(ebml([0xd7], [1]), ebml([0x83], [2]), ebml([0x86], "A_OPUS"))));
  const payload = lace ? bytes([1], lace === 2 ? [41] : lace === 6 ? [0xa9] : [], opusPacket(), opusPacket()) : opusPacket();
  const simpleBlocks = Array.from({ length: blocks }, (_, i) => ebml([0xa3], bytes([0x81], be(timecode(i), 2), [0x80 | lace], payload)));
  // Browsers write the segment and clusters with an unknown size while recording.
  const cluster = ebml([0x1f, 0x43, 0xb6, 0x75], bytes(ebml([0xe7], [0]), ...simpleBlocks), true);
  return bytes(header, ebml([0x18, 0x53, 0x80, 0x67], bytes(info, tracks, cluster), true));
}

const box = (type: string, ...data: Array<number[] | Uint8Array | string>) => { const body = bytes(...data); return bytes(be(body.length + 8, 4), type, body); };
function m4aFragments(frames: number, rate = 48000) {
  const mp4a = box("mp4a", new Uint8Array(6), le(1, 2), new Uint8Array(8), be(1, 2), be(16, 2), [0, 0, 0, 0], be(rate * 65536, 4));
  const stbl = box("stbl", box("stsd", [0, 0, 0, 0], be(1, 4), mp4a), box("stsz", [0, 0, 0, 0], be(0, 4), be(0, 4)), box("stts", [0, 0, 0, 0], be(0, 4)));
  const moov = box("moov", box("trak", box("mdia", box("mdhd", [0, 0, 0, 0], be(0, 4), be(0, 4), be(rate, 4), be(0, 4), [0, 0, 0, 0]), box("minf", stbl))));
  // Safari records fragmented MP4: the frame counts are in the fragments.
  const moof = box("moof", box("traf", box("trun", [0, 0, 0, 0], be(frames, 4))));
  return bytes(box("ftyp", "M4A ", be(0, 4)), moov, moof, box("mdat", new Uint8Array(frames * 10)));
}

function mp3(frames: number) {
  // MPEG-1 Layer III, 128 kbit/s, 44.1 kHz: 417-byte frames of 1152 samples.
  const frame = bytes([0xff, 0xfb, 0x90, 0x00], new Uint8Array(413));
  return bytes("ID3", [4, 0, 0, 0, 0, 0, 10], new Uint8Array(10), ...Array.from({ length: frames }, () => frame));
}
function adts(frames: number) {
  const length = 100;
  const frame = bytes([0xff, 0xf1, 0x4c, 0x40, (length >> 3) & 0xff, ((length & 7) << 5) | 0x1f, 0xfc], new Uint8Array(length - 7));
  return bytes(...Array.from({ length: frames }, () => frame));
}

test("durations are read from WAV, Ogg Opus, WebM Opus, MP4/AAC, MP3 and ADTS audio", () => {
  near(audioSeconds(wav(3)), 3);
  near(audioSeconds(oggOpus(500)), (500 * 960 - 312) / 48000);
  near(audioSeconds(webmOpus(250, (i) => i * 20)), 5);
  near(audioSeconds(m4aFragments(4688)), (4688 * 1024) / 48000);
  near(audioSeconds(mp3(383)), (383 * 1152) / 44100);
  near(audioSeconds(adts(470)), (470 * 1024) / 48000);
});

test("edited container timestamps do not shorten what is billed: coded frames are counted", () => {
  // Ogg granule positions and WebM block times claim almost nothing; the packets are still there.
  near(audioSeconds(oggOpus(500, 960)), (500 * 960 - 312) / 48000);
  near(audioSeconds(webmOpus(250, () => 0)), 5);
});

test("all WebM lacing modes count every packet even with zero timestamps", () => {
  for (const mode of [2, 4, 6]) {
    const audio = webmOpus(250, () => 0, mode);
    near(audioSeconds(audio), 10);
    assert.equal(billedSeconds(audio, "audio/webm", 1).seconds, 10);
  }
});

test("the billed length is never below the reported one, nor below the audio's own length", () => {
  const ten = wav(10);
  assert.equal(billedSeconds(ten, "audio/wav", 1).seconds, 10, "a browser reporting 1 second is billed the 10 real seconds");
  assert.equal(billedSeconds(ten, "audio/wav", 12).seconds, 12, "the reported length stays a minimum");
  assert.equal(billedSeconds(ten, "audio/wav", 1).measured, 10);
  // Unreadable audio is estimated from its size at the site's recording bit rate (4000 bytes per second).
  const unreadable = new Uint8Array(400000).fill(7);
  assert.deepEqual(billedSeconds(unreadable, "audio/webm", 1), { measured: null, seconds: 100 });
});

test("damaged or unknown data never throws", () => {
  for (const data of [new Uint8Array(0), bytes("RIFF"), bytes("OggS", [0, 0, 0]), Uint8Array.from([0x1a, 0x45, 0xdf, 0xa3, 0xff]), bytes([0, 0, 0, 8], "ftyp"), Uint8Array.from({ length: 5000 }, (_, i) => (i * 131) % 256)]) {
    assert.doesNotThrow(() => audioSeconds(data));
  }
  assert.equal(audioSeconds(bytes("RIFF", le(4, 4), "WAVE")), null);
});
