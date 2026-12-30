import { Play, Captions } from 'lucide-react';
import { formatSize, formatTime } from '../api.js';

export default function MovieCard({ movie, onSelect, resume = false }) {
  const progress = movie.progress;
  const percent = progress ? Math.min(100, progress.position / progress.duration * 100) : 0;
  const hue = parseInt(movie.id.slice(0, 4), 16) % 360;
  return <button className={`movie-card ${resume ? 'resume-card' : ''}`} onClick={() => onSelect(movie)} aria-label={`${resume ? 'Resume' : 'Play'} ${movie.title}`}>
    <div className="poster" style={{ '--poster-hue': hue }}>
      {movie.poster ? <img loading="lazy" src={`/api/posters/${movie.poster}`} alt="" onError={event => { event.currentTarget.style.display = 'none'; }} /> : <div className="poster-art"><span className="poster-orbit" /><span className="poster-title">{movie.title}</span><span className="poster-caption">FROM YOUR COLLECTION</span></div>}
      <span className="format-badge">{movie.extension.toUpperCase()}</span>
      {movie.subtitles.length > 0 && <span className="caption-badge" title="Subtitles available"><Captions size={16} /></span>}
      <span className="poster-play"><Play size={24} fill="currentColor" /></span>
      {resume && <span className="watch-progress"><span style={{ width: `${percent}%` }} /></span>}
    </div>
    <div className="movie-caption"><h3>{movie.title}</h3><p>{resume ? `${formatTime(progress.position)} / ${formatTime(progress.duration)}` : `${formatSize(movie.size)}${movie.duration ? ` · ${Math.round(movie.duration / 60)} min` : ''}`}</p></div>
  </button>;
}
