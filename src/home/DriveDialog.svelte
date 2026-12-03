<script lang="ts">
  import { onDestroy } from 'svelte';
  import * as Drive from '../lib/drive';

  interface Props { onClose: () => void }
  let { onClose }: Props = $props();

  let status = $state<Drive.DriveStatus>(Drive.getStatus());
  const off = Drive.onStatus((s) => (status = s));
  onDestroy(off);

  let clientId = $state(Drive.getClientId());
  let editing = $state(!Drive.getClientId());
  let busy = $state(false);
  let error = $state('');
  let copied = $state(false);
  const origin = location.origin;

  const valid = $derived(Drive.isValidClientId(clientId));

  async function saveAndConnect() {
    error = '';
    if (!valid) { error = 'Esse não parece um ID do cliente. Ele tem o formato 123456789012-abc123….apps.googleusercontent.com (não use a "chave secreta" nem o número do projeto).'; return; }
    Drive.setClientId(clientId);
    editing = false;
    await connectNow();
  }
  async function connectNow() {
    busy = true;
    error = '';
    try {
      const ok = await Drive.connect();
      if (!ok) error = 'O login não foi concluído. Se o Google mostrou "OAuth client was not found" (erro 401), o ID do cliente está errado ou foi apagado no Google Cloud: toque em "Trocar ID do cliente" e cole de novo.';
      else onClose(); // conectado: a sincronização continua sozinha (o andamento aparece no botão do Drive)
    } catch (e) {
      error = (e as Error).message;
    } finally {
      busy = false;
    }
  }
  let copiedR = $state(false);
  async function copyRedirect() {
    try { await navigator.clipboard.writeText(Drive.REDIRECT_URI); copiedR = true; setTimeout(() => (copiedR = false), 2000); } catch { /* noop */ }
  }
  function tryRedirect() { Drive.setUseRedirect(true); connectNow(); }
  async function syncAndClose() {
    await Drive.syncNow();
    if (Drive.getStatus().state === 'ok') onClose();
  }
  async function copyOrigin() {
    try { await navigator.clipboard.writeText(origin); copied = true; setTimeout(() => (copied = false), 2000); } catch { /* sem área de transferência */ }
  }
  const fmt = (t: number | null) => (t ? new Date(t).toLocaleString('pt-BR', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }) : 'ainda não');
  const LABEL: Record<Drive.DriveState, string> = {
    off: 'Desligado', 'needs-auth': 'Precisa conectar', syncing: 'Sincronizando…', ok: 'Sincronizado', offline: 'Sem internet', error: 'Erro',
  };
</script>

