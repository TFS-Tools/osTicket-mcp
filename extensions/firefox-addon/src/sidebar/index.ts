import type { BackgroundToSidebar, ChatLine, ConnectionState, SidebarToBackground, TicketAttachment, TicketBadge } from '../messages.ts';
import type { AskConfirmMessage, ModelCatalogPayload, QuickAction, ServerMessage } from '../protocol.ts';
import {
  EMPTY_ACTION_PREFS,
  MAX_CUSTOM,
  loadActionPrefs,
  mergeActions,
  saveActionPrefs,
  sanitizeNewAction,
  type ActionPrefs
} from '../actionPrefs.ts';
import {
  applyDom,
  fillLocaleSelect,
  makeT,
  parseLocale,
  type Locale,
  type MessageKey,
  type Translator
} from '../i18n.ts';
import { loadSettings, saveUiLang } from '../settings.ts';
import { renderSafeHtml, toSafeHtml } from './html.ts';

const TITLE_LIMIT = 96;

const statusEl = document.getElementById('status') as HTMLDivElement;
const actionsEl = document.getElementById('actions') as HTMLElement;
const logEl = document.getElementById('log') as HTMLElement;
const inputEl = document.getElementById('input') as HTMLTextAreaElement;
const sendBtn = document.getElementById('send') as HTMLButtonElement;
const stopBtn = document.getElementById('stop') as HTMLButtonElement;
const confirmBox = document.getElementById('confirm') as HTMLDivElement;
const confirmTitle = document.getElementById('confirm-title') as HTMLHeadingElement;
const confirmSummary = document.getElementById('confirm-summary') as HTMLParagraphElement;
const confirmYes = document.getElementById('confirm-yes') as HTMLButtonElement;
const confirmNo = document.getElementById('confirm-no') as HTMLButtonElement;
const actionEditor = document.getElementById('action-editor') as HTMLFormElement;
const actionLabel = document.getElementById('action-label') as HTMLInputElement;
const actionPrompt = document.getElementById('action-prompt') as HTMLTextAreaElement;
const actionTabContext = document.getElementById('action-tab-context') as HTMLInputElement;
const actionCancel = document.getElementById('action-cancel') as HTMLButtonElement;
const clearChatBtn = document.getElementById('clear-chat') as HTMLButtonElement;
const reloadSidebarBtn = document.getElementById('reload-sidebar') as HTMLButtonElement;
const closeSidebarBtn = document.getElementById('close-sidebar') as HTMLButtonElement;
const ticketBadgeEl = document.getElementById('ticket-badge') as HTMLButtonElement;
const ticketNumberEl = document.getElementById('ticket-number') as HTMLElement;
const ticketStatusEl = document.getElementById('ticket-status') as HTMLElement;
const ticketSubjectEl = document.getElementById('ticket-subject') as HTMLElement;
const ticketFilesEl = document.getElementById('ticket-files') as HTMLElement;
const chatPresenceEl = document.getElementById('chat-presence') as HTMLElement;
const modelPickEl = document.getElementById('model-pick') as HTMLElement;
const modelFamilyEl = document.getElementById('model-family') as HTMLSelectElement;
const modelEffortEl = document.getElementById('model-effort') as HTMLSelectElement;
const uiLangEl = document.getElementById('ui-lang') as HTMLSelectElement;

let t: Translator = makeT('en');
let pendingConfirm: AskConfirmMessage | null = null;
let currentAssistant: HTMLElement | null = null;
let currentRaw = '';
let activePrompt: HTMLElement | null = null;
let serverActions: QuickAction[] = [];
let prefs: ActionPrefs = EMPTY_ACTION_PREFS;
let workStartedAt = 0;
let workTimer: ReturnType<typeof setInterval> | null = null;
let workTimeEl: HTMLElement | null = null;
let renderFrame = 0;
let actionsKey = '';
let hydrated = false;
let port: browser.runtime.Port | null = null;
let currentChatKey = '';
let modelCatalog: ModelCatalogPayload | null = null;
let applyingModel = false;
let lastState: ConnectionState = 'disconnected';
let lastError = '';
let lastErrorKey = '';
let lastErrorVars: Record<string, string> = {};
let lastKeepBusy = false;
let lastViewers: Array<{ keyId: string; label: string }> = [];
let lastFiles: TicketAttachment[] = [];

