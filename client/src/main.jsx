import React from 'react';
import { createRoot } from 'react-dom/client';
import App from './App.jsx';
import './styles.css';

class ErrorBoundary extends React.Component {
  state = { error: false };
  static getDerivedStateFromError() { return { error: true }; }
  render() {
    return this.state.error ? <main className="fatal"><h1>Let’s try that again.</h1><p>The interface hit an unexpected error. Your movie files are safe.</p><button className="button primary" onClick={() => location.reload()}>Reload Localflix</button></main> : this.props.children;
  }
}
createRoot(document.getElementById('root')).render(<ErrorBoundary><App /></ErrorBoundary>);