<div class="wiz-backdrop" role="presentation">
  <div class="dlg-drive" role="dialog" aria-modal="true" aria-labelledby="drive-title">
    <header>
      <h2 id="drive-title">☁ Sincronizar com o Google Drive</h2>
      <button class="close" aria-label="Fechar" onclick={onClose}>✕</button>
    </header>

    <div class="body">
      {#if !editing}
        <div class="state {status.state}">
          <b>{LABEL[status.state]}</b>
          <span>Última sincronização: {fmt(status.lastSync)}</span>
          {#if status.message}<span>{status.message}</span>{/if}
        </div>
        <p>
          As partituras ficam na pasta <b>MVCriaPartitura</b> do seu Drive e são enviadas sozinhas alguns segundos depois de cada mudança.
          Sem internet, elas ficam guardadas no aparelho e vão quando a conexão voltar.
        </p>
        <p class="hint">Em outro aparelho (ou se este perder os dados), é só conectar de novo: as partituras voltam do Drive.
          Se a mesma partitura mudar em dois lugares, o app guarda as duas versões.</p>
        {#if busy && !Drive.usesRedirect()}
          <p class="hint">A janela do Google não abriu ou ficou travada? <button class="btn link" onclick={tryRedirect}>Entrar pela página do Google</button></p>
        {/if}
        <details class="trouble">
          <summary>Erro "redirect_uri_mismatch" ou não conecta no tablet/celular?</summary>
          <p>No Google Cloud → <b>Google Auth Platform → Clientes</b> → seu cliente, em <b>URIs de redirecionamento autorizados</b>, precisa ter exatamente este endereço (copie e cole):</p>
          <div class="origin"><code>{Drive.REDIRECT_URI}</code><button class="btn" onclick={copyRedirect}>{copiedR ? 'Copiado!' : 'Copiar'}</button></div>
          <p class="hint">E em <b>Origens JavaScript autorizadas</b>: <code>{origin}</code>. Depois de salvar, o Google pode levar de 5 minutos a algumas horas para aceitar.</p>
          <p class="hint">Confira se é o <b>mesmo cliente</b>: o ID que este aparelho usa começa com <code>{Drive.clientIdHint()}</code> (compare com o "ID do cliente" no Google Cloud).
            {#if !Drive.SITE_CLIENT_ID}<button class="btn link" onclick={() => (editing = true)}>Trocar ID</button>{/if}</p>
          <p class="hint">Se ainda não der, tente sem redirecionar (abra o site no Chrome, fora do app instalado):
            <button class="btn link" onclick={() => { Drive.setUseRedirect(false); connectNow(); }}>Entrar com a janela do Google</button></p>
        </details>
        <p class="hint">O app só acessa os arquivos que ele mesmo cria. <a href="privacidade.html" target="_blank" rel="noopener">Política de privacidade</a></p>
        <div class="row">
          {#if Drive.isEnabled() && status.state !== 'needs-auth'}
            <button class="btn primary" disabled={status.state === 'syncing'} onclick={syncAndClose}>{status.state === 'syncing' ? 'Sincronizando…' : 'Sincronizar agora'}</button>
          {:else}
            <button class="btn primary" disabled={busy} onclick={connectNow}>{busy ? 'Conectando…' : 'Conectar com o Google'}</button>
          {/if}
          {#if Drive.isEnabled()}<button class="btn" onclick={() => Drive.disconnect()}>Desconectar</button>{/if}
          {#if !Drive.SITE_CLIENT_ID}<button class="btn link" onclick={() => (editing = true)}>Trocar ID do cliente</button>{/if}
        </div>
      {:else}
        <p>Para o app poder salvar no <b>seu</b> Drive, o Google exige uma "chave" (ID do cliente). É grátis e você faz uma vez só:</p>
        <ol class="steps">
          <li>Abra <b>console.cloud.google.com</b> com a sua conta Google e crie um projeto (ex.: <i>MVCriaPartitura</i>).</li>
          <li>Em <b>APIs e serviços → Biblioteca</b>, procure <b>Google Drive API</b> e toque em <b>Ativar</b>.</li>
          <li>Em <b>APIs e serviços → Tela de consentimento OAuth</b> (ou <i>Google Auth Platform</i>): tipo <b>Externo</b>, nome do app e seu e-mail. Em <b>Público / Usuários de teste</b>, adicione <b>o seu e-mail</b>.</li>
          <li>Em <b>Credenciais → Criar credenciais → ID do cliente OAuth</b>, escolha <b>Aplicativo da Web</b>. Em <b>Origens JavaScript autorizadas</b>, adicione exatamente:
            <div class="origin"><code>{origin}</code><button class="btn" onclick={copyOrigin}>{copied ? 'Copiado!' : 'Copiar'}</button></div>
          </li>
          <li>Em <b>URIs de redirecionamento autorizados</b> (usado no tablet/celular), adicione:
            <div class="origin"><code>{Drive.REDIRECT_URI}</code><button class="btn" onclick={copyRedirect}>{copiedR ? 'Copiado!' : 'Copiar'}</button></div>
          </li>
          <li>Toque em <b>Criar</b>, copie o <b>ID do cliente</b> (termina com <i>.apps.googleusercontent.com</i>) e cole aqui:</li>
        </ol>
        <input class="cid" bind:value={clientId} placeholder="123456789-abc….apps.googleusercontent.com" aria-label="ID do cliente" autocomplete="off" autocapitalize="off" spellcheck="false" />
        <div class="row">
          <button class="btn primary" disabled={busy || !clientId.trim()} onclick={saveAndConnect}>Salvar e conectar</button>
          {#if Drive.getClientId()}<button class="btn" onclick={() => { clientId = Drive.getClientId(); editing = false; }}>Cancelar</button>{/if}
        </div>
        <p class="hint">O app só enxerga os arquivos que ele mesmo cria; o resto do seu Drive fica inacessível para ele.</p>
      {/if}
      {#if error}<p class="err">{error}</p>{/if}
    </div>
  </div>
</div>

<style>
  .wiz-backdrop { position: fixed; inset: 0; z-index: 60; background: rgba(10, 15, 30, 0.45); display: grid; place-items: center; padding: 12px; }
  .dlg-drive { width: min(640px, 100%); max-height: 100%; overflow: auto; background: var(--panel); color: var(--text); border-radius: 16px; box-shadow: var(--shadow); user-select: text; -webkit-user-select: text; }
  header { display: flex; align-items: center; justify-content: space-between; padding: 18px 20px 6px; }
  h2 { margin: 0; font-size: 20px; }
  .close { width: 44px; height: 44px; border-radius: 50%; border: 0; background: var(--panel-2); cursor: pointer; font-size: 18px; color: var(--text); }
  .body { padding: 6px 20px 20px; }
  p { line-height: 1.45; }
  .hint { color: var(--muted); font-size: 14px; }
  .state { display: flex; flex-direction: column; gap: 2px; padding: 12px 14px; border-radius: 10px; background: var(--panel-2); border-left: 5px solid var(--muted); }
  .state.ok { border-color: #2e7d32; }
  .state.syncing { border-color: var(--accent); }
  .state.needs-auth, .state.offline { border-color: #e67c00; }
  .state.error { border-color: var(--danger); }
  .state span { color: var(--muted); font-size: 14px; }
  .row { display: flex; gap: 8px; flex-wrap: wrap; margin-top: 14px; }
  .btn { min-height: 46px; padding: 0 16px; border-radius: 10px; border: 1px solid var(--line); background: var(--panel-2); color: var(--text); cursor: pointer; font-size: 15px; }
  .btn.primary { background: var(--accent); color: #fff; border-color: transparent; font-weight: 600; }
  .btn.link { border: 0; background: none; color: var(--accent); }
  .btn:disabled { opacity: 0.5; }
  .trouble { margin-top: 12px; padding: 10px 12px; border-radius: 10px; background: var(--panel-2); }
  .trouble summary { cursor: pointer; font-weight: 600; }
  .trouble code { overflow-wrap: anywhere; }
  .steps { padding-left: 20px; display: flex; flex-direction: column; gap: 10px; line-height: 1.45; }
  .origin { display: flex; gap: 8px; align-items: center; margin-top: 6px; flex-wrap: wrap; }
  code { background: var(--panel-2); border: 1px solid var(--line); padding: 8px 10px; border-radius: 8px; font-size: 14px; word-break: break-all; }
  .cid { width: 100%; min-height: 48px; padding: 0 12px; border-radius: 10px; border: 1px solid var(--line); background: var(--panel-2); color: var(--text); font-size: 15px; }
  .err { color: var(--danger); font-weight: 600; }
</style>