sendBtn.disabled = true;

sendBtn.disabled = true;
inputEl.disabled = true;

function post(message: SidebarToBackground): void {
  port?.postMessage(message);
}

function formatElapsed(ms: number): string {
  const totalSec = Math.max(0, Math.floor(ms / 1000));
  const min = Math.floor(totalSec / 60);
  const sec = totalSec % 60;
  if (min > 0) {
    return t('sidebar.elapsedMin', { min, sec });
  }
  return t('sidebar.elapsedSec', { sec });
}

function startWork(card: HTMLElement, startedAt = Date.now()): void {
  activePrompt = card;
  workStartedAt = startedAt;
  const row = card.querySelector('.work') as HTMLElement | null;
  const label = card.querySelector('.work-label') as HTMLElement | null;
  const time = card.querySelector('.work-time') as HTMLElement | null;
  if (!row || !label || !time) {
    return;
  }
  workTimeEl = time;
  row.classList.remove('hidden', 'done');
  label.textContent = t('sidebar.working');
  time.textContent = formatElapsed(Date.now() - workStartedAt);
  if (workTimer) {
    clearInterval(workTimer);
  }
  workTimer = setInterval(() => {
    if (!workTimeEl) {
      return;
    }
    workTimeEl.textContent = formatElapsed(Date.now() - workStartedAt);
  }, 1000);
}

function freezeWork(): void {
  if (workTimer) {
    clearInterval(workTimer);
    workTimer = null;
  }
  if (!activePrompt) {
    workTimeEl = null;
    return;
  }
  const row = activePrompt.querySelector('.work') as HTMLElement | null;
  const label = activePrompt.querySelector('.work-label') as HTMLElement | null;
  const time = workTimeEl ?? (activePrompt.querySelector('.work-time') as HTMLElement | null);
  if (row && label && time) {
    row.classList.add('done');
    row.classList.remove('hidden');
    label.textContent = t('sidebar.working');
    time.textContent = formatElapsed(Date.now() - workStartedAt);
  }
  activePrompt = null;
  workTimeEl = null;
}

function addPrompt(fullText: string, running: boolean, startedAt?: number, author?: string): HTMLElement {
  const card = document.createElement('div');
  card.className = 'msg user';
  const trimmed = fullText.trim();
  const tooLong = trimmed.length > TITLE_LIMIT;
  const short = tooLong ? `${trimmed.slice(0, TITLE_LIMIT).trim()}…` : trimmed;

  if (author) {
    const who = document.createElement('p');
    who.className = 'prompt-author';
    who.textContent = author;
    card.append(who);
  }

  const title = document.createElement('p');
  title.className = 'prompt-title';
  title.textContent = short || t('sidebar.request');
  card.append(title);

  if (tooLong) {
    const more = document.createElement('button');
    more.type = 'button';
    more.className = 'prompt-more';
    more.textContent = t('sidebar.showMore');
    const full = document.createElement('div');
    full.className = 'prompt-full hidden';
    full.textContent = trimmed;
    more.addEventListener('click', () => {
      const hidden = full.classList.contains('hidden');
      full.classList.toggle('hidden', !hidden);
      more.textContent = hidden ? t('sidebar.showLess') : t('sidebar.showMore');
    });
    card.append(more, full);
  }

  const work = document.createElement('div');
  work.className = 'work';
  const spinner = document.createElement('span');
  spinner.className = 'busy-spinner';
  spinner.setAttribute('aria-hidden', 'true');
  const workLabel = document.createElement('span');
  workLabel.className = 'work-label';
  workLabel.textContent = t('sidebar.working');
  const workTime = document.createElement('span');
  workTime.className = 'work-time';
  workTime.textContent = '0 s';
  work.append(spinner, workLabel, workTime);
  card.append(work);
  logEl.appendChild(card);
  logEl.scrollTop = logEl.scrollHeight;
  if (running) {
    startWork(card, startedAt);
  } else {
    work.classList.add('done');
    const time = work.querySelector('.work-time');
    if (time) {
      time.textContent = '';
    }
    const label = work.querySelector('.work-label');
    if (label) {
      label.textContent = '';
    }
    work.classList.add('hidden');
  }
  return card;
}

