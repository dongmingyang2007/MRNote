
import { createElement, useSyncExternalStore, type ComponentType, type ReactElement } from "react";

export interface QuickAnswerProps {
  readonly query: string;
  readonly notebookId?: string;
  readonly onContinue: (conversationId: string) => void;
}

let registered: ComponentType<QuickAnswerProps> | null = null;
const listeners = new Set<() => void>();

export function registerQuickAnswer(component: ComponentType<QuickAnswerProps> | null): void {
  registered = component;
  listeners.forEach((tell) => tell());
}

export function useQuickAnswer(): ComponentType<QuickAnswerProps> | null {
  return useSyncExternalStore(
    (tell) => {
      listeners.add(tell);
      return () => listeners.delete(tell);
    },
    () => registered,
    () => null,
  );
}

/** The registered QuickAnswer drawn with these props, or nothing while none is registered. */
export function QuickAnswerHost(props: QuickAnswerProps): ReactElement | null {
  const component = useQuickAnswer();
  return component ? createElement(component, props) : null;
}
