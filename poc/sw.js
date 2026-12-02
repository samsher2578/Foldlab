// Phase 0 PoC: raw CDP over chrome.debugger. Exposed through runtime messages for the test harness.
const V = '1.3';
const send = (tabId, method, params) => chrome.debugger.sendCommand({ tabId }, method, params);
async function run(msg) {
  const { tabId } = msg;
  switch (msg.op) {
    case 'attach': await chrome.debugger.attach({ tabId }, V); return 'attached';
    case 'detach': await chrome.debugger.detach({ tabId }); return 'detached';
    case 'cmd': return await send(tabId, msg.method, msg.params);
    case 'targets': return await chrome.debugger.getTargets();
    default: throw new Error('bad op ' + msg.op);
  }
}
chrome.runtime.onMessage.addListener((msg, _s, reply) => {
  run(msg).then((r) => reply({ ok: true, r }), (e) => reply({ ok: false, e: String(e && e.message || e) }));
  return true;
});
