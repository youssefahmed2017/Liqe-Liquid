(() => {
  const demo = document.querySelector('.floura-demo');
  const viewport = demo.querySelector('.floura-viewport');
  const workspace = demo.querySelector('.floura-workspace');
  const list = demo.querySelector('.floura-list');
  const choices = [...list.querySelectorAll('button')];
  const detail = demo.querySelector('.floura-detail');
  const heading = detail.querySelector('h3');
  const body = detail.querySelector('p');
  const back = demo.querySelector('.floura-back');
  const archive = demo.querySelector('.floura-primary');
  const undo = demo.querySelector('.floura-undo');
  const status = demo.querySelector('.floura-status');
  const archived = new Set();
  let selected = choices[0];
  let previousArchive = null;

  function render() {
    choices.forEach(choice => {
      if (choice === selected) choice.setAttribute('aria-current', 'true');
      else choice.removeAttribute('aria-current');
      choice.querySelector('small').textContent = archived.has(choice) ? 'Archived' : '';
    });
    heading.textContent = selected.querySelector('span').textContent;
    body.textContent = selected.dataset.note;
    archive.textContent = archived.has(selected) ? 'Restore note' : 'Archive note';
  }

  choices.forEach(choice => choice.addEventListener('click', () => {
    selected = choice;
    workspace.toggleAttribute('data-open', true);
    render();
    if (getComputedStyle(back).display !== 'none') heading.focus();
  }));

  back.addEventListener('click', () => {
    workspace.removeAttribute('data-open');
    selected.focus();
  });

  archive.addEventListener('click', () => {
    const wasArchived = archived.has(selected);
    if (wasArchived) archived.delete(selected);
    else archived.add(selected);
    previousArchive = { note: selected, wasArchived };
    status.textContent = wasArchived ? 'Note restored.' : 'Note archived.';
    undo.hidden = false;
    render();
  });

  undo.addEventListener('click', () => {
    const { note, wasArchived } = previousArchive;
    if (wasArchived) archived.add(note);
    else archived.delete(note);
    status.textContent = 'Change undone.';
    archive.focus();
    if (document.activeElement === undo) selected.focus();
    undo.hidden = true;
    render();
  });

  demo.querySelector('#floura-width').addEventListener('change', event => {
    viewport.dataset.width = event.target.value;
  });
  demo.querySelector('#floura-voice').addEventListener('change', event => {
    workspace.dataset.voice = event.target.value;
  });

  // Keep the selected note available when a wide workspace narrows.
  workspace.toggleAttribute('data-open', getComputedStyle(detail).display !== 'none');
  render();
})();
