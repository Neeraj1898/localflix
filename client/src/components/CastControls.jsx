import { useEffect, useRef, useState } from 'react';
import { Cast, Pause, Play, Unplug } from 'lucide-react';
import { api, formatTime } from '../api.js';

const sdkUrl = 'https://www.gstatic.com/cv/js/sender/v1/cast_sender.js?loadCastFramework=1';
const wait = milliseconds => new Promise(resolve => setTimeout(resolve, milliseconds));

async function waitForMedia(session) {
  const until = Date.now() + 15000;
  while (Date.now() < until) {
    const media = session.getMediaSession();
    if (media && ['PLAYING', 'PAUSED', 'BUFFERING'].includes(media.playerState)) return;
    await wait(250);
  }
  throw new Error('The TV did not start this movie. Check its network access and try an H.264/AAC MP4.');
}

export default function CastControls({ movie, videoRef, audioChoice, playbackUrl, ready, onCasting }) {
  const [sdkReady, setSdkReady] = useState(false), [remote, setRemote] = useState(null), [message, setMessage] = useState('');
  const castRef = useRef(null), timer = useRef(null), mounted = useRef(true);

  useEffect(() => {
    mounted.current = true;
    let script, timeout;
    if (window.cast?.framework) { setSdkReady(true); return () => { mounted.current = false; }; }
    window.__onGCastApiAvailable = available => {
      if (mounted.current && available && window.cast?.framework) {
        try {
          const context = window.cast.framework.CastContext.getInstance();
          context.setOptions({ receiverApplicationId: window.chrome.cast.media.DEFAULT_MEDIA_RECEIVER_APP_ID, autoJoinPolicy: window.chrome.cast.AutoJoinPolicy.ORIGIN_SCOPED });
          castRef.current = context; setSdkReady(true);
        } catch { setMessage('Google Cast could not initialize in this browser.'); }
      }
    };
    script = document.querySelector(`script[src^="${sdkUrl.split('?')[0]}"]`);
    if (!script) { script = document.createElement('script'); script.src = sdkUrl; script.async = true; document.head.append(script); }
    timeout = setTimeout(() => { if (mounted.current && !window.cast?.framework) setMessage('Google Cast could not load. Check this device’s internet connection and reload.'); }, 12000);
    return () => { mounted.current = false; clearTimeout(timeout); };
  }, []);

  useEffect(() => {
    if (!sdkReady || !castRef.current) return;
    const context = castRef.current;
    const onSession = event => {
      if (event.sessionState === window.cast.framework.SessionState.SESSION_ENDED) {
        const position = castRef.current?.controller?.player?.currentTime;
        const video = videoRef.current;
        if (video && Number.isFinite(position)) { video.currentTime = position; video.play().catch(() => {}); }
        clearInterval(timer.current); timer.current = null;
        setRemote(null); onCasting(false);
      }
    };
    const onMedia = () => refreshRemote();
    let controller;
    const refreshRemote = () => {
      if (!context.getCurrentSession()) return;
      if (!controller) {
        const player = new window.cast.framework.RemotePlayer();
        controller = new window.cast.framework.RemotePlayerController(player);
        castRef.current.controller = controller;
        Object.values(window.cast.framework.RemotePlayerEventType).forEach(type => controller.addEventListener(type, onMedia));
      }
      const p = controller.player;
      const device = context.getCurrentSession()?.getCastDevice?.();
      const active = p.isConnected && ['PLAYING', 'PAUSED', 'BUFFERING'].includes(p.playerState);
      setRemote({ connected: active, paused: p.isPaused, time: p.currentTime || 0, duration: p.duration || movie.duration || 0, name: device?.friendlyName || 'TV' });
      onCasting(active);
    };
    context.addEventListener(window.cast.framework.CastContextEventType.SESSION_STATE_CHANGED, onSession);
    refreshRemote();
    timer.current = setInterval(refreshRemote, 1000);
    return () => {
      clearInterval(timer.current);
      context.removeEventListener(window.cast.framework.CastContextEventType.SESSION_STATE_CHANGED, onSession);
      if (controller) Object.values(window.cast.framework.RemotePlayerEventType).forEach(type => controller.removeEventListener(type, onMedia));
    };
  }, [sdkReady, movie.duration, movie.title, onCasting]);

  const cast = async () => {
    setMessage('');
    let resumeLocalPlayback = false;
    const agent = navigator.userAgent;
    const ios = /iPhone|iPad|iPod/i.test(agent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
    if (ios) { setMessage('Google Cast web sending is not supported in Chrome on iPhone or iPad. Use Chrome on Android or a supported desktop browser.'); return; }
    if (!window.isSecureContext) { setMessage('Casting requires HTTPS. Set up a trusted HTTPS certificate for Localflix, then open its https:// Wi-Fi address in Chrome.'); return; }
    if (!sdkReady || !window.cast?.framework) { setMessage('Google Cast is still loading. Check internet access and try again.'); return; }
    const video = videoRef.current;
    if (!ready || !video || (audioChoice !== 'original' && !playbackUrl)) { setMessage('Wait for this movie’s selected audio to finish preparing before casting.'); return; }
    try {
      const context = castRef.current;
      let session = context.getCurrentSession();
      if (!session) { await context.requestSession(); session = context.getCurrentSession(); }
      if (!session) throw new Error('No Cast device was selected.');
      const source = audioChoice === 'original' ? { mode: 'original' } : { mode: 'stereo', playbackId: /\/api\/playback\/([a-f0-9]{32})\/stream/.exec(playbackUrl)?.[1] };
      if (source.mode === 'stereo' && !source.playbackId) throw new Error('The prepared stereo stream is unavailable. Choose audio again, then retry.');
      const media = await api(`/movies/${movie.id}/cast`, { method: 'POST', body: JSON.stringify(source) });
      const info = new window.chrome.cast.media.MediaInfo(media.url, media.contentType);
      info.streamType = window.chrome.cast.media.StreamType.BUFFERED;
      info.metadata = new window.chrome.cast.media.GenericMediaMetadata();
      info.metadata.title = media.title;
      const request = new window.chrome.cast.media.LoadRequest(info);
      request.currentTime = Math.max(0, video.currentTime || 0);
      request.autoplay = !video.paused;
      resumeLocalPlayback = !video.paused;
      video.pause();
      const result = await session.loadMedia(request);
      if (result) throw new Error(`The TV could not start this file (${result}). Try a prepared stereo MP4 or another movie format.`);
      await waitForMedia(session);
      onCasting(true);
      const device = session.getCastDevice?.();
      setRemote({ connected: true, paused: !request.autoplay, time: request.currentTime, duration: movie.duration || 0, name: device?.friendlyName || 'TV' });
      setMessage('');
    } catch (error) {
      if (resumeLocalPlayback) videoRef.current?.play().catch(() => {});
      setRemote(null); onCasting(false);
      const detail = `${error?.code || ''} ${error?.message || ''}`.toLowerCase();
      if (detail.includes('cancel')) { setMessage(''); return; }
      if (detail.includes('no_devices_available') || detail.includes('no devices')) {
        setMessage('No compatible Google Cast devices were found. Check that the TV has Chromecast built-in and both devices are on the same Wi-Fi.'); return;
      }
      setMessage(error?.message || 'Casting failed. Make sure the TV and laptop are on the same Wi-Fi.');
    }
  };

  const controller = () => castRef.current?.controller;
  const togglePlay = () => { controller()?.playOrPause(); };
  const seek = event => {
    const control = controller();
    if (!control) return;
    control.player.currentTime = Number(event.target.value);
    control.seek();
    setRemote(current => current ? { ...current, time: Number(event.target.value) } : current);
  };
  const disconnect = async () => {
    const time = remote?.time || 0;
    try { await castRef.current?.getCurrentSession()?.endSession(true); } catch { /* Session may already have ended. */ }
    const video = videoRef.current;
    if (video && Number.isFinite(time)) { video.currentTime = time; video.play().catch(() => {}); }
    setRemote(null); onCasting(false);
  };

  return <>
    {remote?.connected ? <div className="cast-remote" role="group" aria-label="Cast playback controls">
      <span className="cast-device"><Cast size={17} /> {remote.paused ? 'Paused on' : 'Playing on'} {remote.name || 'TV'}</span>
      <button className="icon-button" aria-label={remote.paused ? 'Play on TV' : 'Pause on TV'} title={remote.paused ? 'Play' : 'Pause'} onClick={togglePlay}>{remote.paused ? <Play size={19} /> : <Pause size={19} />}</button>
      <span className="cast-time">{formatTime(remote.time)}</span>
      <input aria-label="Seek on TV" type="range" min="0" max={Math.max(1, remote.duration)} step="1" value={Math.min(remote.time, remote.duration || 0)} onChange={seek} />
      <span className="cast-time">{formatTime(remote.duration)}</span>
      <button className="icon-button" aria-label="Disconnect from TV" title="Disconnect" onClick={disconnect}><Unplug size={19} /></button>
    </div> : <button className="cast-button" onClick={cast} aria-label="Cast to Android TV" title="Cast to Android TV"><Cast size={18} /> <span>Cast</span></button>}
    {message && <p className="cast-message" role="status">{message}</p>}
  </>;
}