function addApplyBar(el: HTMLElement, raw: string): void {
  if (el.querySelector('.apply-bar')) {
    return;
  }
  const bar = document.createElement('div');
  bar.className = 'apply-bar';
  const reply = document.createElement('button');
  reply.type = 'button';
  reply.textContent = t('sidebar.applyReply');
  reply.addEventListener('click', () => {
    post({ type: 'apply_form', target: 'reply', html: raw });
  });
  const note = document.createElement('button');
  note.type = 'button';
  note.textContent = t('sidebar.applyNote');
  note.addEventListener('click', () => {
    post({ type: 'apply_form', target: 'note', html: raw });
  });
  bar.append(reply, note);
  el.append(bar);
}

function addAssistant(raw: string, asHtml: boolean): HTMLElement {
  const el = document.createElement('div');
  el.className = 'msg assistant';
  if (asHtml) {
    renderSafeHtml(el, raw);
    addApplyBar(el, toSafeHtml(raw));
  } else {
    el.textContent = raw;
  }
  logEl.appendChild(el);
  logEl.scrollTop = logEl.scrollHeight;
  return el;
}

function cancelAssistantFrame(): void {
  if (renderFrame) {
    cancelAnimationFrame(renderFrame);
    renderFrame = 0;
  }
}

function queueAssistantPaint(finalize: boolean): void {
    if (finalize) {
    cancelAssistantFrame();
    if (currentAssistant) {
      renderSafeHtml(currentAssistant, currentRaw);
      addApplyBar(currentAssistant, toSafeHtml(currentRaw));
    }
    return;
  }
  if (renderFrame) {
    return;
  }
  renderFrame = requestAnimationFrame(() => {
    renderFrame = 0;
    if (!currentAssistant) {
      currentAssistant = addAssistant(currentRaw, false);
    } else {
      currentAssistant.textContent = currentRaw;
    }
    logEl.scrollTop = logEl.scrollHeight;
  });
}

function addSystem(text: string): void {
  const el = document.createElement('div');
  el.className = 'msg system';
  el.textContent = text;
  logEl.appendChild(el);
  logEl.scrollTop = logEl.scrollHeight;
}

function submitPrompt(heading: string, text: string, actionId?: string, includeTabContext = true): void {
  currentAssistant = null;
  currentRaw = '';
  freezeWork();
  addPrompt(heading, true);
  post({
    type: 'user_message',
    text,
    ...(actionId ? { actionId } : {}),
    includeTabContext
  });
}

function setStatus(state: ConnectionState, error: string, keepBusy = false, errorKey = '', errorVars: Record<string, string> = {}): void {
  lastState = state;
  lastError = error;
  lastErrorKey = errorKey;
  lastErrorVars = errorVars;
  lastKeepBusy = keepBusy;
  statusEl.className = `pill ${state}`;
  const shownError = errorKey ? t(errorKey as MessageKey, errorVars) : error;
  const labels: Record<ConnectionState, string> = {
    connected: t('sidebar.connected'),
    connecting: t('sidebar.connecting'),
    disconnected: t('sidebar.disconnected'),
    error: shownError || t('sidebar.error')
  };
  statusEl.textContent = labels[state];
  const canSend = state === 'connected';
  sendBtn.disabled = !canSend;
  inputEl.disabled = !canSend;
  modelFamilyEl.disabled = !canSend;
  modelEffortEl.disabled = !canSend || modelFamilyEl.value === '';
  for (const btn of Array.from(actionsEl.querySelectorAll('button.action-run'))) {
    (btn as HTMLButtonElement).disabled = !canSend;
  }
  if (state !== 'connected' && !keepBusy) {
    freezeWork();
  }
}

