/* Shows a readable message if the application module fails to load
   (for example, a syntax error in config/kiosk.config.js). Classic script on purpose. */
(function () {
  setTimeout(function () {
    if (document.body.getAttribute('data-view') !== 'boot') return;
    var overlay = document.getElementById('overlay');
    if (!overlay || !overlay.hidden) return;
    document.getElementById('overlayIcon').setAttribute('href', '#i-alert');
    document.getElementById('overlayTitle').textContent = 'Unable to start';
    document.getElementById('overlayText').textContent =
      'The terminal could not load. Check config/kiosk.config.js for errors, then restart the server and reload this page.';
    overlay.classList.add('is-error');
    overlay.hidden = false;
  }, 4000);
})();
