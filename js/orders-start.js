const status = document.getElementById('orders-startup-status');
const content = document.getElementById('order-content');
const tabs = content.querySelector('.order-fallback');

import('./orders-page.js?v=21').then(() => {
  status.hidden = true;
}).catch(error => {
  if (tabs && !content.querySelector('[data-tab]')) content.prepend(tabs);
  status.className = 'cart-warning';
  status.textContent = 'My Orders could not start. Reload this page and try again. Your saved data is still in this browser.';
  console.error('SulitStock My Orders startup failed', error);
});
