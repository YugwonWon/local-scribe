<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/images/logo-dark.svg">
    <img src="docs/images/logo-light.svg" alt="LocalScribe" height="60">
  </picture>
</p>

<h3 align="center">Mac용 온디바이스 AI 회의록</h3>

<p align="center">
  회의를 녹음하거나 녹음 파일을 넣으면 화자별 전사, 요약, 결정, 할 일로 정리합니다.<br>
  모든 처리는 내 Mac 안에서 이루어집니다.
</p>

<p align="center">
  <a href="https://github.com/YugwonWon/local-scribe/releases/latest/download/LocalScribe.dmg"><img src="docs/images/download-ko.svg" alt="Mac용 다운로드" height="52"></a>
</p>

<p align="center">
  <a href="https://github.com/YugwonWon/local-scribe/releases/latest"><img src="https://img.shields.io/github/v/release/YugwonWon/local-scribe?label=version&color=171714" alt="최신 버전"></a>
  <img src="https://img.shields.io/badge/Mac-Apple%20silicon-171714" alt="Apple silicon Mac에서 실행">
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-Apache--2.0-171714" alt="Apache 2.0 라이선스"></a>
</p>

<p align="center"><a href="README.md">English</a> · <b>한국어</b></p>

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/images/ko/hero-dark.webp">
    <img src="docs/images/ko/hero-light.webp" alt="LocalScribe의 회의 화면. 가운데에 화자별 전사가, 오른쪽에 요약과 결정, 할 일이 표시됩니다.">
  </picture>
</p>

## 주요 기능

<table>
  <tr>
    <td width="50%" valign="top">
      <img src="docs/images/ko/transcript.webp" alt="발언마다 이름과 시각이 표시된 전사">
      <p><b>자동 전사</b><br>녹음 파일을 넣거나 앱에서 바로 녹음합니다. 녹음하는 동안 말하는 내용이 화면에 표시됩니다.</p>
    </td>
    <td width="50%" valign="top">
      <img src="docs/images/ko/timeline.webp" alt="화자별로 나뉜 타임라인">
      <p><b>화자 분리</b><br>목소리를 구분하여 전사와 타임라인에 화자별로 표시합니다.</p>
    </td>
  </tr>
  <tr>
    <td valign="top">
      <img src="docs/images/ko/identify.webp" alt="목소리에 이름을 연결하는 화면">
      <p><b>화자 식별</b><br>목소리에 이름을 한 번 등록하면, 다음 회의부터는 참석자만 선택해도 이름이 표시됩니다.</p>
    </td>
    <td valign="top">
      <img src="docs/images/ko/summary.webp" alt="핵심 요약과 결정이 표시된 요약 화면">
      <p><b>요약</b><br>핵심 요약, 주요 주제, 남은 쟁점과 단락별 요약을 작성합니다.</p>
    </td>
  </tr>
  <tr>
    <td valign="top">
      <img src="docs/images/ko/speakers.webp" alt="발언자별 의견이 표시된 화면">
      <p><b>발언자별 의견</b><br>누가 어떤 의견을 냈는지 사람별로 정리합니다.</p>
    </td>
    <td valign="top">
      <img src="docs/images/ko/actions.webp" alt="모든 회의의 할 일을 모은 화면">
      <p><b>할 일·결정·약속</b><br>담당자와 기한까지 찾아 정리하고, 여러 회의의 항목을 한곳에 모읍니다. 항목을 누르면 해당 발언으로 이동합니다.</p>
    </td>
  </tr>
  <tr>
    <td valign="top">
      <img src="docs/images/ko/search.webp" alt="전체 회의를 검색하는 화면">
      <p><b>검색</b><br>모든 회의에서 단어가 같은 발언과 뜻이 비슷한 발언을 함께 찾습니다.</p>
    </td>
    <td valign="top">
      <img src="docs/images/ko/export.webp" alt="회의록을 내보내는 화면">
      <p><b>내보내기</b><br>회의록이나 전사를 PDF, Word, MD, TXT 파일로 저장하거나, 복사하여 메일에 붙여 넣을 수 있습니다.</p>
    </td>
  </tr>
