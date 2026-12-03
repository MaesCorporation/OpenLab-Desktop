// Example OpenLab plugin (API v2). Runs in a sandboxed frame: the only way to talk
// to OpenLab is the `openlab` object below. See docs/plugins.md.
/* global openlab */

// 1. A tool the model can call (shown as plugin__word-tools__count_words).
openlab.registerTool('count_words', ({ text }) => {
  const s = String(text || '');
  const words = s.trim() ? s.trim().split(/\s+/).length : 0;
  return { words, characters: s.length, lines: s ? s.split('\n').length : 0 };
});

// 2. A button in the message box (needs the "composer" permission).
openlab.onCommand('insert_date', () => {
  openlab.insertText(new Date().toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }));
});

// 3. A side panel (needs the "panel" permission), with data kept by OpenLab ("storage").
if (openlab.view === 'panel') {
  document.body.style.padding = '12px';
  const area = document.createElement('textarea');
  area.setAttribute('aria-label', 'Notes');
  area.style.cssText = 'width:100%;height:60vh;box-sizing:border-box;font:inherit;padding:8px';
  const save = document.createElement('button');
  save.textContent = 'Enregistrer';
  const insert = document.createElement('button');
  insert.textContent = 'Insérer dans le message';
  insert.style.marginLeft = '8px';
  document.body.append(area, document.createElement('br'), save, insert);
  openlab.storage.get().then((data) => {
    area.value = (data && data.notes) || '';
  });
  save.onclick = () => openlab.storage.set({ notes: area.value }).then(() => openlab.notify('Notes enregistrées.'));
  insert.onclick = () => openlab.insertText(area.value);
}
