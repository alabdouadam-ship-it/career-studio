"use client";

import { saveVoiceRecovery, deleteVoiceRecovery, VOICE_RECOVERY_STOP, type VoiceRecoveryRecord, type VoiceRecovery } from "@/lib/voice/recovery";
import { holdRecoveryLock } from "@/lib/recovery";
import { useEffect, useRef, useState } from "react";
import { ArrowDownToLine, Check, FileAudio, LoaderCircle, Mic, RotateCcw, Square, Trash2, Upload, X } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { usePreferences } from "@/components/preferences";
import { requestAI } from "@/lib/ai/client";
import { authorizePoints, ensureVoiceBalanceAvailable, pointsFailure } from "@/lib/points/client";
import { VoicePointPrice, PointCost } from "@/components/points-wallet";
import { AiConfirmationNotice } from "@/components/ai-confirmation-notice";
import { voiceExperienceSchema, contextualTranscriptSchema, type VoiceExperience } from "@/lib/ai/schemas";
import { normalizeVoiceExperienceDates } from "@/lib/career/voice-dates";
import { parseExperienceSkills } from "@/lib/experience-skills";
import { acceptedAudioType, AUDIO_EXTENSIONS, MAX_TRANSCRIPT_LENGTH, type VoiceSettings } from "@/lib/voice/settings";

type Phase = "intro" | "recording" | "transcribing" | "audio" | "transcript" | "contextualizing" | "structuring" | "review";

/** A proposed experience, opened in the normal experience form for final review and saving. */
export type VoiceDraft = Omit<VoiceExperience, "skills"> & { skills: string[] };

/** The recording (or chosen file) being transcribed. It stays in this browser until the dialog closes. */
type AudioSource = {
  blob: Blob;
  /** Accepted audio type sent to the server, e.g. "audio/webm". */
  type: string;
  url: string;
  seconds: number;
  fileName: string;
  origin: "recording" | "file";
  /** True once its text is in the transcript. */
  transcribed: boolean;
};

// Formats in order of preference; the browser's own default is used when none is supported.
const RECORDING_TYPES = ["audio/webm;codecs=opus", "audio/ogg;codecs=opus", "audio/mp4", "audio/webm"];
const FILE_ACCEPT = "audio/*,.webm,.ogg,.oga,.m4a,.mp4,.aac,.mp3,.wav";

const clock = (seconds: number) => `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, "0")}`;
const megabytes = (bytes: number, locale: string) => bytes < 1024 * 1024
  ? Math.max(1, Math.round(bytes / 1024)).toLocaleString(locale) + (locale === "fr" ? " Ko" : " KB")
  : (bytes / 1024 / 1024).toLocaleString(locale, { maximumFractionDigits: 1 }) + (locale === "fr" ? " Mo" : " MB");

function downloadName(type: string, date = new Date()) {
  const pad = (n: number) => String(n).padStart(2, "0");
  const stamp = `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}-${pad(date.getHours())}h${pad(date.getMinutes())}`;
  return `career-studio-enregistrement-${stamp}.${AUDIO_EXTENSIONS[type] ?? "webm"}`;
}

// Duration of an audio file. Recordings from Chrome often have no duration in
// their header; seeking far ahead makes the browser compute it.
function audioDuration(blob: Blob): Promise<number | null> {
  return new Promise((resolve) => {
    const url = URL.createObjectURL(blob);
    const element = new Audio();
    let settled = false;
    const done = (value: number | null) => {
      if (settled) return;
      settled = true;
      element.removeAttribute("src");
      element.load();
      URL.revokeObjectURL(url);
      resolve(value && Number.isFinite(value) && value > 0 ? value : null);
    };
    element.preload = "metadata";
    element.onloadedmetadata = () => {
      if (Number.isFinite(element.duration)) done(element.duration);
      else element.currentTime = 1e7;
    };
    element.ondurationchange = () => { if (Number.isFinite(element.duration) && element.duration > 0) done(element.duration); };
    element.onerror = () => done(null);
    window.setTimeout(() => done(null), 8000);
    element.src = url;
  });
}

