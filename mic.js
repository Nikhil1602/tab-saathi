// The side panel can't show Chrome's microphone question, so this ordinary tab asks it once.
const $ = (id) => document.getElementById(id);
const { theme } = (await chrome.storage.local.get('settings')).settings || {};
if (theme && theme !== 'system') document.documentElement.dataset.theme = theme;
async function ask() {
  try {
    (await navigator.mediaDevices.getUserMedia({ audio: true })).getTracks().forEach((t) => t.stop());
    $('t').textContent = 'You\'re all set'; $('p').textContent = 'Go back to Tab Saathi. It starts listening now. This tab closes by itself.'; $('b').hidden = true;
    chrome.runtime.sendMessage({ td: 'mic-ok' }).catch(() => {}); setTimeout(() => window.close(), 1600);
  } catch (e) {
    $('p').textContent = e.name === 'NotFoundError' ? 'No microphone was found. Plug one in and try again.' : 'The microphone is still blocked. Click the icon at the left of the address bar, set Microphone to Allow, then try again.'; $('b').textContent = 'Try again';
  }
}
$('b').onclick = ask; ask();
