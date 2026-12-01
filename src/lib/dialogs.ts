// Janelas de aviso/confirmação no visual do app (no lugar de alert/confirm/prompt do navegador).

export interface DialogOptions {
  title: string;
  message?: string;
  ok?: string;
  cancel?: string | null; // null = sem botão Cancelar (aviso)
  danger?: boolean; // botão principal vermelho (excluir, apagar…)
  input?: { value?: string; placeholder?: string }; // pede um texto
}

function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls?: string, text?: string): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text != null) e.textContent = text;
  return e;
}

/** Abre a janela e devolve: true/false (confirmação), ou o texto digitado / null (com input). */
export function showDialog(o: DialogOptions): Promise<boolean | string | null> {
  return new Promise((resolve) => {
    const dlg = el('dialog', 'app-dialog');
    const form = el('form', 'dlg small');
    form.method = 'dialog';
    form.appendChild(el('h2', '', o.title));
    if (o.message) for (const line of o.message.split('\n')) form.appendChild(el('p', 'dlg-msg', line));
    let input: HTMLInputElement | null = null;
    if (o.input) {
      input = el('input', 'dlg-input');
      input.value = o.input.value || '';
      input.placeholder = o.input.placeholder || '';
      form.appendChild(input);
    }
    const actions = el('div', 'actions');
    if (o.cancel !== null) {
      const c = el('button', 'btn', o.cancel || 'Cancelar');
      c.value = 'cancel';
      c.type = 'submit';
      actions.appendChild(c);
    }
    const ok = el('button', 'btn primary' + (o.danger ? ' danger' : ''), o.ok || 'OK');
    ok.value = 'ok';
    ok.type = 'submit';
    actions.appendChild(ok);
    form.appendChild(actions);
    dlg.appendChild(form);
    // Enter no campo de texto confirma
    input?.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); dlg.close('ok'); } });
    // tocar fora da janela cancela
    dlg.addEventListener('click', (e) => { if (e.target === dlg) dlg.close('cancel'); });
    dlg.addEventListener('close', () => {
      const yes = dlg.returnValue === 'ok';
      dlg.remove();
      resolve(input ? (yes ? input.value : null) : yes);
    });
    document.body.appendChild(dlg);
    dlg.showModal();
    (input || ok).focus();
    input?.select();
  });
}

export const confirmDialog = (o: DialogOptions) => showDialog(o) as Promise<boolean>;
export const alertDialog = (title: string, message?: string) => showDialog({ title, message, cancel: null }) as Promise<boolean>;
export const promptDialog = (title: string, value = '', message?: string) => showDialog({ title, message, input: { value } }) as Promise<string | null>;
