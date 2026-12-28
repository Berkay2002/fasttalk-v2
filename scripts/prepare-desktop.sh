#!/usr/bin/env bash
# Linux and macOS counterpart of Prepare-Desktop.ps1: fetches the pinned models and workers.
# The checkout is filled by default, which is where a debug build looks.
set -euo pipefail

root="$(cd "$(dirname "$0")/.." && pwd)"
dest="$root"
voice=""
for option in "$@"; do
  case "$option" in
    --voice) voice=1 ;;
    --install)
      case "$(uname -s)" in
        Darwin) dest="$HOME/Library/Application Support/com.fasttalk.desktop" ;;
        *) dest="${XDG_DATA_HOME:-$HOME/.local/share}/com.fasttalk.app" ;;
      esac
      ;;
    *)
      echo "Usage: $0 [--voice] [--install]"
      echo "  --voice    also fetch speech recognition and Kokoro (about 1.3 GB, needs Node and Rust)"
      echo "  --install  fill the installed app's data folder instead of this checkout"
      exit 2
      ;;
  esac
done

digest() {
  if command -v sha256sum >/dev/null; then sha256sum "$1"; else shasum -a 256 "$1"; fi | cut -d' ' -f1
}

fetch() { # <file> <url> <sha256>
  if [ -f "$1" ] && [ "$(digest "$1")" = "$3" ]; then return; fi
  mkdir -p "$(dirname "$1")"
  curl --fail --silent --show-error --location --retry 3 --output "$1.partial" "$2" </dev/null
  if [ "$(digest "$1.partial")" != "$3" ]; then
    echo "Could not verify $1" >&2
    exit 1
  fi
  mv "$1.partial" "$1"
}

unpack() { # <folder> <url> <sha256>, keeps the archive's single top folder out of the path
  if [ "$(cat "$1/.archive" 2>/dev/null || true)" = "$3" ]; then return; fi
  local archive="$dest/.cache/$(basename "$2")"
  fetch "$archive" "$2" "$3"
  rm -rf "$1"
  mkdir -p "$1"
  tar -xzf "$archive" -C "$1" --strip-components=1
  rm "$archive"
  echo "$3" >"$1/.archive"
}

llama=https://github.com/ggml-org/llama.cpp/releases/download/b13742
nemo=https://github.com/NVIDIA/NeMo-Speech.cpp/releases/download/v0.4.0
case "$(uname -s)-$(uname -m)" in
  Linux-x86_64)
    # The Vulkan builds use any GPU with a driver. Live speech needs one, vision does not.
    llama_build="llama-b13742-bin-ubuntu-vulkan-x64.tar.gz ffe3389c199e9f3413257ffea29703933054609b18ab0c1fd69102c100b3a938"
    nemo_build="nemo-speech-0.4.0-linux-x86_64-vulkan.tar.gz b142c2091143622086aeff41dbef3981de402b8b104d5aa5de0f233e6fff6dcd" ;;
  Linux-aarch64)
    llama_build="llama-b13742-bin-ubuntu-arm64.tar.gz 2d37964595b1d76347eb628007e3258cde3161f23045f2876f8aa3d7369591e6"
    nemo_build="nemo-speech-0.4.0-linux-aarch64-vulkan.tar.gz 9867f4f849837868d0b8f858b2710dd50e29900c3040dad16878d80b701061ad" ;;
  Darwin-arm64)
    llama_build="llama-b13742-bin-macos-arm64.tar.gz afc6dce7304007d95bc34ade09f843f3831ae0c4e4624cec452fda6aa17bf4c1"
    nemo_build="nemo-speech-0.4.0-macos-aarch64-metal.tar.gz 0062fde374788ef9dd723154d8f07c4e208520678e8273adaf562d4682887a09" ;;
  *) echo "No pinned workers for $(uname -s) $(uname -m)" >&2; exit 1 ;;
esac

echo "Preparing local vision and search in $dest"
potion=https://huggingface.co/minishlab/potion-base-8M/resolve/bf8b056651a2c21b8d2565580b8569da283cab23
fetch "$dest/.cache/potion/model.safetensors" "$potion/model.safetensors" f65d0f325faadc1e121c319e2faa41170d3fa07d8c89abd48ca5358d9a223de2
fetch "$dest/.cache/potion/vocab.txt" "$potion/vocab.txt" 1394523a67ddd404a825428018c0582a6998bcfa044ecbcbf1f4d71adb94c61c
vision=https://huggingface.co/Qwen/Qwen3-VL-2B-Instruct-GGUF/resolve/52d6c8ffea26cc873ac5ad116f8631268d7eb503
fetch "$dest/.cache/Qwen3VL-2B-Instruct-Q4_K_M.gguf" "$vision/Qwen3VL-2B-Instruct-Q4_K_M.gguf" 089d75c52f4b7ffc56ba998ffc50aae89fcafc755f9e7208aacca281dca6c2ae
fetch "$dest/.cache/mmproj-Qwen3VL-2B-Instruct-Q8_0.gguf" "$vision/mmproj-Qwen3VL-2B-Instruct-Q8_0.gguf" f9a68fabba69c3b81e153367b2c7521030b0fa8bb0de400c9599c8e6725f9c82
unpack "$dest/runtime/llm" "$llama/${llama_build% *}" "${llama_build#* }"

if [ -n "$voice" ]; then
  echo "Preparing local speech"
  unpack "$dest/runtime/asr" "$nemo/${nemo_build% *}" "${nemo_build#* }"
  ln -sf bin/nemo-speech "$dest/runtime/asr/nemo-speech"
  node -e '
    const { models } = require(process.argv[1]);
    const wanted = ["silero-vad", "smart-turn", "parakeet-ctc", "kokoro"];
    for (const m of models.filter((m) => wanted.includes(m.id)))
      for (const a of m.artifacts)
        console.log([m.legacyRoot + "/" + a.path, `https://huggingface.co/${m.repository}/resolve/${m.revision}/${a.remotePath.split("/").map(encodeURIComponent).join("/")}`, a.sha256].join("\t"));
  ' "$root/config/models.manifest.json" | while IFS=$'\t' read -r file url sha; do
    fetch "$dest/$file" "$url" "$sha"
  done
  cargo build --manifest-path "$root/Cargo.toml" --release --locked --package fasttalk-kokoro-worker
  mkdir -p "$dest/runtime/tts"
  cp "${CARGO_TARGET_DIR:-$root/target}/release/fasttalk-kokoro-worker" "$dest/runtime/tts/kokoro-worker"
fi
echo "Done"
