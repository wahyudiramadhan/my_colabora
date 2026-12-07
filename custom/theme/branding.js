/* Replaces CODE's dist/branding.js (copied in by deployment/collabora/Dockerfile).
   The stock file sends the header logo to collaboraonline.com/code. Here a click on the logo asks the portal page
   around the editor to go back to the document list (it listens for Pandora_Home; see editor() in backend/wopi/server.js).
   In tabbed mode Collabora attaches no click handler to the logo itself, so this file is the only one. */
var brandProductName = 'Pandora Office'; // shown on the loading screen and in error messages; keep in step with custom/branding/brand.json
var brandProductFAQURL = 'https://www.collaboraonline.com/code/#code-scalability';
var menuItems;

function goHome(e) {
	var logo = e.target.closest && e.target.closest('#document-header > a');
	if (!logo || (e.type === 'keydown' && e.key !== 'Enter' && e.key !== ' ')) return;
	e.preventDefault();
	e.stopImmediatePropagation();
	// Collabora's own channel to the host page: posts to window.parent with the WOPI PostMessageOrigin.
	if (window.app && app.map) app.map.fire('postMessage', { msgId: 'Pandora_Home' });
}
// Capture phase on document: works for whichever toolbar mode built the logo, and before Collabora's own handlers.
document.addEventListener('click', goHome, true);
document.addEventListener('keydown', goHome, true);

window.onload = function () {
	(function setLogo() {
		var logo = document.querySelector('#document-header > a');
		if (!logo) return setTimeout(setLogo, 250); // the menu is built after load
		logo.removeAttribute('target');
		logo.setAttribute('role', 'button');
		logo.setAttribute('tabindex', '0');
		logo.setAttribute('data-cooltip', 'Back to documents');
		logo.setAttribute('aria-label', 'Back to documents');
		menuItems = document.querySelectorAll('#main-menu > li > a');
	})();
};
// Kept from the stock file: Alt+Shift underlines the menu access keys.
document.onkeyup = function (e) {
	if (e.altKey && e.shiftKey && menuItems) {
		menuItems.forEach(function (m) { m.style.setProperty('text-decoration', 'underline', 'important'); });
	}
};
