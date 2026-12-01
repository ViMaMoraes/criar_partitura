<script lang="ts">
  import { confirmDialog } from '../lib/dialogs';
  import { onMount, untrack } from 'svelte';
  import { listScores, loadScore, deleteScore, saveScore } from '../lib/storage';
  import { thumbFor } from '../lib/thumbs';
  import { uid } from '../lib/model';
  import type { DriveStatus } from '../lib/drive';

  interface Props {
    version: number;
    message?: string;
    onNew: () => void;
    onOpen: (id: string) => void;
    onOpenFile: (f: File) => void;
    onDemo: () => void;
    onDrive: () => void;
    drive: DriveStatus;
  }
  let { version, message = '', onNew, onOpen, onOpenFile, onDemo, onDrive, drive }: Props = $props();
  const driveLabel = $derived(
    drive.state === 'off' ? 'Conectar Drive'
      : drive.state === 'syncing' ? 'Sincronizando…'
      : drive.state === 'ok' ? 'Drive: em dia'
      : drive.state === 'offline' ? 'Drive: sem internet'
      : drive.state === 'needs-auth' ? 'Drive: toque para conectar'
      : 'Drive: erro',
  );

  let scores = $state<Awaited<ReturnType<typeof listScores>>>([]);
  let loaded = $state(false);
  let query = $state('');
  let thumbs = $state<Record<string, string>>({});
  let menuFor = $state<string | null>(null);
  let toast = $state('');
  let fileInput: HTMLInputElement;

  const filtered = $derived(
    scores.filter((s) => {
      const q = query.trim().toLowerCase();
      return !q || (s.title || '').toLowerCase().includes(q) || (s.composer || '').toLowerCase().includes(q) || (s.instruments || '').toLowerCase().includes(q);
    }),
  );

  async function refresh() {
    scores = await listScores();
    loaded = true;
    loadThumbs();
  }
  // Gera as miniaturas aos poucos para a tela abrir rápido
  function loadThumbs() {
    const ids = scores.map((s) => s.id).filter((id) => !thumbs[id]);
    const step = async () => {
      const id = ids.shift();
      if (!id) return;
      const svg = await thumbFor(id, () => loadScore(id));
      if (svg) thumbs = { ...thumbs, [id]: svg };
      setTimeout(step, 16);
    };
    setTimeout(step, 30);
  }

  onMount(() => {
    if (message) flash(message);
  });
  // recarrega a lista quando o app volta para o início
  $effect(() => {
    void version;
    untrack(() => {
      thumbs = {};
      refresh();
    });
  });

  function flash(msg: string) {
    toast = msg;
    setTimeout(() => (toast = ''), 3500);
  }
  function fmtDate(t: number) {
    const d = new Date(t);
    const today = new Date();
    if (d.toDateString() === today.toDateString()) return 'Hoje, ' + d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
    return d.toLocaleDateString('pt-BR', { day: '2-digit', month: 'short', year: 'numeric' });
  }
  async function duplicate(id: string) {
    const s = await loadScore(id);
    if (!s) return;
    s.id = uid();
    s.title = (s.title || 'Sem título') + ' (cópia)';
    await saveScore(s);
    menuFor = null;
    await refresh();
    flash('Cópia criada');
  }
  async function remove(id: string, title: string) {
    menuFor = null;
    const ok = await confirmDialog({
      title: `Excluir "${title || 'Sem título'}"?`,
      message: 'A partitura sai deste aparelho. Se estiver sincronizada, a cópia no Drive vai para a lixeira do Drive (dá para recuperar por 30 dias).',
      ok: 'Excluir',
      danger: true,
    });
    if (!ok) return;
    await deleteScore(id);
    await refresh();
  }
  function pickFile(e: Event) {
    const f = (e.target as HTMLInputElement).files?.[0];
    if (f) onOpenFile(f);
    (e.target as HTMLInputElement).value = '';
  }
</script>

<svelte:window onclick={() => (menuFor = null)} />

