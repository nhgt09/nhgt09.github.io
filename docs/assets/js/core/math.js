const main = document.getElementById('view');
let loading = false;
function render() {
  window.renderMathInElement?.(main, { delimiters: [{ left: '$', right: '$', display: false }] });
}
function loadMath() {
  if (window.renderMathInElement) { render(); return; }
  if (loading || !main.textContent.includes('$')) return;
  loading = true;
  const css = document.createElement('link');
  css.rel = 'stylesheet';
  css.href = 'https://cdn.jsdelivr.net/npm/katex@0.16.11/dist/katex.min.css';
  document.head.append(css);
  const core = document.createElement('script');
  core.src = 'https://cdn.jsdelivr.net/npm/katex@0.16.11/dist/katex.min.js';
  core.onload = () => {
    const auto = document.createElement('script');
    auto.src = 'https://cdn.jsdelivr.net/npm/katex@0.16.11/dist/contrib/auto-render.min.js';
    auto.onload = render;
    document.head.append(auto);
  };
  document.head.append(core);
}
new MutationObserver(loadMath).observe(main, { childList: true, subtree: true });
