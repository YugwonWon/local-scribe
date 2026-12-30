import * as React from "react";

import { cn } from "@/shared/lib/utils";

import { Icon } from "./icons";

export const NAV_COLLAPSED_KEY = "localscribe:nav-collapsed";

function readCollapsed(): string[] {
  try {
    const value: unknown = JSON.parse(
      localStorage.getItem(NAV_COLLAPSED_KEY) ?? "[]",
    );
    return Array.isArray(value)
      ? value.filter((v): v is string => typeof v === "string")
      : [];
  } catch {
    return [];
  }
}

/** 왼쪽 메뉴의 묶음 하나. 제목을 누르면 접히고, 접은 상태는 앱을 다시 켜도 남는다. */
export function NavSection({
  label,
  children,
}: {
  label: string;
  children: React.ReactNode;
}) {
  const id = React.useId();
  const [collapsed, setCollapsed] = React.useState(() =>
    readCollapsed().includes(label),
  );
  const toggle = () => {
    const others = readCollapsed().filter((l) => l !== label);
    try {
      localStorage.setItem(
        NAV_COLLAPSED_KEY,
        JSON.stringify(collapsed ? others : [...others, label]),
      );
    } catch {
      // 저장하지 못해도 지금 화면에서는 접힌다.
    }
    setCollapsed(!collapsed);
  };

  return (
    <>
      <button
        type="button"
        aria-expanded={!collapsed}
        aria-controls={id}
        onClick={toggle}
        className="mt-2 flex w-fit shrink-0 cursor-pointer items-center gap-1 rounded-sm px-2.5 py-1 text-xs font-semibold text-[color:var(--text-faint)] outline-none hover:text-[color:var(--text-secondary)] focus-visible:[box-shadow:var(--focus-ring)]"
      >
        {label}
        <Icon
          name="chevDown"
          size={12}
          strokeWidth={2.25}
          className={cn(
            "transition-transform duration-150",
            collapsed && "-rotate-90",
          )}
        />
      </button>
      {/* contents: 펼쳤을 때 안의 줄들이 메뉴의 세로 배치에 그대로 참여한다. */}
      <div id={id} className={collapsed ? "hidden" : "contents"}>
        {children}
      </div>
    </>
  );
}
