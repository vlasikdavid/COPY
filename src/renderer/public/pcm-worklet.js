// Звук мікрофона → 16-бітний PCM порціями по 100 мс. stereo: два канали поперемінно, для запису.
class Pcm extends AudioWorkletProcessor {
  constructor({ processorOptions }) {
    super()
    this.stereo = !!processorOptions?.stereo
    this.size = (sampleRate / 10) * (this.stereo ? 2 : 1)
    this.out = new Int16Array(this.size)
    this.n = 0
    this.sum = 0
    this.peaks = []
    this.scale = 1
  }
  push(v) {
    v = Math.max(-1, Math.min(1, v))
    this.sum += v * v
    this.out[this.n++] = v * 32767
    if (this.n < this.size) return
    const buffer = this.out.buffer
    this.port.postMessage({ buffer, level: Math.sqrt(this.sum / this.n) }, [buffer])
    this.out = new Int16Array(this.size)
    this.n = 0
    this.sum = 0
  }
  process([input]) {
    const frames = input[0]?.length
    if (!frames) return true
    // Мікшер подає канали окремо. Ділимо лише на ті, де є сигнал: інакше один мікрофон серед 32 каналів ледь чутно.
    let active = 0
    input.forEach((c, k) => {
      let peak = 0
      for (const v of c) peak = Math.max(peak, Math.abs(v))
      this.peaks[k] = Math.max(peak, (this.peaks[k] ?? 0) * 0.998)
      if (this.peaks[k] > 0.003) active++
    })
    const target = 1 / Math.max(1, active)
    for (let i = 0; i < frames; i++) {
      if (this.stereo && input.length <= 2) {
        this.push(input[0][i])
        this.push((input[1] ?? input[0])[i])
        continue
      }
      // Плавно: стрибок гучності було б чутно клацанням.
      this.scale += (target - this.scale) * 0.001
      let v = 0
      for (const c of input) v += c[i]
      this.push(v * this.scale)
      if (this.stereo) this.push(v * this.scale)
    }
    return true
  }
}
registerProcessor('pcm', Pcm)
