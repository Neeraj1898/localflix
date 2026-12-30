import { useEffect, useState } from 'react';
import { Wifi, Copy, Check, ShieldCheck, Monitor, Smartphone } from 'lucide-react';
import { api } from '../api.js';
import Dialog from './Dialog.jsx';

export default function ConnectDialog({ onClose }) {
  const [network, setNetwork] = useState(null), [error, setError] = useState(''), [copied, setCopied] = useState(false);
  useEffect(() => { api('/network').then(setNetwork).catch(error => setError(error.message)); }, []);
  const copy = async () => {
    try { await navigator.clipboard.writeText(network.primaryUrl); setCopied(true); }
    catch { setError('Select and copy the address below. Clipboard access is limited on some HTTP browsers.'); }
  };
  return <Dialog title="Take movie night anywhere." onClose={onClose}>
    <p className="muted">One library. Every screen on your Wi-Fi.</p>
    {error && <p className="notice" role="alert">{error}</p>}
    {!network ? <p className="muted">Finding your server…</p> : <>
      <div className="qr-area"><img src={network.qrCode} width="196" height="196" alt={`Scan to open ${network.primaryUrl}`} /><span><Smartphone size={16} /> Scan with your phone’s camera</span></div>
      {!network.urls.length && <p className="notice">No Wi-Fi address was found. Connect the laptop to Wi-Fi and reopen this panel.</p>}
      <div className="copy-address"><code>{network.primaryUrl}</code><button className="icon-button" aria-label="Copy server address" onClick={copy}>{copied ? <Check size={18} /> : <Copy size={18} />}</button></div>
      <div className="connection-steps"><p><Wifi size={18} /><span>Connect both devices to the same Wi-Fi.</span></p><p><Monitor size={18} /><span>Keep this laptop awake and Localflix running.</span></p><p><ShieldCheck size={18} /><span>{network.pinEnabled ? 'Your library is protected with a PIN or password.' : 'Enable ACCESS_PIN in .env to lock your library.'}</span></p></div>
      {network.urls.length > 1 && <details><summary>Other network addresses</summary>{network.urls.slice(1).map(url => <p key={url}><code>{url}</code></p>)}</details>}
      {network.mdnsUrl && <p className="small muted">Bonjour enabled: <code>{network.mdnsUrl}</code>. If it does not resolve on your device, use the IP address.</p>}
      <p className="small muted">Trusted home network only. Do not enable router port forwarding. Your movies stay on your laptop.</p>
    </>}
  </Dialog>;
}
