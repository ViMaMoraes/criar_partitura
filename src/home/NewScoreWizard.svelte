<script lang="ts" module>
  /** Um instrumento na lista "Sua partitura". ref = id da parte já existente (ao editar). */
  export interface PartItem {
    key?: string;
    ref?: string;
    inst: string;
    name: string;
  }
</script>

<script lang="ts">
  import { FAMILIES, INSTRUMENTS, TEMPLATES, instById } from '../lib/instruments';
  import type { NewScoreOptions, TemplatePart } from '../lib/types';

  interface Props {
    mode: 'new' | 'instruments';
    initial?: PartItem[];
    onCancel: () => void;
    onCreate?: (o: NewScoreOptions) => void;
    onApply?: (list: PartItem[]) => void;
  }
  let { mode, initial = [], onCancel, onCreate, onApply }: Props = $props();

  let n = 0;
  const k = () => 'k' + n++;
  const fromTpl = (p: TemplatePart): PartItem => (Array.isArray(p) ? { key: k(), inst: p[0], name: p[1] } : { key: k(), inst: p, name: instById(p).name });

  let step = $state(1);
  let tab = $state<'inst' | 'tpl'>('inst');
  let family = $state('todos');
  let search = $state('');
  let chosen = $state<string | null>(null);
  let parts = $state<PartItem[]>(initial.length ? initial.map((p) => ({ ...p, key: k() })) : []);
  let selectedPart = $state<string | null>(null);
  let showTab = $state(false);
  const hasTabInst = $derived(parts.some((p) => !!instById(p.inst).tuning));

  // Etapa 2
  let title = $state('');
  let subtitle = $state('');
  let composer = $state('');
  let lyricist = $state('');
  let minor = $state(false);
  let keyFifths = $state(0);
  let timeNum = $state(4);
  let timeDen = $state(4);
  let tempo = $state(100);
  let measures = $state(32);
  let pickup = $state(0); // anacruse (ticks)

  const COMMON = ['piano', 'voice', 'guitar', 'violin', 'flute', 'eguitar', 'ebass', 'cello'];
  const shown = $derived(
    INSTRUMENTS.filter((i) => {
      const q = search.trim().toLowerCase();
      if (q) return i.name.toLowerCase().includes(q);
      if (family === 'todos') return true;
      if (family === 'comuns') return COMMON.includes(i.id);
      return i.family === family;
    }),
  );

  function add(id: string | null) {
    if (!id) return;
    const inst = instById(id);
    // numera repetidos (Violino I, Violino II…) como o MuseScore
    const same = parts.filter((p) => p.inst === id);
    const name = same.length ? `${inst.name} ${['I', 'II', 'III', 'IV', 'V', 'VI'][same.length] || same.length + 1}` : inst.name;
    if (same.length === 1 && same[0].name === inst.name) same[0].name = inst.name + ' I';
    const item = { key: k(), inst: id, name };
    parts = [...parts, item];
    selectedPart = item.key!;
  }
  function move(key: string, d: number) {
    const i = parts.findIndex((p) => p.key === key);
    const j = i + d;
    if (j < 0 || j >= parts.length) return;
    const copy = [...parts];
    [copy[i], copy[j]] = [copy[j], copy[i]];
    parts = copy;
  }
  function removePart(key: string) {
    parts = parts.filter((p) => p.key !== key);
  }
  function useTemplate(id: string) {
    const t = TEMPLATES.find((x) => x.id === id)!;
    parts = t.parts.map(fromTpl);
    showTab = !!t.tab;
    tab = 'inst';
  }

  const KEYS = [
    [-7, 'Dó♭', 'Lá♭'], [-6, 'Sol♭', 'Mi♭'], [-5, 'Ré♭', 'Si♭'], [-4, 'Lá♭', 'Fá'], [-3, 'Mi♭', 'Dó'], [-2, 'Si♭', 'Sol'], [-1, 'Fá', 'Ré'],
    [0, 'Dó', 'Lá'], [1, 'Sol', 'Mi'], [2, 'Ré', 'Si'], [3, 'Lá', 'Fá♯'], [4, 'Mi', 'Dó♯'], [5, 'Si', 'Sol♯'], [6, 'Fá♯', 'Ré♯'], [7, 'Dó♯', 'Lá♯'],
  ] as const;
  const TIMES = [[4, 4], [3, 4], [2, 4], [2, 2], [6, 8], [3, 8], [9, 8], [12, 8], [5, 4], [6, 4], [7, 8], [5, 8]] as const;
  const accLabel = (f: number) => (f === 0 ? 'sem acidentes' : `${Math.abs(f)} ${f > 0 ? '♯' : '♭'}`);

  function finish() {
    if (!parts.length) return;
    if (mode === 'instruments') {
      onApply?.(parts.map(({ ref, inst, name }) => ({ ref, inst, name })));
      return;
    }
    onCreate?.({
      title: title.trim() || 'Sem título', subtitle: subtitle.trim(), composer: composer.trim(), lyricist: lyricist.trim(),
      keyFifths, timeNum, timeDen, tab: showTab && hasTabInst, tempo: Math.max(20, Math.min(400, tempo || 100)), measures: Math.max(1, Math.min(999, measures || 32)), pickup: +pickup || 0,
      parts: parts.map((p): TemplatePart => {
        const inst = instById(p.inst);
        const abbr = p.name === inst.name ? inst.abbr : inst.abbr.replace(/\.$/, '') + '.' + (p.name.startsWith(inst.name) ? p.name.slice(inst.name.length) : '');
        return [p.inst, p.name || inst.name, abbr.trim()];
      }),
    });
  }
