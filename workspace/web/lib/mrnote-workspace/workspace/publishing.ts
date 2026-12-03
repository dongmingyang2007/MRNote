
import { useEffect, useState } from "react";

import { apiGet } from "@/lib/api";
import { afterFirstScreen } from "@/lib/mrnote-workspace/after-first-screen";

let asked: Promise<boolean> | null = null;

export function publishingAvailable(): Promise<boolean> {
  asked ??= new Promise<boolean>((resolve) => {
    afterFirstScreen(() => {
      apiGet<{ available?: boolean }>("/api/v1/mrnote-workspace/publishing").then((answer) => resolve(answer?.available === true), () => resolve(false));
    });
  });
  return asked;
}

export function usePublishingAvailable(): boolean {
  const [available, setAvailable] = useState(false);
  useEffect(() => {
    let live = true;
    void publishingAvailable().then((yes) => live && setAvailable(yes));
    return () => {
      live = false;
    };
  }, []);
  return available;
}
