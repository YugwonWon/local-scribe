export const integrations = {
  title: "CLI · MCP",
  description:
    "터미널에서 localscribe 명령을 사용하고, Claude Code·Codex가 LocalScribe를 도구로 호출할 수 있도록 연결합니다.",
  cli: {
    title: "localscribe 명령",
    state: {
      absent: "설치되지 않았습니다 · 설치할 위치 {{path}}",
      current: "설치됨 · {{path}}",
      other_localscribe: "다른 LocalScribe 앱을 가리키고 있습니다 · {{target}}",
      foreign: "다른 프로그램이 이 위치를 사용하고 있습니다 · {{target}}",
    },
    install: "명령 설치",
    replace: "이 앱으로 바꾸기",
    remove: "명령 제거",
    pathHint:
      "{{dir}}이 PATH에 없습니다. 셸 설정 파일에 아래 줄을 추가하면 터미널에서 바로 사용할 수 있습니다.",
  },
  client: {
    notInstalled: "{{name}}가 이 Mac에 설치되어 있지 않습니다.",
    none: "연결되지 않았습니다",
    ours: "연결됨",
    other: "다른 localscribe가 등록되어 있습니다 · {{command}}",
    error: "상태를 확인하지 못했습니다 · {{message}}",
    connect: "연결",
    replace: "바꾸기",
    disconnect: "해제",
  },
  replaceDialog: {
    title: "{{name}}의 localscribe 등록을 변경하시겠습니까?",
    description:
      "지금 등록된 명령은 이 앱의 MCP 서버로 대체됩니다. 현재 등록: {{command}}",
    cancel: "취소",
    confirm: "바꾸기",
  },
  manual: {
    summary: "수동으로 설치",
    hint: "직접 실행하고 싶다면 아래 명령을 복사해 터미널에 붙여 넣으세요.",
    link: "localscribe 명령 설치",
    claudeCode: "Claude Code 명령",
    codex: "Codex 명령",
    genericJson: "그 밖의 MCP 클라이언트 (JSON)",
    copy: "복사",
    copyLabel: "{{label}} 복사",
  },
  copyPath: "PATH 줄 복사",
  pathLine: "PATH에 더할 줄",
  toast: {
    copied: "복사했습니다.",
    copyFailed: "복사하지 못했습니다.",
    installed: "명령을 설치했습니다.",
    removed: "명령을 제거했습니다.",
    connected: "연결했습니다.",
    disconnected: "연결을 해제했습니다.",
    failed: "작업을 완료하지 못했습니다.",
    conflict:
      "{{target}}을(를) 다른 프로그램이 사용하고 있어 덮어쓰지 않았습니다.",
    previous: "{{message}} 이전 등록: {{previous}}",
  },
  retry: "다시 시도",
  loadFailed: "연동 상태를 불러오지 못했습니다.",
};
