export const API_BASE = (import.meta.env.VITE_API_BASE || 'http://localhost:5001').replace(/\/$/, '')

export const WS_BASE =
  (import.meta.env.VITE_WS_BASE || '').replace(/\/$/, '') ||
  API_BASE.replace(/^http/, 'ws')
