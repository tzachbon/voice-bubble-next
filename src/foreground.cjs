'use strict';

// Resolve the target synchronously, before showing the bubble or sending renderer IPC.
function windowsForeground() {
  const user32 = require('koffi').load('user32.dll');
  const foreground = user32.func('uintptr_t __stdcall GetForegroundWindow()');
  const owner = user32.func('uint32_t __stdcall GetWindowThreadProcessId(uintptr_t, _Out_ uint32_t *)');
  return () => captureWindow(foreground, owner);
}

function captureWindow(foreground, owner) {
  const at = Date.now();
  const hwnd = Number(foreground());
  const pid = [0];
  if (
    !hwnd ||
    !Number.isSafeInteger(hwnd) ||
    !owner(hwnd, pid) ||
    !pid[0] ||
    pid[0] === process.pid ||
    hwnd !== Number(foreground())
  )
    return null;
  return { hwnd, pid: pid[0], at };
}

module.exports = { windowsForeground, captureWindow };
