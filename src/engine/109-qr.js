function qrPayload(type, value, wifi) {
  const byteLength = (text) => new TextEncoder().encode(text).length;
  if (type === 'wifi') {
    const { ssid, auth, password, hidden } = wifi || {};
    if (!ssid || byteLength(ssid) > 32) return { error: 'ssid' };
    if (!['WPA', 'WEP', 'nopass'].includes(auth) || (auth !== 'nopass' && !password)) return { error: 'password' };
    const escape = (text) => text.replace(/[\\;,":]/g, '\\$&');
    const fields = ['T:' + auth, 'S:' + escape(ssid)];
    if (auth !== 'nopass') fields.push('P:' + escape(password));
    if (hidden) fields.push('H:true');
    return { text: 'WIFI:' + fields.join(';') + ';;' };
  }
  if (!value || !value.trim()) return { error: 'empty' };
  let text = value;
  if (type === 'url') {
    try {
      const clean = value.trim();
      const hasScheme = /^[a-z][a-z\d+.-]*:\/\//i.test(clean);
      if (/^[a-z][a-z\d+.-]*:(?!\/\/)(?!\d)/i.test(clean)) return { error: 'url' };
      const url = new URL(hasScheme ? clean : 'https://' + clean);
      if (!/^https?:$/.test(url.protocol) || !url.hostname || url.username || url.password) return { error: 'url' };
      text = url.href;
    } catch {
      return { error: 'url' };
    }
  }
  return byteLength(text) > 2000 ? { error: 'length' } : { text };
}

function qrMake(text) {
  const { modules } = qrVendor.create(text, { errorCorrectionLevel: 'M' });
  return modules;
}

function qrRead(pixels, width, height) {
  const found = qrVendor.read(pixels, width, height, { inversionAttempts: 'attemptBoth' });
  if (!found) return null;
  const text = found.data;
  if (!text && found.binaryData.length) {
    return { type: 'bytes', text: Array.from(found.binaryData, (byte) => byte.toString(16).padStart(2, '0')).join(' ') };
  }
  const type = text.startsWith('WIFI:') ? 'wifi' : /^https?:\/\//i.test(text) ? 'url' : 'text';
  return { type, text };
}
