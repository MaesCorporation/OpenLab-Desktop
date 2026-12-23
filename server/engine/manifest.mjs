// Pinned downloads of the built-in engine: official llama.cpp release binaries and
// suggested models. Every file has its exact size and SHA-256 (GitHub release digests
// and Hugging Face LFS object ids): anything else is refused before it is used.

/** llama.cpp v1.1.0 (stable release, build b12774), MIT. */
export const ENGINE_TAG = 'b12774';
const asset = (file, size, sha256) => ({
  file,
  size,
  sha256,
  url: `https://github.com/ggml-org/llama.cpp/releases/download/${ENGINE_TAG}/${file}`,
});

/** Vulkan builds also carry the CPU backends: one download works with or without a GPU. */
export const ENGINE_BUILDS = {
  'win32-x64': asset('llama-b12774-bin-win-vulkan-x64.zip', 39160850, 'd29a16265d26ef7598209caaf1a544cbfa6abe2858c24b0ce4ae6bff87a76f22'),
  'win32-arm64': asset('llama-b12774-bin-win-vulkan-arm64.zip', 26792315, 'f361ee4fe49562933b2b795519bc39174eebcb2b4cf61f4ad0cc5fb42abe9e53'),
  'darwin-arm64': asset('llama-b12774-bin-macos-arm64.tar.gz', 16889601, '70311c4751ed3221e63f47769327dd088d7400f76dcfb81c66ec843db165814d'),
  'darwin-x64': asset('llama-b12774-bin-macos-x64.tar.gz', 12619002, '0368e3dbdae70065a928c130aa235efc84090bb7817c3267998f00df4e6ed862'),
  'linux-x64': asset('llama-b12774-bin-ubuntu-vulkan-x64.tar.gz', 37166104, '75b7044df1232bd5bc78ffc753f14a5a44d9f3b5c67228b6103705c57084d02d'),
  'linux-arm64': asset('llama-b12774-bin-ubuntu-vulkan-arm64.tar.gz', 30138118, 'e5023727501802ee7692396cf2a018790bb2f0acf989d8c8964bb44ea2b25c7b'),
};

/**
 * Suggested models, smallest first. All Apache-2.0, not gated on Hugging Face.
 * `kv`: memory of the conversation, in bytes, computed from each model's config.json (2 x layers with full
 * attention x key-value heads x head size x 2 bytes; `fixed` for the layers that only look at a short window).
 * `projector`: its second file, which lets it see pictures; same repository, same revision, checked the same way.
 * `moe`: a mixture of experts, which reads a part of itself for each word.
 */
export const MODEL_CATALOG = [
  {
    name: 'Qwen 3.5 0.8B',
    repo: 'ggml-org/Qwen3.5-0.8B-GGUF',
    revision: '1c0b5292de5ccd62235595d1557c0d70d46c3d9d',
    file: 'Qwen3.5-0.8B-Q8_0.gguf',
    kv: { perToken: 12288 },
    size: 833590240,
    sha256: '49738991d8d1441056f9048043a518bf61ff8c83bb51eed9b621358f7797da30',
    projector: { file: 'mmproj-Qwen3.5-0.8B-Q8_0.gguf', size: 115923616, sha256: '6c956be1be0cedf25f0c0452c0ec3d084608a5207ffca064f28ced88ace4d84d' },
    license: 'Apache-2.0',
    use: ['Très léger, mais se trompe souvent', 'Very light, but often wrong'],
  },
  {
    name: 'Qwen 3.5 4B',
    repo: 'unsloth/Qwen3.5-4B-GGUF',
    revision: 'e87f176479d0855a907a41277aca2f8ee7a09523',
    file: 'Qwen3.5-4B-Q4_K_M.gguf',
    kv: { perToken: 32768 },
    size: 2740937888,
    sha256: '00fe7986ff5f6b463e62455821146049db6f9313603938a70800d1fb69ef11a4',
    projector: { file: 'mmproj-F16.gguf', size: 672423616, sha256: 'cd88edcf8d031894960bb0c9c5b9b7e1fea6ebee02b9f7ce925a00d12891f864' },
    license: 'Apache-2.0',
    use: ['Bon équilibre pour tous les jours', 'Good everyday balance'],
  },
  {
    name: 'Qwen 3.5 9B',
    repo: 'unsloth/Qwen3.5-9B-GGUF',
    revision: '3885219b6810b007914f3a7950a8d1b469d598a5',
    file: 'Qwen3.5-9B-Q4_K_M.gguf',
    kv: { perToken: 32768 },
    size: 5680522464,
    sha256: '03b74727a860a56338e042c4420bb3f04b2fec5734175f4cb9fa853daf52b7e8',
    projector: { file: 'mmproj-F16.gguf', size: 918166080, sha256: 'f70dc3509053962b0d0d3ee8a7eacebf5d60aa560cad78254ae8698516ae029f' },
    license: 'Apache-2.0',
    use: ['Plus précis, pour les ordinateurs récents', 'More accurate, for recent computers'],
  },
  {
    name: 'Gemma 4 12B',
    repo: 'unsloth/gemma-4-12b-it-GGUF',
    revision: 'fc034cfff751157913579611efad8462ac1be606',
    file: 'gemma-4-12b-it-Q4_K_M.gguf',
    kv: { perToken: 16384, fixed: 503316480 },
    size: 7121861440,
    sha256: '0a270ec9fe6b34f4a0d33992b6135117b484ebc4766ab76b51d4ae8c457e4c42',
    projector: { file: 'mmproj-F16.gguf', size: 175115840, sha256: '91f086971e56d7a7d8d39e271873fccdb49541bd259d6e02c401a4f1cb7a219e' },
    license: 'Apache-2.0',
    use: ['Rédaction soignée', 'Polished writing'],
  },
  {
    name: 'gpt-oss 20B',
    repo: 'ggml-org/gpt-oss-20b-GGUF',
    revision: '41e8a94d15d62070b36cf4553a0250717ecf46b8',
    file: 'gpt-oss-20b-MXFP4.gguf',
    kv: { perToken: 24576, fixed: 15728640 },
    moe: true,
    size: 12109566624,
    sha256: '27cd6c432c7672cb812a92f611cf3ba7bbc35928262bb1e1253ff4ee6ae35901',
    license: 'Apache-2.0',
    use: ['Raisonnement, pour les machines puissantes', 'Reasoning, for powerful machines'],
  },
];

/** Dictation (speech to text): the model and its sound projector. */
export const VOICE_MODEL = {
  name: 'Qwen3-ASR 0.6B',
  repo: 'ggml-org/Qwen3-ASR-0.6B-GGUF',
  revision: 'b98bf4381df3b400b929dcaff0dc83b6dafe221b',
  file: 'Qwen3-ASR-0.6B-Q8_0.gguf',
  size: 804749536,
  sha256: '05c9e10cecb37f6fc0cac0e786195dba82f12c15021f0b8a09473dbf3b6f090d',
  projector: {
    file: 'mmproj-Qwen3-ASR-0.6B-Q8_0.gguf',
    size: 214392544,
    sha256: '3b5e371a03e7d14bc1b5a66f38ff3c5eec3a99b3f96deb72b3814da9adafb16d',
  },
  license: 'Apache-2.0',
};