function visibleActions(): QuickAction[] {
  return mergeActions(serverActions, prefs);
}

function persistPrefs(): void {
  void saveActionPrefs(prefs);
}

function hideActionEditor(): void {
  actionEditor.classList.add('hidden');
  actionLabel.value = '';
  actionPrompt.value = '';
  actionTabContext.checked = true;
}

function showActionEditor(): void {
  actionEditor.classList.remove('hidden');
  actionLabel.focus();
}

async function removeAction(id: string): Promise<void> {
  const custom = prefs.custom.filter((action) => action.id !== id);
  const hiddenIds = prefs.custom.some((action) => action.id === id)
    ? prefs.hiddenIds
    : [...new Set([...prefs.hiddenIds, id])];
  prefs = { hiddenIds, custom };
  persistPrefs();
  renderActions(visibleActions());
}

function renderActions(next: QuickAction[]): void {
  const key = `${next.map((action) => `${action.id}:${action.label}`).join('|')}#${prefs.hiddenIds.join(',')}`;
  if (key === actionsKey) {
    return;
  }
  actionsKey = key;
  actionsEl.replaceChildren();
  const canSend = !sendBtn.disabled;
  for (const action of next) {
    const chip = document.createElement('div');
    chip.className = 'action-chip';
    const run = document.createElement('button');
    run.type = 'button';
    run.className = 'action-run';
    run.textContent = action.label;
    run.title = action.prompt;
    run.disabled = !canSend;
    run.addEventListener('click', () => {
      const serverKnown = serverActions.some((item) => item.id === action.id);
      submitPrompt(action.prompt, action.prompt, serverKnown ? action.id : undefined, action.includeTabContext);
    });
    const del = document.createElement('button');
    del.type = 'button';
    del.className = 'action-del';
    del.textContent = '×';
    del.title = t('sidebar.removeAction', { label: action.label });
    del.setAttribute('aria-label', t('sidebar.removeAction', { label: action.label }));
    del.addEventListener('click', (event) => {
      event.preventDefault();
      event.stopPropagation();
      void removeAction(action.id);
    });
    chip.append(run, del);
    actionsEl.appendChild(chip);
  }
  const add = document.createElement('button');
  add.type = 'button';
  add.className = 'action-add';
  add.textContent = '+';
  add.title = prefs.custom.length >= MAX_CUSTOM ? t('sidebar.maxActions') : t('sidebar.addAction');
  add.setAttribute('aria-label', add.title);
  add.disabled = prefs.custom.length >= MAX_CUSTOM;
  add.addEventListener('click', () => {
    if (prefs.custom.length >= MAX_CUSTOM) {
      return;
    }
    showActionEditor();
  });
  actionsEl.appendChild(add);
}

function hydrate(lines: ChatLine[], streaming: boolean, startedAt: number, confirm: AskConfirmMessage | null): void {
  logEl.replaceChildren();
  currentAssistant = null;
  currentRaw = '';
  activePrompt = null;
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    const isLast = i === lines.length - 1;
    if (line.role === 'user') {
      const running = streaming && isLast;
      const card = addPrompt(line.text, running, running ? startedAt : undefined, line.author);
      if (!running) {
        const work = card.querySelector('.work');
        work?.classList.add('hidden');
      }
    } else if (line.role === 'assistant') {
      currentAssistant = addAssistant(line.text, true);
      currentRaw = line.text;
      if (!streaming || !isLast) {
        currentAssistant = null;
        currentRaw = '';
      }
    } else {
      addSystem(line.text);
    }
  }
  if (!streaming) {
    freezeWork();
    currentAssistant = null;
  }
  if (confirm) {
    showConfirm(confirm);
  } else {
    hideConfirm();
  }
  logEl.scrollTop = logEl.scrollHeight;
}

