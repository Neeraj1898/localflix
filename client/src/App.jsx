import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Play, Search, RefreshCw, Wifi, ArrowUpRight, FolderPlus, FolderOpen, Film, Monitor, ShieldCheck, X, LockKeyhole, LogOut, ArrowRight, SlidersHorizontal, Check, HardDrive, Clapperboard } from 'lucide-react';
import { api, formatSize } from './api.js';
import MovieCard from './components/MovieCard.jsx';
import ConnectDialog from './components/ConnectDialog.jsx';
import SetupDialog from './components/SetupDialog.jsx';
import Player from './pages/Player.jsx';

function Brand() { return <span className="brand"><span className="brand-icon"><Play size={19} fill="currentColor" strokeWidth={1.5} /></span>localflix<span className="brand-period">.</span></span>; }
function Login({ onUnlock }) {
  const [pin, setPin] = useState(''), [error, setError] = useState(''), [busy, setBusy] = useState(false);
  const submit = async event => { event.preventDefault(); setBusy(true); setError(''); try { await api('/auth/login', { method: 'POST', body: JSON.stringify({ pin }) }); onUnlock(); } catch (error) { setError(error.message); } finally { setBusy(false); } };
  return <main className="login-screen"><Brand /><form className="login-card" onSubmit={submit}><span className="empty-icon"><LockKeyhole size={27} /></span><p className="eyebrow">YOUR PRIVATE CINEMA</p><h1>Welcome home.</h1><p className="muted">Enter your server’s PIN or password to open your library.</p><label htmlFor="pin">PIN or password</label><input id="pin" type="password" autoComplete="current-password" value={pin} onChange={event => setPin(event.target.value)} required autoFocus />{error && <p className="notice" role="alert">{error}</p>}<button className="button primary full" disabled={busy}>{busy ? 'Unlocking…' : 'Unlock library'}<ArrowRight size={18} /></button></form><p className="small muted">A little closer to the movies you love.</p></main>;
}

