<script lang="ts">
  import { onMount, tick } from 'svelte';
  import Home from './home/Home.svelte';
  import NewScoreWizard, { type PartItem } from './home/NewScoreWizard.svelte';
  import editorHtml from './editor.html?raw';
  import * as Editor from './editor.js';
  import type { NewScoreOptions, Score } from './lib/types';
  import { loadScore } from './lib/storage';
  import DriveDialog from './home/DriveDialog.svelte';
  import * as Drive from './lib/drive';

  type View = 'home' | 'editor';
  let view = $state<View>('home');
  let wizard = $state(false);
  let instEdit = $state<null | { list: PartItem[]; apply: (l: PartItem[]) => void }>(null);
  let homeMsg = $state('');
  let homeVersion = $state(0);
  let driveOpen = $state(false);
  let drive = $state<Drive.DriveStatus>(Drive.getStatus());

  async function show(v: View) {
    view = v;
    await tick();
    if (v === 'editor') Editor.relayout();
  }

  onMount(async () => {
    Drive.onStatus((s) => (drive = s));
    Drive.onPulled(() => { if (view === 'home') homeVersion++; });
    Drive.onBeforeLeave(() => Editor.saveAll());
    Drive.start();
    Editor.initEditor({
      home: (o?: { toast?: string }) => {
        homeMsg = o?.toast || '';
        homeVersion++;
        show('home');
      },
      newScore: () => (wizard = true),
      drive: () => (driveOpen = true),
      instruments: (list: PartItem[], apply: (l: PartItem[]) => void) => (instEdit = { list, apply }),
      showEditor: () => show('editor'),
    });
    if (await Editor.openShared()) show('editor');
    (window as unknown as { MVCP_API: typeof Editor }).MVCP_API = Editor; // usado nos testes automáticos
  });

  function create(opts: NewScoreOptions) {
    wizard = false;
    Editor.createScore(opts);
  }
  async function open(id: string) {
    const s = await loadScore(id);
    if (s) Editor.openScore(s as Score);
  }
</script>

<div class="screen editor-root" class:hidden={view !== 'editor'} aria-hidden={view !== 'editor'}>
  {@html editorHtml}
</div>

{#if view === 'home'}
  <Home
    version={homeVersion}
    message={homeMsg}
    onNew={() => (wizard = true)}
    onOpen={open}
    onOpenFile={(f: File) => Editor.openFileInEditor(f)}
    {drive}
    onDrive={() => (driveOpen = true)}
    onDemo={() => Editor.openScore(Editor.demoScore(), 'Exemplo aberto. Toque em "Notas" para escrever.')}
  />
{/if}

{#if wizard}
  <NewScoreWizard mode="new" onCancel={() => (wizard = false)} onCreate={create} />
{/if}

{#if instEdit}
  <NewScoreWizard
    mode="instruments"
    initial={instEdit.list}
    onCancel={() => (instEdit = null)}
    onApply={(list: PartItem[]) => {
      instEdit?.apply(list);
      instEdit = null;
    }}
  />
{/if}

{#if driveOpen}
  <DriveDialog onClose={() => { driveOpen = false; homeVersion++; }} />
{/if}

{#if drive.state === 'needs-auth' && Drive.isEnabled() && !driveOpen}
  <div class="drive-banner" role="status">
    <span>☁ O Drive pediu para confirmar o acesso. As mudanças estão guardadas no aparelho.</span>
    <button onclick={() => Drive.connect()}>Continuar sincronizando</button>
  </div>
{/if}

<style>
  .drive-banner {
    position: fixed; left: 50%; bottom: 44px; transform: translateX(-50%); z-index: 55; display: flex; align-items: center; gap: 12px;
    background: #2b2f3a; color: #fff; padding: 10px 12px 10px 16px; border-radius: 12px; box-shadow: var(--shadow); max-width: calc(100% - 24px); flex-wrap: wrap;
  }
  .drive-banner button { min-height: 42px; border: 0; border-radius: 9px; padding: 0 14px; background: var(--accent); color: #fff; font-weight: 600; cursor: pointer; }
</style>
