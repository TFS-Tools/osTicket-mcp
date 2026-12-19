document.querySelectorAll('textarea.markdown').forEach((node) => {
  if (typeof EasyMDE === 'undefined' || !(node instanceof HTMLTextAreaElement)) {
    return;
  }
  const form = node.closest('form');
  const editor = new EasyMDE({
    element: node,
    spellChecker: false,
    autosave: { enabled: false },
    status: ['lines', 'words', 'cursor'],
    minHeight: node.classList.contains('tall') ? '360px' : '180px',
    renderingConfig: { singleLineBreaks: false, codeSyntaxHighlighting: false },
    toolbar: [
      'bold',
      'italic',
      'heading',
      '|',
      'quote',
      'unordered-list',
      'ordered-list',
      '|',
      'link',
      'code',
      'preview',
      'side-by-side',
      'fullscreen',
      '|',
      'guide'
    ]
  });
  if (form) {
    form.addEventListener('submit', () => {
      editor.codemirror.save();
    });
  }
});
