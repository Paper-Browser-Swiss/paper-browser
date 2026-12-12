const { webURL } = require('./urls.cjs');

const sitePermissions = Object.freeze({
  camera: { label: 'Camera', secure: true },
  microphone: { label: 'Microphone', secure: true },
  location: { label: 'Location', secure: true },
  notifications: { label: 'Notifications', secure: true },
  clipboard: { label: 'Read clipboard', secure: true },
  screen: { label: 'Screen sharing', secure: true, picker: true },
  popups: { label: 'Pop-up windows', fallback: 'interaction' },
  cookies: { label: 'Cross-site cookies on requests', fallback: 'cookies' },
});

function siteOrigin(value) {
  const origin = typeof value === 'string' && webURL(value)?.origin;
  return origin && origin.length <= 2048 ? origin : undefined;
}

function permissionValue(settings, origin, id) {
  const saved = settings.permissions?.[origin]?.[id];
  if (saved === false) return 'block';
  if (saved === true) return 'allow';
  return 'default';
}

function permissionDefault(settings, id) {
  const fallback = sitePermissions[id].fallback;
  if (fallback === 'cookies') return settings.blockThirdPartyCookies ? 'block' : 'allow';
  return fallback || 'ask';
}

function validPermission(origin, id, value) {
  if (!origin || siteOrigin(origin) !== origin || !Object.hasOwn(sitePermissions, id)) return false;
  if (value === 'default' || value === 'block') return true;
  const { picker, secure } = sitePermissions[id];
  return value === 'allow' && !picker && (!secure || origin.startsWith('https:'));
}

function sitePermissionRows(settings, origin) {
  const https = origin.startsWith('https:');
  return Object.entries(sitePermissions).map(([id, { label, secure, picker }]) => ({
    id, label, value: permissionValue(settings, origin, id), fallback: secure && !https ? 'block' : permissionDefault(settings, id),
    allow: Boolean(!picker && (!secure || https)),
  }));
}

module.exports = { sitePermissions, siteOrigin, validPermission, permissionValue, permissionDefault, sitePermissionRows };
