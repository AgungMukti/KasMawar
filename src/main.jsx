import React from 'react';
import { createRoot } from 'react-dom/client';
import App from './App.jsx';
import './style.css';

class ErrorBoundary extends React.Component {
  state = { error: null };
  static getDerivedStateFromError(error) { return { error }; }
  render() {
    if (this.state.error) return <main className="render-error">
      <h1>KasMawar belum bisa dimuat</h1>
      <p>Ada kesalahan saat aplikasi dijalankan:</p>
      <pre>{this.state.error.message}</pre>
      <p>Salin pesan ini agar penyebabnya bisa diperbaiki.</p>
    </main>;
    return this.props.children;
  }
}

createRoot(document.getElementById('root')).render(<ErrorBoundary><App /></ErrorBoundary>);
