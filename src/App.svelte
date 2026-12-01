<script lang="ts">
  import { onMount, tick } from 'svelte';
  import Home from './home/Home.svelte';
  import NewScoreWizard, { type PartItem } from './home/NewScoreWizard.svelte';
  import editorHtml from './editor.html?raw';
  import * as Editor from './editor.js';
  import type { NewScoreOptions, Score } from './lib/types';
  import { loadScore } from './lib/storage';

  type View = 'home' | 'editor';
  let view = $state<View>('home');
  let wizard = $state(false);
  let instEdit = $state<null | { list: PartItem[]; apply: (l: PartItem[]) => void }>(null);
  let homeMsg = $state('');
  let homeVersion = $state(0);

  async function show(v: View) {
    view = v;
    await tick();
    if (v === 'editor') Editor.relayout();
  }

  onMount(async () => {
    Editor.initEditor({
      home: (o?: { toast?: string }) => {
        homeMsg = o?.toast || '';
        homeVersion++;
        show('home');
      },
      newScore: () => (wizard = true),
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
  function open(id: string) {
    const s = loadScore(id);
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
