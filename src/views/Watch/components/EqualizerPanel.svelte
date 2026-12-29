<script lang="ts">
  import {
    EQ_BANDS,
    EQ_GAIN_MAX,
    EQ_GAIN_MIN,
    EQ_GAIN_STEP,
    formatEqGain,
    type EqBandId,
    type EqGains,
  } from '../core/surround-audio';

  interface Props {
    gains: EqGains;
    level: number;
    onchange: (band: EqBandId, gainDb: number) => void;
    onchangeLevel: (gainDb: number) => void;
    onreset?: () => void;
  }

  let { gains, level, onchange, onchangeLevel, onreset }: Props = $props();
  type Band = EqBandId | 'level';
  let focusBand = $state<Band>('level');
  const active = $derived(EQ_BANDS.find(band => band.id === focusBand));

  function gain(id: Band): number {
    return id === 'level' ? level : gains[id] ?? 0;
  }

  function change(id: Band, db: number) {
    if (id === 'level') onchangeLevel(db);
    else onchange(id, db);
  }
</script>

{#snippet slider(id: Band, label: string, name: string)}
  {@const db = gain(id)}
  <label
    class="eq-band"
    class:eq-band--level={id === 'level'}
    class:eq-band--active={focusBand === id}
    onpointerenter={() => { focusBand = id; }}
    onfocusin={() => { focusBand = id; }}
  >
    <span class="eq-band__track-wrap" style:--eq-fill={`${(db - EQ_GAIN_MIN) / (EQ_GAIN_MAX - EQ_GAIN_MIN) * 100}%`}>
      <input
        type="range"
        class="eq-band__input"
        min={EQ_GAIN_MIN}
        max={EQ_GAIN_MAX}
        step={EQ_GAIN_STEP}
        value={db}
        aria-label={name}
        aria-valuetext={formatEqGain(db)}
        oninput={(e) => change(id, e.currentTarget.valueAsNumber)}
        onpointerdown={(e) => e.stopPropagation()}
        onclick={(e) => e.stopPropagation()}
      />
    </span>
    <span class="eq-band__label">{label}</span>
  </label>
{/snippet}

<div class="eq-panel" role="group" aria-label="Эквалайзер">
  <div class="eq-panel__head">
    <span class="eq-panel__title">Эквалайзер</span>
    <span class="eq-panel__badge" aria-live="polite">
      {active ? `${active.label} Гц` : 'Вход'} · {formatEqGain(gain(focusBand))}
    </span>
    {#if onreset}
      <button type="button" class="eq-panel__reset" onclick={onreset}>Сброс</button>
    {/if}
  </div>
  <div class="eq-panel__body">
    {@render slider('level', 'Вход', 'Усиление на входе')}
    <div class="eq-panel__scale" aria-hidden="true">
      <span>+12 дБ</span>
      <span>0 дБ</span>
      <span>−12 дБ</span>
    </div>
    <div class="eq-panel__bands">
      {#each EQ_BANDS as band (band.id)}
        {@render slider(band.id, band.label, `${band.hz} Гц`)}
      {/each}
    </div>
  </div>
</div>
