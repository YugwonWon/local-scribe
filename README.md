<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/images/logo-dark.svg">
    <img src="docs/images/logo-light.svg" alt="LocalScribe" height="60">
  </picture>
</p>

<h3 align="center">On-device AI meeting notes for Mac</h3>

<p align="center">
  Record a meeting or drop in an audio file.<br>
  LocalScribe turns it into a transcript by speaker, a summary, decisions and action items,<br>
  and all of it stays on your Mac.
</p>

<p align="center">
  <a href="https://github.com/YugwonWon/local-scribe/releases/latest/download/LocalScribe.dmg"><img src="docs/images/download-en.svg" alt="Download for Mac" height="52"></a>
</p>

<p align="center">
  <a href="https://github.com/YugwonWon/local-scribe/releases/latest"><img src="https://img.shields.io/github/v/release/YugwonWon/local-scribe?label=version&color=171714" alt="Latest version"></a>
  <img src="https://img.shields.io/badge/Mac-Apple%20silicon-171714" alt="Runs on Apple silicon Macs">
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-Apache--2.0-171714" alt="Apache 2.0 license"></a>
</p>

<p align="center"><b>English</b> · <a href="README.ko.md">한국어</a></p>

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/images/en/hero-dark.webp">
    <img src="docs/images/en/hero-light.webp" alt="A meeting in LocalScribe. The transcript by speaker is in the middle, with the summary, decisions and action items beside it.">
  </picture>
</p>

## Features

<table>
  <tr>
    <td width="50%" valign="top">
      <img src="docs/images/en/transcript.webp" alt="Transcript with a name and time on every line">
      <p><b>Automatic transcription</b><br>Add a recording, or record in the app and read along while people speak.</p>
    </td>
    <td width="50%" valign="top">
      <img src="docs/images/en/timeline.webp" alt="Timeline with one row per speaker">
      <p><b>Speaker separation</b><br>Voices are told apart automatically, in the transcript and on the timeline.</p>
    </td>
  </tr>
  <tr>
    <td valign="top">
      <img src="docs/images/en/identify.webp" alt="Giving a name to a voice">
      <p><b>Speaker identification</b><br>Name a voice once. From the next meeting on, choose who took part and the names are filled in.</p>
    </td>
    <td valign="top">
      <img src="docs/images/en/summary.webp" alt="Summary with key points and decisions">
      <p><b>Summary</b><br>Key points, main topics, open issues, and a short summary of each section of the meeting.</p>
    </td>
  </tr>
  <tr>
    <td valign="top">
      <img src="docs/images/en/speakers.webp" alt="What each speaker said, in a few lines">
      <p><b>Views by speaker</b><br>What each person argued for or asked, in a few lines per person.</p>
    </td>
    <td valign="top">
      <img src="docs/images/en/actions.webp" alt="Action items from every meeting in one list">
      <p><b>Action items, decisions, promises</b><br>Found for you with the owner and due date, and collected across meetings. Select one to jump to the moment it was said.</p>
    </td>
  </tr>
  <tr>
    <td valign="top">
      <img src="docs/images/en/search.webp" alt="Searching all meetings">
      <p><b>Search</b><br>Search every meeting at once, by exact words or by meaning.</p>
    </td>
    <td valign="top">
      <img src="docs/images/en/export.webp" alt="Exporting a meeting">
      <p><b>Export</b><br>Save the minutes or the transcript as PDF, Word, Markdown or plain text, or copy them into an email.</p>
    </td>
  </tr>
</table>

Also:

- **Both sides of a call.** Record your microphone together with the sound of the call. When a Zoom call or a Google Meet call in Chrome begins, LocalScribe asks whether to record it. You can turn this off with **LocalScribe → Meeting detection** in the menu bar.
- **Playback next to the text.** Listen from any line, skip line by line, or change the speed.
- **Quotes and notes.** Save the lines that matter, and keep your own notes beside the summary.
- **Folders, tags and favorites** to keep meetings in order.
- **English and Korean, light and dark.** The app follows your Mac.

