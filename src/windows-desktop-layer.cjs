const HWND_BOTTOM = 1;
const SWP_NOSIZE = 0x0001;
const SWP_NOMOVE = 0x0002;
const SWP_NOACTIVATE = 0x0010;
const SWP_NOOWNERZORDER = 0x0200;
const GWL_EXSTYLE = -20;
const WS_EX_TOOLWINDOW = 0x00000080;
const WS_EX_APPWINDOW = 0x00040000;

let api;
let loadFailed = false;

function load() {
  if (api || loadFailed) return api;
  try {
    const koffi = require('koffi');
    const user32 = koffi.load('user32.dll');
    const isPtr64 = process.arch === 'x64' || process.arch === 'arm64';
    const LONG_PTR = isPtr64 ? 'int64' : 'int32';
    api = {
      SetWindowPos: user32.func('bool __stdcall SetWindowPos(intptr hWnd, intptr hAfter, int x, int y, int cx, int cy, uint flags)'),
      GetWindowLongPtr: user32.func(
        `${LONG_PTR} __stdcall ${isPtr64 ? 'GetWindowLongPtrW' : 'GetWindowLongW'}(intptr hWnd, int index)`
      ),
      SetWindowLongPtr: user32.func(
        `${LONG_PTR} __stdcall ${isPtr64 ? 'SetWindowLongPtrW' : 'SetWindowLongW'}(intptr hWnd, int index, ${LONG_PTR} value)`
      ),
      isPtr64,
    };
  } catch (error) {
    loadFailed = true;
    api = undefined;
  }
  return api;
}

function hwndOf(browserWindow) {
  const handle = browserWindow.getNativeWindowHandle();
  return handle.length >= 8 ? Number(handle.readBigUInt64LE(0)) : handle.readUInt32LE(0);
}

function isSupported() {
  return process.platform === 'win32' && !!load();
}

function sendToBottom(browserWindow) {
  if (process.platform !== 'win32' || !browserWindow || browserWindow.isDestroyed()) return false;
  const native = load();
  if (!native) return false;
  return native.SetWindowPos(
    hwndOf(browserWindow),
    HWND_BOTTOM,
    0,
    0,
    0,
    0,
    SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE | SWP_NOOWNERZORDER
  );
}

function setToolWindowStyle(browserWindow, enabled) {
  if (process.platform !== 'win32' || !browserWindow || browserWindow.isDestroyed()) return false;
  const native = load();
  if (!native) return false;
  const hwnd = hwndOf(browserWindow);
  const current = BigInt(native.GetWindowLongPtr(hwnd, GWL_EXSTYLE));
  const next = enabled
    ? (current | BigInt(WS_EX_TOOLWINDOW)) & ~BigInt(WS_EX_APPWINDOW)
    : current & ~BigInt(WS_EX_TOOLWINDOW);
  const value = native.isPtr64 ? next : Number(BigInt.asIntN(32, next));
  native.SetWindowLongPtr(hwnd, GWL_EXSTYLE, value);
  return true;
}

/**
 * Pin a window to the desktop layer: below every normal window, out of Alt-Tab, never raised
 * above other apps. Clicking it still raises it while it has focus; it drops back on blur.
 * Returns a function that undoes the binding.
 */
function attach(browserWindow) {
  if (!isSupported()) return () => {};
  const lower = () => {
    if (!browserWindow.isDestroyed()) sendToBottom(browserWindow);
  };
  const events = ['show', 'blur', 'restore', 'always-on-top-changed', 'moved', 'resized'];
  browserWindow.setAlwaysOnTop(false);
  setToolWindowStyle(browserWindow, true);
  lower();
  events.forEach((name) => browserWindow.on(name, lower));
  return () => {
    if (browserWindow.isDestroyed()) return;
    events.forEach((name) => browserWindow.removeListener(name, lower));
    setToolWindowStyle(browserWindow, false);
  };
}

module.exports = { attach, sendToBottom, setToolWindowStyle, isSupported };
