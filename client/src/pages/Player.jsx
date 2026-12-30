import { useEffect, useRef, useState } from 'react';
import { ArrowLeft, Play, RotateCcw, PictureInPicture2, Captions, AlertCircle, HardDrive, Film, Maximize, Volume2, RefreshCw, Cast } from 'lucide-react';
import { api, formatSize, formatTime } from '../api.js';
import CastControls from '../components/CastControls.jsx';

export default function Player({ movie, onBack, onProgress }) {
  const ref = useRef(null), latest = useRef(null), lastSaved = useRef(0), ready = useRef(false), dirty = useRef(false);
  const [error, setError] = useState(''), [saveError, setSaveError] = useState(''), [speed, setSpeed] = useState('1'), [subtitle, setSubtitle] = useState('off');
  const [resumed, setResumed] = useState(false), [pip, setPip] = useState(false), [loaded, setLoaded] = useState(false);
  const [casting, setCasting] = useState(false);
  const resumeAt = movie.progress && movie.progress.position < movie.progress.duration * 0.95 ? movie.progress.position : 0;
  const [audioChoice, setAudioChoice] = useState(() => {
    try {
      const saved = localStorage.getItem(`localflix:audio:${movie.id}`);
      if (saved === 'original' || (movie.playback.stereoAvailable && movie.audioTracks?.some(track => String(track.index) === saved))) return saved;
    } catch { /* Playback still works when browser storage is unavailable. */ }
    return movie.playback.recommendStereo ? String(movie.defaultAudioIndex) : 'original';
  });
  const [playbackUrl, setPlaybackUrl] = useState(audioChoice === 'original' ? `/api/stream/${movie.id}` : '');
  const [audioJob, setAudioJob] = useState(null), [audioError, setAudioError] = useState('');
  const seekOnLoad = useRef(resumeAt);
  const audioLanguage = track => {
    const languages = { hin: 'Hindi', eng: 'English', tel: 'Telugu', tam: 'Tamil', mal: 'Malayalam', kan: 'Kannada', spa: 'Spanish', fra: 'French', jpn: 'Japanese', und: 'Audio' };
    return `${languages[track.language] || track.language.toUpperCase()} · Track ${track.index} · Stereo`;
  };
  const updateRef = useRef(onProgress); updateRef.current = onProgress;
  const save = (force = false) => {
    const video = ref.current;
    if (!video || !ready.current || !Number.isFinite(video.duration) || video.duration <= 0) return;
    if (!dirty.current || (!force && Date.now() - lastSaved.current < 5000)) return;
    const progress = { position: video.ended ? video.duration : video.currentTime, duration: video.duration, updated: Date.now() };
    latest.current = progress; lastSaved.current = Date.now(); dirty.current = false;
    updateRef.current(movie.id, progress);
    api(`/progress/${movie.id}`, { method: 'POST', body: JSON.stringify(progress), keepalive: true })
      .then(() => setSaveError('')).catch(() => { dirty.current = true; setSaveError('Progress could not be saved. Check your connection; we’ll retry.'); });
  };
  const saveRef = useRef(save); saveRef.current = save;
  useEffect(() => {
    let cancelled = false, timer;
    const controller = new AbortController();
    ready.current = false; setLoaded(false); setError(''); setAudioError('');
    setPlaybackUrl(audioChoice === 'original' ? `/api/stream/${movie.id}` : '');
    setAudioJob(audioChoice === 'original' ? null : { status: 'queued', percent: 0 });
    if (audioChoice !== 'original') {
      const update = job => {
        if (cancelled) return;
        setAudioJob(job);
        if (job.status === 'ready') { setPlaybackUrl(job.url); return; }
        if (job.status === 'error') { setAudioError(job.error); return; }
        timer = setTimeout(async () => {
          try { update(await api(`/playback/${job.id}`, { signal: controller.signal })); }
          catch (error) { if (!cancelled) setAudioError(error.message); }
        }, 1000);
      };
      api(`/movies/${movie.id}/playback`, { method: 'POST', body: JSON.stringify({ audioIndex: Number(audioChoice) }), signal: controller.signal })
        .then(update).catch(error => { if (!cancelled) setAudioError(error.message); });
    }
    return () => { cancelled = true; clearTimeout(timer); controller.abort(); };
  }, [movie.id, audioChoice]);
  useEffect(() => {
    const pagehide = () => saveRef.current(true);
    const visibility = () => { if (document.visibilityState === 'hidden') saveRef.current(true); };
    window.addEventListener('pagehide', pagehide); document.addEventListener('visibilitychange', visibility);
    return () => {
      window.removeEventListener('pagehide', pagehide); document.removeEventListener('visibilitychange', visibility);
      if (latest.current && dirty.current) api(`/progress/${movie.id}`, { method: 'POST', body: JSON.stringify(latest.current), keepalive: true }).catch(() => {});
    };
  }, [movie.id]);
  const capture = () => {
    if (!ready.current || !ref.current) return;
    dirty.current = true;
    latest.current = { position: ref.current.currentTime, duration: ref.current.duration };
    save();
  };
  const metadata = () => {
    const video = ref.current;
    if (!ready.current && seekOnLoad.current > 3 && Number.isFinite(video.duration)) {
      video.currentTime = Math.min(seekOnLoad.current, Math.max(0, video.duration - 1)); setResumed(true);
    }
    video.playbackRate = Number(speed);
    ready.current = true; setLoaded(true);
    setPip(Boolean(document.pictureInPictureEnabled && video.requestPictureInPicture));
  };
  const changeAudio = choice => {
    if (audioChoice === choice) return;
    if (ready.current && ref.current) { seekOnLoad.current = ref.current.currentTime; save(true); ref.current.pause(); }
    ready.current = false; setLoaded(false); setResumed(false); setAudioChoice(choice);
    try { localStorage.setItem(`localflix:audio:${movie.id}`, choice); } catch { /* Optional preference only. */ }
  };
  const setTrack = value => {
    setSubtitle(value);
    Array.from(ref.current.textTracks).forEach((track, index) => { track.mode = String(index) === value ? 'showing' : 'disabled'; });
  };
  const pictureInPicture = async () => {
    try { if (document.pictureInPictureElement) await document.exitPictureInPicture(); else await ref.current.requestPictureInPicture(); }
    catch { setError('Picture-in-Picture is unavailable in this browser or playback state.'); }
  };
  const fullscreen = async () => {
    try { if (ref.current.requestFullscreen) await ref.current.requestFullscreen(); else ref.current.webkitEnterFullscreen?.(); }
    catch { setError('Use the video’s built-in fullscreen control on this device.'); }
  };
  return <main className="player-page">
    <button className="back-link" onClick={() => { save(true); onBack(); }}><ArrowLeft size={18} /> Back to your library</button>
    <div className="player-heading"><div><p className="eyebrow">NOW SHOWING · YOUR COLLECTION</p><h1>{movie.title}</h1></div><span className="pill"><span className="status-dot" /> {audioChoice === 'original' ? 'Direct play' : 'Stereo audio'}</span></div>
    {audioChoice !== 'original' && !playbackUrl && !audioError && <div className="audio-preparing" role="status"><RefreshCw className="spinning" size={23} /><div><h2>{audioJob?.status === 'queued' ? 'Your stereo audio is queued' : 'Preparing clear stereo audio'}{audioJob?.percent > 0 ? ` · ${audioJob.percent}%` : ''}</h2><p>The dialogue channel is mixed into both speakers. This first-time preparation can take a few minutes; your original movie stays unchanged.</p><progress max="100" value={audioJob?.percent || 0} aria-label="Stereo preparation progress" /></div></div>}
    {audioError && <div className="notice" role="alert"><span>{audioError}</span><button className="text-button" onClick={() => changeAudio('original')}>Use original audio</button></div>}
    <div className={`video-shell${casting ? ' cast-active' : ''}`}>
      <video ref={ref} controls playsInline preload="metadata" src={playbackUrl || undefined} poster={movie.poster ? `/api/posters/${movie.poster}` : undefined}
        onLoadedMetadata={metadata} onTimeUpdate={capture} onPause={() => save(true)} onSeeked={capture}
        onEnded={() => { dirty.current = true; save(true); }} onError={() => setError('This video could not play. Its video or audio codec may be unsupported, the file may have moved, or your session may have expired. Return to the library and rescan. Try an H.264/AAC MP4 if the codec is unsupported.')}
        aria-label={`Video player for ${movie.title}`}>
        {movie.subtitles.map(track => <track key={track.id} kind="subtitles" src={`/api/subtitles/${track.id}`} srcLang={track.language} label={track.label} onError={() => setError('A subtitle track could not load. Check the subtitle file is valid UTF-8, then rescan.')} />)}
        Your browser does not support HTML5 video.
      </video>
      {casting && <div className="cast-screen" role="status"><Cast size={34} /><strong>Casting to your TV</strong><span>{movie.title}</span><small>Use the controls below to pause, seek, or disconnect.</small></div>}
    </div>
    <div className="player-toolbar">
      {movie.playback.stereoAvailable && <label className="player-select"><Volume2 size={18} /><select aria-label="Audio language and playback mode" value={audioChoice} onChange={event => changeAudio(event.target.value)}><option value="original">Original sound</option>{movie.audioTracks.map(track => <option key={track.index} value={track.index}>{audioLanguage(track)}</option>)}</select></label>}
      <label className="player-select">Speed<select aria-label="Playback speed" value={speed} onChange={event => { setSpeed(event.target.value); ref.current.playbackRate = Number(event.target.value); }}>{[0.5, 0.75, 1, 1.25, 1.5, 2].map(rate => <option key={rate} value={rate}>{rate}×</option>)}</select></label>
      <label className="player-select"><Captions size={18} /><select aria-label="Subtitle track" value={subtitle} onChange={event => setTrack(event.target.value)}><option value="off">Subtitles off</option>{movie.subtitles.map((track, index) => <option key={track.id} value={index}>{track.label}</option>)}</select></label>
      <CastControls movie={movie} videoRef={ref} audioChoice={audioChoice} playbackUrl={playbackUrl} ready={loaded} onCasting={setCasting} />
      <div className="toolbar-spacer" />
      {pip && <button className="icon-button" title="Picture-in-Picture" aria-label="Picture-in-Picture" onClick={pictureInPicture} disabled={!loaded}><PictureInPicture2 size={20} /></button>}
      <button className="icon-button" title="Fullscreen" aria-label="Fullscreen" onClick={fullscreen} disabled={!loaded}><Maximize size={20} /></button>
    </div>
    {error && <div className="notice" role="alert"><AlertCircle size={19} /><span>{error}</span></div>}
    {saveError && <div className="notice" role="status">{saveError}</div>}
    {resumed && <div className="resume-notice"><span><Play size={16} /> Ready to continue from {formatTime(seekOnLoad.current)}. Press play to begin.</span><button className="text-button" onClick={() => { ref.current.currentTime = 0; seekOnLoad.current = 0; dirty.current = true; setResumed(false); save(true); }}><RotateCcw size={15} /> Start over</button></div>}
    <div className="player-details"><div><h2>About this file</h2><p className="muted filename">{movie.filename}</p><div className="file-facts"><span><Film size={16} /> {movie.extension.toUpperCase()}</span><span><HardDrive size={16} /> {formatSize(movie.size)}</span>{movie.duration > 0 && <span>{formatTime(movie.duration)}</span>}{movie.width && <span>{movie.width} × {movie.height}</span>}{movie.videoCodec && <span>{movie.videoCodec.toUpperCase()}{movie.audioCodec ? ` / ${movie.audioCodec.toUpperCase()}` : ''}</span>}</div></div><p className="playback-note">Streaming straight from your laptop.<br />Progress is saved for this browser on this server.</p></div>
    {audioChoice !== 'original' && playbackUrl && <p className="notice subtle">Stereo AAC audio includes the centre dialogue channel. The video is copied without re-encoding. Use the audio menu to choose another language.</p>}
    {movie.playback.compatibility === 'limited' && audioChoice === 'original' && <p className="notice subtle">Original MKV/surround sound depends on your browser. If voices are missing, select a language with Stereo in the audio menu.</p>}
  </main>;
}
