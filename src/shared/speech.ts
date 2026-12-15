/**
 * Speech-to-text models that run on the tester's computer (open source, free).
 * Files come from Hugging Face once, are kept in the user data folder and work offline.
 */
export interface SpeechModel {
  id: string
  label: string
  /** Hugging Face repository with ONNX weights for Transformers.js. */
  repo: string
  /** Approximate download size in MB (8-bit weights). */
  sizeMb: number
  languages: 'english' | 'multilingual'
  license: string
  note: string
}

export const SPEECH_MODELS: SpeechModel[] = [
  { id: 'moonshine-base', label: 'Moonshine Base', repo: 'onnx-community/moonshine-base-ONNX', sizeMb: 67, languages: 'english', license: 'MIT', note: 'Fast and accurate for English commands. Recommended.' },
  { id: 'moonshine-tiny', label: 'Moonshine Tiny', repo: 'onnx-community/moonshine-tiny-ONNX', sizeMb: 32, languages: 'english', license: 'MIT', note: 'Smallest and quickest, for older computers.' },
  { id: 'whisper-base', label: 'Whisper Base', repo: 'onnx-community/whisper-base', sizeMb: 82, languages: 'multilingual', license: 'MIT', note: 'About 100 languages.' },
  { id: 'whisper-small', label: 'Whisper Small', repo: 'onnx-community/whisper-small', sizeMb: 254, languages: 'multilingual', license: 'MIT', note: 'More accurate in many languages; slower.' },
]

/** Weight files used (8-bit quantized); the small JSON and text files at the root are also fetched. */
export const SPEECH_MODEL_FILES = ['onnx/encoder_model_quantized.onnx', 'onnx/decoder_model_merged_quantized.onnx']

/** Scheme that serves downloaded models to the app's own windows. */
export const MODELS_SCHEME = 'tw-models'

export function speechModel(id: string): SpeechModel | undefined {
  return SPEECH_MODELS.find((m) => m.id === id)
}

export interface SpeechModelStatus {
  id: string
  installed: boolean
  /** Bytes on disk when installed. */
  bytes: number
}

export interface SpeechDownloadProgress {
  id: string
  loaded: number
  total: number
  done: boolean
  error?: string
}