## Requirements

- A Mac with Apple silicon (M1 or later). Intel Macs aren't supported.
- macOS 26 or later is recommended. macOS 15 works too, with a smaller language model.
- 16 GB of memory or more
- 30 GB of free space or more, mostly for the models

## Install

1. [Download LocalScribe.dmg](https://github.com/YugwonWon/local-scribe/releases/latest/download/LocalScribe.dmg) and open it.
2. Drag **LocalScribe** onto **Applications**.
3. Open LocalScribe from the Applications folder. macOS says it was not opened. Click **Done**, not *Move to Trash*.
4. Open **System Settings → Privacy & Security**, scroll to the bottom and click **Open Anyway**.

Steps 3 and 4 are needed once per version, because the app isn't signed with an Apple developer certificate. **Open Anyway** appears for about an hour after step 3.

The same file works in English and Korean. The app starts in Korean on a Korean Mac and in English everywhere else. You can change this in **Settings → General → Display language**.

### First run

A short setup opens the first time:

1. **Processing.** The setting that suits your Mac is already selected.
2. **Download models.** Click **Download all**. It is about 21 GB, and you can move on while it downloads. After that, no internet connection is needed.
3. **Microphone.** Only needed if you record in the app.
4. **Voices.** Shows how names get filled in from your second meeting on.

## Use

1. Click **New meeting**, then add an audio file (m4a, mp3, wav and others) or start recording. To record a video call, turn on **Also record system audio**.
2. When it is ready, click **Identify speakers**, listen to each voice and give it a name.
3. In later meetings, choose the participants and their names appear by themselves.
4. Check the summary against the transcript, then **Export** it.

You can close the window while a meeting is being processed. If you quit the app, it continues the next time you open it.

> [!IMPORTANT]
> Tell people before you record them, and get their consent before you save their voices. A voiceprint can identify a person. Summaries and action items are drafts written by AI, so check names and numbers against the transcript.

## Update

LocalScribe tells you when a new version is out. You can also choose **LocalScribe → Check for updates…** in the menu bar. Download the new dmg, open it, and either

- double-click **LocalScribe** in the window that opens and choose **Update**, or
- quit LocalScribe (⌘Q), drag the new one onto **Applications** and choose **Replace**.

Your meetings, voices and models stay as they are. Before an update changes your data, the app keeps a copy of it, and **LocalScribe → Restore previous version…** brings that copy back.

## Uninstall

Run this in Terminal. It shows what is on your Mac, asks whether to remove only the app or everything, and then does it.

```sh
bash /Applications/LocalScribe.app/Contents/Resources/uninstall.sh
```

If you have already deleted the app, this does the same:

```sh
/bin/bash -c "$(curl -fsSL https://raw.githubusercontent.com/YugwonWon/local-scribe/main/uninstall.sh)"
```

<details>
<summary><b>By hand: the app only</b> (meetings, voices and models stay)</summary>

<br>

Quit LocalScribe with ⌘Q, then run:

```sh
# microphone and system audio permissions
tccutil reset All io.github.yugwonwon.localscribe

# the app
rm -rf /Applications/LocalScribe.app
```

Install LocalScribe again and your meetings are back.

</details>

<details>
<summary><b>By hand: everything</b> (recordings, meetings, voices and models too)</summary>

<br>

This can't be undone. Export the meetings you want to keep first. Quit LocalScribe with ⌘Q, then run:

```sh
# microphone and system audio permissions
tccutil reset All io.github.yugwonwon.localscribe

# the app
rm -rf /Applications/LocalScribe.app

# recordings, meetings, voices, backups and models
rm -rf ~/Library/Application\ Support/LocalScribe

# settings and caches
defaults delete io.github.yugwonwon.localscribe
rm -rf ~/Library/Caches/io.github.yugwonwon.localscribe
rm -rf ~/Library/HTTPStorages/io.github.yugwonwon.localscribe
rm -rf ~/Library/Saved\ Application\ State/io.github.yugwonwon.localscribe.savedState
```

If a command says that something doesn't exist, it was never created. Carry on with the next one.

</details>

To free up space without uninstalling, delete the models you don't use in **Settings → Models**.

## Privacy

- Recordings, transcripts, voices and summaries are processed and stored on your Mac, in `~/Library/Application Support/LocalScribe`.
- LocalScribe goes online for two things only: downloading models from Hugging Face, and asking GitHub whether there is a new version, when the app opens and once a day after that.
- There is no account and no usage tracking.

## Troubleshooting

| Problem | What to do |
|---|---|
| **Open Anyway** isn't there | Open the app once more, then go straight to System Settings. |
| The app still doesn't open after **Open Anyway** | Check that you downloaded it from this page, then run `xattr -dr com.apple.quarantine /Applications/LocalScribe.app` in Terminal and open it again. |
| A meeting keeps waiting | The models are probably still downloading. See **Settings → Models**. |
| **Standard** can't be selected | It needs macOS 26. Use **Light**. |
| The other side of a call is missing | Turn on **Also record system audio** when you start the meeting, and allow it when macOS asks. |
| A recording has no sound | In **System Settings → Privacy & Security**, check **Microphone** and **Screen & System Audio Recording**. If LocalScribe is already on, turn it off and on again. |
| A name is missing or wrong | Correct it in **Identify speakers**. Later meetings use the correction. |
| Something else | Choose **Status → Open logs folder** in the menu bar and [open an issue](https://github.com/YugwonWon/local-scribe/issues). Check that the log contains nothing private before you attach it. |

## Models

Settings show which models are in use, and you can choose others there.

| Used for | Model | License |
|---|---|---|
| Speech model | [Cohere Transcribe 2](https://huggingface.co/CohereLabs/cohere-transcribe-2.0) | Apache 2.0 |
| Language model | [Gemma 4 26B](https://huggingface.co/mlx-community/gemma-4-26b-a4b-it-4bit), run by [turbo-fieldfare](https://github.com/drumih/turbo-fieldfare) | Apache 2.0 |
| Language model (**Light**, **High quality**) | [Qwen3.5 4B](https://huggingface.co/mlx-community/Qwen3.5-4B-8bit), [Qwen3.5 27B](https://huggingface.co/mlx-community/Qwen3.5-27B-8bit) | Apache 2.0 |
| Speaker separation | [pyannote community-1](https://huggingface.co/pyannote/speaker-diarization-community-1) | CC BY 4.0 |
| Speaker identification | [SpeechBrain ECAPA-TDNN](https://huggingface.co/speechbrain/spkrec-ecapa-voxceleb) | Apache 2.0 |
| Search by meaning | [BGE-M3](https://huggingface.co/BAAI/bge-m3) | MIT |

Each recording is transcribed in one language. LocalScribe has been tested mostly with Korean meetings.

## Build from source

You need Xcode 26, Node.js 22, pnpm and [uv](https://docs.astral.sh/uv/).

```sh
git clone https://github.com/YugwonWon/local-scribe.git
cd local-scribe
pnpm install
pnpm desktop:dev
```

The first run downloads and builds the programs that ship inside the app. It takes a while and needs a free Hugging Face account for one of the models.

[docs/DEVELOPMENT.md](docs/DEVELOPMENT.md) covers setup, tests, packaging, signing and releases.

## Credits and license

LocalScribe is based on [Damwha](https://github.com/Yjason-K/Damwha) by Youngjae Kim (MIT). The logo is set in [Bricolage Grotesque](https://github.com/ateliertriay/bricolage) (SIL OFL 1.1).

LocalScribe is released under the [Apache License 2.0](LICENSE). See [NOTICE](NOTICE) for third-party notices. The licenses of the programs inside the app are in `LocalScribe.app/Contents/Resources/licenses`.
