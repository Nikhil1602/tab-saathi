// Clicking the toolbar icon opens the side panel. The agent itself runs inside the panel,
// so closing the panel always stops it.
// Sarvam wants its key in a header, which a page can't set on a WebSocket. lib/voice.js adds a rule
// for that connection only, and these rules never outlive the browser session.
chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true }).catch(console.error);
