const { app, systemPreferences } = require('electron');

// Read once at launch. Paper's UI language can differ from the OS time preference.
function systemClockFormat() {
  try {
    if (process.platform === 'win32') {
      const read = require('koffi').load('kernel32.dll').func(
        'int __stdcall GetLocaleInfoEx(const char16_t *name, uint32_t type, void *data, int count)');
      const buffer = Buffer.alloc(170);
      const length = read(null, 0x79, buffer, buffer.length / 2); // LOCALE_SSHORTTIME, user overrides included
      const hour = length && buffer.toString('utf16le', 0, (length - 1) * 2).replace(/'[^']*'/g, '').match(/[Hh]/);
      if (hour) return hour[0] === 'H' ? '24' : '12';
    } else if (process.platform === 'darwin') {
      if (systemPreferences.getUserDefault('AppleICUForce24HourTime', 'boolean')) return '24';
      if (systemPreferences.getUserDefault('AppleICUForce12HourTime', 'boolean')) return '12';
    }
  } catch { /* Use the system locale when native preferences aren't available. */ }
  try {
    const locale = (process.env.LC_ALL || process.env.LC_TIME || app.getSystemLocale()).split('.')[0].replaceAll('_', '-');
    return new Intl.DateTimeFormat(locale, { hour: 'numeric' }).resolvedOptions().hour12 ? '12' : '24';
  } catch {
    return new Intl.DateTimeFormat(undefined, { hour: 'numeric' }).resolvedOptions().hour12 ? '12' : '24';
  }
}

module.exports = { systemClockFormat };
