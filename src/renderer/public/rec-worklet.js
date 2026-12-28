// Запис: до двох каналів без змін, 16 біт, порціями по 0,1 с.
class Rec extends AudioWorkletProcessor {
  constructor() {
    super()
    this.size = Math.round(sampleRate / 10)
    this.out = new Int16Array(this.size * 2)
    this.n = 0
  }
  process([input]) {
    const l = input[0]
    if (!l) return true
    const r = input[1] ?? l
    for (let i = 0; i < l.length; i++) {
      this.out[this.n * 2] = Math.max(-1, Math.min(1, l[i])) * 32767
      this.out[this.n * 2 + 1] = Math.max(-1, Math.min(1, r[i])) * 32767
      if (++this.n === this.size) {
        this.port.postMessage(this.out.buffer, [this.out.buffer])
        this.out = new Int16Array(this.size * 2)
        this.n = 0
      }
    }
    return true
  }
}
registerProcessor('rec', Rec)