<div class="screen home">
  <header class="home-top">
    <div class="brand-line">
      <img src="icons/icon.svg" alt="" width="34" height="34" />
      <div>
        <h1>MVCriaPartitura</h1>
        <p>Suas partituras</p>
      </div>
    </div>
    <div class="actions">
      <input class="search" type="search" placeholder="Buscar partituras" bind:value={query} aria-label="Buscar partituras" />
      <button class="btn ghost drive {drive.state}" onclick={onDrive} title="Sincronizar com o Google Drive">☁ {driveLabel}</button>
      <button class="btn ghost" onclick={() => fileInput.click()}>Abrir arquivo…</button>
      <button class="btn primary big" onclick={onNew}>＋ Nova partitura</button>
    </div>
  </header>

  <main class="home-body">
    {#if !loaded}
      <p class="hint center">Carregando…</p>
    {:else if !scores.length}
      <section class="empty">
        <h2>Bem-vindo!</h2>
        <p>Crie sua primeira partitura escolhendo os instrumentos, ou abra um arquivo do MuseScore, MusicXML ou MIDI.</p>
        <div class="empty-actions">
          <button class="btn primary big" onclick={onNew}>＋ Nova partitura</button>
          <button class="btn ghost big" onclick={() => fileInput.click()}>Abrir arquivo…</button>
          <button class="btn ghost big" onclick={onDemo}>Ver um exemplo</button>
        </div>
        <p class="hint">Tem um backup? Use "Abrir arquivo" e escolha o arquivo de backup para restaurar tudo.</p>
      </section>
    {:else}
      <div class="grid">
        <button class="card new" onclick={onNew}>
          <span class="plus">＋</span>
          <span class="t">Nova partitura</span>
        </button>
        {#each filtered as s (s.id)}
          <div class="card" role="group">
            <button class="open" onclick={() => onOpen(s.id)} aria-label={`Abrir ${s.title}`}>
              <div class="paper">
                {#if thumbs[s.id]}{@html thumbs[s.id]}{:else}<div class="ph">♪</div>{/if}
              </div>
              <div class="meta">
                <b>{s.title || 'Sem título'}</b>
                <small>{fmtDate(s.updated)}</small>
              </div>
            </button>
            <button
              class="more"
              aria-label="Mais opções"
              onclick={(e) => {
                e.stopPropagation();
                menuFor = menuFor === s.id ? null : s.id;
              }}>⋮</button>
            {#if menuFor === s.id}
              <div class="menu-pop" role="menu">
                <button role="menuitem" onclick={() => onOpen(s.id)}>Abrir</button>
                <button role="menuitem" onclick={() => duplicate(s.id)}>Duplicar</button>
                <button role="menuitem" class="danger" onclick={() => remove(s.id, s.title)}>Excluir</button>
              </div>
            {/if}
          </div>
        {/each}
      </div>
      {#if !filtered.length}<p class="hint center">Nada encontrado para "{query}".</p>{/if}
    {/if}
  </main>

  <input bind:this={fileInput} type="file" hidden onchange={pickFile} />
  {#if toast}<div class="home-toast" role="status">{toast}</div>{/if}
</div>

<style>
  .home { display: flex; flex-direction: column; background: var(--bg); }
  .home-top {
    display: flex; align-items: center; justify-content: space-between; gap: 12px; flex-wrap: wrap;
    padding: 14px 20px; padding-top: max(14px, env(safe-area-inset-top)); background: var(--top); color: var(--top-text);
  }
  .brand-line { display: flex; align-items: center; gap: 12px; }
  .brand-line img { border-radius: 9px; }
  h1 { margin: 0; font-size: 20px; }
  .brand-line p { margin: 0; opacity: 0.75; font-size: 13px; }
  .actions { display: flex; gap: 8px; align-items: center; flex-wrap: wrap; }
  .search {
    min-height: 44px; border-radius: 10px; border: 0; padding: 0 14px; min-width: 220px;
    background: rgba(255, 255, 255, 0.12); color: inherit; font-size: 15px;
  }
  .search::placeholder { color: rgba(255, 255, 255, 0.6); }
  .btn.big { min-height: 48px; padding: 0 18px; font-size: 16px; font-weight: 600; }
  .btn.ghost { background: rgba(255, 255, 255, 0.1); }
  .drive { white-space: nowrap; }
  .drive.ok { box-shadow: inset 0 0 0 2px #4caf50; }
  .drive.needs-auth, .drive.offline { box-shadow: inset 0 0 0 2px #e6a100; }
  .drive.error { box-shadow: inset 0 0 0 2px #ef5350; }
  .empty .btn.ghost { background: var(--panel); color: var(--text); border: 1px solid var(--line); }
  .home-body { flex: 1; overflow: auto; padding: 22px 20px 40px; }
  .grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(180px, 1fr)); gap: 20px; max-width: 1400px; margin: 0 auto; }
  .card { position: relative; display: flex; flex-direction: column; }
  .card .open, .card.new {
    display: flex; flex-direction: column; gap: 8px; padding: 0; border: 0; background: none; cursor: pointer; text-align: left; color: var(--text);
  }
  .paper {
    aspect-ratio: 1 / 1.414; background: #fff; border-radius: 6px; overflow: hidden; box-shadow: 0 2px 10px rgba(0, 0, 0, 0.15);
    border: 2px solid transparent; transition: border-color 0.15s, transform 0.15s;
  }
  .paper :global(svg) { width: 100%; height: 100%; display: block; }
  .open:hover .paper, .open:focus-visible .paper { border-color: var(--accent); transform: translateY(-2px); }
  .ph { width: 100%; height: 100%; display: grid; place-items: center; font-size: 42px; color: #bbb; }
  .meta { display: flex; flex-direction: column; padding: 0 4px; }
  .meta b { font-size: 15px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .meta small { color: var(--muted); font-size: 12px; }
  .card.new {
    aspect-ratio: 1 / 1.414; align-items: center; justify-content: center; border: 2px dashed var(--line); border-radius: 8px;
    background: var(--panel); color: var(--accent);
  }
  .card.new:hover { border-color: var(--accent); background: var(--accent-soft); }
  .plus { font-size: 48px; line-height: 1; }
  .card.new .t { font-weight: 700; font-size: 16px; }
  .more {
    position: absolute; top: 6px; right: 6px; width: 38px; height: 38px; border-radius: 50%; border: 0; cursor: pointer;
    background: rgba(255, 255, 255, 0.9); color: #333; font-size: 20px; box-shadow: 0 1px 4px rgba(0, 0, 0, 0.2);
  }
  .menu-pop {
    position: absolute; top: 48px; right: 6px; z-index: 5; background: var(--panel); border: 1px solid var(--line);
    border-radius: 10px; box-shadow: var(--shadow); padding: 4px; min-width: 150px;
  }
  .menu-pop button { display: block; width: 100%; text-align: left; padding: 12px; border: 0; background: none; border-radius: 6px; cursor: pointer; color: var(--text); font-size: 15px; }
  .menu-pop button:hover { background: var(--accent-soft); }
  .menu-pop .danger { color: var(--danger); }
  .empty { max-width: 640px; margin: 40px auto; text-align: center; }
  .empty h2 { font-size: 28px; margin-bottom: 8px; }
  .empty p { color: var(--muted); font-size: 16px; }
  .empty-actions { display: flex; gap: 10px; justify-content: center; flex-wrap: wrap; margin: 24px 0; }
  .center { text-align: center; }
  .home-toast {
    position: fixed; left: 50%; bottom: 30px; transform: translateX(-50%); background: #222d; color: #fff;
    padding: 12px 18px; border-radius: 10px; z-index: 30;
  }
  @media (max-width: 700px) {
    .grid { grid-template-columns: repeat(auto-fill, minmax(140px, 1fr)); gap: 14px; }
    .search { min-width: 0; flex: 1; }
    .actions { width: 100%; }
  }
</style>
