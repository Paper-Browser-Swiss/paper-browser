if (process.platform !== 'win32') return;

const path = require('node:path');
const fs = require('node:fs');
const os = require('node:os');
const { version, numericVersion } = require('./windows-version.cjs');
const { spawnSync } = require('node:child_process');

const root = path.resolve(__dirname, '..');
const framework = path.join(process.env.WINDIR || 'C:\\Windows', 'Microsoft.NET', 'Framework64', 'v4.0.30319');
const libraries = ['System.dll', 'System.Core.dll', 'System.Xaml.dll',
  'WPF/WindowsBase.dll', 'WPF/PresentationCore.dll', 'WPF/PresentationFramework.dll'];
const asset = (file) => path.join(root, 'assets', file);
// NSIS FileRead expects ANSI and the standard edit control needs CRLF.
const policy = fs.readFileSync(path.join(root, 'PRIVACY.md'), 'utf8')
  .replace(/^#+ /gm, '').replace(/\[([^\]]+)\]\((https:\/\/[^)]+)\)/g, '$1 ($2)').replace(/\r?\n/g, '\r\n');
if (/[^\x00-\x7f]/.test(policy) || policy.split('\n').some(line => line.length > 1000)) {
  throw new Error('Keep the installer policy ASCII with short lines for NSIS FileRead');
}
fs.writeFileSync(asset('Paper-privacy.txt'), policy);
const temporary = fs.mkdtempSync(path.join(os.tmpdir(), 'paper-version-'));
const metadata = path.join(temporary, 'AssemblyInfo.cs');
try {
  fs.writeFileSync(metadata, `using System.Reflection;
[assembly: AssemblyProduct("Paper")]
[assembly: AssemblyTitle("Paper Update")]
[assembly: AssemblyCompany("Paper contributors")]
[assembly: AssemblyVersion("${numericVersion}")]
[assembly: AssemblyFileVersion("${numericVersion}")]
[assembly: AssemblyInformationalVersion("${version}")]
`);
  const result = spawnSync(path.join(framework, 'csc.exe'), [
    '/nologo', '/target:winexe', '/platform:x64', '/optimize+', '/out:' + asset('PaperUpdateWindow.exe'),
    '/win32icon:' + asset('icon.ico'),
    ...libraries.map((library) => '/reference:' + path.join(framework, library)),
    metadata, asset('PaperUpdateWindow.cs'),
  ], { cwd: root, stdio: 'inherit', windowsHide: true });
  if (result.error) throw result.error;
  process.exitCode = result.status ?? 1;
} finally {
  fs.rmSync(metadata, { force: true });
  fs.rmdirSync(temporary);
}
