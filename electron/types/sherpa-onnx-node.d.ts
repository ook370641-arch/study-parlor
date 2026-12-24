declare module 'sherpa-onnx-node' {
  export type Waveform = { samples: Float32Array; sampleRate: number }
  export type SpeechSegment = { start: number; samples: Float32Array }

  export interface OfflineStream {
    acceptWaveform(obj: Waveform): void
  }

  export interface OfflineRecognizerResult {
    text: string
    tokens?: string[]
    timestamps?: number[]
    emotion?: string
    event?: string
  }

  export interface OfflineRecognizer {
    createStream(): OfflineStream
    decode(stream: OfflineStream): void
    decodeAsync(stream: OfflineStream): Promise<OfflineRecognizerResult>
    getResult(stream: OfflineStream): OfflineRecognizerResult
  }

  export interface Vad {
    acceptWaveform(samples: Float32Array): void
    isEmpty(): boolean
    front(enableExternalBuffer?: boolean): SpeechSegment
    pop(): void
    flush(): void
    clear(): void
  }

  export const OfflineRecognizer: new (config: Record<string, unknown>) => OfflineRecognizer
  export const Vad: new (config: Record<string, unknown>, bufferSizeInSeconds: number) => Vad
}
