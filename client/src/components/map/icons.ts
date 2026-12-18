import L from 'leaflet';

const escapeHtml = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

/** Emoji map marker. `anchor: 'bottom'` for pins (📍), centre otherwise. */
export function emojiIcon(emoji: string, { size = 30, anchor = 'center' as 'center' | 'bottom', className = '' } = {}) {
  const box = size + 10;
  return L.divIcon({
    className: 'emoji-marker-wrap',
    html: `<div class="emoji-marker ${className}" style="font-size:${size}px;width:${box}px;height:${box}px">${emoji}</div>`,
    iconSize: [box, box],
    iconAnchor: anchor === 'bottom' ? [box / 2, box - 4] : [box / 2, box / 2],
    tooltipAnchor: anchor === 'bottom' ? [0, -box + 6] : [0, -box / 2],
  });
}

/** A stop: a map pin in the route colour with its number (grey once the bus has passed). */
export function stopIcon(label: string | number, { color = '#3B82F6', reached = false, selected = false } = {}) {
  return L.divIcon({
    className: 'emoji-marker-wrap',
    html: `<div class="stop-pin ${reached ? 'reached' : ''} ${selected ? 'selected' : ''}" style="--pin:${color}"><span>${escapeHtml(String(label))}</span></div>`,
    iconSize: [30, 38],
    iconAnchor: [15, 37],
    tooltipAnchor: [0, -34],
  });
}

export type BusMarkerState = 'moving' | 'idle' | 'offline';

export function busIcon({ state, flip, label, demo }: { state: BusMarkerState; flip: boolean; label?: string; demo?: boolean }) {
  const labelHtml = label ? `<span class="bus-label ${demo ? 'demo' : ''}">${escapeHtml(label)}</span>` : '';
  return L.divIcon({
    className: 'emoji-marker-wrap',
    html: `<div class="bus-marker ${state} ${flip ? 'flip' : ''}">${labelHtml}<div class="bus-pulse"></div><div class="bus-bubble"><span class="bus-emoji">🚌</span></div></div>`,
    iconSize: [56, 56],
    iconAnchor: [28, 28],
    tooltipAnchor: [0, -30],
    popupAnchor: [0, -26],
  });
}
