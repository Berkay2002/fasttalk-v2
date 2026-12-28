# FastTalk model notices

The conversation model manager downloads the exact revisions recorded in `config/models.manifest.json`. The application verifies that signed manifest and every downloaded artifact before activation.

| Model group | Repository and pinned revision | License |
| --- | --- | --- |
| HauhauCS Qwen3.5 9B Q6_K | `HauhauCS/Qwen3.5-9B-Uncensored-HauhauCS-Aggressive@0a41c68809d375475f954be12ba7c40efa56c2a9` | Apache License 2.0 |
| Parakeet CTC 1.1B Q8 | `nvidia/parakeet-ctc-1.1b@20e63a0fed6aedba145b74b826dbd41df0941730` | Creative Commons Attribution 4.0 International |
| Magpie TTS multilingual 357M | `nvidia/magpie_tts_multilingual_357m@452ef560f972c38d5fc16476259aac9456453547` | NVIDIA Open Model License |
| NVIDIA NanoCodec 22 kHz | `nvidia/nemo-nano-codec-22khz-1.89kbps-21.5fps@fc00890b604aa2de298d2641ffc6c5f6caf8c4d7` | NVIDIA Open Model License |
| Silero VAD | `istupakov/silero-vad-onnx@b3e3ee3cce4c11ceb63b1a0b229d916069c1ddf6` | MIT License |
| Smart Turn v3.2 | `pipecat-ai/smart-turn-v3@f766f81d3cfdf7737ac64aad813d91bbfd56bf93` | BSD 2-Clause License |
| Kokoro 82M INT8 bundle | `csukuangfj/kokoro-int8-multi-lang-v1_0@5d6cbe65546edb3ebae8bde976c8ad3438b3f34b` | Apache License 2.0 |

The application shows the license name and source URL from the signed manifest before and after installation. Review the current license text at those URLs before redistribution. Model weights are not stored in this Git repository.

## Desktop vision

The desktop preparation script pins [Qwen3-VL-2B-Instruct-GGUF](https://huggingface.co/Qwen/Qwen3-VL-2B-Instruct-GGUF) at revision `52d6c8ffea26cc873ac5ad116f8631268d7eb503` under Apache License 2.0. It verifies the Q4_K_M model and Q8_0 projector using SHA-256 digests in the script. These files are separate from the signed conversation manifest.

## Desktop semantic search

[MinishLab Potion Base 8M](https://huggingface.co/minishlab/potion-base-8M) at revision `bf8b056651a2c21b8d2565580b8569da283cab23`. The desktop setup verifies the weights and vocabulary.

MIT License

Copyright (c) 2024 Thomas van Dongen

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
