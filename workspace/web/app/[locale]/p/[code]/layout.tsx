import type { ReactNode } from "react";

import FullIntlMessagesProvider from "@/components/i18n/FullIntlMessagesProvider";

export default function PublicLinkLayout({ children }: { children: ReactNode }) {
  return <FullIntlMessagesProvider>{children}</FullIntlMessagesProvider>;
}
