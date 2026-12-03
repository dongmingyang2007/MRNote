
import { requestQuietCallback } from "@/lib/quiet-callback";

let asked = false;

export function loadQuickAnswerWhenQuiet(): void {
  if (asked || typeof window === "undefined") return;
  asked = true;
  requestQuietCallback(() => {
    void import("./QuickAnswer").catch(() => {
      asked = false;
    });
  }, 4_000);
}
