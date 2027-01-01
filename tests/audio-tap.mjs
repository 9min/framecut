export async function tapPlayback(page) {
  await page.evaluate(async () => {
    // Tap the actual sum routed to the output device. All branches pass through
    // the same observer, including any old audio inadvertently left scheduled.
    const ac = new AudioContext({ sampleRate: 48000 })
    await ac.resume()
    const url = URL.createObjectURL(
      new Blob(
        [
          `class Record extends AudioWorkletProcessor {
     process(input) {
       const channel=input[0][0]
       if(channel)this.port.postMessage({t:currentFrame,data:channel})
       return true
     }
   }
   registerProcessor('tap',Record)`,
        ],
        { type: 'text/javascript' },
      ),
    )
    await ac.audioWorklet.addModule(url)
    URL.revokeObjectURL(url)
    const tap = new AudioWorkletNode(ac, 'tap')
    const connect = AudioNode.prototype.connect
    tap.connect(ac.destination)
    window.timelinePcm = new Float32Array(ac.sampleRate * 20)
    // Chrome can label consecutive, distinct render quanta with the same
    // currentFrame at graph changes. Keep both buffers, but leave missing
    // samples at zero whenever the device timestamp actually jumps ahead.
    let previous = -1
    window.duplicateTags = 0
    tap.port.onmessage = ({ data: { t, data } }) => {
      if (t === previous) {
        t += data.length
        window.duplicateTags++
      }
      previous = t
      if (t + data.length <= window.timelinePcm.length) window.timelinePcm.set(data, t)
    }
    window.AudioContext = class {
      constructor() {
        return ac
      }
    }
    AudioNode.prototype.connect = function (dest, ...args) {
      if (dest === ac.destination) connect.call(this, tap)
      return connect.call(this, dest, ...args)
    }
    const start = AudioBufferSourceNode.prototype.start
    AudioBufferSourceNode.prototype.start = function (when, ...args) {
      window.originSample ??= Math.round(when * ac.sampleRate)
      return start.call(this, when, ...args)
    }
  })
}