</script>

<div class="wiz-backdrop" role="presentation">
  <div class="wiz" role="dialog" aria-modal="true" aria-labelledby="wiz-title">
    <header>
      <h2 id="wiz-title">{mode === 'new' ? 'Nova partitura' : 'Instrumentos'}</h2>
      {#if mode === 'new'}
        <ol class="steps">
          <li class:on={step === 1}>1. Escolher instrumentos</li>
          <li class:on={step === 2}>2. Informações da partitura</li>
        </ol>
      {/if}
    </header>

    {#if step === 1}
      <div class="tabs">
        <button class:on={tab === 'inst'} onclick={() => (tab = 'inst')}>Escolher instrumentos</button>
        {#if mode === 'new'}<button class:on={tab === 'tpl'} onclick={() => (tab = 'tpl')}>Usar um modelo</button>{/if}
      </div>

      {#if tab === 'tpl'}
        <div class="templates">
          {#each TEMPLATES.filter((t) => t.id !== 'vazio') as t (t.id)}
            <button class="tpl" onclick={() => useTemplate(t.id)}>
              <b>{t.name}</b>
              <small>{t.parts.map((p) => (Array.isArray(p) ? p[1] : instById(p).name)).join(', ')}</small>
            </button>
          {/each}
        </div>
      {:else}
        <div class="cols">
          <section class="fam">
            <input type="search" placeholder="Buscar instrumento" bind:value={search} aria-label="Buscar instrumento" />
            <div class="fam-list">
              <button class:on={family === 'comuns' && !search} onclick={() => { family = 'comuns'; search = ''; }}>Mais usados</button>
              <button class:on={family === 'todos' && !search} onclick={() => { family = 'todos'; search = ''; }}>Todos</button>
              {#each FAMILIES as f (f.id)}
                <button class:on={family === f.id && !search} onclick={() => { family = f.id; search = ''; }}>{f.name}</button>
              {/each}
            </div>
          </section>

          <section class="avail">
            <h3>Instrumentos</h3>
            <div class="list">
              {#each shown as i (i.id)}
                <button class="item" class:on={chosen === i.id} onclick={() => (chosen = i.id)} ondblclick={() => add(i.id)}>
                  <span>{i.name}</span>
                  <span class="add-now" role="presentation" onclick={(e) => { e.stopPropagation(); add(i.id); }}>＋</span>
                </button>
              {/each}
              {#if !shown.length}<p class="hint">Nenhum instrumento encontrado.</p>{/if}
            </div>
            <button class="btn primary add" disabled={!chosen} onclick={() => add(chosen)}>Adicionar →</button>
          </section>

          <section class="yours">
            <h3>Sua partitura <small>({parts.length})</small></h3>
            <div class="list">
              {#each parts as p, idx (p.key)}
                <div class="row" class:on={selectedPart === p.key}>
                  <span class="num">{idx + 1}</span>
                  <input bind:value={p.name} aria-label="Nome do instrumento" onfocus={() => (selectedPart = p.key!)} />
                  <button title="Subir" aria-label="Subir" onclick={() => move(p.key!, -1)}>↑</button>
                  <button title="Descer" aria-label="Descer" onclick={() => move(p.key!, 1)}>↓</button>
                  <button title="Remover" aria-label="Remover" class="x" onclick={() => removePart(p.key!)}>✕</button>
                </div>
              {/each}
              {#if hasTabInst && mode === 'new'}
                <label class="tabopt"><input type="checkbox" bind:checked={showTab} /> Mostrar tablatura (violão, guitarra, baixo…)</label>
              {/if}
              {#if !parts.length}
                <p class="hint pad">Toque num instrumento e em <b>Adicionar</b> (ou no ＋). Você também pode usar um modelo pronto, como quarteto de cordas ou orquestra.</p>
              {/if}
            </div>
          </section>
        </div>
      {/if}
    {:else}
      <div class="info">
        <div class="grid2">
          <label>Título<input bind:value={title} placeholder="Sem título" /></label>
          <label>Subtítulo<input bind:value={subtitle} /></label>
          <label>Compositor(a)<input bind:value={composer} /></label>
          <label>Letrista<input bind:value={lyricist} /></label>
        </div>

        <h3>Tonalidade
          <span class="toggle">
            <button class:on={!minor} onclick={() => (minor = false)}>Maior</button>
            <button class:on={minor} onclick={() => (minor = true)}>Menor</button>
          </span>
        </h3>
        <div class="keys">
          {#each KEYS as [f, maj, min] (f)}
            <button class:on={keyFifths === f} onclick={() => (keyFifths = f)}>
              <b>{minor ? min + ' menor' : maj + ' maior'}</b>
              <small>{accLabel(f)}</small>
            </button>
          {/each}
        </div>

        <h3>Fórmula de compasso</h3>
        <div class="times">
          {#each TIMES as [a, b] (a + '/' + b)}
            <button class:on={timeNum === a && timeDen === b} onclick={() => { timeNum = a; timeDen = b; }}>
              <span class="frac"><span>{a}</span><span>{b}</span></span>
            </button>
          {/each}
          <label class="custom">Outra:
            <input type="number" min="1" max="32" bind:value={timeNum} aria-label="Numerador" /> /
            <select bind:value={timeDen} aria-label="Denominador"><option value={2}>2</option><option value={4}>4</option><option value={8}>8</option><option value={16}>16</option></select>
          </label>
        </div>

        <div class="grid2 small">
          <label>Andamento (semínimas por minuto)<input type="number" min="20" max="400" bind:value={tempo} /></label>
          <label>Número de compassos<input type="number" min="1" max="999" bind:value={measures} /></label>
          <label>Anacruse (começa antes do 1º compasso)
            <select bind:value={pickup}>
              <option value={0}>Sem anacruse</option>
              <option value={240}>1 colcheia</option>
              <option value={480}>1 semínima (1 tempo)</option>
              <option value={720}>Semínima pontuada</option>
              <option value={960}>2 tempos</option>
              <option value={1440}>3 tempos</option>
            </select>
          </label>
        </div>
      </div>
    {/if}

    <footer>
      <button class="btn" onclick={onCancel}>Cancelar</button>
      <span class="spacer"></span>
      {#if mode === 'new' && step === 2}
        <button class="btn" onclick={() => (step = 1)}>← Voltar</button>
        <button class="btn primary" onclick={finish}>Criar partitura</button>
      {:else if mode === 'new'}
        <button class="btn primary" disabled={!parts.length} onclick={() => (step = 2)}>Próximo →</button>
      {:else}
        <button class="btn primary" disabled={!parts.length} onclick={finish}>Aplicar</button>
      {/if}
    </footer>
  </div>
</div>

<style>
  .wiz-backdrop { position: fixed; inset: 0; z-index: 60; background: rgba(10, 15, 30, 0.45); display: grid; place-items: center; padding: 12px; }
  .wiz {
    width: min(1100px, 100%); height: min(780px, 100%); background: var(--panel); color: var(--text); border-radius: 16px; box-shadow: var(--shadow);
    display: flex; flex-direction: column; overflow: hidden; user-select: text; -webkit-user-select: text;
  }
  header { padding: 18px 22px 8px; display: flex; align-items: center; justify-content: space-between; gap: 12px; flex-wrap: wrap; }
  h2 { margin: 0; font-size: 22px; }
  .steps { display: flex; gap: 14px; list-style: none; margin: 0; padding: 0; color: var(--muted); font-size: 14px; }
  .steps li.on { color: var(--accent); font-weight: 700; }
  .tabs { display: flex; gap: 4px; padding: 0 22px; border-bottom: 1px solid var(--line); }
  .tabs button { border: 0; background: none; padding: 12px 14px; font-size: 15px; cursor: pointer; border-bottom: 3px solid transparent; color: var(--muted); }
  .tabs button.on { color: var(--text); border-bottom-color: var(--accent); font-weight: 600; }
  .cols { flex: 1; min-height: 0; display: grid; grid-template-columns: 220px 1fr 1.1fr; gap: 0; }
  section { min-height: 0; display: flex; flex-direction: column; padding: 14px 16px; border-right: 1px solid var(--line); }
  section:last-child { border-right: 0; }
  h3 { margin: 0 0 10px; font-size: 13px; text-transform: uppercase; letter-spacing: 0.5px; color: var(--muted); display: flex; align-items: center; gap: 12px; }
  input, select {
    min-height: 44px; padding: 0 12px; border-radius: 10px; border: 1px solid var(--line); background: var(--panel-2); color: var(--text); font-size: 15px;
  }
  .fam input { margin-bottom: 10px; }
  .fam-list { display: flex; flex-direction: column; gap: 2px; overflow: auto; }
  .fam-list button, .item {
    text-align: left; border: 0; background: none; padding: 12px; border-radius: 8px; cursor: pointer; font-size: 15px; color: var(--text);
  }
  .fam-list button.on, .item.on { background: var(--accent-soft); color: var(--accent); font-weight: 600; }
  .fam-list button:hover, .item:hover { background: var(--panel-2); }
  .list { flex: 1; overflow: auto; display: flex; flex-direction: column; gap: 2px; }
  .item { display: flex; justify-content: space-between; align-items: center; }
  .add-now { width: 34px; height: 34px; border-radius: 50%; display: grid; place-items: center; color: var(--accent); font-size: 20px; }
  .add-now:hover { background: var(--accent-soft); }
  .add { margin-top: 10px; min-height: 48px; }
  .row { display: flex; align-items: center; gap: 6px; padding: 4px; border-radius: 8px; }
  .row.on { background: var(--accent-soft); }
  .row input { flex: 1; min-width: 0; }
  .row button { width: 40px; height: 40px; border-radius: 8px; border: 1px solid var(--line); background: var(--panel-2); cursor: pointer; color: var(--text); }
  .row .x { color: var(--danger); }
  .tabopt { flex-direction: row; align-items: center; gap: 10px; padding: 12px 6px; color: var(--text); font-size: 15px; }
  .tabopt input { min-height: 0; width: 22px; height: 22px; }
  .num { width: 22px; text-align: center; color: var(--muted); font-size: 13px; }
  .templates { flex: 1; overflow: auto; padding: 16px 22px; display: grid; grid-template-columns: repeat(auto-fill, minmax(220px, 1fr)); gap: 10px; align-content: start; }
  .tpl { text-align: left; padding: 16px; border-radius: 12px; border: 2px solid var(--line); background: var(--panel-2); cursor: pointer; color: var(--text); }
  .tpl:hover { border-color: var(--accent); background: var(--accent-soft); }
  .tpl b { display: block; font-size: 16px; margin-bottom: 4px; }
  .tpl small { color: var(--muted); }
  .info { flex: 1; overflow: auto; padding: 16px 22px; }
  .info h3 { margin-top: 20px; }
  .grid2 { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; }
  .grid2.small { margin-top: 20px; }
  label { display: flex; flex-direction: column; gap: 4px; font-size: 13px; color: var(--muted); }
  .toggle { display: inline-flex; border: 1px solid var(--line); border-radius: 8px; overflow: hidden; text-transform: none; letter-spacing: 0; }
  .toggle button { border: 0; background: none; padding: 8px 14px; cursor: pointer; color: var(--text); }
  .toggle button.on { background: var(--accent); color: #fff; }
  .keys { display: grid; grid-template-columns: repeat(auto-fill, minmax(118px, 1fr)); gap: 6px; }
  .keys button, .times button {
    border: 2px solid var(--line); background: var(--panel-2); border-radius: 10px; padding: 10px 6px; cursor: pointer; color: var(--text);
    display: flex; flex-direction: column; align-items: center; gap: 2px;
  }
  .keys button.on, .times button.on { border-color: var(--accent); background: var(--accent-soft); }
  .keys small { color: var(--muted); font-size: 11px; }
  .times { display: flex; flex-wrap: wrap; gap: 6px; align-items: center; }
  .times button { width: 58px; height: 64px; justify-content: center; }
  .frac { display: flex; flex-direction: column; font: 700 20px/1 Georgia, serif; }
  .custom { flex-direction: row; align-items: center; gap: 6px; margin-left: 8px; }
  .custom input { width: 70px; }
  footer { display: flex; align-items: center; gap: 8px; padding: 12px 18px; border-top: 1px solid var(--line); }
  footer .btn { background: var(--panel-2); color: var(--text); border: 1px solid var(--line); min-height: 48px; padding: 0 20px; font-size: 15px; }
  footer .btn.primary { background: var(--accent); color: #fff; border-color: transparent; font-weight: 600; }
  footer .btn:disabled { opacity: 0.45; cursor: not-allowed; }
  .spacer { flex: 1; }
  .hint { color: var(--muted); font-size: 14px; }
  .pad { padding: 10px; }
  @media (max-width: 860px) {
    .cols { grid-template-columns: 1fr 1fr; grid-template-rows: auto 1fr; }
    .fam { grid-column: 1 / -1; border-right: 0; border-bottom: 1px solid var(--line); padding-bottom: 8px; }
    .fam-list { flex-direction: row; overflow-x: auto; }
    .fam-list button { white-space: nowrap; }
  }
  @media (max-width: 560px) {
    .cols { grid-template-columns: 1fr; grid-template-rows: auto 1fr 1fr; }
    .grid2 { grid-template-columns: 1fr; }
    .wiz { height: 100%; border-radius: 0; }
  }
</style>
