<script lang="ts">
  import { onMount } from 'svelte';

  let canvas = $state<HTMLCanvasElement | null>(null);

  interface Particle {
    nx: number;
    ny: number;
    phase: number;
    scale: number;
  }

  const PALETTE: Array<[number, number, number]> = [
    [34, 211, 238],  // electric cyan
    [56, 189, 248],  // sky sapphire
    [129, 140, 248], // soft indigo
    [192, 132, 252], // orchid violet
    [244, 114, 182], // aurora rose
  ];

  function samplePalette(t: number): [number, number, number] {
    const wrapped = ((t % 1) + 1) % 1;
    const scaled = wrapped * PALETTE.length;
    const i0 = Math.floor(scaled) % PALETTE.length;
    const i1 = (i0 + 1) % PALETTE.length;
    const f = scaled - Math.floor(scaled);
    const c0 = PALETTE[i0];
    const c1 = PALETTE[i1];
    return [
      Math.round(c0[0] + (c1[0] - c0[0]) * f),
      Math.round(c0[1] + (c1[1] - c0[1]) * f),
      Math.round(c0[2] + (c1[2] - c0[2]) * f),
    ];
  }

  onMount(() => {
    const el = canvas;
    if (!el) return;
    const ctx = el.getContext('2d');
    if (!ctx) return;

    const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;

    let width = 0;
    let height = 0;
    let dpr = 1;
    let rafId = 0;
    let particles: Particle[] = [];

    function buildParticles() {
      const spacing = width < 640 ? 38 : 34;
      const cols = Math.max(10, Math.ceil(width / spacing) + 2);
      const rows = Math.max(10, Math.ceil(height / spacing) + 2);
      const list: Particle[] = [];

      for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) {
          const jx = (Math.random() - 0.5) * 0.78;
          const jy = (Math.random() - 0.5) * 0.78;
          list.push({
            nx: (c + 0.5 + jx) / cols,
            ny: (r + 0.5 + jy) / rows,
            phase: Math.random() * Math.PI * 2,
            scale: 0.78 + Math.random() * 0.44,
          });
        }
      }
      particles = list;
    }

    function resize() {
      const rect = el!.getBoundingClientRect();
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      width = Math.max(1, Math.floor(rect.width));
      height = Math.max(1, Math.floor(rect.height));
      el!.width = Math.floor(width * dpr);
      el!.height = Math.floor(height * dpr);
      ctx!.setTransform(dpr, 0, 0, dpr, 0, 0);
      buildParticles();
    }

    function frame(now: number) {
      const t = now * 0.001;

      ctx!.clearRect(0, 0, width, height);

      // Chat composer contour geometry at the bottom center
      const cx = width * 0.5;
      const boxHalfW = Math.min(width - 32, 864) * 0.5;
      const spineHalfW = Math.max(20, boxHalfW - 44);
      const originY = height - 88;

      for (let i = 0; i < particles.length; i++) {
        const p = particles[i];
        const driftX = reduced ? 0 : Math.sin(t * 0.24 + p.phase) * 2.8;
        const driftY = reduced ? 0 : Math.cos(t * 0.2 + p.phase * 1.2) * 2.8;

        const baseX = p.nx * width + driftX;
        const baseY = p.ny * height + driftY;

        // Nearest point on the composer's horizontal top spine
        const clampedX = Math.max(cx - spineHalfW, Math.min(cx + spineHalfW, baseX));
        const dx = baseX - clampedX;
        const dy = baseY - originY;
        const dist = Math.hypot(dx, dy);

        // Suppress particles inside the composer box itself
        if (baseY > originY + 12 && Math.abs(baseX - cx) < boxHalfW - 12) {
          continue;
        }

        const angle = Math.atan2(dy, dx);

        // Continuous outgoing waves radiating from the composer contour up to the top of the window
        const wave =
          Math.sin(dist * 0.017 - t * 1.45 + Math.sin(p.nx * Math.PI * 2 + t * 0.25) * 0.55) * 0.5 +
          0.5;
        const crest = Math.pow(wave, 1.15);

        // Gentle fade near the very top so waves still reach the top edge of the window
        const heightRatio = Math.max(0, Math.min(1, baseY / Math.max(1, height)));
        const verticalPresence = 0.55 + 0.45 * heightRatio;
        const contourFade = Math.min(1, dist / 24);

        const strength = contourFade * verticalPresence * (0.34 + 0.66 * crest);
        if (strength < 0.05) continue;

        // Slight outward push along the wave normal
        const push = strength * 10;
        const ux = dist > 0.001 ? dx / dist : 0;
        const uy = dist > 0.001 ? dy / dist : -1;
        const px = baseX + ux * push;
        const py = baseY + uy * push;

        const dashLen = (2.4 + strength * 8.2) * p.scale;
        const dashWidth = 1.45 + strength * 1.25;

        const colorPos = p.nx * 0.72 + t * 0.012;
        const [r, g, b] = samplePalette(colorPos);
        const alpha = Math.min(0.78, 0.16 + strength * 0.62);

        ctx!.save();
        ctx!.translate(px, py);
        ctx!.rotate(angle);
        ctx!.fillStyle = `rgba(${r}, ${g}, ${b}, ${alpha.toFixed(3)})`;
        ctx!.beginPath();
        ctx!.roundRect(-dashLen * 0.5, -dashWidth * 0.5, dashLen, dashWidth, dashWidth * 0.5);
        ctx!.fill();
        ctx!.restore();
      }

      if (!reduced) {
        rafId = requestAnimationFrame(frame);
      }
    }

    const ro = new ResizeObserver(resize);
    ro.observe(el);
    resize();
    rafId = requestAnimationFrame(frame);

    return () => {
      cancelAnimationFrame(rafId);
      ro.disconnect();
    };
  });
</script>

<div class="aniai-space-bg" aria-hidden="true">
  <canvas bind:this={canvas} class="aniai-space-bg__canvas"></canvas>
</div>

<style lang="scss">
  .aniai-space-bg {
    position: fixed;
    inset: 0;
    z-index: 0;
    pointer-events: none;
    overflow: hidden;
    background:
      radial-gradient(ellipse 80% 60% at 50% 0%, rgba(255, 255, 255, 0.02) 0%, transparent 65%),
      #050609;
  }

  .aniai-space-bg__canvas {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    display: block;
    filter: blur(6px);
    transform: scale(1.02);
  }
</style>