function showConfirm(msg: AskConfirmMessage): void {
  pendingConfirm = msg;
  confirmTitle.textContent = msg.title;
  confirmSummary.textContent = msg.summary;
  confirmBox.classList.remove('hidden');
}

function hideConfirm(): void {
  pendingConfirm = null;
  confirmBox.classList.add('hidden');
}

function handleServer(msg: ServerMessage): void {
  if (msg.type === 'assistant_delta') {
    const first = currentRaw.length === 0 && !currentAssistant;
    currentRaw += msg.text;
    if (first) {
      freezeWork();
    }
    queueAssistantPaint(false);
    return;
  }
  if (msg.type === 'assistant_done') {
    queueAssistantPaint(true);
    currentAssistant = null;
    currentRaw = '';
    freezeWork();
    return;
  }
  if (msg.type === 'tool_progress') {
    if (activePrompt) {
      const label = activePrompt.querySelector('.work-label');
      if (label) {
        label.textContent = msg.label;
      }
      const row = activePrompt.querySelector('.work');
      row?.classList.remove('hidden');
    }
    return;
  }
  if (msg.type === 'error') {
    cancelAssistantFrame();
    freezeWork();
    addSystem(msg.message);
    currentAssistant = null;
    currentRaw = '';
    return;
  }
  if (msg.type === 'ask_confirm') {
    showConfirm(msg);
  }
}

sendBtn.addEventListener('click', () => {
  const text = inputEl.value.trim();
  if (!text) {
    return;
  }
  inputEl.value = '';
  submitPrompt(text, text, undefined, true);
});

inputEl.addEventListener('keydown', (event) => {
  if (event.key === 'Enter' && !event.shiftKey) {
    event.preventDefault();
    sendBtn.click();
  }
});

stopBtn.addEventListener('click', () => {
  post({ type: 'cancel' });
});

confirmYes.addEventListener('click', () => {
  if (!pendingConfirm) {
    return;
  }
  post({ type: 'confirm', requestId: pendingConfirm.requestId, ok: true });
  hideConfirm();
});

confirmNo.addEventListener('click', () => {
  if (!pendingConfirm) {
    return;
  }
  post({
    type: 'confirm',
    requestId: pendingConfirm.requestId,
    ok: false,
    reason: 'user_cancelled'
  });
  hideConfirm();
});

function resetChatView(): void {
  cancelAssistantFrame();
  freezeWork();
  hideConfirm();
  currentAssistant = null;
  currentRaw = '';
  activePrompt = null;
  logEl.replaceChildren();
}

function renderTicket(ticket: TicketBadge | null): void {
  if (!ticket || !ticket.number) {
    ticketBadgeEl.classList.add('hidden');
    return;
  }
  ticketBadgeEl.classList.remove('hidden');
  ticketNumberEl.textContent = `#${ticket.number}`;
  ticketStatusEl.textContent = ticket.status || '';
  ticketSubjectEl.textContent = ticket.subject || '';
}

function fillSelect(select: HTMLSelectElement, options: Array<{ value: string; label: string }>, selected: string): void {
  select.replaceChildren();
  for (const option of options) {
    const el = document.createElement('option');
    el.value = option.value;
    el.textContent = option.label;
    if (option.value === selected) {
      el.selected = true;
    }
    select.append(el);
  }
}

function selectedFamily(catalog: ModelCatalogPayload) {
  for (const family of catalog.families) {
    if (family.efforts.some((effort) => effort.slug === catalog.selectedSlug)) {
      return family;
    }
  }
  return catalog.families[0] ?? null;
}

