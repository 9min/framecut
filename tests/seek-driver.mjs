// Reuse exactly the same seek order and display timing for all benchmark builds.
export async function measureSeek(page, frames, sampleCount) {
  return page.evaluate(
    async ({ frames, sampleCount }) => {
      const canvas = document.querySelector('canvas')
      const seek = []
      let seed = 337,
        prior = 0
      for (let i = 0; i < sampleCount; i++) {
        seed = (seed * 16807) % 2147483647
        let f = Math.floor((seed / 2147483647) * frames)
        if (f === prior) f = (f + 1) % frames
        const button = document.querySelector('button[aria-label="재생 위치"]')
        button.click()
        await new Promise((r) => requestAnimationFrame(r))
        const input = document.querySelector('input[aria-label="재생 위치"]')
        const when = performance.now()
        input.value = String(f / 30)
        input.blur()
        while (canvas.dataset.frame !== String(f)) {
          if (performance.now() - when > 1500)
            throw Error('seek failed at ' + f + ' got ' + canvas.dataset.frame)
          await new Promise((r) => requestAnimationFrame(r))
        }
        seek.push(performance.now() - when)
        prior = f
      }
      return seek
    },
    { frames, sampleCount },
  )
}
