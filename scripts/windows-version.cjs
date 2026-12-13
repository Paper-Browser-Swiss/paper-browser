const { version } = require('../package.json');

function windowsVersion(value) {
  const parts = /^(\d+)\.(\d+)\.(\d+)(?:-beta\.[1-9]\d*)?$/.exec(value);
  if (!parts || parts.slice(1).some(part => Number(part) >= 65535)) {
    throw new Error('Unsupported Windows release version');
  }
  // Windows stores four numbers separately from the full ProductVersion string.
  return parts.slice(1).join('.') + '.0';
}

module.exports = { version, numericVersion: windowsVersion(version), windowsVersion };
