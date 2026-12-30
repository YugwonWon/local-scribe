import * as React from "react";

import { Button } from "@/shared/ui/button";
import { Checkbox } from "@/shared/ui/checkbox";
import { Popover, PopoverContent, PopoverTrigger } from "@/shared/ui/popover";
import { SearchField } from "@/shared/ui/search-field";
import { Switch } from "@/shared/ui/switch";
import { Tag } from "@/shared/ui/tag";
import { useSpeakers, type SpeakerItem } from "@/features/speaker/api/speakers";
import { speakerTint } from "@/features/speaker/lib/tint";

import { Icon } from "./icons";
import { tr, trx } from "@/shared/i18n/tr";

/** 서버의 상한(MAX_PARTICIPANTS)과 같다. */
const MAX_PARTICIPANTS = 20;
/** 이보다 많을 때만 찾기 칸을 보인다. */
const SEARCH_FROM = 8;

const byName = (a: SpeakerItem, b: SpeakerItem) =>
  Number(b.isMe) - Number(a.isMe) || a.name.localeCompare(b.name, "ko");
const normalize = (s: string) => s.trim().normalize("NFC").toLowerCase();

type ParticipantsFieldProps = {
  value: string[];
  onChange: (ids: string[]) => void;
  /**
   * 고른 사람 말고는 아무도 참석하지 않았는가. 켜면 화자 수의 최대가 고른 인원이 된다. 부르는 쪽은 꺼 둔 채로
   * 시작한다 — 켠 채로 처음 온 사람이 있으면 그 사람의 말이 고른 사람의 이름으로 붙는다.
   */
  onlyThem: boolean;
  onOnlyThemChange: (onlyThem: boolean) => void;
};

/**
 * ParticipantsField — 이름을 붙여 둔 화자 중에서 이번 회의에 참석한 사람을 고른다. 고르면 워커가 그 안에서만
 * 목소리를 찾아 이름을 붙인다. 업로드·녹음·재처리 다이얼로그가 함께 쓴다.
 */
export function ParticipantsField({
  value,
  onChange,
  onlyThem,
  onOnlyThemChange,
}: ParticipantsFieldProps) {
  const labelId = React.useId();
  const hintId = React.useId();
  const [open, setOpen] = React.useState(false);
  const [query, setQuery] = React.useState("");
  const { data: speakers } = useSpeakers();
  const named = (speakers ?? [])
    .filter((s) => s.status === "ready")
    .sort(byName);
  const chosen = named.filter((s) => value.includes(s.id));
  const matches = named.filter((s) =>
    normalize(s.name).includes(normalize(query)),
  );
  const full = value.length >= MAX_PARTICIPANTS;

  const toggle = (id: string) =>
    onChange(
      value.includes(id) ? value.filter((v) => v !== id) : [...value, id],
    );

  return (
    <div className="flex flex-col gap-1.5">
      <span
        id={labelId}
        className="text-sm font-medium text-[color:var(--text-secondary)]"
      >
        {tr("참석자 (선택)")}
      </span>
      <p id={hintId} className="text-sm text-[color:var(--text-muted)]">
        {named.length > 0 || !speakers
          ? tr(
              "참석자를 선택하면 등록된 목소리를 찾아 이름을 자동으로 표시합니다. 처음 참석한 사람은 처리 후 이름을 등록하면 다음 회의부터 선택할 수 있습니다.",
            )
          : tr(
              "회의를 처리한 뒤 화자의 이름을 등록하면 다음 회의부터 여기에서 참석자를 선택할 수 있습니다.",
            )}
      </p>
      {named.length > 0 ? (
        <div
          role="group"
          aria-labelledby={labelId}
          aria-describedby={hintId}
          className="flex flex-wrap items-center gap-1.5"
        >
          {chosen.map((s) => (
            <Tag
              key={s.id}
              speaker={speakerTint(s.id)}
              removeLabel={tr("{0} 빼기", s.name)}
              onRemove={() => toggle(s.id)}
            >
              {s.name}
            </Tag>
          ))}
          <Popover
            open={open}
            onOpenChange={(o) => {
              setOpen(o);
              if (!o) setQuery("");
            }}
          >
            <PopoverTrigger asChild>
              <Button
                type="button"
                variant="secondary"
                size="sm"
                iconLeft={<Icon name="plus" size={14} />}
              >
                {tr("참석자 선택")}
              </Button>
            </PopoverTrigger>
            <PopoverContent className="w-72 p-2">
              {named.length >= SEARCH_FROM ? (
                <SearchField
                  autoFocus
                  aria-label={tr("참석자 이름 찾기")}
                  placeholder={tr("이름으로 찾기")}
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  className="mb-1.5"
                />
              ) : null}
              <ul
                aria-label={tr("등록된 화자")}
                className="flex max-h-64 flex-col overflow-y-auto"
              >
                {matches.map((s) => {
                  const checked = value.includes(s.id);
                  const last = s.meetings[0]?.title;
                  return (
                    <li key={s.id}>
                      <Checkbox
                        className="flex w-full rounded-xs px-2 py-1.5 hover:bg-[var(--surface-hover)]"
                        checked={checked}
                        disabled={full && !checked}
                        onChange={() => toggle(s.id)}
                        label={
                          <span className="flex min-w-0 flex-col">
                            <span className="truncate text-sm">
                              {s.isMe ? tr("{0} (나)", s.name) : s.name}
                            </span>
                            {last ? (
                              <span className="truncate text-xs text-[color:var(--text-faint)]">
                                {trx("최근 {0}", last)}
                              </span>
                            ) : null}
                          </span>
                        }
                      />
                    </li>
                  );
                })}
                {matches.length === 0 ? (
                  <li className="px-2 py-1.5 text-sm text-[color:var(--text-muted)]">
                    {tr("일치하는 이름이 없습니다.")}
                  </li>
                ) : null}
              </ul>
            </PopoverContent>
          </Popover>
        </div>
      ) : null}
      {chosen.length >= 2 ? (
        <Switch
          className="mt-1 text-sm"
          label={tr("선택한 {0}명 외에 발언한 사람이 없습니다", chosen.length)}
          checked={onlyThem}
          onChange={(e) => onOnlyThemChange(e.target.checked)}
        />
      ) : null}
    </div>
  );
}
