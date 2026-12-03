"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";

import PlusCreditsDialog from "@/components/billing/PlusCreditsDialog";
import { WorkspaceSidebarIcon } from "@/components/console/WorkspaceSidebarIcons";
import { usePlusStatus } from "@/lib/plus-gateway";

import { SidebarRow } from "./SidebarRow";

export function PlusCreditsSidebarRow() {
  const t = useTranslations("billing");
  const { status } = usePlusStatus();
  const [open, setOpen] = useState(false);
  if (!status) return null;
  return (
    <>
      <SidebarRow
        data-testid="workspace-sidebar-plus-credits"
        icon={<WorkspaceSidebarIcon kind="usage" size={18} aria-hidden="true" />}
        label={t("plus.chat.row")}
        onClick={() => setOpen(true)}
      />
      <PlusCreditsDialog open={open} onOpenChange={setOpen} />
    </>
  );
}