function renderModels(catalog: ModelCatalogPayload | null | undefined): void {
  modelCatalog = catalog ?? null;
  if (!catalog || catalog.families.length === 0 || catalog.allowOverride !== true) {
    modelPickEl.classList.add('hidden');
    return;
  }
  modelPickEl.classList.remove('hidden');
  applyingModel = true;
  const family = selectedFamily(catalog);
  fillSelect(
    modelFamilyEl,
    [
      { value: '', label: t('sidebar.modelDefault') },
      ...catalog.families.map((item) => ({ value: item.id, label: item.name }))
    ],
    family?.id ?? ''
  );
  const efforts = family?.efforts ?? [];
  const selectedEffort = efforts.find((item) => item.slug === catalog.selectedSlug)?.id ?? efforts[0]?.id ?? '';
  fillSelect(
    modelEffortEl,
    efforts.map((item) => ({ value: item.id, label: item.label })),
    selectedEffort
  );
  modelEffortEl.disabled = !family;
  applyingModel = false;
}

function emitSelectedModel(): void {
  if (applyingModel || !modelCatalog) {
    return;
  }
  const family = modelCatalog.families.find((item) => item.id === modelFamilyEl.value);
  if (!family) {
    post({ type: 'set_model', slug: '' });
    return;
  }
  const effort = family.efforts.find((item) => item.id === modelEffortEl.value) ?? family.efforts[0];
  if (effort) {
    post({ type: 'set_model', slug: effort.slug });
  }
}

function renderPresence(viewers: Array<{ keyId: string; label: string }> | undefined): void {
  lastViewers = viewers ?? [];
  if (!chatPresenceEl) {
    return;
  }
  const labels = lastViewers.map((viewer) => viewer.label.trim() || viewer.keyId).filter(Boolean);
  if (labels.length === 0) {
    chatPresenceEl.classList.add('hidden');
    chatPresenceEl.textContent = '';
    return;
  }
  chatPresenceEl.classList.remove('hidden');
  chatPresenceEl.textContent = t('sidebar.opened', { names: labels.join(', ') });
}

function renderFiles(files: TicketAttachment[]): void {
  lastFiles = files;
  ticketFilesEl.replaceChildren();
  if (files.length === 0) {
    ticketFilesEl.classList.add('hidden');
    return;
  }
  ticketFilesEl.classList.remove('hidden');
  for (const file of files) {
    const chip = document.createElement('div');
    chip.className = 'file-chip';
    const name = document.createElement('span');
    name.textContent = file.filename;
    const openBtn = document.createElement('button');
    openBtn.type = 'button';
    openBtn.textContent = t('sidebar.openFile');
    openBtn.addEventListener('click', () => {
      post({ type: 'download_attachment', fileId: file.file_id, filename: file.filename });
    });
    const useBtn = document.createElement('button');
    useBtn.type = 'button';
    useBtn.textContent = t('sidebar.toAgent');
    useBtn.addEventListener('click', () => {
      const text = t('sidebar.useAttachment', { filename: file.filename, fileId: file.file_id });
      submitPrompt(text, text, undefined, true);
    });
    chip.append(name, openBtn, useBtn);
    ticketFilesEl.appendChild(chip);
  }
}