export default function App() {
  const [auth, setAuth] = useState(null), [movies, setMovies] = useState([]), [library, setLibrary] = useState(null);
  const [loading, setLoading] = useState(true), [error, setError] = useState(''), [scanning, setScanning] = useState(false), [toast, setToast] = useState('');
  const [query, setQuery] = useState(''), [format, setFormat] = useState('all'), [sort, setSort] = useState('recent'), [page, setPage] = useState('library');
  const [selected, setSelected] = useState(null), [dialog, setDialog] = useState(null);
  const searchRef = useRef(null);
  const load = useCallback(async () => { const data = await api('/movies'); setMovies(data.movies); setLibrary(data.library); }, []);
  const boot = useCallback(async () => {
    setLoading(true); setError('');
    try { const status = await api('/auth/status'); setAuth(status); if (status.authenticated) await load(); }
    catch (error) { setError(error.message); } finally { setLoading(false); }
  }, [load]);
  useEffect(() => { boot(); }, [boot]);
  useEffect(() => {
    const locked = () => { setAuth({ required: true, authenticated: false }); setSelected(null); setMovies([]); setDialog(null); };
    const shortcut = event => { if ((event.ctrlKey || event.metaKey) && event.key === 'k') { event.preventDefault(); searchRef.current?.focus(); } };
    window.addEventListener('localflix:locked', locked); window.addEventListener('keydown', shortcut);
    return () => { window.removeEventListener('localflix:locked', locked); window.removeEventListener('keydown', shortcut); };
  }, []);
  useEffect(() => { if (!toast) return; const timer = setTimeout(() => setToast(''), 4500); return () => clearTimeout(timer); }, [toast]);
  const rescan = async () => {
    setScanning(true); setError('');
    try { await api('/library/rescan', { method: 'POST', body: '{}' }); await load(); setToast('Your library is up to date.'); }
    catch (error) { setError(error.message); } finally { setScanning(false); }
  };
  const continuing = useMemo(() => movies.filter(movie => movie.progress?.position > 3 && movie.progress.position < movie.progress.duration * 0.95).sort((a, b) => b.progress.updated - a.progress.updated), [movies]);
  const filtered = useMemo(() => {
    const source = page === 'continue' ? continuing : movies;
    return source.filter(movie => (format === 'all' || movie.extension === format) && `${movie.title} ${movie.filename}`.toLowerCase().includes(query.toLowerCase()))
      .sort((a, b) => sort === 'title' ? a.title.localeCompare(b.title) : sort === 'size' ? b.size - a.size : Date.parse(b.modified) - Date.parse(a.modified));
  }, [movies, continuing, query, format, sort, page]);
  const totalSize = movies.reduce((total, movie) => total + movie.size, 0);
  const formats = [...new Set(movies.map(movie => movie.extension))].sort();
  const feature = continuing[0] || [...movies].sort((a, b) => Date.parse(b.modified) - Date.parse(a.modified))[0];
  const onProgress = useCallback((id, progress) => setMovies(current => current.map(movie => movie.id === id ? { ...movie, progress } : movie)), []);
  const select = movie => { setSelected(movie); window.scrollTo({ top: 0 }); };
  const setTab = tab => { setPage(tab); setSelected(null); setQuery(''); setFormat('all'); };
  if (auth && !auth.authenticated) return <Login onUnlock={boot} />;
  return <div className="app-shell">
    <header className="site-header"><div className="header-inner"><button className="brand-button" onClick={() => setTab('library')} aria-label="Localflix home"><Brand /></button><nav aria-label="Main navigation"><button className={!selected && page === 'library' ? 'active' : ''} onClick={() => setTab('library')}>My library</button><button className={!selected && page === 'continue' ? 'active' : ''} onClick={() => setTab('continue')}>Continue watching{continuing.length > 0 && <span className="nav-count">{continuing.length}</span>}</button></nav><div className="header-actions"><span className="server-status"><span className={`status-dot ${error ? 'offline' : ''}`} />{loading ? 'Connecting' : error ? 'Check connection' : 'Server online'}</span><button className="connect-button" onClick={() => setDialog('connect')}><Monitor size={17} /><span>Connect a device</span><ArrowUpRight size={15} /></button>{auth?.required && <button className="icon-button" aria-label="Lock library" title="Lock library" onClick={async () => { try { await api('/auth/logout', { method: 'POST', body: '{}' }); await boot(); } catch (error) { setError(error.message); } }}><LogOut size={17} /></button>}</div></div></header>
    {selected ? <Player key={selected.id} movie={selected} onBack={() => setSelected(null)} onProgress={onProgress} /> : <main className="main-content">
      <div className="intro"><div><p className="eyebrow"><span /> YOUR PERSONAL SCREENING ROOM</p><h1>Your next great night in<span>.</span></h1><p>Your collection. Your couch. No subscription required.</p></div><button className="button secondary rescan-button" disabled={scanning || loading} onClick={rescan}><RefreshCw size={16} className={scanning ? 'spinning' : ''} />{scanning ? 'Scanning library…' : 'Rescan library'}</button></div>
      {error && <div className="notice" role="alert"><span>{error}</span><button className="text-button" onClick={boot}>Try again</button><button className="icon-button" aria-label="Dismiss error" onClick={() => setError('')}><X size={16} /></button></div>}
      {library?.warnings?.length > 0 && <details className="scan-warning"><summary>{library.warnings.length} file or folder scan warning(s)</summary>{library.warnings.map((warning, index) => <p key={index}>{warning}</p>)}</details>}
      {page === 'library' && !query && <section className="hero" aria-label={feature ? 'Featured movie' : 'Welcome to Localflix'}><div className="hero-shade" /><div className="hero-content"><span className="hero-label"><span className="status-dot" /> {feature ? (feature.progress ? 'PICK UP WHERE YOU LEFT OFF' : 'READY WHEN YOU ARE') : 'BIG SCREEN ENERGY. HOME COMFORT.'}</span><h2>{feature ? feature.title : <>Cinema, closer<br />to home.</>}</h2><p>{feature ? `${feature.extension.toUpperCase()} · ${formatSize(feature.size)}${feature.duration ? ` · ${Math.round(feature.duration / 60)} min` : ''} · From your personal collection` : 'All the films you love, in a place that’s yours.\nStream from your laptop to any screen on your Wi-Fi.'}</p><div className="hero-buttons"><button className="button primary" onClick={() => feature ? select(feature) : setDialog('setup')}>{feature ? <Play size={17} fill="currentColor" /> : <FolderPlus size={18} />}{feature ? (feature.progress?.position > 3 && feature.progress.position < feature.progress.duration * 0.95 ? 'Continue watching' : 'Watch now') : 'Add your first movies'}</button><button className="hero-link" onClick={() => setDialog('connect')}>Watch on any device <ArrowUpRight size={17} /></button></div></div><div className="hero-bottom"><span><ShieldCheck size={14} /> YOUR FILES STAY YOURS</span><span className="hero-frame">LOCALFLIX ORIGINAL SPACE</span></div><span className="hero-coordinate">EST. AT HOME / 01</span></section>}
      {page === 'library' && continuing.length > 0 && !query && <section className="continue-section"><div className="section-heading"><h2>Continue watching <span>{continuing.length}</span></h2><button className="text-button" onClick={() => setTab('continue')}>View all <ArrowRight size={16} /></button></div><div className="continue-grid">{continuing.slice(0, 4).map(movie => <MovieCard key={movie.id} movie={movie} onSelect={select} resume />)}</div></section>}
      <section className="library-section"><div className="section-heading"><div className="section-title"><h2>{page === 'continue' ? 'Continue watching' : 'Your library'}<span>{page === 'continue' ? continuing.length : movies.length}</span></h2><p>{page === 'continue' ? 'A good story is worth coming back to.' : 'Good stories, all in one place.'}</p></div><div className="search-box"><Search size={17} /><input ref={searchRef} aria-label="Search your movies" placeholder="Search your movies…" value={query} onChange={event => setQuery(event.target.value)} />{query ? <button className="icon-button" aria-label="Clear search" onClick={() => setQuery('')}><X size={15} /></button> : <kbd>⌘ K</kbd>}</div></div>
        <div className="library-filters"><div className="format-filters"><button className={format === 'all' ? 'active' : ''} onClick={() => setFormat('all')}>All files</button>{[...new Set(['mp4', 'mkv', 'webm', ...formats])].map(extension => <button key={extension} className={format === extension ? 'active' : ''} onClick={() => setFormat(extension)}>{extension.toUpperCase()}</button>)}</div><label className="sort-select"><SlidersHorizontal size={14} /><select value={sort} onChange={event => setSort(event.target.value)} aria-label="Sort movies"><option value="recent">Recently added</option><option value="title">Title A–Z</option><option value="size">Largest files</option></select></label></div>
        {loading ? <div className="loading-state" role="status"><RefreshCw size={24} className="spinning" /><p>Opening your library…</p></div> : filtered.length > 0 ? <div className="movie-grid">{filtered.map(movie => <MovieCard key={movie.id} movie={movie} onSelect={select} resume={page === 'continue'} />)}</div> : <div className="empty-library"><div className="empty-icon">{query || format !== 'all' ? <Search size={27} /> : page === 'continue' ? <Play size={27} /> : <FolderOpen size={28} />}</div><h3>{query || format !== 'all' ? 'No movies found.' : page === 'continue' ? 'Your next story is waiting.' : 'Your collection starts here.'}</h3><p>{query || format !== 'all' ? 'Try another title or choose a different format.' : page === 'continue' ? 'Start a movie and your progress will appear here.' : <>Add a few movies to your media folder, then rescan.<br />We’ll take care of the rest.</>}</p><button className="text-button accent" onClick={() => { if (query || format !== 'all') { setQuery(''); setFormat('all'); } else if (page === 'continue') setTab('library'); else setDialog('setup'); }}>{query || format !== 'all' ? 'Clear filters' : page === 'continue' ? 'Explore your library' : 'Set up your movie folder'}<ArrowRight size={16} /></button>{!query && page === 'library' && format === 'all' && <span className="supported-formats">MP4 · MKV · WEBM · M4V · AVI · MOV</span>}</div>}
      </section>
      {movies.length === 0 && page === 'library' && <section className="benefits" aria-label="How Localflix works"><div><span><HardDrive size={20} /></span><div><h3>Local by nature</h3><p>Movies on your laptop.<br />Never uploaded to the cloud.</p></div></div><div><span><Wifi size={20} /></span><div><h3>Every screen is a cinema</h3><p>Phone, tablet, TV, or laptop.<br />Just connect to your Wi-Fi.</p></div></div><div><span><Clapperboard size={20} /></span><div><h3>Made for movie night</h3><p>Pick up where you left off.<br />Subtitles and all.</p></div></div></section>}
    </main>}
    <footer className="site-footer"><span><span className="status-dot" /> A little less streaming. A little more cinema.</span><span>{movies.length > 0 ? `${movies.length} titles · ${formatSize(totalSize)} · ` : ''}Made for your home network <Wifi size={13} /></span></footer>
    {dialog === 'connect' && <ConnectDialog onClose={() => setDialog(null)} />}{dialog === 'setup' && <SetupDialog onClose={() => setDialog(null)} onRescan={rescan} />}
    {toast && <div className="toast" role="status"><Check size={18} />{toast}</div>}
  </div>;
}
