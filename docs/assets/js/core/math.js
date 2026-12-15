const main = document.getElementById('view');
new MutationObserver(() => window.renderMathInElement?.(main, { delimiters: [{ left: '$', right: '$', display: false }] }))
  .observe(main, { childList: true, subtree: true });
