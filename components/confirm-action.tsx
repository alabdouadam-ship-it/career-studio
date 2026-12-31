"use client";
import { useEffect, useRef, useState } from "react";
import { AlertDialog, AlertDialogContent, AlertDialogHeader, AlertDialogTitle, AlertDialogDescription, AlertDialogFooter, AlertDialogCancel, AlertDialogAction } from "@/components/ui/alert-dialog";
import { usePreferences } from "@/components/preferences";
type Request = { title: string; description: string; subject?: string; action: string; destructive?: boolean };
export function useConfirmAction() {
  const { t } = usePreferences();
  const [request, setRequest] = useState<Request | null>(null);
  const resolve = useRef<((answer: boolean) => void) | null>(null);
  useEffect(() => () => { resolve.current?.(false); }, []);
  function finish(answer: boolean) { resolve.current?.(answer); resolve.current = null; setRequest(null); }
  function confirm(input: Request): Promise<boolean> {
    if (resolve.current) return Promise.resolve(false);
    setRequest(input);
    return new Promise(answer => { resolve.current = answer; });
  }
  const confirmation = <AlertDialog open={!!request} onOpenChange={open => { if (!open) finish(false); }}><AlertDialogContent className="action-confirmation"><AlertDialogHeader><AlertDialogTitle>{request?.title}</AlertDialogTitle><AlertDialogDescription>{request?.subject && <strong className="confirmation-subject">{request.subject}</strong>}{request?.description}</AlertDialogDescription></AlertDialogHeader><AlertDialogFooter><AlertDialogCancel onClick={() => finish(false)}>{t("Cancel")}</AlertDialogCancel><AlertDialogAction variant={request?.destructive ? "destructive" : "default"} onClick={() => finish(true)}>{request?.action}</AlertDialogAction></AlertDialogFooter></AlertDialogContent></AlertDialog>;
  return { confirm, confirmation };
}
