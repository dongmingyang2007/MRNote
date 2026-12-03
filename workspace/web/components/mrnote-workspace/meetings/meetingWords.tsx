/*!
 * MR Office - https://mroffice.ai
 * Copyright (C) 2026 MRNote. SPDX-License-Identifier: AGPL-3.0-only
 * Licensed under the GNU AGPL v3 with the additional terms in NOTICE.md.
 */
import type { ReactNode } from "react";
import { NextIntlClientProvider, createTranslator, type AbstractIntlMessages } from "next-intl";

import { documentHostPageContext } from "@/components/console/editor/native-document/object-graph/documentHost";

type Translate = (key: string, values?: Record<string, string | number>) => string;

const translators = new WeakMap<AbstractIntlMessages, Translate>();

export function meetingTranslator(editorDom: Element | null | undefined, fallback: Translate): Translate {
  const intl = documentHostPageContext(editorDom)?.intl;
  if (!intl?.messages) return fallback;
  let held = translators.get(intl.messages);
  if (!held) {
    const translate = createTranslator({ locale: intl.locale, messages: intl.messages, namespace: "console-notebooks" as never, timeZone: intl.timeZone });
    held = (key, values) => {
      try {
        return (translate as unknown as (k: string, v?: Record<string, string | number>) => string)(key, values);
      } catch {
        return fallback(key, values);
      }
    };
    translators.set(intl.messages, held);
  }
  return held;
}

/** The locale the host page reads in (the embedded editor's own runtime does not know it). */
export function meetingLocale(editorDom: Element | null | undefined, fallback: string): string {
  return documentHostPageContext(editorDom)?.intl?.locale ?? fallback;
}







export function withMeetingIntl(editorDom: Element | null | undefined, children: ReactNode): ReactNode {
  const intl = documentHostPageContext(editorDom)?.intl;
  if (!intl?.messages) {
    // the page has not stated its words yet (the editor's first draw comes before its shell registers it): a provider
    // with none, so a part that reads them says its keys for that moment instead of throwing (it is drawn again then)
    const locale = typeof document !== "undefined" ? document.documentElement.lang || "en" : "en";
    return <NextIntlClientProvider locale={locale} messages={{}} onError={() => undefined}>{children}</NextIntlClientProvider>;
  }
  return <NextIntlClientProvider locale={intl.locale} messages={intl.messages} timeZone={intl.timeZone}>{children}</NextIntlClientProvider>;
}
