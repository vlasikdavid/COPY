// Звук мікрофона → 16-бітний PCM порціями по 100 мс.
class Pcm extends AudioWorkletProcessor {
  constructor() {
    super()
    this.out = new Int16Array(sampleRate / 10)
    this.n = 0
    this.sum = 0
  }
  process([input]) {
    const ch = input[0]
    if (!ch) return true
    for (let i = 0; i < ch.length; i++) {
      // Мікшер подає канали окремо: зводимо в один.
      let v = 0
      for (const c of input) v += c[i]
      v = Math.max(-1, Math.min(1, v / input.length))
      this.sum += v * v
      this.out[this.n++] = v * 32767
      if (this.n === this.out.length) {
        const buffer = this.out.buffer
        this.port.postMessage({ buffer, level: Math.sqrt(this.sum / this.n) }, [buffer])
        this.out = new Int16Array(sampleRate / 10)
        this.n = 0
        this.sum = 0
      }
    }
    return true
  }
}
registerProcessor('pcm', Pcm)
