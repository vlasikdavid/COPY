// Звук мікрофона → 16-бітний PCM порціями по 100 мс.
class Pcm extends AudioWorkletProcessor {
  constructor(options) {
    super()
    // all: сума всіх каналів мікшера (тихі канали не послаблюють голос), інакше середнє перших двох
    this.all = !!options.processorOptions?.all
    this.out = new Int16Array(sampleRate / 10)
    this.n = 0
    this.sum = 0
  }
  process([input]) {
    const ch = input[0]
    if (!ch) return true
    for (let i = 0; i < ch.length; i++) {
      const count = this.all ? input.length : Math.min(2, input.length)
      let v = 0
      for (let c = 0; c < count; c++) v += input[c][i]
      v = Math.max(-1, Math.min(1, this.all ? v : v / count))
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
