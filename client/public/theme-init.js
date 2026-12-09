// Applies the saved (or system) colour theme before the app renders, so dark mode
// does not flash white. Kept as a file because the production CSP blocks inline scripts.
try {
  var theme = localStorage.getItem('sbc.theme');
  if (theme === 'dark' || (!theme && window.matchMedia('(prefers-color-scheme: dark)').matches)) {
    document.documentElement.classList.add('dark');
  }
} catch (e) {
  // Storage unavailable (private mode): the app applies the theme once it starts.
}
