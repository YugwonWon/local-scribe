export const common = {
  test: {
    echo: "{{value}}",
  },
  apiConnection: {
    reconnecting: "서버에 다시 연결하는 중…",
    unreachable:
      "서버에 연결할 수 없습니다. 메뉴에서 다시 불러오거나 서비스 상태를 확인해 주세요.",
  },
  routeError: {
    title: "화면을 표시하지 못했습니다",
    description:
      "예기치 못한 오류로 이 화면을 보여 줄 수 없습니다. 다시 시도하거나 다른 화면으로 이동해 주세요.",
    retry: "다시 시도",
    reload: "새로고침",
    reloadBlocked:
      "녹음 중에 새로고침하면 녹음이 중단됩니다. 먼저 녹음을 종료해 주세요.",
    reloadBlockedStarting:
      "녹음을 시작하고 있습니다. 녹음이 시작된 뒤 새로고침할 수 있습니다.",
    recording: {
      title: "녹음은 계속되고 있습니다",
      description:
        "이 화면에서 바로 녹음을 종료할 수 있습니다. 지금까지 녹음된 내용은 저장되어 있습니다.",
      stop: "녹음 종료",
      stopping: "종료 중…",
      stopFailed: "녹음을 종료하지 못했습니다. 다시 눌러 주세요.",
      stopped: "녹음을 종료했습니다. 마무리 처리는 회의 화면에서 계속됩니다.",
      discarded: "녹음된 내용이 없어 회의를 삭제했습니다.",
    },
  },
};
