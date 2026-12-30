import { cn } from "@/shared/lib/utils";

/**
 * BrandMark — LocalScribe 앱 아이콘. 소리 파형이 글줄로 이어지고 그 아래에 한 줄이 더 쓰인다.
 *
 * 같은 도형이 `public/favicon.svg`, `desktop/build-resources/icon.svg`, `desktop/shell/{status,detect}.html`에도
 * 있다. 고치면 모두 고치고 `desktop/scripts/build-icon.sh`로 아이콘 파일을 다시 만든다.
 *
 * 앱 아이콘은 어디에 놓이든 같아 보여야 해서 화면 테마를 따라가지 않는 고정 색을 쓴다.
 */
const YELLOW = "#FFE83D";
const INK = "#171714";

export function BrandMark({
  size = 24,
  moving = false,
  className,
}: {
  size?: number;
  /** 선을 처음부터 다시 쓴다(index.css) — 앱이 일하는 중이라는 표시. */
  moving?: boolean;
  className?: string;
}) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 128 128"
      aria-hidden="true"
      className={cn(moving && "brand-mark-moving", className)}
    >
      <rect width="128" height="128" rx="28" fill={YELLOW} />
      <g
        fill="none"
        stroke={INK}
        strokeWidth="11"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <path
          pathLength="100"
          d="M22 53C27 53 27 29 34 29S42 79 50 79S58 39 64.5 39S71 53 79 53H106"
        />
        <path pathLength="100" d="M22 99H80" />
      </g>
    </svg>
  );
}