// Voice-assisted experience entry: record (or choose a saved recording, or
// type), check the transcript, let AI propose the experience, review it and
// its skills, then continue in the experience form, where nothing is saved
// until the user saves. The recording stays available in this browser, with
// Retry and Download, until the dialog is closed.
export function VoiceExperienceDialog({
  open,
  settings,
  profileSkills,
  onClose,
  onReview,
  textEntry,
  recoveryOwner = "",
  recoveryTarget,
  restored,
}: {
  recoveryOwner?: string;
  recoveryTarget?: VoiceRecovery["target"];
  restored?: VoiceRecoveryRecord;
  open: boolean;
  settings: VoiceSettings;
  profileSkills: string[];
  onClose: () => void;
  onReview?: (draft: VoiceDraft) => void;
  textEntry?: { title: string; description?: string; maxLength: number; applyLabel?: string; onApply: (text: string) => void };
}) {
  const { t, locale } = usePreferences();
  const [previousProposal, setPreviousProposal] = useState<{ context: string; language: string; id: string; regenCount: number } | null>(null);
  const [phase, setPhase] = useState<Phase>(restored?.data.proposal ? "review" : restored?.data.transcript ? "transcript" : restored?.data.audio ? "audio" : "intro");
  const [elapsed, setElapsed] = useState(0);
  const [transcript, setTranscript] = useState(restored?.data.transcript ?? "");
  const [originalTranscript, setOriginalTranscript] = useState(restored?.data.originalTranscript ?? "");
  const [error, setError] = useState("");
  const [audio, setAudio] = useState<AudioSource | null>(() => restored?.data.audio ? { ...restored.data.audio, url: URL.createObjectURL(restored.data.audio.blob) } : null);
  const [transcriptQuestions, setTranscriptQuestions] = useState<string[]>(restored?.data.questions ?? []);
  const [proposal, setProposal] = useState<VoiceExperience | null>(restored?.data.proposal ?? null);
  const [chosen, setChosen] = useState<string[]>(restored?.data.chosen ?? []);
  const [keepTranscript, setKeepTranscript] = useState(restored?.data.keepTranscript ?? false);
  const stream = useRef<MediaStream | null>(null);
  const recorder = useRef<MediaRecorder | null>(null);
  const chunks = useRef<Blob[]>([]);
  const timer = useRef<number | null>(null);
  const startedAt = useRef(0);
  const discard = useRef(false);
  const request = useRef<AbortController | null>(null);
  // Changes when the dialog is closed or reset, so a microphone granted afterwards is not used.
  const session = useRef(0);
  // True while the browser asks for the microphone: a second click does not open a second stream.
  const starting = useRef(false);
  const [startingRecording, setStartingRecording] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);
  const audioUrl = useRef<string | null>(audio?.url ?? null);
  const recoveryId = useRef(restored?.id ?? "");
  const recoverySuppressed = useRef(false);
  const checkpointAt = useRef(0);
  useEffect(() => {
    const stop = (event: Event) => {
      if ((event as CustomEvent<string>).detail !== recoveryOwner) return;
      session.current += 1;
      recoverySuppressed.current = true;
      discard.current = true;
      request.current?.abort();
      if (timer.current !== null) window.clearInterval(timer.current);
      if (recorder.current?.state === "recording") recorder.current.stop();
      stream.current?.getTracks().forEach(track => track.stop());
    };
    window.addEventListener(VOICE_RECOVERY_STOP, stop);
    return () => window.removeEventListener(VOICE_RECOVERY_STOP, stop);
  }, [recoveryOwner]);
  const latestRecovery = useRef<VoiceRecovery>({ transcript, originalTranscript, questions: transcriptQuestions, proposal, chosen, keepTranscript, target: recoveryTarget ?? restored?.data.target, audio });
  const [localRecoveryError, setLocalRecoveryError] = useState(false);
  // Held while this window keeps the recovery copy, so other tabs do not offer it as interrupted.
  const recoveryLock = useRef<(() => void) | null>(null);
  useEffect(() => {
    const lock = recoveryLock;
    return () => { lock.current?.(); lock.current = null; };
  }, []);
  function checkpoint(value: VoiceRecovery) {
    if (!recoveryOwner || recoverySuppressed.current) return;
    if (!recoveryId.current) recoveryId.current = crypto.randomUUID();
    if (!recoveryLock.current) recoveryLock.current = holdRecoveryLock(recoveryId.current);
    void saveVoiceRecovery({ id: recoveryId.current, owner: recoveryOwner, kind: "voice", updatedAt: Date.now(), data: value }).then(() => setLocalRecoveryError(false)).catch(() => setLocalRecoveryError(true));
  }
  useEffect(() => { if (open) recoverySuppressed.current = false; }, [open]);
  useEffect(() => {
    const value = { transcript, originalTranscript, questions: transcriptQuestions, proposal, chosen, keepTranscript, target: recoveryTarget ?? restored?.data.target, audio: audio ? { blob: audio.blob, type: audio.type, seconds: audio.seconds, fileName: audio.fileName, origin: audio.origin, transcribed: audio.transcribed } : null };
    latestRecovery.current = value;
    if (open && (audio || transcript || proposal)) checkpoint(value);
    // The checkpoint reads stable refs; content and open state drive persistence.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, audio, transcript, originalTranscript, transcriptQuestions, proposal, chosen, keepTranscript, recoveryTarget, restored]);

  const canRecord = settings.enabled && typeof window !== "undefined" && Boolean(navigator.mediaDevices?.getUserMedia) && typeof MediaRecorder !== "undefined";
  const known = new Map(profileSkills.map((name) => [name.toLocaleLowerCase(), name]));
  const unsavedAudio = Boolean(audio && !audio.transcribed);

  function releaseMicrophone() {
    if (timer.current !== null) window.clearInterval(timer.current);
    timer.current = null;
    stream.current?.getTracks().forEach((track) => track.stop());
    stream.current = null;
  }

  function replaceAudio(next: AudioSource | null) {
    if (audioUrl.current) URL.revokeObjectURL(audioUrl.current);
    audioUrl.current = next?.url ?? null;
    setAudio(next);
  }

  // Stops everything and forgets the recording and the transcript.
  function reset() {
    session.current += 1;
    recoverySuppressed.current = true;
    if (recoveryId.current) void deleteVoiceRecovery(recoveryId.current).catch(() => setLocalRecoveryError(true));
    recoveryId.current = "";
    recoveryLock.current?.();
    recoveryLock.current = null;
    discard.current = true;
    if (recorder.current?.state === "recording") recorder.current.stop();
    recorder.current = null;
    releaseMicrophone();
    request.current?.abort();
    request.current = null;
    chunks.current = [];
    replaceAudio(null);
    setPhase("intro");
    setElapsed(0);
    setTranscript("");
    setOriginalTranscript("");
    setError("");
    setProposal(null);
    setChosen([]);
    setKeepTranscript(false);
  }

  useEffect(() => {
    if (!open) return;
    return () => {
      // Closing the dialog (or leaving the page) releases the microphone and drops the audio.
      session.current += 1;
      discard.current = true;
      if (recorder.current?.state === "recording") recorder.current.stop();
      if (timer.current !== null) window.clearInterval(timer.current);
      stream.current?.getTracks().forEach((track) => track.stop());
      request.current?.abort();
      chunks.current = [];
      // The recording's address is released by reset() when the dialog is closed or finished,
      // not here: a remount (React strict mode, or a restored recording) must keep it playable.
    };
  }, [open]);

  // Leaving also loses the transcript and its unsaved correction proposal.
  useEffect(() => {
    if (!open || !(phase === "recording" || unsavedAudio || transcript.trim())) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [open, phase, unsavedAudio, transcript]);

  /** Asks before a new recording or file replaces one that was never transcribed. */
  function mayReplaceAudio() {
    return !unsavedAudio || window.confirm(t("Replace the current recording? It has not been transcribed. Download it first if you want to keep it."));
  }

  async function startRecording() {
    if (starting.current || recorder.current?.state === "recording") return;
    if (!mayReplaceAudio()) return;
    setError("");
    const current = session.current;
    starting.current = true;
    setStartingRecording(true);
    try {
      await ensureVoiceBalanceAvailable(locale, 60);
      if (current !== session.current) return;
      const media = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
      // The dialog was closed (or reset) while the browser asked for the microphone:
      // release it at once, nothing is recorded or sent.
      if (current !== session.current) {
        media.getTracks().forEach((track) => track.stop());
        return;
      }
      stream.current = media;
      const mimeType = RECORDING_TYPES.find((type) => MediaRecorder.isTypeSupported(type));
      // A low bit rate keeps a long description small; speech stays intelligible.
      const next = new MediaRecorder(media, { ...(mimeType ? { mimeType } : {}), audioBitsPerSecond: 32000 });
      chunks.current = [];
      discard.current = false;
      next.ondataavailable = (event) => {
        if (event.data.size) chunks.current.push(event.data);
        if (!discard.current && performance.now() - checkpointAt.current >= 5000) {
          checkpointAt.current = performance.now();
          const type = acceptedAudioType(next.mimeType) ?? "audio/webm";
          checkpoint({ ...latestRecovery.current, audio: { blob: new Blob(chunks.current, { type: next.mimeType || type }), type, seconds: Math.max(1, (performance.now()-startedAt.current)/1000), fileName: downloadName(type), origin: "recording", transcribed: false } });
        }
      };
      next.onstop = () => {
        releaseMicrophone();
        const seconds = (performance.now() - startedAt.current) / 1000;
        const parts = chunks.current;
        chunks.current = [];
        if (discard.current || !parts.length) return;
        const blob = new Blob(parts, { type: next.mimeType || mimeType || "audio/webm" });
        const type = acceptedAudioType(blob.type) ?? "audio/webm";
        const source: AudioSource = { blob, type, url: URL.createObjectURL(blob), seconds: Math.max(1, seconds), fileName: downloadName(type), origin: "recording", transcribed: false };
        replaceAudio(source);
        void transcribe(source);
      };
      recorder.current = next;
      next.start(1000);
      startedAt.current = performance.now();
      setElapsed(0);
      setPhase("recording");
      timer.current = window.setInterval(() => {
        const seconds = (performance.now() - startedAt.current) / 1000;
        setElapsed(seconds);
        // The server's limit: the recording stops by itself and is transcribed.
        if (seconds >= settings.maxSeconds) stopRecording();
      }, 250);
    } catch (reason) {
      releaseMicrophone();
      if (current !== session.current) return;
      const name = reason instanceof DOMException ? reason.name : "";
      setError(
        name === "NotAllowedError" || name === "SecurityError"
          ? t("Microphone access was refused. Allow it in your browser settings, or type your description instead.")
          : name === "NotFoundError"
            ? t("No microphone was found. You can type your description instead.")
            : reason instanceof Error && reason.message
              ? reason.message
              : t("Recording could not start. You can type your description instead."),
      );
      setPhase(audio ? "audio" : transcript.trim() ? "transcript" : "intro");
    } finally {
      starting.current = false;
      setStartingRecording(false);
    }
  }

  function stopRecording() {
    if (recorder.current?.state === "recording") recorder.current.stop();
  }

  function cancelRecording() {
    discard.current = true;
    if (recorder.current?.state === "recording") recorder.current.stop();
    releaseMicrophone();
    setPhase(audio && !audio.transcribed ? "audio" : transcript.trim() ? "transcript" : "intro");
  }

  // A recording downloaded earlier (or any audio file) as the source.
  async function chooseFile(file: File | undefined) {
    if (fileInput.current) fileInput.current.value = "";
    if (!file) return;
    setError("");
    const type = acceptedAudioType(file.type, file.name);
    if (!type) {
      setError(t("This file is not an accepted audio format (WebM, Ogg, M4A, MP3, WAV)."));
      return;
    }
    if (file.size > settings.maxBytes) {
      setError(t("This file is too large: ") + megabytes(file.size, locale) + " (" + t("max. ") + megabytes(settings.maxBytes, locale) + ")");
      return;
    }
    // When the length cannot be read, it is estimated from the size at the recording bit rate.
    const measured = await audioDuration(file);
    const seconds = measured ?? Math.min(settings.maxSeconds, Math.max(1, file.size / 4000));
    if (seconds > settings.maxSeconds + 2) {
      setError(t("This file is longer than the limit: ") + clock(seconds) + " / " + clock(settings.maxSeconds));
      return;
    }
    if (!mayReplaceAudio()) return;
    try {
      await ensureVoiceBalanceAvailable(locale, seconds);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : t("The recording could not be transcribed. Please try again."));
      return;
    }
    const source: AudioSource = { blob: file, type, url: URL.createObjectURL(file), seconds, fileName: file.name, origin: "file", transcribed: false };
    replaceAudio(source);
    await transcribe(source);
  }

  async function transcribe(source: AudioSource) {
    setError("");
    setPhase("transcribing");
    const controller = new AbortController();
    request.current = controller;
    try {
      const bytes = await source.blob.arrayBuffer();
      const digest = await crypto.subtle.digest("SHA-256", bytes);
      const fingerprint = Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2,"0")).join("") + locale;
      const billing = await authorizePoints("transcribe", fingerprint, locale, controller.signal, { durationSeconds: source.seconds });
      const response = await fetch("/api/transcribe", {
        method: "POST",
        body: source.blob,
        headers: { "Content-Type": source.type, "X-Recording-Seconds": String(Math.max(1, Math.ceil(source.seconds))), "X-Language": locale, ...billing.headers },
        signal: controller.signal,
      });
      const result = await response.json().catch(() => null);
      if (!response.ok || typeof result?.data?.text !== "string") {
        if (result?.error?.code?.startsWith("points_")) {
          if (["points_price_changed","points_result_deleted"].includes(result.error.code)) billing.complete();
          throw pointsFailure(result.error.code, locale);
        }
        const message = t(result?.error?.message || "The recording could not be transcribed. Please try again.");
        throw new Error(result?.error?.detail ? `${message} (${result.error.detail})` : message);
      }
      billing.complete();
      // Another recording adds to the transcript instead of replacing it.
      const combined = [transcript.trim(), result.data.text].filter(Boolean).join("\n").slice(0, MAX_TRANSCRIPT_LENGTH);
      setTranscript(combined);
      setOriginalTranscript((current) => [current.trim(), result.data.originalText ?? result.data.text].filter(Boolean).join("\n").slice(0, MAX_TRANSCRIPT_LENGTH));
      setAudio((current) => (current && current.url === source.url ? { ...current, transcribed: true } : current));
      if (textEntry || result.data.contextualized) {
        setPhase("transcript");
        if (Array.isArray(result.data.questions)) setTranscriptQuestions(current=>[...current,...result.data.questions.filter((value: unknown): value is string=>typeof value === "string")]);
        if (result.data.contextFailed) setError(locale === "fr" ? "Transcription sauvegardée. La contextualisation a échoué ; vous pouvez modifier le texte avant de continuer." : "Transcript saved. Contextualization failed; you can edit the text before continuing.");
      }
      else await contextualize(combined);
    } catch (reason) {
      if (controller.signal.aborted) return;
      setError(reason instanceof Error && reason.message !== "Failed to fetch"
        ? reason.message
        : t("The server could not be reached. Your recording is kept: try again."));
      // The recording stays here: retry it, download it, or come back later with the file.
      setPhase("audio");
    } finally {
      if (request.current === controller) request.current = null;
    }
  }

  function cancelTranscription() {
    request.current?.abort();
    request.current = null;
    setPhase(audio && !audio.transcribed ? "audio" : transcript.trim() ? "transcript" : "intro");
  }

  function deleteAudio() {
    if (!audio?.transcribed && !window.confirm(t("Delete this recording? It has not been transcribed."))) return;
    replaceAudio(null);
    setError("");
    setPhase(transcript.trim() ? "transcript" : "intro");
  }

  async function contextualize(source = transcript) {
    if (!source.trim()) return;
    if (!originalTranscript) setOriginalTranscript(source);
    setError("");
    setTranscriptQuestions([]);
    setPhase("contextualizing");
    const controller = new AbortController();
    request.current = controller;
    try {
      const result = await requestAI({ task: "contextualize_transcript", context: JSON.stringify({ transcript: source, profileSkills }), language: locale }, controller.signal);
      if (controller.signal.aborted) return;
      const contextual = contextualTranscriptSchema.parse(JSON.parse(result.text));
      setTranscript(contextual.text);
      setTranscriptQuestions(contextual.uncertainties.map((item) => item.question));
    } catch (reason) {
      if (controller.signal.aborted) return;
      setError(t("Context correction failed. Your text is kept and can be edited before continuing.") + " " + (reason instanceof Error ? t(reason.message) : ""));
    } finally {
      if (!controller.signal.aborted) setPhase("transcript");
      if (request.current === controller) request.current = null;
    }
  }

  async function propose() {
    if (!transcript.trim() || request.current) return;
    const controller=new AbortController();
    request.current=controller;
    setError("");
    setPhase("structuring");
    try {
      const context = JSON.stringify({ transcript: transcript.trim(), profileSkills });
      const previous = previousProposal;
      const isRegen = Boolean(previous && previous.context === context && previous.language === locale);
      const result = await requestAI(
        {
          task: "structure_experience",
          context,
          language: locale,
        },
        controller.signal,
        locale,
        isRegen ? previous!.id : undefined,
        isRegen ? { regenerationCount: previous!.regenCount } : undefined,
      );
      if (result.operationId) {
        setPreviousProposal({
          context,
          language: locale,
          id: result.operationId,
          regenCount: isRegen ? previous!.regenCount + 1 : 0,
        });
      }
      if(controller.signal.aborted)return;
      const parsed = voiceExperienceSchema.parse(JSON.parse(result.text));
      const next = normalizeVoiceExperienceDates(parsed, transcript.trim(), locale);
      if (![next.role, next.company, next.description, ...next.skills].some((value) => value.trim())) {
        throw new Error("No experience details were found in this description. Add more detail and try again.");
      }
      // Skills already in the profile keep the profile's spelling.
      const skills = parseExperienceSkills(next.skills.map((name) => known.get(name.toLocaleLowerCase()) ?? name));
      setProposal({ ...next, skills });
      setChosen(skills);
      setPhase("review");
    } catch (reason) {
      if(controller.signal.aborted)return;
      setError(t(reason instanceof Error && !(reason instanceof SyntaxError) ? reason.message : "AI returned an unusable response. Please try again."));
      setPhase("transcript");
    } finally { if(request.current===controller)request.current=null; }
  }

  function continueToForm() {
    if (!proposal) return;
    const notes = [proposal.notes.trim(), keepTranscript ? t("Spoken description:") + "\n" + transcript.trim() : ""].filter(Boolean).join("\n\n");
    onReview?.({ ...proposal, skills: chosen, notes: notes.slice(0, 10000) });
    reset();
  }

  function requestClose() {
    const busy = phase === "recording" || phase === "transcribing" || phase === "structuring" || phase === "contextualizing";
    const question = unsavedAudio
      ? t("Close and delete the recording? It has not been transcribed. Download it first if you want to keep it.")
      : t("Discard this voice entry?");
    if ((busy || unsavedAudio || transcript.trim()) && !window.confirm(question)) return;
    reset();
    onClose();
  }

  const remaining = settings.maxSeconds - elapsed;
  const busy = phase === "recording" || phase === "transcribing" || phase === "structuring" || phase === "contextualizing";
  const field = (label: string, value: string) => (
    <div className="voice-field">
      <dt>{t(label)}</dt>
      <dd dir="auto">{value.trim() || <span className="voice-missing">{t("Not mentioned")}</span>}</dd>
    </div>
  );
  const sourceButtons = (
    <>
      {settings.enabled && (
        <button className="button button-primary" disabled={!canRecord || busy || startingRecording} onClick={() => void startRecording()} type="button">
          <Mic size={16} /> {t(phase === "transcript" && transcript.trim() ? "Record more" : audio ? "New recording" : "Start recording")}<PointCost action="transcribe" pending={busy} />
        </button>
      )}
      {settings.enabled && (
        <button className="button button-outline" disabled={busy} onClick={() => fileInput.current?.click()} type="button">
          <Upload size={16} /> {t("Use a saved recording")}<PointCost action="transcribe" pending={busy} />
        </button>
      )}
    </>
  );

  return (
    <Dialog open={open} onOpenChange={(next) => { if (!next) requestClose(); }}>
      <DialogContent className="record-dialog voice-dialog" closeLabel={t("Close")}>
        <DialogHeader>
          <DialogTitle>{t(textEntry?.title ?? "Describe an experience out loud")}</DialogTitle>
          <DialogDescription>{textEntry?.description ?? t(textEntry ? "Review the transcript before adding it to your vision. Your existing text will be kept." : "Nothing is added to your profile until you review and save the experience.")}</DialogDescription>
        </DialogHeader>
        <VoicePointPrice experience={!textEntry} />

        <p className="visually-hidden" role="status" aria-atomic="true">{t(({
          recording:remaining<=30?"The recording stops by itself at the limit.":"Recording…",
          transcribing:"Transcribing…",contextualizing:"Correcting terms and organizing your words…",
          structuring:"Organizing with AI…",review:"The proposal is ready to review.",
        } as Partial<Record<Phase,string>>)[phase]??"")}</p>
        <input accept={FILE_ACCEPT} className="visually-hidden" onChange={(event) => void chooseFile(event.target.files?.[0])} ref={fileInput} tabIndex={-1} type="file" aria-hidden="true" />

        {(phase === "intro" || phase === "recording" || phase === "transcribing" || phase === "audio") && (
          <div className="voice-privacy" role="note">
            {settings.enabled ? (
              <p>
                {t("Your recording is sent to Career Studio’s server, then to ")}<strong>{settings.provider}</strong>
                {t(" to turn it into text. The recording is not stored on Career Studio’s server. The provider’s own data policy applies.")}
              </p>
            ) : (
              <p>{t("Voice recording is not set up on this site. You can type your description instead.")}</p>
            )}
            {!textEntry && <p>{t("The text is then organized into an experience by the site’s AI service. Speak about one job: title, employer, dates, what you did, and the tools you used.")}</p>}
            {settings.enabled && <p>{t(recoveryOwner
              ? "A draft of the audio and text is kept in this browser for up to seven days so you can recover it after an interruption. Closing this dialog deletes this local draft. Download the audio before closing if you want to keep it."
              : "The audio stays in this dialog for retrying transcription. Closing the dialog deletes it. Download it first if you want to use it later.")}</p>}
          </div>
        )}

        {localRecoveryError && <p className="form-error" role="alert">{t("Local recovery is unavailable. Keep this page open and download your recording.")}</p>}
        {error && <p className="form-error" role="alert">{error}</p>}

        {phase === "intro" && (
          <div className="voice-actions">
            {sourceButtons}
            <button className="button button-outline" onClick={() => setPhase("transcript")} type="button">{t("Type instead")}</button>
            {settings.enabled && !canRecord && <small className="field-help">{t("This browser cannot record audio on this page. You can type your description instead.")}</small>}
            {settings.enabled && <small className="field-help">{t("Longest recording: ") + clock(settings.maxSeconds)}</small>}
          </div>
        )}

        {phase === "recording" && (
          <div className="voice-recording">
            <div className="voice-recording-status">
              <span aria-hidden="true" className="voice-dot" />
              <strong>{t("Recording…")}</strong>
            </div>
            <span className="voice-clock" role="timer" aria-label={t("Recording time")}>
              {clock(elapsed)} / {clock(settings.maxSeconds)}
            </span>
            {remaining <= 30 && <small className="field-help">{t("The recording stops by itself at the limit.")}</small>}
            <div className="voice-actions">
              <button className="button button-primary" onClick={stopRecording} type="button"><Square size={14} /> {t("Stop and transcribe")}<PointCost action="transcribe" /></button>
              <button className="button button-quiet" onClick={cancelRecording} type="button"><X size={15} /> {t("Cancel recording")}</button>
            </div>
          </div>
        )}

        {phase === "transcribing" && (
          <div className="voice-actions">
            <LoaderCircle className="spin" size={17} /> <span>{t("Transcribing…")}</span>
            <button className="button button-quiet small-button" onClick={cancelTranscription} type="button">{t("Cancel")}</button>
          </div>
        )}

        {audio && phase !== "recording" && phase !== "review" && (
          <section className={"voice-audio" + (audio.transcribed ? "" : " pending")} aria-label={t("Your recording")}>
            <div className="voice-audio-heading">
              <FileAudio size={17} aria-hidden="true" />
              <span>
                <strong>{t(audio.origin === "file" ? "Chosen file" : "Your recording")}</strong>
                <small>{[audio.fileName, clock(audio.seconds), megabytes(audio.blob.size, locale), t(audio.transcribed ? "Transcribed" : "Not transcribed yet")].join(" · ")}</small>
              </span>
            </div>
            <audio controls preload="metadata" src={audio.url}>
              <track kind="captions" />
            </audio>
            <div className="voice-actions">
              {!audio.transcribed && (
                <button className="button button-primary small-button" disabled={busy} onClick={() => void transcribe(audio)} type="button">
                  <RotateCcw size={14} /> {t("Retry transcription")}<PointCost action="transcribe" durationSeconds={audio.seconds} />
                </button>
              )}
              <a className="button button-outline small-button" download={audio.fileName} href={audio.url}>
                <ArrowDownToLine size={14} /> {t("Download the recording")}
              </a>
              <button className="button button-quiet small-button" disabled={busy} onClick={deleteAudio} type="button">
                <Trash2 size={14} /> {t("Delete")}
              </button>
            </div>
          </section>
        )}

        {phase === "audio" && (
          <div className="voice-actions">
            {sourceButtons}
            <button className="button button-outline" onClick={() => setPhase("transcript")} type="button">{t("Type instead")}</button>
          </div>
        )}

        {(phase === "transcript" || phase === "structuring" || phase === "contextualizing") && (
          <div className="voice-transcript">
            <label className="form-field">
              <span className="field-label">{t("Your description")}</span>
              <textarea
                autoFocus
                dir="auto"
                disabled={busy}
                maxLength={MAX_TRANSCRIPT_LENGTH}
                onChange={(event) => setTranscript(event.target.value)}
                placeholder={t(textEntry ? "Describe what to emphasize, the tone, and the length you want." : "e.g. From March 2021 to today I have been a developer at Acme in Lyon. I build APIs with Node.js…")}
                rows={8}
                value={transcript}
              />
              <small className="field-help">{t("Review or edit your description before continuing.")}</small>
            </label>
            {originalTranscript && <details>
              <summary>{t("Original transcription")}</summary>
              <p className="voice-original" dir="auto">{originalTranscript}</p>
              <button className="button button-outline small-button" disabled={busy} onClick={() => setTranscript(originalTranscript)} type="button">{t("Use this text instead")}</button>
            </details>}
            <AiConfirmationNotice points={transcriptQuestions} />
            {phase === "structuring" && <button className="button button-quiet" onClick={cancelTranscription} type="button">{t("Cancel")}</button>}
            {phase === "contextualizing" && <div><p>{t("Correcting terms and organizing your words…")}</p><button className="button button-quiet" onClick={cancelTranscription} type="button">{t("Cancel")}</button></div>}
            <div className="voice-actions">
              {textEntry ? <button className="button button-primary" disabled={!transcript.trim() || busy || transcript.trim().length > textEntry.maxLength} onClick={() => { textEntry.onApply(transcript.trim()); reset(); onClose(); }} type="button"><Check size={16}/>{textEntry.applyLabel ?? t("Add to my vision")}</button> : <button className="button button-primary" disabled={!transcript.trim() || busy} onClick={() => void propose()} type="button">
                {phase === "structuring" ? <LoaderCircle className="spin" size={16} /> : <Check size={16} />}
                {phase === "structuring" ? t("Organizing with AI…") : t("Propose the experience")}
                {(() => {
                  const isRegen = Boolean(
                    previousProposal &&
                      previousProposal.context === JSON.stringify({ transcript: transcript.trim(), profileSkills }) &&
                      previousProposal.language === locale,
                  );
                  return (
                    <PointCost
                      action={isRegen ? "regenerate_experience" : "structure_experience"}
                      regenerationCount={isRegen ? previousProposal!.regenCount : undefined}
                      hideWhenFree
                      pending={phase === "structuring"}
                    />
                  );
                })()}
              </button>}
              {sourceButtons}
            </div>
            {textEntry && <p className={transcript.trim().length > textEntry.maxLength ? "form-error" : "field-help"} role="status">{transcript.trim().length} / {textEntry.maxLength} {t("characters")}{transcript.trim().length > textEntry.maxLength && <> — {t("Shorten the transcript to fit your vision. Nothing has been removed.")}</>}</p>}
          </div>
        )}

        {phase === "review" && proposal && (
          <div className="voice-review">
            <AiConfirmationNotice points={proposal.confirmations} />
            <p className="field-help">{t("Check what AI understood. You can change every field in the next step.")}</p>
            <dl className="voice-fields">
              {field("Job title", proposal.role)}
              {field("Company", proposal.company)}
              {field("Location", proposal.location)}
              {field("From", proposal.startDate)}
              {field("To", proposal.current ? t("Present") : proposal.endDate)}
              {field("What you did", proposal.description)}
              {proposal.notes.trim() && field("Notes", proposal.notes)}
            </dl>
            <fieldset className="voice-skills">
              <legend>{t("Skills used in this experience")}</legend>
              {proposal.skills.length === 0 && <p className="field-help">{t("No skills were mentioned.")}</p>}
              {proposal.skills.map((name) => {
                const inProfile = known.has(name.toLocaleLowerCase());
                return (
                  <label className="check-row" key={name}>
                    <input
                      checked={chosen.includes(name)}
                      onChange={(event) => setChosen((current) => (event.target.checked ? [...current, name] : current.filter((item) => item !== name)))}
                      type="checkbox"
                    />
                    <span dir="auto">
                      {name}
                      <small>{t(inProfile ? "Already in your profile" : "New: added to your profile when you save")}</small>
                    </span>
                  </label>
                );
              })}
            </fieldset>
            <label className="check-row">
              <input checked={keepTranscript} onChange={(event) => setKeepTranscript(event.target.checked)} type="checkbox" />
              <span>{t("Add the description I gave to this experience’s notes")}</span>
            </label>
          </div>
        )}

        <DialogFooter className="form-actions">
          {phase === "review" ? (
            <>
              <button className="button button-quiet" onClick={() => setPhase("transcript")} type="button"><RotateCcw size={15} /> {t("Back to the description")}</button>
              <button className="button button-primary" onClick={continueToForm} type="button">{t("Review in the form")}</button>
            </>
          ) : (
            <button className="button button-quiet" onClick={requestClose} type="button">{t("Close")}</button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
