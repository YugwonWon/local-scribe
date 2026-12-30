export const settings = {
  general: {
    title: "일반",
    description: "앱 전체에 적용되는 설정입니다.",
    displayLanguage: {
      label: "화면 언어",
      hint: "메뉴와 화면에 표시할 언어입니다.",
      recording: "녹음 중에는 화면 언어를 변경할 수 없습니다.",
    },
    setup: {
      label: "초기 설정",
      hint: "앱을 처음 실행할 때의 설정 단계를 다시 진행합니다. 저장한 회의에는 영향을 주지 않습니다.",
      button: "초기 설정 다시 하기",
    },
  },
  processing: {
    summaryLanguage: {
      label: "요약 언어",
      hint: "이미 생성된 요약은 변경되지 않습니다. 다음 처리 또는 '다시 만들기'부터 적용됩니다.",
      options: {
        transcript: "녹취 언어 따름",
        ko: "한국어",
        en: "영어",
      },
    },
  },
};
