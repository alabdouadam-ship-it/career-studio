export type QuickExportRequest = {
  id: string;
  format: "pdf" | "word";
  doc: "cv" | "letter";
};

export type QuickWordRequest = {
  id: string;
  doc: "cv" | "letter";
};

export type QuickExportReadyContext = {
  view: string;
  step: string;
  applicationId: string;
  outputTab: string;
  switching: boolean;
};

export type QuickWordReadyContext = {
  step: string;
  applicationId: string;
  outputTab: string;
  wordBusy: boolean;
  busy: boolean;
};

export type QuickExportController = {
  request: (req: QuickExportRequest) => void;
  onOpenFinished: (ok: boolean) => void;
  cancel: () => void;
  onDirectNavigate: () => void;
  consumeWhenReady: (ctx: QuickExportReadyContext) => QuickExportRequest | null;
  consumeWordWhenReady: (ctx: QuickWordReadyContext) => QuickWordRequest | null;
  peek: () => { pending: QuickExportRequest | null; pendingWord: QuickWordRequest | null };
};

/**
 * Pure stateful controller for quick PDF/Word exports triggered from `Mes documents`.
 * Guarantees that cancelling, pressing Escape, failing to open a dossier, or navigating
 * directly to another application clears all pending export slots so zero stale downloads
 * can carry over to another dossier.
 */
export function createQuickExportController(): QuickExportController {
  let pending: QuickExportRequest | null = null;
  let pendingWord: QuickWordRequest | null = null;

  const clear = () => {
    pending = null;
    pendingWord = null;
  };

  return {
    request(req) {
      pending = { ...req };
      pendingWord = null;
    },
    onOpenFinished(ok) {
      if (!ok) clear();
    },
    cancel() {
      clear();
    },
    onDirectNavigate() {
      clear();
    },
    consumeWhenReady(ctx) {
      if (!pending) return null;
      if (
        ctx.view !== "create" ||
        ctx.step !== "review" ||
        ctx.applicationId !== pending.id ||
        ctx.outputTab !== pending.doc ||
        ctx.switching
      ) {
        return null;
      }
      const ready = pending;
      pending = null;
      if (ready.format === "word") {
        pendingWord = { id: ready.id, doc: ready.doc };
      }
      return ready;
    },
    consumeWordWhenReady(ctx) {
      if (!pendingWord) return null;
      if (
        ctx.step !== "review" ||
        ctx.applicationId !== pendingWord.id ||
        ctx.outputTab !== pendingWord.doc ||
        ctx.wordBusy ||
        ctx.busy
      ) {
        return null;
      }
      const ready = pendingWord;
      pendingWord = null;
      return ready;
    },
    peek() {
      return {
        pending: pending ? { ...pending } : null,
        pendingWord: pendingWord ? { ...pendingWord } : null,
      };
    },
  };
}
