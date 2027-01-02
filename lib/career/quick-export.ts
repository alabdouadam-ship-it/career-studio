export type QuickExportRequest = {
  id: string;
  format: "pdf" | "word";
  doc: "cv" | "letter";
};

export type QuickExportReady = QuickExportRequest & {
  epoch: number;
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
  request: (req: QuickExportRequest) => number;
  onOpenFinished: (ok: boolean) => void;
  cancel: () => void;
  onDirectNavigate: () => void;
  isEpochActive: (epoch: number) => boolean;
  consumeWhenReady: (ctx: QuickExportReadyContext) => QuickExportReady | null;
  consumeWordWhenReady: (ctx: QuickWordReadyContext) => QuickWordRequest | null;
  peek: () => {
    epoch: number;
    pending: QuickExportRequest | null;
    pendingWord: QuickWordRequest | null;
  };
};

/**
 * Unified stateful controller for quick PDF/Word exports triggered from `Mes documents`.
 * Used directly by BOTH `CareerWorkspace` / `CreateDocumentsView` and integration tests.
 *
 * A monotonic `epoch` is bumped on every request, cancel, direct navigation, or failed open,
 * ensuring any in-flight 180ms timer or pending Word slot is immediately invalidated if the
 * user cancels, presses Escape, fails to open a dossier, or navigates away quickly.
 */
export function createQuickExportController(): QuickExportController {
  let currentEpoch = 0;
  let pending: QuickExportRequest | null = null;
  let pendingWord: (QuickWordRequest & { epoch: number }) | null = null;

  const invalidate = () => {
    currentEpoch += 1;
    pending = null;
    pendingWord = null;
  };

  return {
    request(req) {
      currentEpoch += 1;
      pending = { ...req };
      pendingWord = null;
      return currentEpoch;
    },
    onOpenFinished(ok) {
      if (!ok) invalidate();
    },
    cancel() {
      invalidate();
    },
    onDirectNavigate() {
      invalidate();
    },
    isEpochActive(epoch) {
      return epoch === currentEpoch;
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
      const ready: QuickExportReady = { ...pending, epoch: currentEpoch };
      pending = null;
      if (ready.format === "word") {
        pendingWord = { id: ready.id, doc: ready.doc, epoch: currentEpoch };
      }
      return ready;
    },
    consumeWordWhenReady(ctx) {
      if (!pendingWord) return null;
      if (pendingWord.epoch !== currentEpoch) {
        pendingWord = null;
        return null;
      }
      if (
        ctx.step !== "review" ||
        ctx.applicationId !== pendingWord.id ||
        ctx.outputTab !== pendingWord.doc ||
        ctx.wordBusy ||
        ctx.busy
      ) {
        return null;
      }
      const ready: QuickWordRequest = { id: pendingWord.id, doc: pendingWord.doc };
      pendingWord = null;
      return ready;
    },
    peek() {
      return {
        epoch: currentEpoch,
        pending: pending ? { ...pending } : null,
        pendingWord: pendingWord ? { id: pendingWord.id, doc: pendingWord.doc } : null,
      };
    },
  };
}
