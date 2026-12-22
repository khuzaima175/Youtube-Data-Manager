// ui.js — Plain-English formatting, escaping, Lucide icons, toasts, modal & sleek idea card.

export function esc(value) {
  return String(value ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

export function fmtNum(n) {
  const num = Number(n);
  if (!Number.isFinite(num) || num <= 0) return '0';
  if (num >= 1_000_000_000) return `${(num / 1e9).toFixed(2)}B`;
  if (num >= 1_000_000) return `${(num / 1e6).toFixed(1)}M`;
  if (num >= 1_000) return `${(num / 1e3).toFixed(1)}K`;
  return String(Math.round(num));
}

export function fmtAgo(iso) {
  if (!iso) return 'not updated yet';
  const dt = new Date(iso.length === 10 ? `${iso}T00:00:00Z` : iso);
  if (Number.isNaN(dt.getTime())) return iso;
  const diffMs = Date.now() - dt.getTime();
  const mins = Math.floor(diffMs / 60000);
  if (mins < 2) return 'just now';
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  const days = Math.floor(hrs / 24);
  if (days < 30) return `${days}d ago`;
  const months = Math.floor(days / 30);
  return `${months}mo ago`;
}

export function fmtDateShort(iso) {
  if (!iso) return '—';
  const dt = new Date(iso.length === 10 ? `${iso}T00:00:00Z` : iso);
  if (Number.isNaN(dt.getTime())) return iso;
  return dt.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
}

export function refreshIcons() {
  if (window.lucide && typeof window.lucide.createIcons === 'function') {
    window.lucide.createIcons();
  }
}

let _toastTimer = null;
export function toast(message) {
  const el = document.getElementById('toast');
  if (!el) return;
  el.textContent = message;
  el.classList.add('show');
  if (_toastTimer) clearTimeout(_toastTimer);
  _toastTimer = setTimeout(() => el.classList.remove('show'), 3200);
}

export function openModal(title, htmlContent) {
  const backdrop = document.getElementById('modalBackdrop');
  const titleEl = document.getElementById('modalTitle');
  const bodyEl = document.getElementById('modalBody');
  if (!backdrop || !titleEl || !bodyEl) return null;
  titleEl.textContent = title;
  bodyEl.innerHTML = htmlContent;
  backdrop.hidden = false;
  refreshIcons();
  return bodyEl;
}

export function closeModal() {
  const backdrop = document.getElementById('modalBackdrop');
  if (backdrop) backdrop.hidden = true;
}

export function labelBadge(idea) {
  const map = {
    gap: {
      cls: 'badge-gap',
      icon: 'target',
      text: 'Gap',
      tip: '2 or more other channels had a hit on this, and you have 0 videos on it.',
    },
    repeat: {
      cls: 'badge-repeat',
      icon: 'star',
      text: 'Do it again',
      tip: 'One of your videos got 2× your usual views — worth making a part 2.',
    },
    popular: {
      cls: 'badge-popular',
      icon: 'repeat',
      text: 'Always popular',
      tip: 'Hits on 3 or more other channels over the last 6 months.',
    },
    rising: {
      cls: 'badge-rising',
      icon: 'trending-up',
      text: 'Trending up',
      tip: 'More hits in the last 30 days than in the 60 days before.',
    },
  };
  const earned = Array.isArray(idea.labels) && idea.labels.length
    ? idea.labels
    : (idea.label ? [idea.label] : []);
  if (!earned.length) return `<span class="badge"><i data-lucide="compass"></i>Worth checking</span>`;
  return earned.slice(0, 2).map((lbl) => {
    const info = map[lbl];
    if (!info) return '';
    return `<span class="badge ${info.cls}" title="${esc(info.tip)}"><i data-lucide="${info.icon}"></i>${info.text}</span>`;
  }).join('');
}

export function proofBadge(strength) {
  const map = {
    strong: { cls: 'strong', text: 'Strong proof' },
    some: { cls: 'some', text: 'Some proof' },
    weak: { cls: 'weak', text: 'Early signal' },
  };
  const info = map[strength] || map.weak;
  return `<span class="proof-dot ${info.cls}">${info.text}</span>`;
}

export function thumbFallback(videoId) {
  return videoId ? `https://i.ytimg.com/vi/${encodeURIComponent(videoId)}/hqdefault.jpg` : '';
}

export function renderLoading(container, message = 'Loading…') {
  container.innerHTML = `
    <div class="loading-state">
      <div class="spinner"></div>
      <p>${esc(message)}</p>
    </div>
  `;
}

export function renderError(container, message, retryFn) {
  container.innerHTML = `
    <div class="card empty-state">
      <p>${esc(message)}</p>
      ${retryFn ? '<button type="button" class="btn" id="btnRetryView">Try again</button>' : ''}
    </div>
  `;
  if (retryFn) {
    container.querySelector('#btnRetryView')?.addEventListener('click', retryFn);
  }
}

export function renderIdeaCard(idea) {
  const thumbs = (idea.proof_videos || []).slice(0, 2);
  const hitCount = (idea.proof_videos || []).length;
  const attempts = Number(idea.attempt_count || idea.hit_count || 0);
  const winRate = idea.win_rate_pct;
  const winCls = winRate >= 55 ? 'good' : (winRate >= 25 ? 'warn' : 'muted');
  const angle = idea.winning_angle || idea.video_style || '';
  const pills = [];
  if (!idea.is_repeat && attempts >= 2 && winRate !== undefined && winRate !== null) {
    pills.push(`<span class="signal-pill ${winCls}" title="${idea.hit_count} hits out of ${attempts} total uploads">${winRate}% win (${idea.hit_count}/${attempts})</span>`);
  }
  if (angle && !idea.is_repeat) {
    pills.push(`<span class="signal-pill">${esc(angle)}</span>`);
  }
  if (idea.has_velocity_spike) {
    pills.push(`<span class="signal-pill hot">Breakout pace</span>`);
  } else if (idea.sweet_spot_duration_label && !idea.is_repeat) {
    pills.push(`<span class="signal-pill">${esc(idea.sweet_spot_duration_label.replace(/^Hits avg /, 'Avg '))}</span>`);
  }
  return `
    <button type="button" class="card card-clickable idea-card" data-open-idea="${esc(idea.id)}">
      <div class="idea-card-top">
        <div class="row" style="gap:6px;flex-wrap:wrap">${labelBadge(idea)}</div>
        ${proofBadge(idea.proof_strength)}
      </div>
      <div class="idea-name">${esc(idea.name)}</div>
      <div class="idea-reason">${esc(idea.reason)}</div>
      ${pills.length ? `<div class="signal-pills">${pills.slice(0, 3).join('')}</div>` : ''}
      ${thumbs.length ? `
        <div class="thumb-pair">
          ${thumbs.map((v) => `
            <img src="${esc(v.thumb || thumbFallback(v.id))}" alt="${esc(v.title)}" loading="lazy" />
          `).join('')}
        </div>
      ` : ''}
      <div class="idea-card-foot">
        <span>${hitCount} hit video${hitCount === 1 ? '' : 's'} shown</span>
        <span>Deep proof →</span>
      </div>
    </button>
  `;
}
