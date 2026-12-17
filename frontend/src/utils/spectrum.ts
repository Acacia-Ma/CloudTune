import { computed, onMounted, onBeforeUnmount, ref, watch, type Ref } from 'vue'
import { motionEnabled } from './motion'

type CaptureAudio = HTMLAudioElement & { captureStream?: () => MediaStream }

// Only opt known music hosts into anonymous CORS. Other remote media keeps
// its original request mode, including any credentials required for playback.
export function spectrumMode(url: string) {
  if (!url || !window.AudioContext || !(HTMLMediaElement.prototype as CaptureAudio).captureStream) return
  try {
    const src = new URL(url, location.href)
    if (src.origin === location.origin || src.protocol === 'data:') return 'local'
    if (/^https?:$/.test(src.protocol) && /(^|\.)music\.126\.net$/.test(src.hostname)) return 'anonymous'
  } catch { /* Let the player handle invalid links. */ }
}

const edges = [40, 72, 105, 150, 210, 290, 400, 590, 880, 1320, 2000, 2700, 3550, 4600, 6000, 7800, 9900, 12600, 16000]

export function frequencyBands(sampleRate: number, fftSize: number) {
  const bins = edges.map(hz => Math.min(fftSize / 2 - 1, Math.max(1, Math.round(hz * fftSize / sampleRate))))
  return bins.slice(1).map((end, i) => ({ start: bins[i], end: Math.max(bins[i] + 1, end) }))
}

export function useSpectrum(audio: Ref<HTMLAudioElement | null>, playing: Ref<boolean>,
  visible: Ref<boolean>, obscured: Ref<boolean>, phone: Ref<boolean>) {
  const visualizer = ref<HTMLElement>()
  const inView = ref(false)
  const enabled = ref(motionEnabled())
  const audible = ref(false)
  const onScreen = computed(() => inView.value && visible.value && !obscured.value)
  const active = computed(() => onScreen.value && playing.value && audible.value)
  let intersection: IntersectionObserver | undefined
  let preferences: MutationObserver | undefined
  let context: AudioContext | undefined

  onMounted(() => {
    preferences = new MutationObserver(() => { enabled.value = motionEnabled() })
    preferences.observe(document.documentElement, { attributes: true, attributeFilter: ['data-motion'] })
    if (visualizer.value && typeof IntersectionObserver !== 'undefined') {
      intersection = new IntersectionObserver(entries => { inView.value = entries[entries.length - 1].isIntersecting })
      intersection.observe(visualizer.value)
    } else inView.value = true
  })

  // Capture a copy only. Never route the player's output through a context
  // that a browser can suspend when the screen locks or the tab is hidden.
  watch(audio, (element, _, cleanup) => {
    audible.value = false
    if (!element) return
    const ready = () => { audible.value = true }
    const reset = () => { audible.value = false }
    element.addEventListener('playing', ready)
    element.addEventListener('emptied', reset)
    element.addEventListener('pause', reset)
    cleanup(() => {
      element.removeEventListener('playing', ready)
      element.removeEventListener('emptied', reset)
      element.removeEventListener('pause', reset)
    })
  })

  watch([audio, active, enabled], (_, __, cleanup) => {
    const el: CaptureAudio | null = audio.value
    const root = visualizer.value
    if (!el?.captureStream || !root || !active.value || !enabled.value) return
    const mode = spectrumMode(el.currentSrc || el.src)
    if (!mode || (mode === 'anonymous' && !el.crossOrigin)) return
    let stream: MediaStream | undefined
    let source: MediaStreamAudioSourceNode | undefined
    let frame = 0
    let stopped = false
    // Wait at the baseline instead of flashing the simulated wave on resume.
    root.setAttribute('data-warming', '')
    const fallback = window.setTimeout(() => root.removeAttribute('data-warming'), 450)
    const bars = Array.from(root.querySelectorAll<HTMLElement>('.visualizer-bar'))
    const stop = () => {
      if (stopped) return
      stopped = true
      clearTimeout(fallback)
      root.removeAttribute('data-warming')
      cancelAnimationFrame(frame)
      source?.disconnect()
      stream?.getTracks().forEach(track => track.stop())
      root.removeAttribute('data-live')
      bars.forEach(bar => bar.style.removeProperty('--level'))
    }
    cleanup(stop)
    try {
      const ctx = context ??= new AudioContext()
      const start = () => {
        if (stopped || ctx.state !== 'running') return
        stream = el.captureStream!()
        source = ctx.createMediaStreamSource(stream)
        const analyser = ctx.createAnalyser()
        analyser.fftSize = 2048
        analyser.smoothingTimeConstant = .45
        analyser.minDecibels = -86
        analyser.maxDecibels = -12
        source.connect(analyser)
        const bins = new Uint8Array(analyser.frequencyBinCount)
        const bands = frequencyBands(ctx.sampleRate, analyser.fftSize)
        const levels = new Float32Array(bars.length)
        let last = performance.now(), next = 0
        const draw = (now: number) => {
          if (ctx.state !== 'running' || !stream?.active) return stop()
          frame = requestAnimationFrame(draw)
          if (now < next - 1) return
          const interval = 1000 / (phone.value ? 24 : 30)
          next = (now - next >= interval ? now : next) + interval
          const dt = Math.max(0, Math.min(100, now - last))
          last = now
          if (el.seeking) bins.fill(0)
          else analyser.getByteFrequencyData(bins)
          // Keep the CSS fallback until the capture actually yields audio.
          if (!root.hasAttribute('data-live')) {
            if (!bins.some(Boolean)) return
            clearTimeout(fallback)
            root.removeAttribute('data-warming')
            root.setAttribute('data-live', '')
          }
          for (let i = 0; i < bands.length; i++) {
            const { start, end } = bands[i]
            let peak = 0
            for (let j = start; j < end; j++) peak = Math.max(peak, bins[j])
            const target = Math.min(1, (peak / 255) ** 2 * (1 + i * .025))
            const tau = target > levels[i] ? 55 : 205
            levels[i] += (target - levels[i]) * (1 - Math.exp(-dt / tau))
            bars[i].style.setProperty('--level', Math.max(.055, levels[i]).toFixed(3))
          }
        }
        frame = requestAnimationFrame(draw)
      }
      if (ctx.state === 'running') start()
      else void ctx.resume().then(start).catch(stop)
    } catch { stop() }
  }, { flush: 'post' })

  onBeforeUnmount(() => {
    preferences?.disconnect()
    intersection?.disconnect()
    void context?.close().catch(() => {})
  })
  return { visualizer, spectrumActive: active }
}
