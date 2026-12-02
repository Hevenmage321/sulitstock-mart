import { scheduleEditor, element } from './schedule-editor.js';

export function checkoutSchedules(section, context) {
  const selector = section.querySelector('[data-repeat]');
  const configuration = section.querySelector('[data-schedules]');
  const list = section.querySelector('[data-schedule-list]');
  const entries = new Set();
  let available = [];
  let signature;

  function add() {
    const editor = scheduleEditor({ available, context, preselect: !entries.size });
    const wrap = element('div');
    const remove = element('button', 'Remove schedule', 'button cart-outline');
    remove.type = 'button';
    remove.addEventListener('click', () => {
      entries.delete(editor);
      wrap.remove();
      if (!entries.size) add();
      section.querySelector('[data-add-schedule]').focus();
    });
    wrap.append(editor.root, remove);
    list.append(wrap);
    entries.add(editor);
    editor.refresh();
    return editor;
  }

  section.addEventListener('change', event => {
    if (event.target.name !== 'purchaseMode') return;
    configuration.hidden = !selector.checked;
    if (selector.checked && !entries.size) add();
    for (const editor of entries) editor.root.disabled = !selector.checked;
  });
  section.querySelector('[data-add-schedule]').addEventListener('click', () => add().root.querySelector('input').focus());

  return {
    update(groups) {
      available = groups.map(({ supplier, lines }) => ({
        supplierId: supplier.id, lines: lines.map(({ offerId, quantity }) => ({ offerId, quantity })),
      }));
      const next = JSON.stringify(available);
      if (signature !== next) {
        signature = next;
        entries.clear();
        list.replaceChildren();
        if (selector.checked) add();
      }
      if (selector.checked) for (const editor of entries) editor.refresh();
    },
    read() {
      if (!selector.checked) return { schedules: [] };
      const options = [...entries].map(editor => ({ editor, ...editor.refresh() }));
      const invalid = options.find(option => option.issue);
      if (invalid) {
        invalid.editor.root.querySelector('[data-schedule-error]').setAttribute('tabindex', '-1');
        invalid.editor.root.querySelector('[data-schedule-error]').focus();
        return { issue: invalid.issue };
      }
      return { schedules: options.map(option => option.schedule) };
    },
  };
}
