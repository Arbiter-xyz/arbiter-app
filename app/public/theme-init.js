// Run before styles load. Without a saved choice, CSS follows the system.
(function () {
  try {
    const theme = localStorage.getItem('arbiter-theme');
    if (theme === 'light' || theme === 'dark') document.documentElement.dataset.theme = theme;
  } catch {
    // Storage may be disabled.
  }
})();
