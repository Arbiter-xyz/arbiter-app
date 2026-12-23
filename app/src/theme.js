// The blocking theme-init.js script applies the saved preference before paint.
(function () {
  var KEY = 'arbiter-theme';
  var root = document.documentElement;
  function systemTheme() {
    return window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  }
  function current() {
    return root.getAttribute('data-theme') || systemTheme();
  }
  function label(btn) {
    var dark = current() === 'dark';
    btn.textContent = dark ? 'Light mode' : 'Dark mode';
  }

  document.addEventListener('DOMContentLoaded', function () {
    var host = document.querySelector('.admin-nav h1') || document.querySelector('header .sub') || document.querySelector('header');
    if (!host) return;
    var btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'secondary small theme-toggle';
    label(btn);
    btn.addEventListener('click', function () {
      var next = current() === 'dark' ? 'light' : 'dark';
      root.setAttribute('data-theme', next);
      try {
        localStorage.setItem(KEY, next);
      } catch {
        // not persisted, but the switch still applies for this page view.
      }
      label(btn);
    });
    host.insertAdjacentElement('afterend', btn);
  });
})();
