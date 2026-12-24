import { readFileSync, writeFileSync } from 'node:fs';

const path = 'android/app/src/main/AndroidManifest.xml';
let xml = readFileSync(path, 'utf8');
const permissions = [
  'android.permission.INTERNET',
  'android.permission.ACCESS_COARSE_LOCATION',
  'android.permission.ACCESS_FINE_LOCATION'
];

for (const permission of permissions) {
  const declaration = `    <uses-permission android:name="${permission}" />`;
  if (!xml.includes(`android:name="${permission}"`)) {
    const marker = '<application';
    const index = xml.indexOf(marker);
    if (index < 0) throw new Error('AndroidManifest.xml has no application element');
    xml = xml.slice(0, index) + declaration + '\\n    ' + xml.slice(index);
  }
}

writeFileSync(path, xml);
console.log('Android network and location permissions verified.');