function handleBackground(raw: unknown): void {
  const msg = raw as BackgroundToSidebar;
  if (msg.type === 'state') {
    setStatus(msg.connection, msg.error, msg.streaming, msg.errorKey ?? '', msg.errorVars ?? {});
    renderTicket(msg.ticket);
    renderPresence(msg.viewers);
    renderFiles(msg.attachments ?? []);
    renderModels(msg.models);
    if (msg.actions.length > 0) {
      serverActions = msg.actions;
      renderActions(visibleActions());
    }
    const keyChanged = msg.chatKey !== currentChatKey;
    if (keyChanged) {
      currentChatKey = msg.chatKey;
      hydrate(msg.transcript, msg.streaming, msg.busyStartedAt, msg.pendingConfirm);
      hydrated = true;
      return;
    }
    if (!hydrated && (msg.transcript.length > 0 || msg.connection !== 'connecting')) {
      hydrate(msg.transcript, msg.streaming, msg.busyStartedAt, msg.pendingConfirm);
      hydrated = true;
    }
    return;
  }
  if (msg.type === 'transcript') {
    hydrate(msg.lines, msg.streaming, msg.busyStartedAt, msg.pendingConfirm);
    hydrated = true;
    return;
  }
  if (msg.type === 'chat_cleared') {
    resetChatView();
    return;
  }
  if (msg.type === 'server') {
    handleServer(msg.payload);
  }
}

modelFamilyEl.addEventListener('change', () => {
  if (applyingModel || !modelCatalog) {
    return;
  }
  const family = modelCatalog.families.find((item) => item.id === modelFamilyEl.value);
  applyingModel = true;
  fillSelect(
    modelEffortEl,
    (family?.efforts ?? []).map((item) => ({ value: item.id, label: item.label })),
    family?.efforts[0]?.id ?? ''
  );
  modelEffortEl.disabled = !family;
  applyingModel = false;
  emitSelectedModel();
});
modelEffortEl.addEventListener('change', () => {
  emitSelectedModel();
});

actionEditor.addEventListener('submit', (event) => {
  event.preventDefault();
  if (prefs.custom.length >= MAX_CUSTOM) {
    return;
  }
  const created = sanitizeNewAction(actionLabel.value, actionPrompt.value, actionTabContext.checked);
  if (!created) {
    actionLabel.focus();
    return;
  }
  prefs = { ...prefs, custom: [...prefs.custom, created] };
  persistPrefs();
  hideActionEditor();
  renderActions(visibleActions());
});

actionCancel.addEventListener('click', () => {
  hideActionEditor();
});

clearChatBtn.addEventListener('click', () => {
  resetChatView();
  post({ type: 'clear_chat' });
});

reloadSidebarBtn.addEventListener('click', () => {
  post({ type: 'reload_sidebar' });
});

closeSidebarBtn.addEventListener('click', () => {
  void browser.sidebarAction.close();
});

ticketBadgeEl.addEventListener('click', () => {
  post({ type: 'focus_ticket' });
});

function applyLanguage(lang: Locale): void {
  t = makeT(lang);
  document.documentElement.lang = lang;
  document.title = t('app.name');
  applyDom(document, t);
  fillLocaleSelect(uiLangEl, lang);
  actionsKey = '';
  renderActions(visibleActions());
  setStatus(lastState, lastError, lastKeepBusy, lastErrorKey, lastErrorVars);
  renderPresence(lastViewers);
  renderFiles(lastFiles);
  renderModels(modelCatalog);
  if (pendingConfirm) {
    showConfirm(pendingConfirm);
  }
}

uiLangEl.addEventListener('change', () => {
  const lang = parseLocale(uiLangEl.value);
  applyLanguage(lang);
  void saveUiLang(lang);
});

browser.storage.onChanged.addListener((changes, area) => {
  if (area !== 'local' || !changes.uiLang) {
    return;
  }
  const lang = parseLocale(String(changes.uiLang.newValue ?? ''));
  if (lang !== parseLocale(uiLangEl.value)) {
    applyLanguage(lang);
  }
});

function connectPort(): void {
  port = browser.runtime.connect({ name: 'sidebar' });
  port.onMessage.addListener(handleBackground);
  port.onDisconnect.addListener(() => {
    port = null;
    window.setTimeout(() => {
      if (!port && document.body) {
        connectPort();
      }
    }, 750);
  });
}

void (async () => {
  const [loaded, settings] = await Promise.all([loadActionPrefs(), loadSettings()]);
  prefs = loaded;
  applyLanguage(settings.uiLang);
  renderActions(visibleActions());
  connectPort();
})();
