// Contact address for cap24.org. The address is written backwards here and put together in the browser, so it does not
// appear as an email address in the page source; simple spam harvesters miss it. Without JavaScript, visitors see the
// readable form "hello [at] greenmediafoundation [dot] org" that the pages carry.
(() => {
  'use strict';
  const addr = 'gro.noitadnuofaidemneerg@olleh'.split('').reverse().join('');
  const fill = () => document.querySelectorAll('a.js-mail').forEach(a => {
    a.href = 'mailto:' + addr;
    a.textContent = addr;
  });
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', fill); else fill();
})();
