import { expect, test } from 'vitest';
import { mergeApps, parseStartApps } from '../../src/main/win/installedApps';

test('parseStartApps accepts array, single object (PowerShell quirk), empty output and BOM', () => {
  expect(parseStartApps('[{"Name":"電卓","AppID":"Calc!App"},{"Name":"Chrome","AppID":"Chrome"}]')).toEqual([
    { name: '電卓', appId: 'Calc!App' },
    { name: 'Chrome', appId: 'Chrome' },
  ]);
  expect(parseStartApps('{"Name":"電卓","AppID":"Calc!App"}')).toEqual([{ name: '電卓', appId: 'Calc!App' }]);
  expect(parseStartApps('')).toEqual([]);
  expect(parseStartApps('\uFEFF[]')).toEqual([]);
  expect(parseStartApps('garbage')).toEqual([]);
});

test('mergeApps attaches shortcut info by name, adds shortcut-only apps, skips uninstallers, sorts', () => {
  const r = mergeApps(
    [
      { name: 'Chrome', appId: 'Chrome' },
      { name: '電卓', appId: 'Calc!App' },
    ],
    [
      { name: 'chrome', lnkPath: 'C:\\SM\\Chrome.lnk', exePath: 'C:\\c\\chrome.exe' },
      { name: 'Tool', lnkPath: 'C:\\SM\\Tool.lnk' },
      { name: 'Uninstall Tool', lnkPath: 'C:\\SM\\Uninstall Tool.lnk' },
      { name: 'Tool をアンインストール', lnkPath: 'C:\\SM\\u.lnk' },
    ],
  );
  expect(r).toEqual([
    { name: 'Chrome', appId: 'Chrome', lnkPath: 'C:\\SM\\Chrome.lnk', exePath: 'C:\\c\\chrome.exe' },
    { name: 'Tool', appId: 'C:\\SM\\Tool.lnk', lnkPath: 'C:\\SM\\Tool.lnk' },
    { name: '電卓', appId: 'Calc!App' },
  ]);
});
