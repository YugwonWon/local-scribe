import type { IconName } from "@/features/meeting/ui/icons";
import type { LensKind } from "./types";
import { tr } from "@/shared/i18n/tr";

export const LENS_META: Record<
  LensKind,
  { label: string; dismiss: string; icon: IconName }
> = {
  action: { label: tr("할 일"), dismiss: tr("할 일 아님"), icon: "listChecks" },
  decision: { label: tr("결정"), dismiss: tr("결정 아님"), icon: "scale" },
  promise: { label: tr("약속"), dismiss: tr("약속 아님"), icon: "handshake" },
};

export const LENS_KINDS = Object.keys(LENS_META) as LensKind[];
