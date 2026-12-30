import { FolderOpen, Terminal, RefreshCw } from 'lucide-react';
import Dialog from './Dialog.jsx';

export default function SetupDialog({ onClose, onRescan }) {
  return <Dialog title="Make yourself at home." onClose={onClose}>
    <p className="muted">Point Localflix to the videos you own. Your files stay right where they are.</p>
    <ol className="setup-list">
      <li><span className="step-icon"><FolderOpen size={20} /></span><div><h3>Choose your movie folder</h3><p>Place videos in this project’s <code>media</code> folder, or point <code>MEDIA_DIRECTORY</code> in <code>.env</code> to an existing folder.</p><code className="code-block">MEDIA_DIRECTORY="/path/to/Movies"</code><p className="small">Windows example: <code>MEDIA_DIRECTORY="D:/Movies"</code></p></div></li>
      <li><span className="step-icon"><Terminal size={20} /></span><div><h3>Start your local server</h3><p>If you changed <code>.env</code>, restart with <code>npm start</code>. The folder is scanned automatically.</p></div></li>
      <li><span className="step-icon"><RefreshCw size={20} /></span><div><h3>Settle in and press play</h3><p>Added more files? Rescan your library. Same-name JPG posters and SRT/VTT subtitles are detected too.</p></div></li>
    </ol>
    <div className="notice subtle">MP4 with H.264 video and AAC audio is a good starting point. MKV, AVI, and other codecs depend on your browser.</div>
    <button className="button primary full" onClick={() => { onClose(); onRescan(); }}><RefreshCw size={17} /> Rescan library</button>
  </Dialog>;
}
