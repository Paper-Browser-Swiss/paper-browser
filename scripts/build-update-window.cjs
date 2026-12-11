if (process.platform !== 'win32') return;

const path = require('node:path');
const { spawnSync } = require('node:child_process');

const root = path.resolve(__dirname, '..');
const framework = path.join(process.env.WINDIR || 'C:\\Windows', 'Microsoft.NET', 'Framework64', 'v4.0.30319');
const libraries = ['System.dll', 'System.Core.dll', 'System.Xaml.dll',
  'WPF/WindowsBase.dll', 'WPF/PresentationCore.dll', 'WPF/PresentationFramework.dll'];
const asset = (file) => path.join(root, 'assets', file);
const result = spawnSync(path.join(framework, 'csc.exe'), [
  '/nologo', '/target:winexe', '/platform:x64', '/optimize+', '/out:' + asset('PaperUpdateWindow.exe'),
  '/win32icon:' + asset('icon.ico'), '/resource:' + path.join(root, 'src', 'ui', 'logo.png') + ',PaperLogo',
  ...libraries.map((library) => '/reference:' + path.join(framework, library)),
  asset('PaperUpdateWindow.cs'),
], { cwd: root, stdio: 'inherit', windowsHide: true });
if (result.error) throw result.error;
process.exitCode = result.status ?? 1;
