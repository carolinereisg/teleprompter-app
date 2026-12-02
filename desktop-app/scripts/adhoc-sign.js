// Assinatura local (ad-hoc) do app de Mac: sem ela, Macs com chip Apple
// dizem que o app "está danificado". Não exige conta paga da Apple.
const { execSync } = require('child_process');
const path = require('path');

exports.default = async function (context) {
  if (context.electronPlatformName !== 'darwin') return;
  const app = path.join(context.appOutDir, `${context.packager.appInfo.productFilename}.app`);
  console.log('Assinando (ad-hoc):', app);
  execSync(`codesign --force --deep --sign - "${app}"`, { stdio: 'inherit' });
  execSync(`codesign --verify --deep --strict --verbose=2 "${app}"`, { stdio: 'inherit' });
};
