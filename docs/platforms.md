# FastTalk on Windows, Linux and macOS

The same app and commands run on all three systems. What differs is which part of the system does the work. `desktop_support` reports what is available on the current computer and what to install when something is missing.

Windows and Linux have been run. On macOS 27.3 the app builds and starts, and its windows, menus and shortcuts work. Sharing a window, filling fields, speech and agents have not been tried there yet. The [Mac checklist](#mac-checklist) lists them.

| Feature | Windows | Linux | macOS 14 or later |
| --- | --- | --- | --- |
| Share one window | Windows Graphics Capture | X11 Composite | Quartz window capture |
| Read text | Windows OCR | Tesseract, installed separately | Apple Vision |
| Local vision and chat | llama.cpp, CUDA | llama.cpp, Vulkan or processor | llama.cpp, Metal |
| Local speech | Parakeet and Kokoro | The same models, Parakeet on a Vulkan graphics card | The same models, Parakeet on Metal |
| Fill a field | UI Automation | AT-SPI accessibility | Accessibility permission |
| Global shortcuts | Yes | X11 session only | Yes |
| Start at login | Run key | `~/.config/autostart` | LaunchAgent |
| Notebook key | DPAPI | GNOME Keyring or KWallet | Keychain |
| Claude Code, Codex, Hermes | Yes | Yes | Yes |

Magpie voices and the NVIDIA profiles of the voice lab remain Windows only. Kokoro is the voice elsewhere.

## Set up Linux

You need Node 22.13 or later, Rust, and these packages on Ubuntu or Debian:

```bash
sudo apt install libwebkit2gtk-4.1-dev libgtk-3-dev libayatana-appindicator3-dev librsvg2-dev libasound2-dev \
  tesseract-ocr xdg-utils gnome-keyring
```

Install a Tesseract language pack such as `tesseract-ocr-swe` for each language you read. FastTalk uses all installed languages.

```bash
./scripts/prepare-desktop.sh --voice
cd app && npm ci && npm run tauri dev
```

The script downloads about 1.6 GB for vision and search, and another 1.3 GB with `--voice`, which also compiles the Kokoro worker. Each file is checked against a pinned SHA-256. Leave out `--voice` for a companion you only type to.

Build packages with `npm run tauri build`. The result is a `.deb` and an AppImage in `target/release/bundle`. They hold the app but no models or workers. Fill the data folder of an installed app from a checkout:

```bash
./scripts/prepare-desktop.sh --voice --install
```

If the Tauri CLI stops because `tauri` and `@tauri-apps/api` have different minor versions, add `-- --ignore-version-mismatches` or update the npm package.

## Set up macOS

Install the Xcode command line tools, Node and Rust. Run the same script and commands as on Linux. The packages are an `.app` and a `.dmg`. Only Apple silicon has pinned workers. If the `.dmg` step stops because Finder does not answer, run the build with `CI=true`, which skips arranging its window.

macOS asks for Screen Recording when you first reach for the window list. Allow FastTalk in System Settings and restart it. Accessibility is needed to fill a field or to raise one particular window of an app. The microphone is requested when you turn it on. A build is signed only for the Mac that made it, and can lose these permissions every time it is rebuilt. To give the app to others, set `APPLE_SIGNING_IDENTITY` to a Developer ID and notarize it.

## What FastTalk looks for

- **Agents:** `FASTTALK_ADAPTER_PREFIX`, then `NPM_CONFIG_PREFIX`, then the adapter commands on PATH. An app started from a launcher has a short PATH. FastTalk therefore also looks in the npm prefix from `~/.npmrc`, nvm, fnm, Volta, mise, asdf, Bun, pnpm, Homebrew and `~/.local/bin`.
- **Workers:** the bundled `runtime` folder first, then `llama-server`, `nemo-speech` and `kokoro-worker` on PATH. `llama-server` picks the graphics card by itself.
- **Models:** `.cache` in the checkout for a development build. An installed app uses `~/.local/share/com.fasttalk.app` or `~/Library/Application Support/com.fasttalk.desktop`. The Mac has its own name because macOS takes a folder that ends in `.app` for a program and can refuse to write in it.

Stopping a session ends the agent and everything it started. Workers and agents also end if FastTalk is killed. A tool that an agent detached on purpose can survive a kill of FastTalk itself, though not a normal stop.

## Known limits

- **Private browser windows on Linux.** Chrome gives an incognito window the same title and class as any other. FastTalk excludes browsers started with `--incognito`, `--inprivate` or `--private-window`, and windows with an English private-browsing title. An incognito window opened from an ordinary Chrome window is listed and can be shared. Pin one window instead of following the foreground while you browse privately.
- **Wayland.** Only apps that run through XWayland can be listed or shared, and there are no global shortcuts. Log in with an X11 session for everything. There is no fallback to capturing the whole screen.
- **Tray.** GNOME needs the AppIndicator extension, which Ubuntu includes. Without a tray, FastTalk refuses to hide, because nothing could bring it back. Linux trays show no tooltip.
- **Speech on Linux.** Live recognition needs a graphics card with a Vulkan driver. On a GTX 1650 the text is ready about 0.1 seconds after you stop speaking. An eight-core i9-9980HK alone never caught up, so FastTalk reports speech as unavailable without a card. The first sentence after installation takes several seconds extra. Speaking through a real microphone has not been tried on Linux yet.
- **Cards with 4 GB.** Local vision takes most of the memory. Turn on the microphone before asking about a window, and both fit. In the other order speech can fail to start.
- **Text recognition on Linux.** Tesseract can miss small text next to a coloured frame, such as the label of a focused field.
- **Filling on Linux.** The other app must have its accessibility support switched on. Chrome and Electron apps usually need `--force-renderer-accessibility`.
- **Notebook.** The key lives in the system keychain. Without one the notebook is not saved. A notebook cannot be moved to another computer by copying its file.

## Model manifest

`config/models.manifest.json` was signed on a checkout with Windows line endings, and a signature covers exact bytes. `.gitattributes` keeps those line endings on every system. Do not convert the file. FastTalk refuses to start when the signature does not match.

## Mac checklist

Run `./scripts/prepare-desktop.sh --voice`, then `cd app && npm ci && npm run tauri build`. Try both the development build and the `.app` started from Finder.

1. **Screen Recording.** The first window list triggers the system question. Before permission the error says what to allow. After permission and a restart the list has titles.
2. **Exclusions.** Keychain Access, Passwords, 1Password and FastTalk itself are absent, also with macOS in Swedish. Check private windows in Safari, Chrome and Firefox by title.
3. **Capture.** A window covered by another still updates. Only that window is in the picture, including on a Retina display. Minimizing pauses it.
4. **Follow the foreground.** The source changes with the active app, and the last view is held while FastTalk has focus.
5. **Text.** Vision returns lines, and a highlight in the preview sits on the right words.
6. **Focus.** The window comes forward with and without Accessibility. The outline is placed correctly on a second display and disappears after three seconds.
7. **Fill.** A named, empty field in Safari and TextEdit is filled. A password field and a field with text are refused. Without the permission the error names it.
8. **Notebook.** Saving, quitting and opening again works. Note whether the keychain asks for a password after each rebuild.
9. **Tray and Dock.** Hide to the menu bar, return from its menu and from the Dock. A second launch shows the first window.
10. **Shortcuts.** Ctrl + Option + Shift + X stops the session. Ctrl + Option + Space may collide with the shortcut for input sources.
11. **Start at login.** Turn it on, log out and in, and turn it off again.
12. **Agents.** Started from Finder, FastTalk finds Claude Code, Codex and Hermes. Stop leaves no `node` or agent processes behind.
13. **Local vision.** `llama-server` answers a question about a shared window and uses Metal.
14. **Speech.** `nemo-speech` starts through the link in `runtime/asr`, `kokoro-worker` starts, the microphone question appears, and a spoken reply plays.
15. **Quit.** Quit from the menu, with Cmd + Q and with Force Quit. No worker is left.