</table>

그 밖의 기능은 다음과 같습니다.

- **화상회의 녹음**: 마이크와 상대방의 소리를 함께 녹음합니다. Zoom이나 Chrome의 Google Meet 회의가 시작되면 녹음 여부를 묻습니다. 메뉴 막대의 **LocalScribe → 회의 감지**에서 끌 수 있습니다.
- **원문과 함께 듣기**: 원하는 발언부터 재생하고, 발언 단위로 이동하거나 재생 속도를 바꿀 수 있습니다.
- **발언 저장과 메모**: 중요한 발언을 모아 두고, 요약 옆에 메모를 남길 수 있습니다.
- **폴더, 태그, 즐겨찾기**: 회의를 주제별로 정리합니다.
- **한국어와 영어, 밝은 화면과 어두운 화면**: Mac의 설정을 따라갑니다.

## 필요한 환경

- Apple silicon Mac(M1 이상). 인텔 Mac은 지원하지 않습니다.
- macOS 26 이상을 권장합니다. macOS 15에서도 사용할 수 있으며, 이때는 더 작은 언어 모델을 사용합니다.
- 메모리 16GB 이상
- 빈 공간 30GB 이상. 대부분 모델이 차지합니다.

## 설치

1. [LocalScribe.dmg](https://github.com/YugwonWon/local-scribe/releases/latest/download/LocalScribe.dmg)를 다운로드하여 엽니다.
2. **LocalScribe**를 **Applications**(응용 프로그램) 폴더로 끌어다 놓습니다.
3. 응용 프로그램 폴더에서 LocalScribe를 엽니다. 열지 않았다는 창이 표시되면 **완료**를 누릅니다. **휴지통으로 이동**을 누르면 앱이 삭제됩니다.
4. **시스템 설정 → 개인정보 보호 및 보안**을 열고 맨 아래에서 **그래도 열기**를 누릅니다.

Apple 개발자 인증서로 서명한 앱이 아니어서, 3번과 4번은 버전마다 한 번씩 필요합니다. **그래도 열기**는 3번을 진행한 뒤 약 한 시간 동안 표시됩니다.

설치 파일 하나로 한국어와 영어를 모두 사용할 수 있습니다. 한국어 Mac에서는 한국어로, 그 밖의 Mac에서는 영어로 시작하며 **처리 설정 → 일반 → 화면 언어**에서 바꿀 수 있습니다.

### 처음 실행할 때

처음 실행하면 초기 설정이 표시됩니다.

1. **처리 방식**: 이 Mac에 맞는 방식이 미리 선택되어 있습니다.
2. **모델 다운로드**: **모두 다운로드**를 누릅니다. 약 21GB이며, 다운로드하는 동안 다음 단계로 이동할 수 있습니다. 다운로드가 끝나면 인터넷 연결 없이 사용할 수 있습니다.
3. **마이크**: 앱에서 직접 녹음할 때만 필요합니다.
4. **참석자 목소리**: 두 번째 회의부터 이름이 자동으로 표시되게 하는 방법을 안내합니다.

## 사용 방법

1. **새 회의 기록하기**를 누르고 녹음 파일(m4a, mp3, wav 등)을 넣거나 녹음을 시작합니다. 화상회의를 녹음할 때는 **시스템 오디오도 녹음**을 켭니다.
2. 처리가 끝나면 **화자 확인**에서 목소리를 듣고 이름을 등록합니다.
3. 다음 회의부터는 참석자만 선택하면 이름이 자동으로 표시됩니다.
4. 요약을 원문과 대조한 뒤 **내보내기**로 저장하거나 공유합니다.

처리하는 동안 창을 닫아도 됩니다. 앱을 종료하면 다음에 열 때 이어서 처리합니다.

> [!IMPORTANT]
> 녹음하기 전에 참석자에게 알리고, 목소리를 등록하기 전에 동의를 받아야 합니다. 목소리 특징은 개인을 식별할 수 있는 정보입니다. 요약과 할 일은 AI가 작성한 초안이므로 이름과 숫자는 원문과 맞는지 확인해 주세요.

## 업데이트

새 버전이 나오면 앱에서 알려 줍니다. 메뉴 막대의 **LocalScribe → 업데이트 확인**에서 직접 확인할 수도 있습니다. 새 dmg를 다운로드하여 연 뒤 다음 중 한 가지 방법으로 설치합니다.

- 열린 창에서 **LocalScribe**를 더블클릭하고 **업데이트**를 누릅니다.
- LocalScribe를 종료하고(⌘Q) **Applications** 폴더로 끌어다 놓은 다음 **대치**를 누릅니다.

회의록, 등록한 목소리, 다운로드한 모델은 그대로 유지됩니다. 업데이트로 데이터가 바뀌기 전에 복사본을 보관하며, **LocalScribe → 업데이트 전으로 되돌리기**에서 되돌릴 수 있습니다.

## 삭제

터미널에서 다음 명령을 실행합니다. 이 Mac에 있는 항목을 보여 주고, 앱만 삭제할지 모두 삭제할지 물은 뒤 삭제합니다.

```sh
bash /Applications/LocalScribe.app/Contents/Resources/uninstall.sh
```

앱을 이미 삭제했다면 다음 명령으로 같은 작업을 할 수 있습니다.

```sh
/bin/bash -c "$(curl -fsSL https://raw.githubusercontent.com/YugwonWon/local-scribe/main/uninstall.sh)"
```

<details>
<summary><b>직접 삭제: 앱만</b> (회의록, 등록한 목소리, 모델은 유지)</summary>

<br>

LocalScribe를 ⌘Q로 종료한 뒤 실행합니다.

```sh
# 마이크와 시스템 오디오 권한
tccutil reset All io.github.yugwonwon.localscribe

# 앱
rm -rf /Applications/LocalScribe.app
```

LocalScribe를 다시 설치하면 회의록이 그대로 표시됩니다.

</details>

<details>
<summary><b>직접 삭제: 회의록과 모델까지 모두</b></summary>

<br>

삭제한 데이터는 되돌릴 수 없습니다. 보관할 회의록은 먼저 내보내 주세요. LocalScribe를 ⌘Q로 종료한 뒤 실행합니다.

```sh
# 마이크와 시스템 오디오 권한
tccutil reset All io.github.yugwonwon.localscribe

# 앱
rm -rf /Applications/LocalScribe.app

# 녹음, 회의록, 등록한 목소리, 백업, 모델
rm -rf ~/Library/Application\ Support/LocalScribe

# 설정과 캐시
defaults delete io.github.yugwonwon.localscribe
rm -rf ~/Library/Caches/io.github.yugwonwon.localscribe
rm -rf ~/Library/HTTPStorages/io.github.yugwonwon.localscribe
rm -rf ~/Library/Saved\ Application\ State/io.github.yugwonwon.localscribe.savedState
```

항목이 없다는 메시지가 표시되면 만들어진 적이 없는 항목입니다. 다음 명령을 계속 실행하면 됩니다.

</details>

앱은 그대로 두고 공간만 확보하려면 **처리 설정 → 모델**에서 사용하지 않는 모델을 삭제합니다.

## 개인정보

- 녹음, 전사, 목소리, 요약은 이 Mac에서만 처리하고 `~/Library/Application Support/LocalScribe`에 저장합니다.
- 인터넷은 두 가지 경우에만 사용합니다. Hugging Face에서 모델을 다운로드할 때, 그리고 앱을 열 때와 그 뒤 하루에 한 번 GitHub에서 새 버전을 확인할 때입니다.
- 계정이 필요하지 않으며 사용 기록을 수집하지 않습니다.

## 문제 해결

| 증상 | 해결 방법 |
|---|---|
| **그래도 열기**가 보이지 않음 | 앱을 한 번 더 연 다음 바로 시스템 설정을 확인합니다. |
| **그래도 열기**를 눌러도 실행되지 않음 | 이 페이지에서 받은 파일이 맞는지 확인하고, 터미널에서 `xattr -dr com.apple.quarantine /Applications/LocalScribe.app`을 실행한 뒤 다시 엽니다. |
| 회의가 계속 대기 중임 | 모델을 다운로드하는 중일 수 있습니다. **처리 설정 → 모델**에서 확인합니다. |
| **표준**을 선택할 수 없음 | macOS 26 이상이 필요합니다. **가볍게**를 사용합니다. |
| 화상회의 상대방의 소리가 없음 | 새 회의에서 **시스템 오디오도 녹음**을 켜고, macOS가 요청할 때 권한을 허용합니다. |
| 녹음에 소리가 없음 | **시스템 설정 → 개인정보 보호 및 보안**의 **마이크**와 **화면 및 시스템 오디오 녹음**을 확인합니다. LocalScribe가 이미 켜져 있으면 껐다가 다시 켭니다. |
| 이름이 없거나 다른 사람으로 표시됨 | **화자 확인**에서 수정합니다. 수정한 내용은 다음 회의에 반영됩니다. |
| 그 밖의 문제 | 메뉴 막대의 **서비스 → 로그 폴더 열기**에서 로그를 확인하고 [이슈](https://github.com/YugwonWon/local-scribe/issues)를 남겨 주세요. 로그를 첨부하기 전에 개인적인 내용이 없는지 확인해 주세요. |

## 사용하는 모델

사용 중인 모델은 **처리 설정**에서 확인하고 바꿀 수 있습니다.

| 용도 | 모델 | 라이선스 |
|---|---|---|
| 음성 모델 | [Cohere Transcribe 2](https://huggingface.co/CohereLabs/cohere-transcribe-2.0) | Apache 2.0 |
| 언어 모델 | [Gemma 4 26B](https://huggingface.co/mlx-community/gemma-4-26b-a4b-it-4bit) ([turbo-fieldfare](https://github.com/drumih/turbo-fieldfare)로 실행) | Apache 2.0 |
| 언어 모델(**가볍게**, **고품질**) | [Qwen3.5 4B](https://huggingface.co/mlx-community/Qwen3.5-4B-8bit), [Qwen3.5 27B](https://huggingface.co/mlx-community/Qwen3.5-27B-8bit) | Apache 2.0 |
| 화자 분리 | [pyannote community-1](https://huggingface.co/pyannote/speaker-diarization-community-1) | CC BY 4.0 |
| 화자 식별 | [SpeechBrain ECAPA-TDNN](https://huggingface.co/speechbrain/spkrec-ecapa-voxceleb) | Apache 2.0 |
| 의미 검색 | [BGE-M3](https://huggingface.co/BAAI/bge-m3) | MIT |

녹음 하나는 한 가지 언어로 전사합니다. 한국어 문장에 섞인 영어 단어는 그대로 전사됩니다. 지금까지는 주로 한국어 회의로 시험했습니다.

## 소스에서 빌드하기

Xcode 26, Node.js 22, pnpm, [uv](https://docs.astral.sh/uv/)가 필요합니다.

```sh
git clone https://github.com/YugwonWon/local-scribe.git
cd local-scribe
pnpm install
pnpm desktop:dev
```

처음 실행할 때는 앱에 함께 들어가는 프로그램을 다운로드하고 빌드하므로 시간이 걸립니다. 모델 하나를 받으려면 무료 Hugging Face 계정이 필요합니다.

준비, 시험, 패키징, 서명, 릴리스 방법은 [docs/DEVELOPMENT.md](docs/DEVELOPMENT.md)(영어)에 있습니다.

## 출처와 라이선스

[Damwha](https://github.com/Yjason-K/Damwha)(Youngjae Kim, MIT)를 바탕으로 만들었습니다. 로고에는 [Bricolage Grotesque](https://github.com/ateliertriay/bricolage)(SIL OFL 1.1)를 사용했습니다.

LocalScribe는 [Apache License 2.0](LICENSE)으로 배포합니다. 다른 프로그램의 고지는 [NOTICE](NOTICE)에, 앱에 들어 있는 프로그램들의 라이선스는 `LocalScribe.app/Contents/Resources/licenses`에 있습니다.
